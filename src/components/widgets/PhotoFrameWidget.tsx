import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Image as ImageIcon, ChevronLeft, ChevronRight, Sparkles, Loader2, Tv, Calendar } from 'lucide-react';
import {
  CURATED_AMBIENT_PHOTOS,
  cachePhotosLocally,
  getOptimizedPhotoUrl,
  formatPhotoDate,
  inferCuratedCategoryId,
  resolveCuratedPhotos,
  type PhotoItem,
  type PhotoDisplayStyle,
} from '../../services/photos';
import { useDashboardStore } from '../../store/dashboardStore';
import { getPlexToken } from '../../services/plex';
import { addPlexToken } from '../../services/plexLinks';
import { usePlexServerTokens } from '../../hooks/usePlexServerTokens';
import { useDisplayActivity } from '../../utils/displayActivity';
import {
  appendBoundedFocalState,
  canReadCanvasPixelsWithoutCorsRefetch,
  computeDefaultFocalPosition,
  getCachedPhotoFocal,
  getSharedSaliencyContext,
  setCachedPhotoFocal,
} from '../../utils/photoFocal';


export type PolaroidDensity = 6 | 12 | 18 | 24 | 32;
export type PolaroidSizeMode = 'mixed' | 'uniform' | 'small' | 'large';

export interface PolaroidSlotDef {
  id: number;
  top: string;
  left: string;
  rotate: number;
  width: string;
  maxW: string;
  sizeType: 'hero' | 'medium' | 'small';
}

export function generatePolaroidSlots(
  count: number = 12,
  sizeMode: PolaroidSizeMode = 'mixed'
): PolaroidSlotDef[] {
  const safeCount = Math.max(4, Math.min(36, count));

  let cols = 3;
  let rows = 2;
  if (safeCount > 24) {
    cols = 6;
    rows = Math.ceil(safeCount / cols);
  } else if (safeCount > 16) {
    cols = 5;
    rows = Math.ceil(safeCount / cols);
  } else if (safeCount > 8) {
    cols = 4;
    rows = Math.ceil(safeCount / cols);
  } else if (safeCount > 5) {
    cols = 3;
    rows = 2;
  } else {
    cols = 2;
    rows = 2;
  }

  const slots: PolaroidSlotDef[] = [];
  const cellW = 86 / cols;
  const cellH = 80 / rows;

  for (let i = 0; i < safeCount; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);

    const baseX = 3 + col * cellW;
    const baseY = 7 + row * cellH;

    // Deterministic pseudo-random jitter so positions stay stable
    const jX = (((Math.sin((i + 1) * 12.9898) * 43758.5453) % 1)) * (cellW * 0.42);
    const jY = (((Math.cos((i + 1) * 78.233) * 43758.5453) % 1)) * (cellH * 0.38);

    const left = Math.max(1, Math.min(84, baseX + jX));
    const top = Math.max(5, Math.min(82, baseY + jY));

    // Smooth organic tilt between -12 and +12 degrees
    const rotate = Math.round(Math.sin((i + 1) * 1.73) * 12);

    let widthPct = 22;
    let maxW = 230;
    let sizeType: 'hero' | 'medium' | 'small' = 'medium';

    if (sizeMode === 'mixed') {
      const seed = Math.abs(((Math.sin((i + 1) * 91.733) * 43758.5453) % 1));
      if (seed > 0.7) {
        // Hero Large Print
        sizeType = 'hero';
        widthPct = safeCount > 18 ? 24 : 29;
        maxW = safeCount > 18 ? 260 : 310;
      } else if (seed < 0.32) {
        // Compact Snapshot
        sizeType = 'small';
        widthPct = safeCount > 18 ? 12 : 16;
        maxW = safeCount > 18 ? 135 : 165;
      } else {
        // Classic Medium
        sizeType = 'medium';
        widthPct = safeCount > 18 ? 17 : 22;
        maxW = safeCount > 18 ? 190 : 230;
      }
    } else if (sizeMode === 'small') {
      sizeType = 'small';
      widthPct = safeCount > 18 ? 12 : 15;
      maxW = 150;
    } else if (sizeMode === 'large') {
      sizeType = 'hero';
      widthPct = safeCount > 18 ? 25 : 30;
      maxW = 320;
    } else {
      // Uniform Medium
      sizeType = 'medium';
      widthPct = safeCount > 18 ? 17 : 21;
      maxW = 220;
    }

    slots.push({
      id: i,
      left: `${left.toFixed(1)}%`,
      top: `${top.toFixed(1)}%`,
      rotate,
      width: `${widthPct.toFixed(1)}%`,
      maxW: `${maxW}px`,
      sizeType,
    });
  }

  return slots;
}

interface ActivePolaroidItem {
  slotIndex: number;
  photo: PhotoItem;
  rotation: number;
  zIndex: number;
  key: string;
}

// In-memory runtime cache to preserve continuous rotation across canvas switches & remounts
interface PhotoWidgetRuntimeState {
  signature: string;
  currentIndex: number;
  filmstripIndex: number;
  mosaicPhotos?: PhotoItem[];
  mosaicSlot: number;
  mosaicIndex: number;
  scatteredPolaroids?: ActivePolaroidItem[];
}

const MAX_PHOTO_RUNTIME_CACHE_ENTRIES = 24;
const RUNTIME_STORAGE_THROTTLE_MS = 30_000;
const photoRuntimeCache = new Map<string, PhotoWidgetRuntimeState>();
const lastRuntimeStorageWriteAt = new Map<string, number>();

function setBoundedPhotoRuntimeCache(key: string, state: PhotoWidgetRuntimeState): void {
  if (photoRuntimeCache.has(key)) {
    photoRuntimeCache.delete(key);
  } else if (photoRuntimeCache.size >= MAX_PHOTO_RUNTIME_CACHE_ENTRIES) {
    const oldestKey = photoRuntimeCache.keys().next().value;
    if (oldestKey !== undefined) {
      photoRuntimeCache.delete(oldestKey);
      lastRuntimeStorageWriteAt.delete(oldestKey);
    }
  }
  photoRuntimeCache.set(key, state);
}

function getPhotosSignature(items: PhotoItem[]): string {
  if (!items || items.length === 0) return 'empty';
  return `${items.length}-${items[0]?.id || ''}-${items[items.length - 1]?.id || ''}`;
}

function loadRuntimeState(key: string, signature: string): PhotoWidgetRuntimeState | null {
  const memory = photoRuntimeCache.get(key);
  if (memory && memory.signature === signature) {
    // Refresh LRU position on hit
    photoRuntimeCache.delete(key);
    photoRuntimeCache.set(key, memory);
    return memory;
  }
  try {
    const raw = sessionStorage.getItem(`ambiently-photo-progress-${key}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.signature === signature) {
        const restored: PhotoWidgetRuntimeState = {
          signature: parsed.signature,
          currentIndex: Number.isFinite(parsed.currentIndex) ? parsed.currentIndex : 0,
          filmstripIndex: Number.isFinite(parsed.filmstripIndex) ? parsed.filmstripIndex : 0,
          mosaicIndex: Number.isFinite(parsed.mosaicIndex) ? parsed.mosaicIndex : 4,
          mosaicSlot: Number.isFinite(parsed.mosaicSlot) ? parsed.mosaicSlot : 0,
        };
        setBoundedPhotoRuntimeCache(key, restored);
        return restored;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function saveRuntimeState(key: string, state: PhotoWidgetRuntimeState, forceFlush = false) {
  setBoundedPhotoRuntimeCache(key, state);
  const now = Date.now();
  const lastWrite = lastRuntimeStorageWriteAt.get(key) ?? 0;
  if (!forceFlush && now - lastWrite < RUNTIME_STORAGE_THROTTLE_MS) {
    return;
  }
  lastRuntimeStorageWriteAt.set(key, now);
  try {
    sessionStorage.setItem(
      `ambiently-photo-progress-${key}`,
      JSON.stringify({
        signature: state.signature,
        currentIndex: state.currentIndex,
        filmstripIndex: state.filmstripIndex,
        mosaicIndex: state.mosaicIndex,
        mosaicSlot: state.mosaicSlot,
      })
    );
  } catch {
    // ignore
  }
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

interface PhotoFrameWidgetProps {
  widgetId?: string;
  initialStyle?: PhotoDisplayStyle;
  rotationIntervalSec?: number;
  useCommonSource?: boolean;
  customPhotos?: PhotoItem[];
  sourceType?: 'plex' | 'local' | 'web' | 'curated';
  curatedCategoryId?: string;
  initialSourceLabel?: string;
  initialPolaroidCount?: number;
  initialPolaroidSizeMode?: PolaroidSizeMode;
  photoOrder?: 'random' | 'sequential';
  showCaptions?: boolean;
  showDateTaken?: boolean;
  mosaicKenBurns?: boolean;
  transparentBg?: boolean;
  ignoreCanvasOcclusion?: boolean;
  onUpdateConfig?: (updates: Record<string, any>) => void;
}

const MAX_PRECACHED_ALBUM_SIGS = 64;
const precachedAlbumSignatures = new Set<string>();
let sharedFaceDetector: { detect: (img: HTMLImageElement) => Promise<any[]> } | null | undefined;

function getSharedFaceDetector(): { detect: (img: HTMLImageElement) => Promise<any[]> } | null {
  if (sharedFaceDetector !== undefined) return sharedFaceDetector;
  if (typeof window !== 'undefined' && 'FaceDetector' in window) {
    try {
      sharedFaceDetector = new (window as any).FaceDetector({ fastMode: true, maxDetectedFaces: 5 });
      return sharedFaceDetector!;
    } catch {
      sharedFaceDetector = null;
      return null;
    }
  }
  sharedFaceDetector = null;
  return null;
}

function normalizePolaroidZIndices(
  items: ActivePolaroidItem[],
  frontIndex: number
): ActivePolaroidItem[] {
  const orderedOtherIndices = items
    .map((item, idx) => ({ idx, z: item.zIndex }))
    .filter((entry) => entry.idx !== frontIndex)
    .sort((a, b) => a.z - b.z)
    .map((entry) => entry.idx);
  const rankByIdx = new Map<number, number>();
  orderedOtherIndices.forEach((idx, rank) => rankByIdx.set(idx, rank + 1));
  rankByIdx.set(frontIndex, items.length);
  return items.map((item, idx) => ({
    ...item,
    zIndex: rankByIdx.get(idx) ?? idx + 1,
  }));
}

const PhotoFrameWidgetInner: React.FC<PhotoFrameWidgetProps> = ({
  widgetId,
  initialStyle = 'ken_burns',
  rotationIntervalSec = 15,
  useCommonSource,
  customPhotos,
  sourceType,
  curatedCategoryId,
  initialSourceLabel = 'Curated',
  initialPolaroidCount = 12,
  initialPolaroidSizeMode = 'mixed',
  photoOrder = 'random',
  showCaptions = true,
  showDateTaken: propShowDateTaken,
  mosaicKenBurns = false,
  transparentBg = false,
  ignoreCanvasOcclusion = false,
  onUpdateConfig: _onUpdateConfig,
}) => {
  const commonPhotos = useDashboardStore((s) => s.settings.commonPhotos);
  const commonPhotoSourceLabel = useDashboardStore((s) => s.settings.commonPhotoSourceLabel);
  const commonPhotoSourceType = useDashboardStore((s) => s.settings.commonPhotoSourceType);
  const commonPhotoCuratedCategory = useDashboardStore((s) => s.settings.commonPhotoCuratedCategory);
  const commonPhotoShowDateTaken = useDashboardStore((s) => s.settings.commonPhotoShowDateTaken);
  const reduceVisualEffects = useDashboardStore((s) => Boolean(s.settings.reduceVisualEffects));
  const activeSyncMessage = useDashboardStore((s) => {
    const st = s.photoSyncState;
    if (!st?.isActive || st.isSilent) return null;
    if (st.targetWidgetId && st.targetWidgetId !== widgetId) return null;
    return st.statusMessage || `Indexing library in background (${st.loadedCount || 0} photos)...`;
  });
  const isCanvasSwipeActive = useDashboardStore((s) => {
    if (s.settings.canvasSwipeEnabled === false) return false;
    let enabledCount = 0;
    for (const t of s.tabs) {
      if (!t.deleted_at && t.enabled !== false) {
        enabledCount += 1;
        if (enabledCount >= 2) return true;
      }
    }
    return false;
  });

  const isThisWidgetSyncing = activeSyncMessage !== null;

  const isUsingCommonSource = useCommonSource !== false;
  const showDateTaken =
    propShowDateTaken ?? (isUsingCommonSource ? (commonPhotoShowDateTaken ?? false) : false);
  const isTileCurated =
    !isUsingCommonSource &&
    (sourceType === 'curated' ||
      (!sourceType &&
        !customPhotos?.length &&
        Boolean(curatedCategoryId || inferCuratedCategoryId(undefined, initialSourceLabel))));
  const resolvedPhotos = isUsingCommonSource
    ? commonPhotos && commonPhotos.length > 0
      ? commonPhotos
      : commonPhotoSourceType === 'curated' || commonPhotoCuratedCategory
      ? resolveCuratedPhotos(commonPhotoCuratedCategory, commonPhotoSourceLabel)
      : useCommonSource === undefined && customPhotos && customPhotos.length > 0
      ? customPhotos
      : CURATED_AMBIENT_PHOTOS
    : isTileCurated
    ? resolveCuratedPhotos(curatedCategoryId, initialSourceLabel)
    : customPhotos && customPhotos.length > 0
    ? customPhotos
    : CURATED_AMBIENT_PHOTOS;
  const resolvedLabel = isUsingCommonSource
    ? commonPhotoSourceLabel || (commonPhotos?.length ? 'Shared Library' : 'Curated')
    : initialSourceLabel || (customPhotos?.length ? 'Custom Photos' : 'Curated');

  const style: PhotoDisplayStyle = initialStyle || 'ken_burns';
  const intervalSec = rotationIntervalSec || 15;
  const sourceLabel = resolvedLabel;
  const polaroidCount = initialPolaroidCount || 12;
  const polaroidSizeMode: PolaroidSizeMode = initialPolaroidSizeMode || 'mixed';

  const stateKey = widgetId || `photo-state-${resolvedLabel || 'ambient'}`;
  const initialPhotos = resolvedPhotos;
  const initialSig = getPhotosSignature(initialPhotos);
  const [savedState] = useState<PhotoWidgetRuntimeState | null>(() =>
    loadRuntimeState(stateKey, initialSig)
  );

  const [photos, setPhotos] = useState<PhotoItem[]>(() => {
    return photoOrder === 'random' ? shuffleArray(initialPhotos) : initialPhotos;
  });
  const [currentIndex, setCurrentIndex] = useState(() => {
    if (savedState?.currentIndex != null && savedState.currentIndex < initialPhotos.length) {
      return savedState.currentIndex;
    }
    return photoOrder === 'random' && initialPhotos.length > 0
      ? Math.floor(Math.random() * initialPhotos.length)
      : 0;
  });
  const [filmstripIndex, setFilmstripIndex] = useState(() => savedState?.filmstripIndex ?? 0);

  const [scatteredPolaroids, setScatteredPolaroids] = useState<ActivePolaroidItem[]>(
    () => savedState?.scatteredPolaroids || []
  );
  const [isHovered, setIsHovered] = useState(false);
  const [resetTrigger, setResetTrigger] = useState(0);
  const [photoFocals, setPhotoFocals] = useState<Record<string, string>>({});
  const topZIndexRef = useRef(30);
  const prevPhotoOrderRef = useRef(photoOrder);
  const photosRef = useRef(photos);
  photosRef.current = photos;
  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;
  const lastResolvedAlbumKeyRef = useRef(`${stateKey}|${photoOrder}|${initialSig}`);
  const { isTabHidden, isNightMode, shouldPauseAnimations } = useDisplayActivity();
  const pausePlayback = ignoreCanvasOcclusion ? isTabHidden || isNightMode : shouldPauseAnimations;

  const [hasLocalPlexAuth, setHasLocalPlexAuth] = useState(true);
  const hasPlexPhoto = React.useMemo(
    () => photos.some((p) => p.source === 'plex'),
    [photos]
  );
  const isPlexSource = isUsingCommonSource
    ? commonPhotoSourceType === 'plex' ||
      sourceLabel?.toLowerCase().includes('plex') ||
      hasPlexPhoto
    : sourceType === 'plex' ||
      sourceLabel?.toLowerCase().includes('plex') ||
      hasPlexPhoto;

  useEffect(() => {
    if (!isPlexSource) {
      setHasLocalPlexAuth(true);
      return;
    }
    let isMounted = true;
    const checkAuth = () => {
      getPlexToken().then((token) => {
        if (isMounted) setHasLocalPlexAuth(Boolean(token));
      });
    };
    checkAuth();
    window.addEventListener('plex_auth_changed', checkAuth);
    return () => {
      isMounted = false;
      window.removeEventListener('plex_auth_changed', checkAuth);
    };
  }, [isPlexSource]);

  // Compute dynamic polaroid layout slots based on count and size mode
  const polaroidSlots = React.useMemo(() => {
    return generatePolaroidSlots(polaroidCount, polaroidSizeMode);
  }, [polaroidCount, polaroidSizeMode]);

  // Initialize scattered polaroids when photos or slots change (and reset stale album photos)
  useEffect(() => {
    if (!photos || photos.length === 0 || polaroidSlots.length === 0) return;
    const activeIds = new Set(photos.map((p) => p.id));
    setScatteredPolaroids((prev) => {
      const hasStalePhoto = prev.some((item) => !activeIds.has(item.photo.id));
      if (prev && prev.length === polaroidSlots.length && !hasStalePhoto) {
        return prev;
      }
      const initial: ActivePolaroidItem[] = polaroidSlots.map((slot, idx) => ({
        slotIndex: idx,
        photo: photos[idx % photos.length],
        rotation: slot.rotate,
        zIndex: 10 + idx,
        key: `slot-${idx}-${photos[idx % photos.length].id}-${Date.now()}`,
      }));
      topZIndexRef.current = 15 + polaroidSlots.length;
      return initial;
    });
  }, [photos, polaroidSlots]);

  // Randomly update one polaroid at a time from source photos (paused when off-screen or in Night Mode)
  useEffect(() => {
    if (pausePlayback || style !== 'polaroid' || photos.length === 0) return;

    // Staggered shuffle interval (faster on dense boards to keep them dynamic)
    const baseShuffle = polaroidCount >= 18 ? 2500 : 3800;
    const shuffleMs = Math.max(2000, Math.min(8000, baseShuffle));

    const timer = setInterval(() => {
      setScatteredPolaroids((prev) => {
        if (prev.length === 0) return prev;

        const randomSlotIdx = Math.floor(Math.random() * prev.length);
        const currentSlotItem = prev[randomSlotIdx];
        const slotDef = polaroidSlots[randomSlotIdx] || polaroidSlots[0];

        // Photos visible in other slots
        const otherVisiblePhotoIds = new Set(
          prev
            .filter((_, idx) => idx !== randomSlotIdx)
            .map((item) => item.photo.id)
        );

        // Pick photo not already shown elsewhere
        const candidates = photos.filter((p) => !otherVisiblePhotoIds.has(p.id));
        const pool = candidates.length > 0
          ? candidates
          : photos.filter((p) => p.id !== currentSlotItem.photo.id);
        const finalPool = pool.length > 0 ? pool : photos;

        const nextPhoto = finalPool[Math.floor(Math.random() * finalPool.length)];
        const newRotate = (slotDef?.rotate || 0) + Math.round((Math.random() * 6 - 3));

        const updated = prev.map((item, idx) => {
          if (idx !== randomSlotIdx) return item;
          return {
            ...item,
            photo: nextPhoto,
            rotation: newRotate,
            key: `slot-${idx}-${nextPhoto.id}-${Date.now()}`,
          };
        });
        return normalizePolaroidZIndices(updated, randomSlotIdx);
      });
    }, shuffleMs);

    return () => clearInterval(timer);
  }, [style, photos, intervalSec, polaroidCount, polaroidSlots, pausePlayback]);

  const handleShufflePolaroid = (slotIdx: number) => {
    setScatteredPolaroids((prev) => {
      const currentSlotItem = prev[slotIdx];
      if (!currentSlotItem) return prev;
      const slotDef = polaroidSlots[slotIdx] || polaroidSlots[0];

      const otherVisiblePhotoIds = new Set(
        prev.filter((_, idx) => idx !== slotIdx).map((item) => item.photo.id)
      );
      const candidates = photos.filter((p) => !otherVisiblePhotoIds.has(p.id));
      const pool = candidates.length > 0
        ? candidates
        : photos.filter((p) => p.id !== currentSlotItem.photo.id);
      const finalPool = pool.length > 0 ? pool : photos;
      const nextPhoto = finalPool[Math.floor(Math.random() * finalPool.length)];

      const updated = prev.map((item, idx) => {
        if (idx !== slotIdx) return item;
        return {
          ...item,
          photo: nextPhoto,
          rotation: (slotDef?.rotate || 0) + Math.round((Math.random() * 6 - 3)),
          key: `slot-${idx}-${nextPhoto.id}-${Date.now()}`,
        };
      });
      return normalizePolaroidZIndices(updated, slotIdx);
    });
  };

  // Self-healing photo failure tracking: auto-replaces failed/throttled photos with fresh candidates
  const failedPhotoIdsRef = useRef<Set<string>>(new Set());
  const [urlOverrides, setUrlOverrides] = useState<Record<string, string>>({});

  const { tokens: plexServerTokens, ready: plexTokensReady } = usePlexServerTokens();
  const getPhotoDisplayUrl = useCallback(
    (photo: PhotoItem, targetWidth = 1920) => {
      const activeUrl = urlOverrides[photo.id] || photo.url;
      const sized = getOptimizedPhotoUrl(activeUrl, targetWidth);
      return photo.source === 'plex' ? addPlexToken(sized, plexServerTokens) : sized;
    },
    [urlOverrides, plexServerTokens]
  );

  const handlePolaroidError = useCallback((slotIdx: number, photoId: string) => {
    const current = photos.find((p) => p.id === photoId);
    if (current?.fallbackUrl && !urlOverrides[photoId] && current.fallbackUrl !== current.url) {
      setUrlOverrides((prev) => ({ ...prev, [photoId]: current.fallbackUrl! }));
      return;
    }

    failedPhotoIdsRef.current.add(photoId);
    if (failedPhotoIdsRef.current.size >= photos.length) return;

    setScatteredPolaroids((prev) => {
      const currentSlotItem = prev[slotIdx];
      if (!currentSlotItem) return prev;
      const slotDef = polaroidSlots[slotIdx] || polaroidSlots[0];

      const otherVisiblePhotoIds = new Set(
        prev.filter((_, idx) => idx !== slotIdx).map((item) => item.photo.id)
      );
      const candidates = photos.filter(
        (p) => !otherVisiblePhotoIds.has(p.id) && !failedPhotoIdsRef.current.has(p.id)
      );
      const pool = candidates.length > 0
        ? candidates
        : photos.filter((p) => p.id !== photoId && !failedPhotoIdsRef.current.has(p.id));
      const finalPool = pool.length > 0 ? pool : photos;
      const nextPhoto = finalPool[Math.floor(Math.random() * finalPool.length)];

      const updated = prev.map((item, idx) => {
        if (idx !== slotIdx) return item;
        return {
          ...item,
          photo: nextPhoto,
          rotation: (slotDef?.rotate || 0) + Math.round((Math.random() * 6 - 3)),
          key: `slot-${idx}-${nextPhoto.id}-${Date.now()}`,
        };
      });
      return normalizePolaroidZIndices(updated, slotIdx);
    });
  }, [photos, polaroidSlots, urlOverrides]);

  // Mosaic active quadrant photos & auto-rotation
  const [mosaicPhotos, setMosaicPhotos] = useState<PhotoItem[]>(() => {
    if (savedState?.mosaicPhotos && savedState.mosaicPhotos.length >= 4) {
      return savedState.mosaicPhotos;
    }
    const initialPool = photoOrder === 'random' ? shuffleArray(initialPhotos) : initialPhotos;
    return initialPool.slice(0, 4);
  });
  const mosaicSlotRef = useRef(savedState?.mosaicSlot ?? 0);
  const mosaicIndexRef = useRef(savedState?.mosaicIndex ?? 4);
  const [focusedMosaicSlot, setFocusedMosaicSlot] = useState<number>(() => savedState?.mosaicSlot ?? 0);

  useEffect(() => {
    if (pausePlayback || style !== 'mosaic' || photos.length <= 1) return;

    // Staggered quadrant rotation: swap one photo every rotation interval
    const timer = setInterval(() => {
      const slotToReplace = mosaicSlotRef.current % 4;
      mosaicSlotRef.current = (mosaicSlotRef.current + 1) % 4;
      setFocusedMosaicSlot(slotToReplace);

      setMosaicPhotos((prev) => {
        if (photos.length <= 1) return prev;
        const currentSlots = prev.length >= 4 ? prev : photos.slice(0, 4);

        let nextPhoto: PhotoItem;
        if (photoOrder === 'random') {
          const currentIds = new Set(currentSlots.map((p) => p.id));
          const candidates = photos.filter((p) => !currentIds.has(p.id));
          const pool = candidates.length > 0 ? candidates : photos;
          nextPhoto = pool[Math.floor(Math.random() * pool.length)];
        } else {
          const nextIdx = mosaicIndexRef.current % photos.length;
          nextPhoto = photos[nextIdx];
          mosaicIndexRef.current = (nextIdx + 1) % photos.length;
        }

        const updated = [...currentSlots];
        updated[slotToReplace] = nextPhoto;
        return updated;
      });
    }, intervalSec * 1000);

    return () => clearInterval(timer);
  }, [style, photos, intervalSec, photoOrder, resetTrigger, pausePlayback]);

  const handleShuffleMosaicSlot = useCallback((slotIdx: number) => {
    if (photos.length <= 1) return;
    setFocusedMosaicSlot(slotIdx);
    setMosaicPhotos((prev) => {
      const currentSlots = prev.length >= 4 ? prev : photos.slice(0, 4);
      let nextPhoto: PhotoItem;
      if (photoOrder === 'random') {
        const currentIds = new Set(currentSlots.map((p) => p.id));
        const candidates = photos.filter((p) => !currentIds.has(p.id) && !failedPhotoIdsRef.current.has(p.id));
        const pool = candidates.length > 0 ? candidates : photos.filter((p) => !failedPhotoIdsRef.current.has(p.id));
        const finalPool = pool.length > 0 ? pool : photos;
        nextPhoto = finalPool[Math.floor(Math.random() * finalPool.length)];
      } else {
        const nextIdx = mosaicIndexRef.current % photos.length;
        nextPhoto = photos[nextIdx];
        mosaicIndexRef.current = (nextIdx + 1) % photos.length;
      }

      const updated = [...currentSlots];
      updated[slotIdx] = nextPhoto;
      return updated;
    });
  }, [photos, photoOrder]);

  const handleMosaicSlotClick = useCallback((slotIdx: number) => {
    if (mosaicKenBurns && focusedMosaicSlot !== slotIdx) {
      setFocusedMosaicSlot(slotIdx);
    } else {
      handleShuffleMosaicSlot(slotIdx);
    }
  }, [mosaicKenBurns, focusedMosaicSlot, handleShuffleMosaicSlot]);

  const handleMosaicNext = useCallback(() => {
    if (photos.length <= 1) return;
    setMosaicPhotos((prev) => {
      const pool = photos;
      const count = pool.length;
      if (count <= 4) {
        return [...prev.slice(1), prev[0]];
      }
      const nextBatch: PhotoItem[] = [];
      for (let i = 0; i < 4; i++) {
        const nextIdx = mosaicIndexRef.current % count;
        nextBatch.push(pool[nextIdx]);
        mosaicIndexRef.current = (nextIdx + 1) % count;
      }
      return nextBatch;
    });
    mosaicSlotRef.current = 0;
    setFocusedMosaicSlot(0);
    setResetTrigger((prev) => prev + 1);
  }, [photos]);

  const handleMosaicPrev = useCallback(() => {
    if (photos.length <= 1) return;
    setMosaicPhotos((prev) => {
      const pool = photos;
      const count = pool.length;
      if (count <= 4) {
        return [prev[prev.length - 1], ...prev.slice(0, prev.length - 1)];
      }
      const prevStart = ((mosaicIndexRef.current - 8) % count + count) % count;
      mosaicIndexRef.current = prevStart;
      const prevBatch: PhotoItem[] = [];
      for (let i = 0; i < 4; i++) {
        const nextIdx = mosaicIndexRef.current % count;
        prevBatch.push(pool[nextIdx]);
        mosaicIndexRef.current = (nextIdx + 1) % count;
      }
      return prevBatch;
    });
    mosaicSlotRef.current = 0;
    setFocusedMosaicSlot(0);
    setResetTrigger((prev) => prev + 1);
  }, [photos]);

  const handleMosaicError = useCallback(
    (slotIdx: number, photoId: string) => {
      const current = photos.find((p) => p.id === photoId);
      if (current?.fallbackUrl && !urlOverrides[photoId] && current.fallbackUrl !== current.url) {
        setUrlOverrides((prev) => ({ ...prev, [photoId]: current.fallbackUrl! }));
        return;
      }

      failedPhotoIdsRef.current.add(photoId);
      if (failedPhotoIdsRef.current.size >= photos.length) return;
      handleShuffleMosaicSlot(slotIdx);
    },
    [handleShuffleMosaicSlot, photos, urlOverrides]
  );

  const handleKenBurnsError = useCallback(
    (photoId: string) => {
      const current = photos.find((p) => p.id === photoId);
      if (current?.fallbackUrl && !urlOverrides[photoId] && current.fallbackUrl !== current.url) {
        setUrlOverrides((prev) => ({ ...prev, [photoId]: current.fallbackUrl! }));
        return;
      }

      failedPhotoIdsRef.current.add(photoId);
      if (failedPhotoIdsRef.current.size >= photos.length) return;
      if (photos.length <= 1) return;
      if (photoOrder === 'random') {
        setCurrentIndex((prev) => {
          let next = Math.floor(Math.random() * photos.length);
          if (photos.length > 1 && next === prev) {
            next = (next + 1) % photos.length;
          }
          return next;
        });
      } else {
        setCurrentIndex((prev) => (prev + 1) % photos.length);
      }
    },
    [photos, photoOrder, urlOverrides]
  );

  const handleFilmstripError = useCallback(
    (photoId: string) => {
      const current = photos.find((p) => p.id === photoId);
      if (current?.fallbackUrl && !urlOverrides[photoId] && current.fallbackUrl !== current.url) {
        setUrlOverrides((prev) => ({ ...prev, [photoId]: current.fallbackUrl! }));
        return;
      }

      failedPhotoIdsRef.current.add(photoId);
      if (failedPhotoIdsRef.current.size >= photos.length) return;
      setFilmstripIndex((prev) => prev + 1);
    },
    [photos, urlOverrides]
  );

  // Detect photo aspect ratio and face location to intelligently center where faces and people are
  const handleImageLoad = useCallback((photoId: string, img: HTMLImageElement) => {
    const cached = getCachedPhotoFocal(photoId);
    if (cached !== undefined) {
      setPhotoFocals((prev) => appendBoundedFocalState(prev, photoId, cached));
      return;
    }

    const { naturalWidth, naturalHeight } = img;
    if (!naturalWidth || !naturalHeight) return;

    const defaultFocalPos = computeDefaultFocalPosition(naturalWidth, naturalHeight);

    const applyFocal = (pos: string) => {
      setCachedPhotoFocal(photoId, pos);
      setPhotoFocals((prev) => appendBoundedFocalState(prev, photoId, pos));
    };

    // 1. Try modern browser FaceDetector API if supported (Chromium / Edge / Android) using shared instance
    const detector = getSharedFaceDetector();
    if (detector) {
      try {
        detector
          .detect(img)
          .then((faces: any[]) => {
            if (faces && faces.length > 0) {
              const totalArea = faces.reduce(
                (sum: number, f: any) => sum + (f.boundingBox.width || 1) * (f.boundingBox.height || 1),
                0
              );
              const wX =
                faces.reduce(
                  (sum: number, f: any) =>
                    sum +
                    ((f.boundingBox.left || 0) + (f.boundingBox.width || 0) / 2) *
                      ((f.boundingBox.width || 1) * (f.boundingBox.height || 1)),
                  0
                ) / totalArea;
              const wY =
                faces.reduce(
                  (sum: number, f: any) =>
                    sum +
                    ((f.boundingBox.top || 0) + (f.boundingBox.height || 0) * 0.45) *
                      ((f.boundingBox.width || 1) * (f.boundingBox.height || 1)),
                  0
                ) / totalArea;

              const xPercent = Math.max(10, Math.min(90, Math.round((wX / naturalWidth) * 100)));
              const yPercent = Math.max(10, Math.min(90, Math.round((wY / naturalHeight) * 100)));
              applyFocal(`${xPercent}% ${yPercent}%`);
              return;
            }
            runSkinSaliencyAnalysis();
          })
          .catch(() => {
            runSkinSaliencyAnalysis();
          });
        return;
      } catch {
        // Fall back to skin tone saliency analysis
      }
    }

    runSkinSaliencyAnalysis();

    function runSkinSaliencyAnalysis() {
      // Never spawn a second crossOrigin="anonymous" HTTP request for cross-origin album hosts
      if (!canReadCanvasPixelsWithoutCorsRefetch(img.currentSrc || img.src)) {
        applyFocal(defaultFocalPos);
        return;
      }

      try {
        const ctx = getSharedSaliencyContext();
        if (!ctx) {
          applyFocal(defaultFocalPos);
          return;
        }

        ctx.drawImage(img, 0, 0, 64, 64);
        const imgData = ctx.getImageData(0, 0, 64, 64);
        const data = imgData.data;
        let skinCount = 0;
        let sumX = 0;
        let sumY = 0;

        for (let y = 0; y < 64; y++) {
          for (let x = 0; x < 64; x++) {
            const idx = (y * 64 + x) * 4;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const a = data[idx + 3];
            if (a < 128) continue;

            // Human skin tone detection in YCbCr color space
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
            const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;

            if (cr >= 133 && cr <= 175 && cb >= 77 && cb <= 128 && lum > 35 && lum < 242) {
              skinCount++;
              sumX += x;
              sumY += y;
            }
          }
        }

        // If we detected significant human skin tone clusters (~0.8% of image)
        if (skinCount >= 32) {
          const xPercent = Math.max(10, Math.min(90, Math.round((sumX / skinCount / 64) * 100)));
          const yPercent = Math.max(10, Math.min(90, Math.round((sumY / skinCount / 64) * 100)));
          applyFocal(`${xPercent}% ${yPercent}%`);
          return;
        }

        applyFocal(defaultFocalPos);
      } catch {
        applyFocal(defaultFocalPos);
      }
    }
  }, []);

  useEffect(() => {
    if (!resolvedPhotos || resolvedPhotos.length === 0) return;
    const newSig = getPhotosSignature(resolvedPhotos);
    const nextAlbumKey = `${stateKey}|${photoOrder}|${newSig}`;
    if (lastResolvedAlbumKeyRef.current === nextAlbumKey) return;
    lastResolvedAlbumKeyRef.current = nextAlbumKey;
    failedPhotoIdsRef.current.clear();
    setUrlOverrides({});

    const orderChanged = prevPhotoOrderRef.current !== photoOrder;
    prevPhotoOrderRef.current = photoOrder;

    const pool = photoOrder === 'random' ? shuffleArray(resolvedPhotos) : resolvedPhotos;
    const existing = !orderChanged ? loadRuntimeState(stateKey, newSig) : null;

    setPhotos(pool);
    if (!existing) {
      const currentDisplayedPhoto = photosRef.current[currentIndexRef.current];
      if (
        !orderChanged &&
        currentDisplayedPhoto &&
        resolvedPhotos.some((p) => p.id === currentDisplayedPhoto.id)
      ) {
        const newIndex = pool.findIndex((p) => p.id === currentDisplayedPhoto.id);
        if (newIndex >= 0) {
          setCurrentIndex(newIndex);
        }
      } else {
        setCurrentIndex(photoOrder === 'random' ? Math.floor(Math.random() * resolvedPhotos.length) : 0);
        setFilmstripIndex(0);
        setMosaicPhotos(pool.slice(0, 4));
        mosaicSlotRef.current = 0;
        mosaicIndexRef.current = 4 % resolvedPhotos.length;
      }
    }
  }, [resolvedPhotos, stateKey, photoOrder]);

  // Cache unshuffled album photos once per album signature for 0ms offline fallback without remount churn
  useEffect(() => {
    if (isPlexSource && !plexTokensReady) return;
    if (!resolvedPhotos.length) return;
    const albumSig = getPhotosSignature(resolvedPhotos);
    if (precachedAlbumSignatures.has(albumSig)) return;
    if (precachedAlbumSignatures.size >= MAX_PRECACHED_ALBUM_SIGS) {
      const oldest = precachedAlbumSignatures.values().next().value;
      if (oldest !== undefined) precachedAlbumSignatures.delete(oldest);
    }
    precachedAlbumSignatures.add(albumSig);
    cachePhotosLocally(resolvedPhotos);
  }, [resolvedPhotos, isPlexSource, plexTokensReady]);

  const kenBurnsHistoryRef = useRef<number[]>([]);

  const handleKenBurnsNext = useCallback(() => {
    if (photos.length <= 1) return;
    setCurrentIndex((prev) => {
      kenBurnsHistoryRef.current.push(prev);
      if (kenBurnsHistoryRef.current.length > 50) kenBurnsHistoryRef.current.shift();
      return (prev + 1) % photos.length;
    });
    setResetTrigger((prev) => prev + 1);
  }, [photos]);

  const handleKenBurnsPrev = useCallback(() => {
    if (photos.length <= 1) return;
    if (kenBurnsHistoryRef.current.length > 0) {
      const prevIdx = kenBurnsHistoryRef.current.pop()!;
      setCurrentIndex(prevIdx);
    } else {
      setCurrentIndex((prev) => (prev - 1 + photos.length) % photos.length);
    }
    setResetTrigger((prev) => prev + 1);
  }, [photos]);

  const handleFilmstripNext = useCallback(() => {
    setFilmstripIndex((prev) => prev + 1);
    setResetTrigger((prev) => prev + 1);
  }, []);

  const handleFilmstripPrev = useCallback(() => {
    setFilmstripIndex((prev) => prev - 1);
    setResetTrigger((prev) => prev + 1);
  }, []);

  // Slideshow auto-rotation for Ken Burns
  useEffect(() => {
    if (pausePlayback || style !== 'ken_burns' || photos.length <= 1) return;
    const interval = setInterval(() => {
      setCurrentIndex((prev) => {
        kenBurnsHistoryRef.current.push(prev);
        if (kenBurnsHistoryRef.current.length > 50) kenBurnsHistoryRef.current.shift();
        if (photoOrder === 'random') {
          let next = Math.floor(Math.random() * photos.length);
          if (photos.length > 1 && next === prev) {
            next = (next + 1) % photos.length;
          }
          return next;
        }
        return (prev + 1) % photos.length;
      });
    }, intervalSec * 1000);
    return () => clearInterval(interval);
  }, [photos, intervalSec, photoOrder, resetTrigger, style, pausePlayback]);

  // Filmstrip continuous reel auto-rotation
  useEffect(() => {
    if (pausePlayback || style !== 'filmstrip' || photos.length <= 1) return;
    const interval = setInterval(() => {
      setFilmstripIndex((prev) => prev + 1);
    }, intervalSec * 1000);
    return () => clearInterval(interval);
  }, [style, photos, intervalSec, resetTrigger, pausePlayback]);

  // Keyboard arrow buttons navigation while hovered
  useEffect(() => {
    if (!isHovered) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }

      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        if (style === 'filmstrip') {
          handleFilmstripNext();
        } else if (style === 'mosaic') {
          handleMosaicNext();
        } else if (style === 'ken_burns') {
          handleKenBurnsNext();
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        if (style === 'filmstrip') {
          handleFilmstripPrev();
        } else if (style === 'mosaic') {
          handleMosaicPrev();
        } else if (style === 'ken_burns') {
          handleKenBurnsPrev();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isHovered,
    style,
    handleFilmstripNext,
    handleFilmstripPrev,
    handleMosaicNext,
    handleMosaicPrev,
    handleKenBurnsNext,
    handleKenBurnsPrev,
  ]);

  // Keep memory LRU runtime cache fresh and throttle sessionStorage persistence to 30s (flushing on hide/unmount)
  const latestRuntimeRef = useRef<{ key: string; state: PhotoWidgetRuntimeState } | null>(null);
  useEffect(() => {
    const currentSig = getPhotosSignature(resolvedPhotos);
    const snapshot: PhotoWidgetRuntimeState = {
      signature: currentSig,
      currentIndex,
      filmstripIndex,
      mosaicPhotos,
      mosaicSlot: mosaicSlotRef.current,
      mosaicIndex: mosaicIndexRef.current,
      scatteredPolaroids,
    };
    latestRuntimeRef.current = { key: stateKey, state: snapshot };
    saveRuntimeState(stateKey, snapshot, false);
  }, [currentIndex, filmstripIndex, mosaicPhotos, scatteredPolaroids, resolvedPhotos, stateKey]);

  useEffect(() => {
    const flushNow = () => {
      if (latestRuntimeRef.current) {
        saveRuntimeState(latestRuntimeRef.current.key, latestRuntimeRef.current.state, true);
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushNow();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', flushNow);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', flushNow);
      flushNow();
    };
  }, []);

  const filmstripActiveIndex = ((filmstripIndex % photos.length) + photos.length) % photos.length;
  const currentPhoto =
    style === 'filmstrip'
      ? photos[filmstripActiveIndex] || photos[0]
      : photos[currentIndex] || photos[0];
  const activeDisplayIndex = style === 'filmstrip' ? filmstripActiveIndex : currentIndex;

  // Touch swipe gesture handling (Filmstrip, Ken Burns, Mosaic, Polaroid)
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (isCanvasSwipeActive) return;
    if (e.touches.length !== 1) return;
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      time: Date.now(),
    };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (isCanvasSwipeActive) return;
    if (!touchStartRef.current || e.changedTouches.length !== 1) return;
    const start = touchStartRef.current;
    const end = e.changedTouches[0];
    touchStartRef.current = null;

    const deltaX = end.clientX - start.x;
    const deltaY = end.clientY - start.y;
    const deltaTime = Date.now() - start.time;

    // Must be a swipe gesture: horizontal distance > 40px, predominantly horizontal, within 600ms
    if (Math.abs(deltaX) > 40 && Math.abs(deltaX) > Math.abs(deltaY) * 1.3 && deltaTime < 600) {
      if (deltaX < 0) {
        // Swipe Left -> Next
        if (style === 'filmstrip') handleFilmstripNext();
        else if (style === 'mosaic') handleMosaicNext();
        else if (style === 'ken_burns') handleKenBurnsNext();
        else if (style === 'polaroid' && scatteredPolaroids.length > 0) {
          handleShufflePolaroid(Math.floor(Math.random() * scatteredPolaroids.length));
        }
      } else {
        // Swipe Right -> Previous
        if (style === 'filmstrip') handleFilmstripPrev();
        else if (style === 'mosaic') handleMosaicPrev();
        else if (style === 'ken_burns') handleKenBurnsPrev();
        else if (style === 'polaroid' && scatteredPolaroids.length > 0) {
          handleShufflePolaroid(Math.floor(Math.random() * scatteredPolaroids.length));
        }
      }
    }
  };

  // Plex links are saved without a token. Until this device's tokens are read (usually a few
  // milliseconds), a Plex photo would load without one, fail, and be skipped, so show the empty frame.
  if (isPlexSource && !plexTokensReady) {
    return (
      <div
        className={`relative w-full h-full rounded-2xl overflow-hidden ${
          transparentBg ? 'bg-transparent' : 'bg-black'
        }`}
      />
    );
  }

  return (
    <div
      className={`group relative w-full h-full rounded-2xl ${
        transparentBg && style === 'polaroid' ? 'overflow-visible' : 'overflow-hidden'
      } select-none ${
        transparentBg && (style === 'polaroid' || style === 'mosaic') ? 'bg-transparent' : 'bg-black'
      } flex flex-col justify-between`}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* 1. Ken Burns Ambient Display Style */}
      {style === 'ken_burns' && (
        <div className="absolute inset-0 overflow-hidden">
          <div
            key={currentPhoto.id}
            style={
              reduceVisualEffects
                ? undefined
                : ({ '--ken-burns-duration': `${intervalSec + 3}s` } as React.CSSProperties)
            }
            className={`absolute inset-0 w-full h-full ${
              reduceVisualEffects ? 'ambiently-photo-fade' : 'ambiently-ken-burns-enter'
            }`}
          >
            <img
              src={getPhotoDisplayUrl(currentPhoto, 1920)}
              alt={currentPhoto.caption || 'Ambient photo'}
              referrerPolicy="no-referrer"
              decoding="async"
              loading="eager"
              className="w-full h-full object-cover select-none pointer-events-none"
              style={{
                objectPosition: photoFocals[currentPhoto.id] || getCachedPhotoFocal(currentPhoto.id) || 'center',
              }}
              onLoad={(e) => handleImageLoad(currentPhoto.id, e.currentTarget)}
              onError={() => handleKenBurnsError(currentPhoto.id)}
            />
          </div>
          {/* Subtle vignette gradient */}
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/40 pointer-events-none" />

          {/* Interactive Navigation Chevrons on Hover for Ken Burns */}
          {photos.length > 1 && (
            <>
              <button
                type="button"
                data-no-drag="true"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  handleKenBurnsPrev();
                }}
                className="absolute left-5 top-1/2 -translate-y-1/2 z-[35] p-2 rounded-full bg-black/70 hover:bg-black/90 text-white/80 hover:text-white border border-white/20 opacity-0 group-hover:opacity-100 transition-all cursor-pointer backdrop-blur-md shadow-xl hover:scale-110 active:scale-95"
                title="Previous photo (Go back)"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                data-no-drag="true"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  handleKenBurnsNext();
                }}
                className="absolute right-5 top-1/2 -translate-y-1/2 z-[35] p-2 rounded-full bg-black/70 hover:bg-black/90 text-white/80 hover:text-white border border-white/20 opacity-0 group-hover:opacity-100 transition-all cursor-pointer backdrop-blur-md shadow-xl hover:scale-110 active:scale-95"
                title="Next photo"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </>
          )}
        </div>
      )}

      {/* 2. Mosaic / Collage Grid Style (4-quadrant auto-rotating collection) */}
      {style === 'mosaic' && (
        <div className={`absolute inset-0 p-2 grid grid-cols-2 grid-rows-2 gap-2 ${transparentBg ? 'bg-transparent' : 'bg-gray-950'}`}>
          {(mosaicPhotos.length >= 4 ? mosaicPhotos : photos.slice(0, 4)).map((p, idx) => {
            const isFocused = mosaicKenBurns && idx === focusedMosaicSlot;
            return (
              <div
                key={`mosaic-slot-${idx}`}
                onClick={() => handleMosaicSlotClick(idx)}
                className={`relative rounded-xl overflow-hidden shadow-md bg-gray-900 group cursor-pointer transition-all duration-500 ${
                  isFocused
                    ? 'ring-2 ring-blue-400/80 shadow-2xl shadow-blue-500/20 z-10 scale-[1.01]'
                    : 'hover:ring-1 hover:ring-white/20'
                }`}
                title={
                  mosaicKenBurns
                    ? isFocused
                      ? 'Currently in focus (Click to advance photo)'
                      : 'Click to focus this photo with Ken Burns'
                    : 'Click to advance this photo'
                }
              >
                <div
                  key={p.id}
                  style={
                    isFocused && !reduceVisualEffects
                      ? ({ '--ken-burns-duration': `${intervalSec + 2}s` } as React.CSSProperties)
                      : undefined
                  }
                  className={`absolute inset-0 w-full h-full ${
                    isFocused && !reduceVisualEffects ? 'ambiently-ken-burns-enter' : 'ambiently-photo-fade'
                  }`}
                >
                  <img
                    src={getPhotoDisplayUrl(p, 800)}
                    alt={p.caption || 'Photo'}
                    referrerPolicy="no-referrer"
                    decoding="async"
                    className={`w-full h-full object-cover transition-transform duration-500 ${
                      !isFocused && !reduceVisualEffects ? 'group-hover:scale-105' : ''
                    }`}
                    style={{
                      objectPosition: photoFocals[p.id] || getCachedPhotoFocal(p.id) || undefined,
                    }}
                    loading="lazy"
                    onLoad={(e) => handleImageLoad(p.id, e.currentTarget)}
                    onError={() => handleMosaicError(idx, p.id)}
                  />
                  {showCaptions ? (
                    <div className="absolute bottom-0 inset-x-0 p-2 bg-gradient-to-t from-black/90 via-black/50 to-transparent text-[11px] text-white">
                      <div className="font-medium truncate drop-shadow">
                        {p.caption || 'Captured Moment'}
                      </div>
                      {showDateTaken && p.date && (
                        <div className="text-[10px] text-white/75 font-normal drop-shadow mt-0.5 truncate">
                          {formatPhotoDate(p.date)}
                        </div>
                      )}
                    </div>
                  ) : showDateTaken && p.date ? (
                    <div className="absolute bottom-1.5 right-1.5 px-2 py-0.5 rounded bg-black/60 backdrop-blur-sm border border-white/10 text-[10px] text-white/85 font-normal shadow">
                      {formatPhotoDate(p.date)}
                    </div>
                  ) : null}
                </div>

                {/* Focused Ken Burns Badge Indicator */}
                {isFocused && (
                  <div className="absolute top-2 right-2 z-20 flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-600/80 backdrop-blur-md text-[10px] font-semibold text-white tracking-wide shadow-md border border-blue-400/30 animate-pulse">
                    <Sparkles className="w-3 h-3 text-blue-200" />
                    <span>Focus</span>
                  </div>
                )}
              </div>
            );
          })}

          {/* Interactive Navigation Chevrons on Hover for Mosaic */}
          {photos.length > 1 && (
            <>
              <button
                type="button"
                data-no-drag="true"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  handleMosaicPrev();
                }}
                className="absolute left-5 top-1/2 -translate-y-1/2 z-[35] p-2 rounded-full bg-black/70 hover:bg-black/90 text-white/80 hover:text-white border border-white/20 opacity-0 group-hover:opacity-100 transition-all cursor-pointer backdrop-blur-md shadow-xl hover:scale-110 active:scale-95"
                title="Previous photo collage (Go back)"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                data-no-drag="true"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  handleMosaicNext();
                }}
                className="absolute right-5 top-1/2 -translate-y-1/2 z-[35] p-2 rounded-full bg-black/70 hover:bg-black/90 text-white/80 hover:text-white border border-white/20 opacity-0 group-hover:opacity-100 transition-all cursor-pointer backdrop-blur-md shadow-xl hover:scale-110 active:scale-95"
                title="Next photo collage"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </>
          )}
        </div>
      )}

      {/* 3. Scattered Polaroids Style (Multiple scattered photos with random updates) */}
      {style === 'polaroid' && (
        <div
          className={`absolute inset-0 isolate z-0 ${
            transparentBg
              ? 'overflow-visible bg-transparent'
              : 'overflow-hidden bg-gradient-to-br from-[#121622] via-[#0b0e16] to-[#07090f]'
          } p-3 select-none`}
        >
          {/* Subtle ambient vignette */}
          {!transparentBg && (
            <div className="absolute inset-0 bg-radial from-transparent via-black/40 to-black/85 pointer-events-none" />
          )}

          {/* Render Scattered Polaroid Cards with Dynamic Varied Sizing */}
          {scatteredPolaroids.map((item, idx) => {
            const slotDef = polaroidSlots[idx] || polaroidSlots[0];
            const isHero = slotDef?.sizeType === 'hero';
            const isSmall = slotDef?.sizeType === 'small';

            return (
              <div
                key={item.key}
                onClick={() => handleShufflePolaroid(idx)}
                title="Click to randomly shuffle this polaroid"
                style={{
                  position: 'absolute',
                  top: slotDef.top,
                  left: slotDef.left,
                  width: slotDef.width,
                  maxWidth: slotDef.maxW,
                  zIndex: item.zIndex,
                  '--polaroid-rotate': `${item.rotation}deg`,
                } as React.CSSProperties}
                className="ambiently-polaroid-card aspect-[4/5] cursor-pointer touch-manipulation group"
              >
                {/* Classic white polaroid paper frame */}
                {(() => {
                  const hasBottomContent = showCaptions || (showDateTaken && Boolean(item.photo.date));
                  return (
                    <div
                      className={`relative w-full h-full bg-[#fdfbf7] rounded-sm shadow-2xl border border-black/15 flex flex-col justify-between transition-shadow group-hover:shadow-cyan-500/30 ${
                        isHero
                          ? hasBottomContent ? 'p-2 sm:p-3 pb-6 sm:pb-9 ring-1 ring-black/5' : 'p-2 sm:p-3 pb-3 ring-1 ring-black/5'
                          : isSmall
                          ? hasBottomContent ? 'p-1 pb-4' : 'p-1'
                          : hasBottomContent ? 'p-1.5 sm:p-2 pb-5 sm:pb-7' : 'p-1.5 sm:p-2'
                      }`}
                    >
                      <div className="w-full flex-1 min-h-0 overflow-hidden rounded-xs bg-gray-900 relative">
                        <img
                          src={getPhotoDisplayUrl(item.photo, isHero ? 800 : 600)}
                          alt={item.photo.caption || 'Polaroid moment'}
                          referrerPolicy="no-referrer"
                          decoding="async"
                          className="w-full h-full object-cover select-none pointer-events-none"
                          style={{
                            objectPosition: photoFocals[item.photo.id] || getCachedPhotoFocal(item.photo.id) || undefined,
                          }}
                          loading="lazy"
                          onLoad={(e) => handleImageLoad(item.photo.id, e.currentTarget)}
                          onError={() => handlePolaroidError(idx, item.photo.id)}
                        />
                      </div>
                      {hasBottomContent && (
                        <div className="mt-1 sm:mt-1.5 px-0.5 text-center shrink-0">
                          {showCaptions && (
                            <div
                              className={`font-handwriting font-bold text-gray-800 truncate tracking-tight ${
                                isHero ? 'text-xs sm:text-sm font-extrabold' : isSmall ? 'text-[9px]' : 'text-[10px] sm:text-xs'
                              }`}
                            >
                              {item.photo.caption || 'Captured Moment'}
                            </div>
                          )}
                          {showDateTaken && item.photo.date && (
                            <div
                              className={`font-handwriting text-gray-600 truncate ${
                                isHero ? 'text-[10px] sm:text-xs' : isSmall ? 'text-[8px]' : 'text-[9px] sm:text-[10px]'
                              }`}
                            >
                              {formatPhotoDate(item.photo.date)}
                            </div>
                          )}
                          {showCaptions && item.photo.author && !isSmall && !/^(19|20)\d{2}$/.test(item.photo.author.trim()) && (
                            <div className="text-[8px] sm:text-[9px] text-gray-500 font-sans truncate">
                              {item.photo.author}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            );
          })}
        </div>
      )}

      {/* 4. Filmstrip Scrolling Style (Infinite centered cinematic reel) */}
      {style === 'filmstrip' && (
        <div className="absolute inset-0 overflow-hidden bg-[#06080d] flex items-center justify-center select-none group">
          {/* Perforated film rails at top and bottom */}
          <div className="absolute top-0 inset-x-0 h-4 bg-black/90 border-b border-white/10 flex items-center justify-between px-2 pointer-events-none z-30 overflow-hidden">
            {Array.from({ length: 32 }).map((_, i) => (
              <div key={i} className="w-2.5 h-1.5 rounded-[1px] bg-white/20 border border-black/40 shrink-0" />
            ))}
          </div>
          <div className="absolute bottom-0 inset-x-0 h-4 bg-black/90 border-t border-white/10 flex items-center justify-between px-2 pointer-events-none z-30 overflow-hidden">
            {Array.from({ length: 32 }).map((_, i) => (
              <div key={i} className="w-2.5 h-1.5 rounded-[1px] bg-white/20 border border-black/40 shrink-0" />
            ))}
          </div>

          {/* Vignette gradients on left and right for seamless entrance/exit */}
          <div className="absolute inset-y-0 left-0 w-28 bg-gradient-to-r from-[#06080d] via-[#06080d]/80 to-transparent pointer-events-none z-25" />
          <div className="absolute inset-y-0 right-0 w-28 bg-gradient-to-l from-[#06080d] via-[#06080d]/80 to-transparent pointer-events-none z-25" />

          {/* Interactive Navigation Chevrons on Hover */}
          {photos.length > 1 && (
            <>
              <button
                type="button"
                data-no-drag="true"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  handleFilmstripPrev();
                }}
                className="absolute left-5 top-1/2 -translate-y-1/2 z-[35] p-2 rounded-full bg-black/70 hover:bg-black/90 text-white/80 hover:text-white border border-white/20 opacity-0 group-hover:opacity-100 transition-all cursor-pointer backdrop-blur-md shadow-xl hover:scale-110 active:scale-95"
                title="Previous photo (Go back)"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                data-no-drag="true"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  handleFilmstripNext();
                }}
                className="absolute right-5 top-1/2 -translate-y-1/2 z-[35] p-2 rounded-full bg-black/70 hover:bg-black/90 text-white/80 hover:text-white border border-white/20 opacity-0 group-hover:opacity-100 transition-all cursor-pointer backdrop-blur-md shadow-xl hover:scale-110 active:scale-95"
                title="Next photo"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </>
          )}

          {/* Window of 7 reel positions centered on filmstripIndex */}
          {[-3, -2, -1, 0, 1, 2, 3].map((offset) => {
            const itemIndex = filmstripIndex + offset;
            const photoIndex = ((itemIndex % photos.length) + photos.length) % photos.length;
            const p = photos[photoIndex];
            if (!p) return null;

            const isCenter = offset === 0;
            const scaleVal = isCenter
              ? 1.42
              : Math.abs(offset) === 1
                ? 0.72
                : Math.abs(offset) === 2
                  ? 0.52
                  : 0.38;

            return (
              <div
                key={itemIndex}
                onClick={() => {
                  if (!isCenter) {
                    setFilmstripIndex(itemIndex);
                  }
                }}
                style={{
                  transform: `translate3d(${offset * 70}%, 0, 0) scale(${scaleVal})`,
                  opacity: isCenter ? 1 : Math.abs(offset) === 1 ? 0.55 : Math.abs(offset) === 2 ? 0.22 : 0,
                  zIndex: isCenter ? 32 : 10 - Math.abs(offset),
                  filter: isCenter ? 'brightness(105%) contrast(102%)' : 'brightness(60%)',
                  transition: reduceVisualEffects
                    ? 'none'
                    : 'transform 850ms cubic-bezier(0.25, 1, 0.5, 1), opacity 850ms cubic-bezier(0.25, 1, 0.5, 1)',
                  willChange: reduceVisualEffects ? 'auto' : 'transform, opacity',
                }}
                className={`absolute w-[50%] max-w-[480px] aspect-[16/10] rounded-xl overflow-hidden cursor-pointer shadow-2xl ${
                  isCenter
                    ? 'ring-2 ring-blue-500/90 shadow-[0_25px_60px_rgba(0,0,0,0.95)]'
                    : 'border border-white/10 hover:opacity-75'
                }`}
                title={isCenter ? p.caption : 'Click to center this photo'}
              >
                <img
                  src={getPhotoDisplayUrl(p, 800)}
                  alt={p.caption || 'Film frame'}
                  referrerPolicy="no-referrer"
                  decoding="async"
                  className="w-full h-full object-cover select-none pointer-events-none"
                  style={{
                    objectPosition: photoFocals[p.id] || getCachedPhotoFocal(p.id) || undefined,
                  }}
                  loading="lazy"
                  onLoad={(e) => handleImageLoad(p.id, e.currentTarget)}
                  onError={() => handleFilmstripError(p.id)}
                />

                {isCenter && (showCaptions || (showDateTaken && Boolean(p.date))) && (
                  <div className="absolute bottom-0 inset-x-0 p-3 bg-gradient-to-t from-black/95 via-black/60 to-transparent text-center">
                    {showCaptions && (
                      <div className="text-xs sm:text-sm font-bold text-white truncate drop-shadow-md">
                        {p.caption || 'Captured Moment'}
                      </div>
                    )}
                    {showDateTaken && p.date && (
                      <div className="text-[11px] text-white/80 font-normal drop-shadow flex items-center justify-center gap-1 mt-0.5">
                        <Calendar className="w-3 h-3 text-white/60" />
                        <span>{formatPhotoDate(p.date)}</span>
                      </div>
                    )}
                    {showCaptions && p.author && !/^(19|20)\d{2}$/.test(p.author.trim()) && (
                      <div className="text-[10px] text-gray-300 font-sans truncate drop-shadow mt-0.5">
                        {p.author}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Ambient Top Caption Pill with Integrated Navigation Controls */}
      {showCaptions ? (
        <div className="relative z-40 p-3 flex items-center justify-between text-white drop-shadow-md pointer-events-none pr-24">
          <div className="flex items-center gap-1.5 bg-black/60 backdrop-blur-md px-2.5 py-1 rounded-full border border-white/15 text-xs shadow-lg pointer-events-auto">
            {photos.length > 1 && (
              <button
                type="button"
                data-no-drag="true"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  if (style === 'filmstrip') handleFilmstripPrev();
                  else if (style === 'mosaic') handleMosaicPrev();
                  else handleKenBurnsPrev();
                }}
                className="p-0.5 -ml-1 rounded-full hover:bg-white/20 text-gray-300 hover:text-white transition-all cursor-pointer"
                title="Previous photo (Go back)"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            )}
            <ImageIcon className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            <span className="font-medium truncate max-w-[140px]">
              {currentPhoto.caption || sourceLabel}
            </span>
            <span className="text-[10px] text-gray-400 font-mono">
              ({activeDisplayIndex + 1}/{photos.length})
            </span>
            {showDateTaken && currentPhoto.date && (
              <span className="inline-flex items-center text-[11px] text-gray-300 font-normal pl-0.5">
                <span className="text-gray-500 font-bold mr-1">·</span>
                <span>{formatPhotoDate(currentPhoto.date)}</span>
              </span>
            )}
            {isThisWidgetSyncing && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-blue-500/20 text-blue-300 text-[9px] font-medium border border-blue-400/30">
                <Loader2 className="w-2.5 h-2.5 animate-spin text-blue-400" />
                <span>Syncing</span>
              </span>
            )}
            {isPlexSource && !hasLocalPlexAuth && (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[9px] font-semibold border border-amber-500/40"
                title="Plex credentials needed on this screen to stream or sync library."
              >
                <Tv className="w-2.5 h-2.5 text-amber-400" />
                <span>Pairing Needed</span>
              </span>
            )}
            {photos.length > 1 && (
              <button
                type="button"
                data-no-drag="true"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  if (style === 'filmstrip') handleFilmstripNext();
                  else if (style === 'mosaic') handleMosaicNext();
                  else handleKenBurnsNext();
                }}
                className="p-0.5 -mr-1 rounded-full hover:bg-white/20 text-gray-300 hover:text-white transition-all cursor-pointer"
                title="Next photo"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      ) : showDateTaken && currentPhoto.date ? (
        <div className="absolute bottom-3 right-3 z-30 pointer-events-none select-none">
          <div className="inline-flex items-center gap-1.5 bg-black/60 backdrop-blur-md px-2.5 py-1 rounded-full border border-white/10 text-xs text-white/90 shadow-lg font-sans">
            <Calendar className="w-3 h-3 text-white/60 shrink-0" />
            <span className="font-medium tracking-wide">{formatPhotoDate(currentPhoto.date)}</span>
          </div>
        </div>
      ) : null}

      {/* Non-intrusive Background Photo Indexing Pill */}
      {isThisWidgetSyncing && (
        <div className="absolute bottom-3 left-3 z-20 flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/75 backdrop-blur-md border border-blue-500/40 text-xs text-blue-200 shadow-xl pointer-events-none">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400 shrink-0" />
          <span className="font-medium text-white truncate max-w-[240px]">
            {activeSyncMessage}
          </span>
        </div>
      )}

      {/* Subtle Bottom Photo Attribution (for Ken Burns and Mosaic) */}
      {showCaptions && style !== 'filmstrip' && currentPhoto.author && !/^(19|20)\d{2}$/.test(currentPhoto.author.trim()) && (
        <div className="relative z-10 p-3 flex items-end justify-end text-white pointer-events-none drop-shadow-lg">
          <div className="text-[11px] text-gray-400 text-right bg-black/40 backdrop-blur-sm px-2.5 py-1 rounded-full border border-white/10">
            Photo: <span className="text-gray-200 font-medium">{currentPhoto.author}</span>
          </div>
        </div>
      )}
    </div>
  );
};

export const PhotoFrameWidget = React.memo(PhotoFrameWidgetInner);
