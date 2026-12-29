import React, { useState, useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  X,
  Lock,
  Shield,
  FolderSync,
  Cloud,
  LogIn,
  LogOut,
  RefreshCw,
  Repeat,
  Compass,
  AlertTriangle,
  Trash2,
  Download,
  Upload,
  ChevronUp,
  ChevronDown,
  Edit2,
  Plus,
  Moon,
  Sun,
  Eye,
  EyeOff,
  SunDim,
  Home,
  Grid,
  ImageIcon,
  FolderOpen,
  Sliders,
  Settings,
  MousePointer,
  KeyRound,
  Mail,
  ArrowLeft,
  ArrowLeftRight,
  Calendar,
  Check,
  RotateCw,
  Sparkles,
  Loader2,
  Clock,
  CalendarDays,
  HelpCircle,
  Users,
  Server,
  Gauge,
  ExternalLink,
  Monitor,
} from 'lucide-react';
import type { CanvasScheduleRule } from '../../types/dashboard';
import {
  resetDisplayRoomPreferences,
  resolveDisplayVisibleTabs,
  useDisplayRoomPreferences,
  writeDisplayRoomPreferences,
} from '../../utils/displayRoomFilter';
import {
  MAX_CANVAS_SCHEDULES,
  clearCanvasScheduleSnooze,
  createCanvasScheduleRuleId,
  normalizeCanvasSchedules,
} from '../../utils/canvasSchedule';
import { useUpdateChecker } from '../../services/updateChecker';
import { db } from '../../services/db';
import { createBackdropDismissHandlers } from '../../utils/modalBackdropGuard';
import {
  IDLE_SCREENSAVER_POLAROID_PRESETS,
  IDLE_SCREENSAVER_ROTATION_OPTIONS,
  IDLE_SCREENSAVER_TIMEOUT_OPTIONS,
  normalizeIdleScreensaverMode,
  normalizeIdleScreensaverPhotoOrder,
  normalizeIdleScreensaverPhotoStyle,
  normalizeIdleScreensaverPolaroidCount,
  normalizeIdleScreensaverPolaroidSizeMode,
  normalizeIdleScreensaverRotationSec,
  normalizeIdleScreensaverTimeoutMin,
  pickDefaultScreensaverCanvasTabId,
} from '../../utils/idleScreensaver';
import { normalizeExternalBrowserLinksPolicy } from '../../utils/externalLinksPolicy';
import {
  cancelPendingCloudPush,
  flushPendingCloudPush,
  useDashboardStore,
} from '../../store/dashboardStore';
import { photoSyncService } from '../../services/photoSyncService';
import {
  type PhotoAutoSyncInterval,
  formatCooldownRemaining,
  formatRelativeSyncTime,
  getManualRescanCooldownRemainingMs,
  isTargetRescannable,
} from '../../utils/photoSyncPolicy';
import {
  openLocalFileBinding,
  reconnectStoredFile,
  disconnectLocalFile,
  downloadBackupFile,
  parseAndValidateBackup,
  restoreBackupToDatabase,
  useFileSync,
} from '../../services/fileSync';
import {
  getCurrentUser,
  onAuthStateChange,
  sendMagicLink,
  verifyOtpCode,
  signOutSupabase,
  pushToCloud,
  pullFromCloud,
} from '../../services/supabase';
import { APP_VERSION } from '../../data/version';
import { HouseholdProfileManager } from '../common/HouseholdProfileManager';
import { ProfileAvatar } from '../common/ProfileAvatar';
import { useProfileStore } from '../../stores/useProfileStore';
import { HouseholdProfilesModal } from './HouseholdProfilesModal';
import { CANVAS_ICONS } from '../../data/canvasIcons';
import { CANVAS_THEMES } from '../../data/canvasThemes';
import { MAX_CANVASES } from '../../types/dashboard';
import {
  CURATED_WALLPAPER_PRESETS,
  processUploadedWallpaper,
} from '../../utils/imageUpload';
import type { CanvasBackgroundTheme } from '../../types/dashboard';
import { CreateCanvasModal } from '../dock/CreateCanvasModal';
import { SupportPanel } from './SupportPanel';
import {
  isSensitiveSettingsActionPinRequired,
  resolveStoredPinLength,
  sanitizePinDigits,
  validatePinSetup,
  type PinLength,
} from '../../utils/pinValidation';
import { safeCssBackgroundUrl } from '../../utils/urlSecurity';
import { getTurnstileSiteKey } from '../../utils/turnstile';
import { TurnstileWidget } from '../common/TurnstileWidget';

const ChangelogModal = React.lazy(() =>
  import('../changelog/ChangelogModal').then((m) => ({ default: m.ChangelogModal }))
);
const ShareBoardModal = React.lazy(() =>
  import('./ShareBoardModal').then((m) => ({ default: m.ShareBoardModal }))
);
const PhotoSourcesModal = React.lazy(() =>
  import('../photos/PhotoSourcesModal').then((m) => ({ default: m.PhotoSourcesModal }))
);

import type { User } from '@supabase/supabase-js';

export type SettingsTabId = 'boards' | 'display' | 'photos' | 'sync' | 'system';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: SettingsTabId;
  onOpenQuickStart?: () => void;
  onPreviewScreensaver?: () => void;
  isPinVerifiedForSession?: boolean;
  onMarkPinVerifiedForSession?: () => void;
  onAuthorizePinAction?: (
    onAuthorized: () => void,
    challengePrompt?: { title?: string; subtitle?: string }
  ) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'boards',
  onOpenQuickStart,
  onPreviewScreensaver,
  isPinVerifiedForSession = false,
  onMarkPinVerifiedForSession,
  onAuthorizePinAction,
}) => {
  const {
    settings,
    photoSyncState,
    photoSyncMeta,
    tabs,
    widgets,
    notes,
    setDockPosition,
    setDockHidden,
    setSnapToGrid,
    setCarouselEnabled,
    setCarouselDuration,
    applyCommonPhotosToAllWidgets,
    updateSettings,
    setPinLock,
    saveLocalBackupImmediate,
    addTab,
    updateTab,
    setHomeTab,
    deleteTab,
    reorderTabs,
  } = useDashboardStore(
    useShallow((state) => ({
      settings: state.settings,
      photoSyncState: state.photoSyncState,
      photoSyncMeta: state.photoSyncMeta,
      tabs: state.tabs,
      widgets: state.widgets,
      notes: state.notes,
      setDockPosition: state.setDockPosition,
      setDockHidden: state.setDockHidden,
      setSnapToGrid: state.setSnapToGrid,
      setCarouselEnabled: state.setCarouselEnabled,
      setCarouselDuration: state.setCarouselDuration,
      applyCommonPhotosToAllWidgets: state.applyCommonPhotosToAllWidgets,
      updateSettings: state.updateSettings,
      setPinLock: state.setPinLock,
      saveLocalBackupImmediate: state.saveLocalBackupImmediate,
      addTab: state.addTab,
      updateTab: state.updateTab,
      setHomeTab: state.setHomeTab,
      deleteTab: state.deleteTab,
      reorderTabs: state.reorderTabs,
    }))
  );

  const [activeTab, setActiveTab] = useState<SettingsTabId>(initialTab);
  const fileSync = useFileSync();
  const roomPrefs = useDisplayRoomPreferences();
  const householdEnabledTabs = tabs.filter(
    (t) => !t.deleted_at && (t.id === 'tab-overview' ? Boolean(t.enabled) : t.enabled !== false)
  );
  const roomVisibleTabs = resolveDisplayVisibleTabs(tabs, roomPrefs);
  const roomHiddenSet = new Set(roomPrefs.hiddenTabIds);
  const canvasSchedules = normalizeCanvasSchedules(settings.canvasSchedules);

  const screensaverTimeoutMin = normalizeIdleScreensaverTimeoutMin(settings.idleScreensaverTimeoutMin);
  const screensaverMode = normalizeIdleScreensaverMode(settings.idleScreensaverMode);
  const screensaverPhotoStyle = normalizeIdleScreensaverPhotoStyle(settings.idleScreensaverPhotoStyle);
  const screensaverPolaroidCount = normalizeIdleScreensaverPolaroidCount(
    settings.idleScreensaverPolaroidCount
  );
  const screensaverPolaroidSizeMode = normalizeIdleScreensaverPolaroidSizeMode(
    settings.idleScreensaverPolaroidSizeMode
  );
  const screensaverRotationSec = normalizeIdleScreensaverRotationSec(
    settings.idleScreensaverRotationIntervalSec
  );
  const screensaverPhotoOrder = normalizeIdleScreensaverPhotoOrder(
    settings.idleScreensaverPhotoOrder
  );
  const screensaverShowDateTaken =
    settings.idleScreensaverShowDateTaken ?? Boolean(settings.commonPhotoShowDateTaken);
  const screensaverNonDeletedTabs = tabs
    .filter((t) => !t.deleted_at)
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const screensaverTabExists = Boolean(
    settings.idleScreensaverTabId &&
      screensaverNonDeletedTabs.some((t) => t.id === settings.idleScreensaverTabId)
  );
  const screensaverSelectedTabId = screensaverTabExists
    ? settings.idleScreensaverTabId || null
    : null;
  const photoCanvasTabIds = new Set(
    widgets.filter((w) => !w.deleted_at && w.type === 'photo_frame').map((w) => w.tabId)
  );

  const [pinLengthChoice, setPinLengthChoice] = useState<PinLength>(() =>
    resolveStoredPinLength(settings)
  );
  const [pinInput, setPinInput] = useState('');
  const [pinConfirmInput, setPinConfirmInput] = useState('');
  const [isChangingPin, setIsChangingPin] = useState(false);
  const pinConfirmRef = useRef<HTMLInputElement>(null);
  const [pinSuccess, setPinSuccess] = useState(false);
  const [pinDisabledMessage, setPinDisabledMessage] = useState('');
  const [resetPinOnRestore, setResetPinOnRestore] = useState(true);
  const [isChangelogOpen, setIsChangelogOpen] = useState(false);
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [isCommonPhotoModalOpen, setIsCommonPhotoModalOpen] = useState(false);
  const [isProfilesModalOpen, setIsProfilesModalOpen] = useState(false);
  const householdProfiles = useProfileStore((s) => s.profiles);
  const { isUpdateAvailable, latestVersion, isChecking, lastChecked, checkForUpdates, applyUpdate } = useUpdateChecker();
  const [checkFeedback, setCheckFeedback] = useState<string>('');

  // Supabase cloud state
  const [user, setUser] = useState<User | null>(null);
  const [emailInput, setEmailInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [authStep, setAuthStep] = useState<'email' | 'otp'>('email');
  const [isSendingCode, setIsSendingCode] = useState(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [authMessage, setAuthMessage] = useState('');
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaResetKey, setCaptchaResetKey] = useState(0);
  const turnstileEnabled = Boolean(getTurnstileSiteKey());
  const [syncLoading, setSyncLoading] = useState(false);
  const [isSignOutConfirmOpen, setIsSignOutConfirmOpen] = useState(false);
  const [isConfirmingReset, setIsConfirmingReset] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [backupStatus, setBackupStatus] = useState<string>('');
  const [photoSyncNowTick, setPhotoSyncNowTick] = useState<number>(() => Date.now());
  const [photoRescanNotice, setPhotoRescanNotice] = useState<string>('');
  const restoreFileRef = useRef<HTMLInputElement>(null);
  const wallpaperUploadRef = useRef<HTMLInputElement>(null);
  const [isUploadingWallpaper, setIsUploadingWallpaper] = useState(false);
  const [wallpaperUploadError, setWallpaperUploadError] = useState('');
  const hasActiveParentPin = Boolean(settings.pinLockEnabled && settings.pinHash);

  useEffect(() => {
    if (!isOpen || activeTab !== 'photos') return;
    setPhotoSyncNowTick(Date.now());
    void photoSyncService.init();
    const timer = setInterval(() => setPhotoSyncNowTick(Date.now()), 15000);
    return () => clearInterval(timer);
  }, [isOpen, activeTab]);

  const [isCreateCanvasOpen, setIsCreateCanvasOpen] = useState(false);
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [editTabName, setEditTabName] = useState('');
  const [editTabIcon, setEditTabIcon] = useState('Pin');
  const [editTabTheme, setEditTabTheme] = useState<CanvasBackgroundTheme>('midnight_dots');
  const [editTabWallpaperUrl, setEditTabWallpaperUrl] = useState('');
  const [editTabDimLevel, setEditTabDimLevel] = useState<number>(45);
  const [editTabHideNotes, setEditTabHideNotes] = useState<boolean>(false);

  const handleMoveTab = async (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= tabs.length) return;
    const newTabs = [...tabs];
    const [moved] = newTabs.splice(index, 1);
    newTabs.splice(targetIndex, 0, moved);
    await reorderTabs(newTabs.map((t) => t.id));
  };

  const handleEditWallpaperUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setWallpaperUploadError('');
    setIsUploadingWallpaper(true);
    try {
      const dataUrl = await processUploadedWallpaper(file);
      setEditTabWallpaperUrl(dataUrl);
      setEditTabTheme('custom');
    } catch (err) {
      console.error('Failed to process wallpaper:', err);
      setWallpaperUploadError(
        err instanceof Error ? err.message : 'Could not process the selected image file.'
      );
    } finally {
      setIsUploadingWallpaper(false);
      e.target.value = '';
    }
  };

  useEffect(() => {
    if (isOpen) {
      getCurrentUser().then(setUser);
    }
    const unsubscribe = onAuthStateChange((currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        setAuthMessage('');
      }
    });
    return () => unsubscribe();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isProfilesModalOpen) {
          setIsProfilesModalOpen(false);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isProfilesModalOpen, onClose]);

  if (!isOpen) return null;

  const pinValidation = validatePinSetup(pinInput, pinConfirmInput, pinLengthChoice);

  /**
   * Requires current Parent PIN verification before executing security-sensitive actions
   * when Settings itself was opened without a PIN (e.g., `settingsPinOptOut: true`).
   */
  const runWithParentPinGuard = (
    action: () => void | Promise<void>,
    challengePrompt: { title: string; subtitle: string }
  ) => {
    if (!isSensitiveSettingsActionPinRequired(settings, isPinVerifiedForSession)) {
      void action();
      return;
    }
    if (!onAuthorizePinAction) return;
    onAuthorizePinAction(() => {
      onMarkPinVerifiedForSession?.();
      void action();
    }, challengePrompt);
  };

  const handleFactoryReset = () => {
    runWithParentPinGuard(
      async () => {
        setIsResetting(true);
        try {
          await db.delete();
          if ('caches' in window) {
            const cacheKeys = await caches.keys();
            await Promise.all(cacheKeys.map((k) => caches.delete(k)));
          }
          localStorage.clear();
          sessionStorage.clear();
          window.location.href = window.location.origin + window.location.pathname;
        } catch (err) {
          console.error('Factory reset error:', err);
          window.location.reload();
        }
      },
      {
        title: 'Parent PIN Required',
        subtitle: 'Enter current parent PIN to factory reset this display',
      }
    );
  };

  const handleExportBackup = () => {
    // If PIN protection is not active, guarantee no lingering hash or locks in export
    const hasActivePin = Boolean(settings.pinLockEnabled && settings.pinHash);
    const sanitizedSettings = {
      ...settings,
      pinLockEnabled: hasActivePin,
      pinHash: hasActivePin ? settings.pinHash : null,
      pinLength: hasActivePin ? resolveStoredPinLength(settings) : undefined,
      lockCanvasEditing: hasActivePin ? settings.lockCanvasEditing : false,
      lockFullscreenKiosk: hasActivePin ? settings.lockFullscreenKiosk : false,
      lockSettingsAccess: hasActivePin ? settings.lockSettingsAccess : true,
      settingsPinOptOut: hasActivePin ? Boolean(settings.settingsPinOptOut) : false,
    };
    downloadBackupFile(sanitizedSettings, tabs, widgets, notes);
    setBackupStatus('Backup file downloaded.');
    setTimeout(() => setBackupStatus(''), 3000);
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const executeRestore = async () => {
      setBackupStatus('Validating backup...');
      const validation = await parseAndValidateBackup(file);
      if (!validation.success || !validation.data) {
        setBackupStatus(validation.error || 'Invalid backup file.');
        return;
      }
      const res = await restoreBackupToDatabase(validation.data, { clearPinLock: resetPinOnRestore });
      if (res.success) {
        setBackupStatus('Restored! Reloading...');
        setTimeout(() => window.location.reload(), 1000);
      } else {
        setBackupStatus(res.error || 'Failed to restore.');
      }
    };
    if (resetPinOnRestore) {
      runWithParentPinGuard(executeRestore, {
        title: 'Parent PIN Required',
        subtitle: 'Enter current parent PIN to restore backup with PIN reset enabled',
      });
      return;
    }
    await executeRestore();
  };

  const handleSavePin = () => {
    if (!pinValidation.canSubmit) return;
    const nextPin = pinInput;
    runWithParentPinGuard(
      async () => {
        await setPinLock(nextPin);
        setIsChangingPin(false);
        setPinSuccess(true);
        setPinDisabledMessage('');
        setTimeout(() => setPinSuccess(false), 2000);
        setPinInput('');
        setPinConfirmInput('');
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen().catch(() => {});
        }
      },
      {
        title: 'Verify Current Parent PIN',
        subtitle: 'Enter your current parent PIN before changing it',
      }
    );
  };

  const handleDisablePin = () => {
    runWithParentPinGuard(
      async () => {
        await setPinLock(null);
        setIsChangingPin(false);
        setPinInput('');
        setPinConfirmInput('');
        setPinDisabledMessage('Parent PIN and all kiosk restrictions disabled.');
        setTimeout(() => setPinDisabledMessage(''), 3500);
      },
      {
        title: 'Parent PIN Required',
        subtitle: 'Enter current parent PIN to disable kiosk restrictions',
      }
    );
  };

  const handleBindLocalFile = async () => {
    if (fileSync.status === 'needs_permission') {
      const res = await reconnectStoredFile();
      if (res.success) {
        await saveLocalBackupImmediate();
      }
    } else {
      const res = await openLocalFileBinding();
      if (res.success) {
        await saveLocalBackupImmediate();
      }
    }
  };

  const handleSendMagicLink = async () => {
    if (!emailInput.trim()) return;
    if (turnstileEnabled && !captchaToken) {
      setAuthMessage('Please complete the verification check first.');
      return;
    }
    setIsSendingCode(true);
    setAuthMessage('Sending login code and link...');
    const res = await sendMagicLink(emailInput.trim(), captchaToken || undefined);
    setIsSendingCode(false);
    if (turnstileEnabled) {
      setCaptchaToken(null);
      setCaptchaResetKey((k) => k + 1);
    }
    if (res.success) {
      setAuthStep('otp');
      setOtpInput('');
      setAuthMessage('Login code sent! Enter the verification code (6 to 8 digits) from your email below, or click the email link.');
    } else {
      setAuthMessage(res.error || 'Failed to send login code');
    }
  };

  const handleVerifyOtp = async () => {
    const cleanToken = otpInput.replace(/\D/g, '').trim();
    if (!cleanToken || cleanToken.length < 6 || cleanToken.length > 10) {
      setAuthMessage('Please enter the complete verification code from your email (6 to 8 digits).');
      return;
    }
    setIsVerifyingOtp(true);
    setAuthMessage('Verifying code...');
    const res = await verifyOtpCode(emailInput.trim(), cleanToken);
    setIsVerifyingOtp(false);
    if (res.success) {
      const u = await getCurrentUser();
      const pullRes = await pullFromCloud({ force: true });
      if (pullRes.success && pullRes.hasChanges) {
        await useDashboardStore.getState().initStore();
      }
      setUser(u);
      setAuthStep('email');
      setOtpInput('');
      setAuthMessage('Successfully signed in! Your dashboard is now connected to Cloud Sync.');
    } else {
      setAuthMessage(res.error || 'Invalid or expired code. Please check your email or request a new code.');
    }
  };

  const handleSignOutKeepLocal = () => {
    runWithParentPinGuard(
      async () => {
        await flushPendingCloudPush();
        await signOutSupabase();
        setUser(null);
        setAuthStep('email');
        setOtpInput('');
        setAuthMessage('Disconnected from Cloud Sync. Your board is running locally.');
        setIsSignOutConfirmOpen(false);
      },
      {
        title: 'Parent PIN Required',
        subtitle: 'Enter current parent PIN to sign out of Cloud Sync',
      }
    );
  };

  const handleSignOutAndWipe = () => {
    runWithParentPinGuard(
      async () => {
        setIsResetting(true);
        try {
          await flushPendingCloudPush();
          await signOutSupabase();
          await db.delete();
          if ('caches' in window) {
            const cacheKeys = await caches.keys();
            await Promise.all(cacheKeys.map((k) => caches.delete(k)));
          }
          localStorage.clear();
          sessionStorage.clear();
          window.location.href = window.location.origin + window.location.pathname;
        } catch (err) {
          console.error('Sign out & wipe error:', err);
          window.location.reload();
        }
      },
      {
        title: 'Parent PIN Required',
        subtitle: 'Enter current parent PIN to sign out and wipe this display',
      }
    );
  };

  const handleSyncCloud = async () => {
    setSyncLoading(true);
    await flushPendingCloudPush();
    const pullRes = await pullFromCloud({ force: true });
    if (!pullRes.success && pullRes.error && !pullRes.error.includes('No cloud backup')) {
      setSyncLoading(false);
      setAuthMessage(pullRes.error);
      return;
    }
    await useDashboardStore.getState().initStore();
    const st = useDashboardStore.getState();
    const pushRes = await pushToCloud(st.settings, st.tabs, st.widgets, st.notes);
    await pullFromCloud({ force: true }).catch(() => {});
    await useDashboardStore.getState().initStore();
    setSyncLoading(false);
    if (pushRes.success) {
      setAuthMessage('Synced! Latest changes and deletions are up to date across devices.');
    } else {
      setAuthMessage(pushRes.error || 'Cloud sync failed');
    }
  };

  const handlePushCloud = async () => {
    setSyncLoading(true);
    cancelPendingCloudPush();
    const res = await pushToCloud(settings, tabs, widgets, notes, { force: true });
    if (res.success) {
      const pullAfter = await pullFromCloud({ force: true }).catch(() => null);
      if (pullAfter?.success && pullAfter.hasChanges) {
        await useDashboardStore.getState().initStore();
      }
      setSyncLoading(false);
      setAuthMessage('Dashboard successfully backed up to the cloud!');
    } else {
      setSyncLoading(false);
      setAuthMessage(res.error || 'Cloud sync failed');
    }
  };

  const handlePullCloud = async () => {
    setSyncLoading(true);
    cancelPendingCloudPush();
    const res = await pullFromCloud({ force: true, overwriteLocal: true });
    setSyncLoading(false);
    if (res.success) {
      setAuthMessage('Dashboard successfully restored from the cloud!');
      window.location.reload();
    } else {
      setAuthMessage(res.error || 'Cloud pull failed');
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
        {...createBackdropDismissHandlers(onClose)}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-2xl rounded-2xl bg-gray-900 border border-gray-800 shadow-2xl flex flex-col max-h-[90vh] overflow-hidden cursor-default"
        >
          {/* Pinned Header with Title, Clickable Version Badge, and Close Button */}
          <div className="flex items-center justify-between border-b border-gray-800 p-5 bg-gray-950/80 shrink-0">
            <div className="flex items-center gap-3">
              <img src="/logo.png" alt="Ambiently Logo" width={32} height={32} loading="lazy" className="w-8 h-8 rounded-lg shadow-sm" />
              <div>
                <h2 className="text-base font-bold text-white leading-tight">
                  Ambiently Command Center
                </h2>
                <div className="flex items-center gap-2 mt-0.5">
                  <p className="text-[11px] text-gray-400">dashboard.trinhism.com</p>
                  <button
                    onClick={() => setIsChangelogOpen(true)}
                    className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 hover:bg-cyan-500/20 hover:border-cyan-400 transition-all cursor-pointer flex items-center gap-1"
                    title="View release notes & changelog"
                  >
                    <span>v{APP_VERSION}</span>
                  </button>
                  {onOpenQuickStart && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenQuickStart();
                      }}
                      className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/20 hover:border-emerald-400 transition-all cursor-pointer flex items-center gap-1"
                      title="Open Quick Start & How-To walkthrough"
                    >
                      <HelpCircle className="w-3 h-3" />
                      <span>Quick Start & How-To</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsProfilesModalOpen(true)}
                    className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-800/80 text-slate-200 border border-white/10 hover:bg-slate-700/80 hover:border-slate-500/50 transition-all cursor-pointer flex items-center gap-1"
                    title="Open Household Profile & Avatar Studio"
                  >
                    <Users className="w-3 h-3 text-emerald-300/90" />
                    <span>Profiles & Avatars</span>
                  </button>
                  {isUpdateAvailable && (
                    <button
                      onClick={applyUpdate}
                      className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-400/50 hover:bg-cyan-500/30 flex items-center gap-1 transition-all cursor-pointer animate-pulse"
                      title="New version available! Click to refresh and apply update"
                    >
                      <Sparkles className="w-3 h-3 text-cyan-300" />
                      <span>Update v{latestVersion} Ready • Refresh</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition-all cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Navigation Tabs Header - All 5 tabs visible at a glance on mobile & desktop */}
          <div className="grid grid-cols-5 sm:flex sm:items-center sm:justify-between gap-1 px-2 sm:px-3 pt-2 pb-1.5 sm:pb-0 border-b border-gray-800 bg-gray-950/60 shrink-0">
            {[
              { id: 'boards' as const, label: 'Canvases', shortLabel: 'Canvases', icon: <Grid className="w-4 h-4 sm:w-3.5 sm:h-3.5" />, badge: tabs.length },
              { id: 'display' as const, label: 'Display & Kiosk', shortLabel: 'Display', icon: <Sliders className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> },
              { id: 'photos' as const, label: 'Shared Photos', shortLabel: 'Photos', icon: <ImageIcon className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> },
              { id: 'sync' as const, label: 'Backup & System', shortLabel: 'System', icon: <FolderSync className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> },
              { id: 'system' as const, label: 'Household', shortLabel: 'Household', icon: <Shield className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative sm:flex-1 flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 px-1 sm:px-2 py-2 text-[10px] sm:text-xs font-semibold rounded-xl sm:rounded-b-none sm:rounded-t-xl transition-all sm:border-b-2 cursor-pointer whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'bg-blue-600/20 sm:bg-gray-900/90 text-blue-400 border border-blue-500/40 sm:border-0 sm:border-b-2 sm:border-blue-500 shadow-sm'
                    : 'border border-transparent sm:border-0 sm:border-b-2 text-gray-400 hover:text-gray-200 hover:bg-gray-900/40'
                }`}
              >
                <div className="relative flex items-center justify-center">
                  {tab.icon}
                  {tab.badge !== undefined && (
                    <span className="sm:hidden -top-1.5 -right-3 absolute text-[9px] px-1 rounded-full bg-blue-500/30 text-blue-200 border border-blue-400/30 font-mono leading-tight">
                      {tab.badge}
                    </span>
                  )}
                </div>
                <span className="sm:hidden tracking-tight">{tab.shortLabel}</span>
                <span className="hidden sm:inline">{tab.label}</span>
                {tab.badge !== undefined && (
                  <span className="hidden sm:inline text-[10px] px-1.5 py-0.2 rounded-full bg-gray-800 text-gray-300 font-mono">
                    {tab.badge}
                  </span>
                )}
              </button>
            ))}
          </div>

          <div className="p-6 overflow-y-auto space-y-6 flex-1">
            {/* TAB 1: Canvases & Boards Manager */}
            {activeTab === 'boards' && (
            <>
            <div className="p-4 rounded-xl bg-gray-800/40 border border-gray-800">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <span className="text-sm font-semibold text-white block">
                    Canvases & Boards
                  </span>
                  <span className="text-[11px] text-gray-400">
                    Reorder, rename, background pictures & dim levels, or hide sticky notes per board.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCreateCanvasOpen(true)}
                  disabled={tabs.length >= MAX_CANVASES}
                  title={
                    tabs.length >= MAX_CANVASES
                      ? `Maximum of ${MAX_CANVASES} canvases reached`
                      : 'Create New Canvas'
                  }
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition-all ${
                    tabs.length >= MAX_CANVASES
                      ? 'bg-gray-800 text-gray-500 border border-gray-700 opacity-50 cursor-not-allowed'
                      : 'bg-emerald-600/30 hover:bg-emerald-600/50 text-emerald-300 border border-emerald-500/40 cursor-pointer'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{tabs.length >= MAX_CANVASES ? `Limit Reached (${MAX_CANVASES})` : 'New Canvas'}</span>
                </button>
              </div>

              <div className="space-y-2">
                {tabs.map((tab, idx) => {
                  const isEditingThis = editingTabId === tab.id;
                  const isFirst = idx === 0;
                  const isLast = idx === tabs.length - 1;
                  const hasExplicitHome = tabs.some((t) => t.isHome);
                  const isHome = tab.isHome || (!hasExplicitHome && idx === 0);

                  const matchedIconItem = CANVAS_ICONS.find((i) => i.id === tab.icon) || CANVAS_ICONS[0];
                  const IconComp = matchedIconItem.icon;
                  const matchedTheme =
                    CANVAS_THEMES.find((t) => t.id === (tab.backgroundTheme || 'midnight_dots')) ||
                    CANVAS_THEMES[0];

                  return (
                    <div
                      key={tab.id}
                      className="p-2.5 rounded-lg bg-gray-900/80 border border-gray-800/90 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                          <div className="p-2 rounded-lg bg-black/50 border border-white/10 text-emerald-400">
                            <IconComp className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-bold text-white block">
                                {tab.name}
                              </span>
                              {isHome && (
                                <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold tracking-wider uppercase bg-purple-500/20 text-purple-300 border border-purple-500/40 flex items-center gap-1 shadow-sm">
                                  <Home className="w-2.5 h-2.5" />
                                  Home Board
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] text-gray-400 flex items-center gap-1.5">
                              <span>{matchedTheme.label}</span>
                              {tab.backgroundTheme === 'custom' && (
                                <span className="text-emerald-400">
                                  ({tab.backgroundDimLevel ?? 45}% dim)
                                </span>
                              )}
                              {tab.hideNotes && (
                                <span className="text-amber-400 font-semibold">
                                  • Notes Hidden
                                </span>
                              )}
                            </span>
                          </div>
                        </div>

                        {/* Reorder, Home Canvas, Show/Hide Notes, Edit & Action Controls */}
                        <div className="flex items-center gap-1">
                          {/* Quick Toggle Show/Hide Sticky Notes on this Canvas */}
                          <button
                            type="button"
                            onClick={() => updateTab(tab.id, { hideNotes: !tab.hideNotes })}
                            title={
                              tab.hideNotes
                                ? 'Sticky notes are hidden on this canvas (click to show)'
                                : 'Sticky notes are visible on this canvas (click to hide)'
                            }
                            className={`p-1 rounded-md transition-colors cursor-pointer ${
                              tab.hideNotes
                                ? 'text-amber-400 bg-amber-500/15 hover:bg-amber-500/25'
                                : 'text-gray-400 hover:text-white hover:bg-gray-800'
                            }`}
                          >
                            {tab.hideNotes ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>

                          {/* Set as Home Canvas */}
                          <button
                            type="button"
                            onClick={() => setHomeTab(tab.id)}
                            title={isHome ? 'Default Home Board (Active)' : 'Set as Default Home Board'}
                            className={`p-1 rounded-md transition-colors cursor-pointer ${
                              isHome
                                ? 'text-purple-300 bg-purple-500/25 border border-purple-500/40 shadow-sm'
                                : 'text-gray-400 hover:text-purple-300 hover:bg-purple-500/15'
                            }`}
                          >
                            <Home className="w-3.5 h-3.5" />
                          </button>

                          {/* Move Up */}
                          <button
                            type="button"
                            disabled={isFirst}
                            onClick={() => handleMoveTab(idx, 'up')}
                            title="Move tab up/earlier in order"
                            className="p-1 rounded-md text-gray-400 hover:text-white hover:bg-gray-800 disabled:opacity-25 disabled:cursor-not-allowed transition-colors"
                          >
                            <ChevronUp className="w-4 h-4" />
                          </button>

                          {/* Move Down */}
                          <button
                            type="button"
                            disabled={isLast}
                            onClick={() => handleMoveTab(idx, 'down')}
                            title="Move tab down/later in order"
                            className="p-1 rounded-md text-gray-400 hover:text-white hover:bg-gray-800 disabled:opacity-25 disabled:cursor-not-allowed transition-colors"
                          >
                            <ChevronDown className="w-4 h-4" />
                          </button>

                          {/* Edit / Rename / Theme */}
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditingThis) {
                                setEditingTabId(null);
                              } else {
                                setEditingTabId(tab.id);
                                setEditTabName(tab.name);
                                setEditTabIcon(tab.icon || 'Pin');
                                setEditTabTheme(tab.backgroundTheme || 'midnight_dots');
                                setEditTabWallpaperUrl(tab.customWallpaperUrl || '');
                                setEditTabDimLevel(tab.backgroundDimLevel ?? 45);
                                setEditTabHideNotes(Boolean(tab.hideNotes));
                              }
                            }}
                            title="Edit name, icon, background picture, and dim level"
                            className="p-1 rounded-md text-gray-400 hover:text-blue-300 hover:bg-blue-500/20 transition-colors cursor-pointer"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>

                          {/* Delete Tab */}
                          {tabs.length > 1 && (
                            <button
                              type="button"
                              onClick={() => deleteTab(tab.id)}
                              title="Delete this canvas"
                              className="p-1 rounded-md text-gray-400 hover:text-red-400 hover:bg-red-500/20 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Inline Canvas Editor */}
                      {isEditingThis && (
                        <div className="pt-2 border-t border-gray-800/80 space-y-2.5">
                          <input
                            type="text"
                            value={editTabName}
                            onChange={(e) => setEditTabName(e.target.value)}
                            placeholder="Canvas Name"
                            className="w-full rounded-lg bg-gray-950 border border-gray-800 p-2 text-xs text-white focus:outline-none focus:border-blue-500"
                          />

                          {/* Icon Picker */}
                          <div className="grid grid-cols-8 gap-1.5 p-1.5 bg-gray-950 rounded-lg border border-gray-800 max-h-32 overflow-y-auto">
                            {CANVAS_ICONS.map((item) => {
                              const IComp = item.icon;
                              const isCur = editTabIcon === item.id;
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  onClick={() => setEditTabIcon(item.id)}
                                  className={`p-1.5 rounded flex items-center justify-center transition-all cursor-pointer ${
                                    isCur
                                      ? 'bg-emerald-600 text-white'
                                      : 'text-gray-400 hover:text-white hover:bg-gray-800'
                                  }`}
                                  title={item.label}
                                >
                                  <IComp className="w-3.5 h-3.5" />
                                </button>
                              );
                            })}
                          </div>

                          {/* Background Theme Picker */}
                          <div>
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block mb-1">
                              Canvas Background Theme:
                            </span>
                            <div className="grid grid-cols-3 gap-1.5">
                              {CANVAS_THEMES.map((theme) => {
                                const isCurTheme = editTabTheme === theme.id;
                                return (
                                  <button
                                    key={theme.id}
                                    type="button"
                                    onClick={() => setEditTabTheme(theme.id)}
                                    className={`flex items-center gap-1.5 p-1.5 rounded-lg border text-left transition-all cursor-pointer ${
                                      isCurTheme
                                        ? 'bg-emerald-600/20 border-emerald-500 text-emerald-200'
                                        : 'bg-gray-950 border-gray-800 text-gray-400 hover:text-white'
                                    }`}
                                  >
                                    <span className={`w-4 h-4 rounded shrink-0 ${theme.previewClass}`} />
                                    <span className="text-[10px] font-semibold truncate">{theme.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {editTabTheme === 'custom' && (
                            <div className="space-y-2.5 p-2.5 rounded-lg bg-gray-950 border border-gray-800">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                                  Upload Picture (Up to 4K UHD) or Paste URL
                                </span>
                                <input
                                  ref={wallpaperUploadRef}
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif,.heic,.heif,image/*"
                                  onChange={handleEditWallpaperUpload}
                                  className="hidden"
                                />
                                <button
                                  type="button"
                                  onClick={() => wallpaperUploadRef.current?.click()}
                                  disabled={isUploadingWallpaper}
                                  className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-[10px] font-bold transition-colors cursor-pointer"
                                >
                                  <Upload className="w-3 h-3" />
                                  <span>{isUploadingWallpaper ? 'Processing...' : 'Upload Picture'}</span>
                                </button>
                              </div>
                              {wallpaperUploadError && (
                                <p className="text-[11px] text-rose-400 leading-snug">{wallpaperUploadError}</p>
                              )}

                              {/* 4K Curated Photo Presets */}
                              <div className="grid grid-cols-4 gap-1.5">
                                {CURATED_WALLPAPER_PRESETS.map((preset) => (
                                  <button
                                    key={preset.id}
                                    type="button"
                                    onClick={() => setEditTabWallpaperUrl(preset.url)}
                                    title={preset.label}
                                    className={`relative h-10 rounded-md overflow-hidden border transition-all cursor-pointer ${
                                      editTabWallpaperUrl === preset.url
                                        ? 'border-emerald-400 ring-1 ring-emerald-400'
                                        : 'border-gray-800 opacity-75 hover:opacity-100'
                                    }`}
                                  >
                                    <img
                                      src={preset.thumbUrl}
                                      alt={preset.label}
                                      className="w-full h-full object-cover"
                                    />
                                  </button>
                                ))}
                              </div>

                              <input
                                type="text"
                                value={
                                  editTabWallpaperUrl.startsWith('data:')
                                    ? 'Uploaded Local Picture (4K Ready)'
                                    : editTabWallpaperUrl
                                }
                                onChange={(e) => setEditTabWallpaperUrl(e.target.value)}
                                placeholder="Custom Wallpaper Image URL (https://...)"
                                className="w-full rounded-lg bg-gray-900 border border-gray-800 p-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                              />

                              {/* Background Dim Level Slider */}
                              <div>
                                <div className="flex items-center justify-between text-[11px] text-gray-300 mb-1">
                                  <span className="flex items-center gap-1 font-semibold">
                                    <SunDim className="w-3.5 h-3.5 text-amber-400" />
                                    Background Dim Level
                                  </span>
                                  <span className="font-mono font-bold text-emerald-400">
                                    {editTabDimLevel}%
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={0}
                                  max={90}
                                  step={5}
                                  value={editTabDimLevel}
                                  onChange={(e) => setEditTabDimLevel(Number(e.target.value))}
                                  className="w-full accent-emerald-500 cursor-pointer"
                                />
                                <div className="flex justify-between text-[9px] text-gray-500 mt-0.5">
                                  <span>0% (Bright)</span>
                                  <span>45% (Balanced)</span>
                                  <span>90% (Dark)</span>
                                </div>
                              </div>

                              {(() => {
                                const safeWallpaperCss = safeCssBackgroundUrl(editTabWallpaperUrl);
                                if (!safeWallpaperCss) return null;
                                return (
                                  <div
                                    className="relative h-16 rounded-lg overflow-hidden border border-gray-800 flex items-center justify-center"
                                    style={{
                                      backgroundImage: `linear-gradient(rgba(9, 13, 22, ${
                                        editTabDimLevel / 100
                                      }), rgba(9, 13, 22, ${Math.min(
                                        0.95,
                                        editTabDimLevel / 100 + 0.1
                                      )})), ${safeWallpaperCss}`,
                                      backgroundSize: 'cover',
                                      backgroundPosition: 'center',
                                    }}
                                  >
                                    <span className="px-2 py-0.5 rounded bg-gray-900/75 text-[10px] font-semibold text-white">
                                      Preview ({editTabDimLevel}% Dim)
                                    </span>
                                  </div>
                                );
                              })()}
                            </div>
                          )}

                          {/* Show / Hide Sticky Notes Toggle */}
                          <div className="flex items-center justify-between pt-1">
                            <span className="text-xs text-gray-300">
                              Hide Sticky Notes on this Canvas:
                            </span>
                            <button
                              type="button"
                              onClick={() => setEditTabHideNotes(!editTabHideNotes)}
                              className={`w-10 h-5 flex items-center rounded-full p-0.5 transition-colors cursor-pointer ${
                                editTabHideNotes ? 'bg-amber-500' : 'bg-gray-700'
                              }`}
                            >
                              <div
                                className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
                                  editTabHideNotes ? 'translate-x-5' : 'translate-x-0'
                                }`}
                              />
                            </button>
                          </div>

                          {/* Default Home Board Toggle */}
                          <div className="flex items-center justify-between pt-1">
                            <div className="flex items-center gap-1.5">
                              <Home className="w-3.5 h-3.5 text-purple-400" />
                              <span className="text-xs text-gray-300">
                                Default Home Board:
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setHomeTab(tab.id)}
                              className={`w-10 h-5 flex items-center rounded-full p-0.5 transition-colors cursor-pointer ${
                                isHome ? 'bg-purple-600' : 'bg-gray-700 hover:bg-gray-600'
                              }`}
                            >
                              <div
                                className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
                                  isHome ? 'translate-x-5' : 'translate-x-0'
                                }`}
                              />
                            </button>
                          </div>

                          <div className="flex justify-end gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() => setEditingTabId(null)}
                              className="px-2.5 py-1 rounded text-[11px] text-gray-400 hover:text-white cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                if (editTabName.trim()) {
                                  await updateTab(tab.id, {
                                    name: editTabName.trim(),
                                    icon: editTabIcon,
                                    backgroundTheme: editTabTheme,
                                    customWallpaperUrl:
                                      editTabTheme === 'custom' ? editTabWallpaperUrl.trim() : undefined,
                                    backgroundDimLevel: editTabDimLevel,
                                    hideNotes: editTabHideNotes,
                                  });
                                }
                                setEditingTabId(null);
                              }}
                              className="px-3 py-1 rounded bg-blue-600 hover:bg-blue-500 text-[11px] font-bold text-white shadow cursor-pointer"
                            >
                              Save Changes
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Per-Display / Per-Room Filtering (Device-Local Only) */}
            <div className="p-4 rounded-xl bg-gray-800/40 border border-gray-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Monitor className="w-4 h-4 text-cyan-400 shrink-0" />
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-white">
                        This Display / Room View
                      </span>
                      <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-cyan-500/15 text-cyan-300 border border-cyan-500/35">
                        This Screen Only
                      </span>
                    </div>
                    <span className="text-[11px] text-gray-400">
                      Customize which canvases appear on this wall display while sharing one household account.
                    </span>
                  </div>
                </div>
                {(roomPrefs.roomName ||
                  roomPrefs.localHomeTabId ||
                  roomPrefs.hiddenTabIds.length > 0) && (
                  <button
                    type="button"
                    onClick={() => resetDisplayRoomPreferences()}
                    className="px-2.5 py-1 rounded-lg bg-gray-900 hover:bg-gray-800 border border-gray-700 text-[11px] font-semibold text-gray-300 cursor-pointer shrink-0"
                  >
                    Reset Screen
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[10px] font-semibold text-gray-400 uppercase tracking-wider mb-1">
                    Room / Display Label
                  </label>
                  <input
                    type="text"
                    value={roomPrefs.roomName}
                    onChange={(e) => writeDisplayRoomPreferences({ roomName: e.target.value })}
                    placeholder="e.g. Kitchen Display, Hallway"
                    className="w-full rounded-xl bg-gray-950 border border-gray-800 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-gray-400 uppercase tracking-wider mb-1">
                    Home Canvas on This Screen
                  </label>
                  <select
                    value={roomPrefs.localHomeTabId || ''}
                    onChange={(e) => {
                      const nextId = e.target.value || null;
                      const nextHidden = nextId
                        ? roomPrefs.hiddenTabIds.filter((id) => id !== nextId)
                        : roomPrefs.hiddenTabIds;
                      writeDisplayRoomPreferences({
                        localHomeTabId: nextId,
                        hiddenTabIds: nextHidden,
                      });
                    }}
                    className="w-full rounded-xl bg-gray-950 border border-gray-800 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                  >
                    <option value="">Use Household Default</option>
                    {householdEnabledTabs.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider">
                    Visible Canvases on This Display ({roomVisibleTabs.length}/{householdEnabledTabs.length})
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {householdEnabledTabs.map((t) => {
                    const isHidden = roomHiddenSet.has(t.id);
                    const isLastVisible = !isHidden && roomVisibleTabs.length <= 1;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        disabled={isLastVisible}
                        onClick={() => {
                          if (isHidden) {
                            writeDisplayRoomPreferences({
                              hiddenTabIds: roomPrefs.hiddenTabIds.filter((id) => id !== t.id),
                            });
                          } else if (!isLastVisible) {
                            writeDisplayRoomPreferences({
                              hiddenTabIds: [...roomPrefs.hiddenTabIds, t.id],
                              ...(roomPrefs.localHomeTabId === t.id ? { localHomeTabId: null } : {}),
                            });
                          }
                        }}
                        title={
                          isLastVisible
                            ? 'At least one canvas must stay visible on each display'
                            : isHidden
                              ? 'Click to show on this display'
                              : 'Click to hide on this display'
                        }
                        className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                          isHidden
                            ? 'bg-gray-900/70 border-gray-800 text-gray-500 line-through'
                            : 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200 hover:bg-cyan-500/25'
                        }`}
                      >
                        {isHidden ? (
                          <EyeOff className="w-3 h-3 text-gray-500" />
                        ) : (
                          <Eye className="w-3 h-3 text-cyan-400" />
                        )}
                        <span>{t.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            </>
            )}

            {/* TAB 2: Display & Kiosk Settings */}
            {activeTab === 'display' && (
              <>
            {/* Automated Tab Carousel Section */}
            <div className="p-4 rounded-xl bg-gray-800/40 border border-gray-800">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Repeat className="w-4 h-4 text-emerald-400" />
                  <div>
                    <span className="text-sm font-semibold text-white block">
                      Auto-Rotate Tabs (Carousel)
                    </span>
                    <span className="text-[11px] text-gray-400">
                      Automatically cycles tabs for an ambient smart-display
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => setCarouselEnabled(!settings.carouselEnabled)}
                  className={`w-12 h-6 flex items-center rounded-full p-1 transition-colors duration-200 ease-in-out cursor-pointer ${
                    settings.carouselEnabled ? 'bg-emerald-600' : 'bg-gray-700'
                  }`}
                >
                  <div
                    className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ease-in-out ${
                      settings.carouselEnabled ? 'translate-x-6' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {settings.carouselEnabled && (
                <div className="pt-2 border-t border-gray-800/60 flex items-center justify-between">
                  <span className="text-xs text-gray-300">Rotation Interval:</span>
                  <div className="flex gap-1.5">
                    {[15, 30, 45, 60, 120].map((sec) => (
                      <button
                        key={sec}
                        onClick={() => setCarouselDuration(sec)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-mono transition-all ${
                          settings.defaultRotateDurationSec === sec
                            ? 'bg-emerald-600/30 border border-emerald-500 text-emerald-300 font-bold'
                            : 'bg-gray-800/80 text-gray-400 hover:text-white border border-transparent'
                        }`}
                      >
                        {sec >= 60 ? `${sec / 60}m` : `${sec}s`}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Time-of-Day Canvas Scheduling */}
            <div className="p-4 rounded-xl bg-gray-800/40 border border-gray-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-sky-400 shrink-0" />
                  <div>
                    <span className="text-sm font-semibold text-white block">
                      Time-of-Day Canvas Schedule
                    </span>
                    <span className="text-[11px] text-gray-400">
                      Automatically switch to designated canvases during morning, dinner, or evening windows.
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    clearCanvasScheduleSnooze();
                    updateSettings({ canvasScheduleEnabled: !settings.canvasScheduleEnabled });
                  }}
                  className={`w-12 h-6 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                    settings.canvasScheduleEnabled ? 'bg-sky-600' : 'bg-gray-700'
                  }`}
                >
                  <div
                    className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
                      settings.canvasScheduleEnabled ? 'translate-x-6' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {settings.canvasScheduleEnabled && (
                <div className="space-y-3 pt-2.5 border-t border-gray-800/60">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={roomPrefs.followCanvasSchedule}
                        onChange={(e) =>
                          writeDisplayRoomPreferences({ followCanvasSchedule: e.target.checked })
                        }
                        className="accent-sky-500 cursor-pointer"
                      />
                      <span>Follow schedule on this display</span>
                    </label>

                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-gray-400">Tap Override Snooze:</span>
                      <select
                        value={settings.canvasScheduleSnoozeMin ?? 15}
                        onChange={(e) =>
                          updateSettings({
                            canvasScheduleSnoozeMin: Number(e.target.value) as
                              | 0
                              | 5
                              | 15
                              | 30
                              | 60,
                          })
                        }
                        className="rounded-lg bg-gray-900 border border-gray-700 px-2 py-1 text-xs text-white"
                      >
                        <option value={5}>5 min</option>
                        <option value={15}>15 min</option>
                        <option value={30}>30 min</option>
                        <option value={60}>1 hour</option>
                        <option value={0}>Until window ends</option>
                      </select>
                    </div>
                  </div>

                  {canvasSchedules.length > 0 && (
                    <div className="space-y-2">
                      {canvasSchedules.map((rule, idx) => {
                        const updateRule = (patch: Partial<CanvasScheduleRule>) => {
                          clearCanvasScheduleSnooze();
                          const next = canvasSchedules.map((r, rIdx) =>
                            rIdx === idx ? { ...r, ...patch } : r
                          );
                          updateSettings({ canvasSchedules: next });
                        };
                        const activeDays = new Set(
                          Array.isArray(rule.daysOfWeek) && rule.daysOfWeek.length > 0
                            ? rule.daysOfWeek
                            : [0, 1, 2, 3, 4, 5, 6]
                        );
                        return (
                          <div
                            key={rule.id}
                            className="p-2.5 rounded-xl bg-gray-950/75 border border-gray-800 space-y-2"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="checkbox"
                                checked={rule.enabled}
                                onChange={(e) => updateRule({ enabled: e.target.checked })}
                                className="accent-sky-500 cursor-pointer"
                              />
                              <select
                                value={rule.tabId}
                                onChange={(e) => updateRule({ tabId: e.target.value })}
                                className="flex-1 min-w-[140px] rounded-lg bg-gray-900 border border-gray-800 px-2 py-1 text-xs text-white"
                              >
                                {screensaverNonDeletedTabs.map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.name}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="time"
                                value={rule.startTime}
                                onChange={(e) => updateRule({ startTime: e.target.value })}
                                className="rounded-lg bg-gray-900 border border-gray-800 px-2 py-1 text-xs text-white"
                              />
                              <span className="text-[11px] text-gray-500">to</span>
                              <input
                                type="time"
                                value={rule.endTime}
                                onChange={(e) => updateRule({ endTime: e.target.value })}
                                className="rounded-lg bg-gray-900 border border-gray-800 px-2 py-1 text-xs text-white"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  clearCanvasScheduleSnooze();
                                  updateSettings({
                                    canvasSchedules: canvasSchedules.filter((_, i) => i !== idx),
                                  });
                                }}
                                className="p-1 text-gray-400 hover:text-rose-400 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1">
                                {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((dayChar, dayIdx) => {
                                  const checked = activeDays.has(dayIdx);
                                  return (
                                    <button
                                      key={`${rule.id}-d-${dayIdx}`}
                                      type="button"
                                      onClick={() => {
                                        const nextDays = new Set(activeDays);
                                        if (checked && nextDays.size > 1) {
                                          nextDays.delete(dayIdx);
                                        } else {
                                          nextDays.add(dayIdx);
                                        }
                                        updateRule({
                                          daysOfWeek:
                                            nextDays.size === 7
                                              ? undefined
                                              : [...nextDays].sort((a, b) => a - b),
                                        });
                                      }}
                                      className={`w-6 h-6 rounded-md text-[10px] font-bold cursor-pointer ${
                                        checked
                                          ? 'bg-sky-500/25 border border-sky-500/50 text-sky-200'
                                          : 'bg-gray-900 border border-gray-800 text-gray-500'
                                      }`}
                                    >
                                      {dayChar}
                                    </button>
                                  );
                                })}
                              </div>
                              <div className="flex items-center gap-1 text-[10px]">
                                <button
                                  type="button"
                                  onClick={() => updateRule({ daysOfWeek: undefined })}
                                  className="px-2 py-0.5 rounded bg-gray-900 hover:bg-gray-800 text-gray-300 border border-gray-800 cursor-pointer"
                                >
                                  Every Day
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateRule({ daysOfWeek: [1, 2, 3, 4, 5] })}
                                  className="px-2 py-0.5 rounded bg-gray-900 hover:bg-gray-800 text-gray-300 border border-gray-800 cursor-pointer"
                                >
                                  Weekdays
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateRule({ daysOfWeek: [0, 6] })}
                                  className="px-2 py-0.5 rounded bg-gray-900 hover:bg-gray-800 text-gray-300 border border-gray-800 cursor-pointer"
                                >
                                  Weekends
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={
                      canvasSchedules.length >= MAX_CANVAS_SCHEDULES ||
                      screensaverNonDeletedTabs.length === 0
                    }
                    onClick={() => {
                      const defaultTab =
                        screensaverNonDeletedTabs[0]?.id || tabs[0]?.id || 'tab-corkboard';
                      const next: CanvasScheduleRule[] = [
                        ...canvasSchedules,
                        {
                          id: createCanvasScheduleRuleId(),
                          tabId: defaultTab,
                          startTime: '06:30',
                          endTime: '09:00',
                          enabled: true,
                        },
                      ];
                      clearCanvasScheduleSnooze();
                      updateSettings({ canvasSchedules: next });
                    }}
                    className="px-3 py-1.5 rounded-xl bg-sky-600/25 hover:bg-sky-600/40 border border-sky-500/40 text-sky-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>
                      Add Schedule Window ({canvasSchedules.length}/{MAX_CANVAS_SCHEDULES})
                    </span>
                  </button>
                </div>
              )}
            </div>

            {/* Night Mode & Kiosk Display (Simplified) */}
            <div className="p-4 rounded-xl bg-gray-800/40 border border-gray-800 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Moon className="w-4 h-4 text-indigo-400" />
                  <div>
                    <span className="text-sm font-semibold text-white block">
                      Night Mode & Kiosk Display
                    </span>
                    <span className="text-[11px] text-gray-400">
                      Scheduled overnight sleep, screen wake lock & cursor auto-hide
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => updateSettings({ nightModeEnabled: !settings.nightModeEnabled })}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer shrink-0 ${
                    settings.nightModeEnabled
                      ? 'bg-indigo-600/30 border-indigo-500 text-indigo-300'
                      : 'bg-gray-900 border-gray-700 text-gray-400 hover:text-white'
                  }`}
                >
                  {settings.nightModeEnabled ? 'Night Mode Active' : 'Test Night Mode'}
                </button>
              </div>

              {/* Night Mode Style + Optional Dim Slider */}
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-gray-800/60">
                <button
                  type="button"
                  onClick={() => updateSettings({ nightModeStyle: 'oled_clock' })}
                  className={`py-2 px-3 rounded-xl border text-xs font-medium transition-all cursor-pointer ${
                    settings.nightModeStyle === 'oled_clock'
                      ? 'bg-indigo-600/20 border-indigo-500 text-indigo-300'
                      : 'bg-gray-900 border-gray-800 text-gray-400 hover:text-white'
                  }`}
                >
                  OLED Pixel-Shift Clock
                </button>
                <button
                  type="button"
                  onClick={() => updateSettings({ nightModeStyle: 'dim' })}
                  className={`py-2 px-3 rounded-xl border text-xs font-medium transition-all cursor-pointer ${
                    settings.nightModeStyle === 'dim'
                      ? 'bg-indigo-600/20 border-indigo-500 text-indigo-300'
                      : 'bg-gray-900 border-gray-800 text-gray-400 hover:text-white'
                  }`}
                >
                  Dim Screen Overlay
                </button>
              </div>

              {settings.nightModeStyle === 'dim' && (
                <div className="flex items-center gap-3 px-1">
                  <span className="text-xs text-gray-400 shrink-0">Darkness:</span>
                  <input
                    type="range"
                    min="0.4"
                    max="0.95"
                    step="0.05"
                    value={settings.nightDimOpacity ?? 0.85}
                    onChange={(e) => updateSettings({ nightDimOpacity: parseFloat(e.target.value) })}
                    className="flex-1 accent-indigo-500 cursor-pointer"
                  />
                  <span className="font-mono text-xs text-indigo-300 w-10 text-right">
                    {Math.round((settings.nightDimOpacity ?? 0.85) * 100)}%
                  </span>
                </div>
              )}

              {/* Automatic Night Schedule (Single Compact Row) */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-gray-800/60">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => updateSettings({ nightScheduleEnabled: settings.nightScheduleEnabled === false })}
                    className={`w-10 h-5 flex items-center rounded-full p-0.5 transition-colors cursor-pointer shrink-0 ${
                      settings.nightScheduleEnabled !== false ? 'bg-emerald-600' : 'bg-gray-700'
                    }`}
                  >
                    <div
                      className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
                        settings.nightScheduleEnabled !== false ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                  <span className="text-xs font-medium text-gray-300">Auto Night Schedule</span>
                </div>

                {settings.nightScheduleEnabled !== false && (
                  <div className="flex items-center gap-1.5 text-xs">
                    <input
                      type="time"
                      value={settings.nightModeStart || '22:00'}
                      onChange={(e) => updateSettings({ nightModeStart: e.target.value })}
                      className="rounded-lg bg-gray-900 border border-gray-800 px-2 py-1 text-xs text-white"
                    />
                    <span className="text-gray-500">to</span>
                    <input
                      type="time"
                      value={settings.nightModeEnd || '07:00'}
                      onChange={(e) => updateSettings({ nightModeEnd: e.target.value })}
                      className="rounded-lg bg-gray-900 border border-gray-800 px-2 py-1 text-xs text-white"
                    />
                  </div>
                )}
              </div>

              {/* Screen Wake Lock + Auto-Hide Cursor (2 Side-by-Side Toggles) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2.5 border-t border-gray-800/60">
                <div className="flex items-center justify-between p-2.5 rounded-lg bg-gray-900/60 border border-gray-800">
                  <div className="flex items-center gap-2 pr-2">
                    <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="text-xs text-gray-300">Keep Screen Awake 24/7</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateSettings({ wakeLockEnabled: !settings.wakeLockEnabled })}
                    className={`w-10 h-5 flex items-center rounded-full p-0.5 transition-colors cursor-pointer shrink-0 ${
                      settings.wakeLockEnabled ? 'bg-emerald-600' : 'bg-gray-700'
                    }`}
                  >
                    <div
                      className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
                        settings.wakeLockEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between p-2.5 rounded-lg bg-gray-900/60 border border-gray-800">
                  <div className="flex items-center gap-2 pr-2">
                    <MousePointer className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span className="text-xs text-gray-300">Auto-Hide Idle Cursor</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateSettings({ autoHideCursor: settings.autoHideCursor === false })}
                    className={`w-10 h-5 flex items-center rounded-full p-0.5 transition-colors cursor-pointer shrink-0 ${
                      settings.autoHideCursor !== false ? 'bg-emerald-600' : 'bg-gray-700'
                    }`}
                  >
                    <div
                      className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
                        settings.autoHideCursor !== false ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* Low-Power Kiosk GPU Mode: Reduce Backdrop Blur & Effects */}
              <div className="flex items-center justify-between p-2.5 rounded-lg bg-gray-900/60 border border-gray-800 mt-2.5">
                <div className="flex items-start gap-2 pr-3">
                  <Gauge className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="text-xs font-medium text-gray-200 block">Reduce Blur &amp; GPU Effects</span>
                    <span className="text-[11px] text-gray-400">
                      Disables frosted-glass backdrop blurs across tiles and toolbars for cooler, smoother 60fps performance on Raspberry Pi and 4K wall displays.
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => updateSettings({ reduceVisualEffects: !settings.reduceVisualEffects })}
                  className={`w-10 h-5 flex items-center rounded-full p-0.5 transition-colors cursor-pointer shrink-0 ${
                    settings.reduceVisualEffects ? 'bg-emerald-600' : 'bg-gray-700'
                  }`}
                >
                  <div
                    className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
                      settings.reduceVisualEffects ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Clock format and first day of the week, used by every clock, calendar and planner tile */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-gray-400 block mb-2 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-blue-400" />
                  Clock Format
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {([
                    ['auto', 'Auto'],
                    ['12h', '12-hour'],
                    ['24h', '24-hour'],
                  ] as const).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => updateSettings({ timeFormat: value })}
                      className={`py-2 px-2 rounded-xl border text-xs font-medium transition-all cursor-pointer ${
                        (settings.timeFormat || 'auto') === value
                          ? 'bg-blue-600/20 border-blue-500 text-blue-300'
                          : 'border-gray-800 text-gray-400 hover:bg-gray-800'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-gray-500 mt-1.5">Auto follows this device's language settings.</p>
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-gray-400 block mb-2 flex items-center gap-1.5">
                  <CalendarDays className="w-3.5 h-3.5 text-blue-400" />
                  Week Starts On
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {([
                    ['sunday', 'Sunday'],
                    ['monday', 'Monday'],
                  ] as const).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => updateSettings({ weekStartsOn: value })}
                      className={`py-2 px-2 rounded-xl border text-xs font-medium transition-all cursor-pointer ${
                        (settings.weekStartsOn || 'sunday') === value
                          ? 'bg-blue-600/20 border-blue-500 text-blue-300'
                          : 'border-gray-800 text-gray-400 hover:bg-gray-800'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-gray-500 mt-1.5">Used by the calendar, meal plan and weekly chores.</p>
              </div>
            </div>

            {/* Dock Position */}
            <div>
              <label className="text-xs font-semibold uppercase tracking-wider text-gray-400 block mb-2 flex items-center gap-1.5">
                <Compass className="w-3.5 h-3.5 text-blue-400" />
                Navigation Dock Position
              </label>
              <div className="grid grid-cols-4 gap-2">
                {(['left', 'top', 'right', 'bottom'] as const).map((pos) => (
                  <button
                    key={pos}
                    onClick={() => setDockPosition(pos)}
                    className={`py-2 px-3 rounded-xl border text-xs font-medium capitalize transition-all ${
                      settings.dockPosition === pos
                        ? 'bg-blue-600/20 border-blue-500 text-blue-300'
                        : 'border-gray-800 text-gray-400 hover:bg-gray-800'
                    }`}
                  >
                    {pos}
                  </button>
                ))}
              </div>
            </div>

            {/* Dock Visibility Toggle */}
            <div className="flex items-center justify-between p-3 rounded-xl bg-gray-800/40 border border-gray-800">
              <div className="space-y-0.5 max-w-[80%]">
                <div className="flex items-center gap-2">
                  {settings.isDockHidden ? (
                    <EyeOff className="w-4 h-4 text-amber-400" />
                  ) : (
                    <Eye className="w-4 h-4 text-gray-400" />
                  )}
                  <span className="text-sm font-medium text-gray-200">Hide Navigation Toolbar</span>
                </div>
                <p className="text-xs text-gray-400">
                  Hides the toolbar for full-screen immersion. Clicking off the peeked toolbar hides it again automatically unless pinned with the eye icon or shortcut <kbd className="px-1.5 py-0.5 rounded bg-gray-800 text-[11px] font-mono text-gray-300 border border-gray-700">\</kbd>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDockHidden(!settings.isDockHidden)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
                  settings.isDockHidden ? 'bg-amber-600' : 'bg-gray-700'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                    settings.isDockHidden ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Default Widget Style (Sticker / No Outline vs With Borders) */}
            <div className="p-3 rounded-xl bg-gray-800/40 border border-gray-800 space-y-2.5">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-fuchsia-400" />
                  <span className="text-sm font-medium text-gray-200">Default Widget Style</span>
                </div>
                <p className="text-xs text-gray-400">
                  Choose whether newly added widgets start frameless in Sticker / No Outline mode or inside a card with borders. Individual tiles can still be toggled anytime from their right-click or Layers menu.
                </p>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {([
                  ['auto', 'Auto', 'GIFs & Text frameless'],
                  ['sticker', 'Sticker / No Outline', 'Frameless on canvas'],
                  ['bordered', 'With Borders', 'Card frame & box'],
                ] as const).map(([value, label, hint]) => {
                  const current = settings.defaultWidgetStyle || 'auto';
                  const isSelected = current === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => updateSettings({ defaultWidgetStyle: value })}
                      className={`py-2 px-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-fuchsia-500/15 border-fuchsia-500/80 text-fuchsia-200 shadow-xs'
                          : 'bg-gray-900/60 border-gray-800 text-gray-400 hover:text-white hover:border-gray-700'
                      }`}
                    >
                      <div className="text-xs font-semibold leading-tight">{label}</div>
                      <div className="text-[10px] text-gray-500 mt-0.5 truncate">{hint}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Snap to Grid Setting */}
            <div className="flex items-center justify-between p-3 rounded-xl bg-gray-800/40 border border-gray-800">
              <div className="space-y-0.5 max-w-[80%]">
                <div className="flex items-center gap-2">
                  <Grid className="w-4 h-4 text-blue-400" />
                  <span className="text-sm font-medium text-gray-200">Snap to Grid</span>
                </div>
                <p className="text-xs text-gray-400">
                  Align tiles and sticky notes to a 24×16 grid while dragging or resizing, with real-time visual alignment guides.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSnapToGrid(!settings.snapToGrid)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
                  settings.snapToGrid ? 'bg-blue-600' : 'bg-gray-700'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                    settings.snapToGrid ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Swipe Between Canvases Setting */}
            <div className="flex items-center justify-between p-3 rounded-xl bg-gray-800/40 border border-gray-800">
              <div className="space-y-0.5 max-w-[80%]">
                <div className="flex items-center gap-2">
                  <ArrowLeftRight className="w-4 h-4 text-cyan-400" />
                  <span className="text-sm font-medium text-gray-200">Swipe Between Canvases</span>
                </div>
                <p className="text-xs text-gray-400">
                  Swipe horizontally on empty canvas space, on Mobile Companion, or with two fingers on a trackpad to loop between canvases.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  updateSettings({ canvasSwipeEnabled: !(settings.canvasSwipeEnabled !== false) })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
                  settings.canvasSwipeEnabled !== false ? 'bg-blue-600' : 'bg-gray-700'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                    settings.canvasSwipeEnabled !== false ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Confirm Before Deleting Widgets Setting */}
            <div className="flex items-center justify-between p-3 rounded-xl bg-gray-800/40 border border-gray-800">
              <div className="space-y-0.5 max-w-[80%]">
                <div className="flex items-center gap-2">
                  <Trash2 className="w-4 h-4 text-rose-400" />
                  <span className="text-sm font-medium text-gray-200">Confirm Before Deleting Widgets</span>
                </div>
                <p className="text-xs text-gray-400">
                  Ask for confirmation before removing a widget tile from a canvas so accidental taps don't erase configured tiles.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  updateSettings({ confirmWidgetDelete: !(settings.confirmWidgetDelete !== false) })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
                  settings.confirmWidgetDelete !== false ? 'bg-blue-600' : 'bg-gray-700'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                    settings.confirmWidgetDelete !== false ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Lock Canvas Layout Setting */}
            <div className="flex items-center justify-between p-3 rounded-xl bg-gray-800/40 border border-gray-800">
              <div className="space-y-0.5 max-w-[80%]">
                <div className="flex items-center gap-2">
                  <Lock className="w-4 h-4 text-amber-400" />
                  <span className="text-sm font-medium text-gray-200">Lock Canvas Layout</span>
                </div>
                <p className="text-xs text-gray-400">
                  Disable modifying canvases. Freezes tile positions, sizes, and layout. Disables moving, rotating, resizing, deleting, adding widgets/canvases, or auto-organizing.
                </p>
                {!hasActiveParentPin && (
                  <p className="text-[11px] text-amber-300/90 pt-0.5">
                    Requires a Parent PIN (4 or 6 digits) first.{' '}
                    <button
                      type="button"
                      onClick={() => setActiveTab('system')}
                      className="underline font-semibold hover:text-amber-200 cursor-pointer"
                    >
                      Set up Parent PIN
                    </button>
                  </p>
                )}
              </div>
              <button
                type="button"
                disabled={!hasActiveParentPin}
                aria-checked={Boolean(hasActiveParentPin && settings.lockCanvasEditing)}
                title={
                  hasActiveParentPin
                    ? 'Toggle canvas layout lock'
                    : 'Set up a Parent PIN under System & Security first'
                }
                onClick={() => {
                  if (!hasActiveParentPin) return;
                  const nextLock = !settings.lockCanvasEditing;
                  runWithParentPinGuard(
                    () => updateSettings({ lockCanvasEditing: nextLock }),
                    {
                      title: 'Parent PIN Required',
                      subtitle: 'Enter current parent PIN to change canvas layout lock',
                    }
                  );
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
                  !hasActiveParentPin
                    ? 'bg-gray-800 opacity-50 cursor-not-allowed'
                    : settings.lockCanvasEditing
                      ? 'bg-amber-600 cursor-pointer'
                      : 'bg-gray-700 cursor-pointer'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                    hasActiveParentPin && settings.lockCanvasEditing ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Idle Photo Screensaver Mode */}
            <div className="p-4 rounded-xl bg-gray-800/40 border border-gray-800 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 text-teal-400 shrink-0" />
                  <div>
                    <span className="text-sm font-semibold text-white block">
                      Idle Photo Screensaver
                    </span>
                    <span className="text-[11px] text-gray-400 block">
                      Shows a fullscreen slideshow or designated Photo Canvas after inactivity, yielding to Night Mode and alarms.
                    </span>
                  </div>
                </div>
                {screensaverTimeoutMin > 0 && onPreviewScreensaver && (
                  <button
                    type="button"
                    onClick={onPreviewScreensaver}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-teal-600/20 hover:bg-teal-600/35 border border-teal-500/40 text-xs font-semibold text-teal-200 transition-colors cursor-pointer shrink-0"
                    title="Preview configured screensaver now"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Preview</span>
                  </button>
                )}
              </div>

              <div>
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-gray-400 mb-2">
                  Inactivity Timeout
                </span>
                <div className="grid grid-cols-5 gap-1.5">
                  {IDLE_SCREENSAVER_TIMEOUT_OPTIONS.map((optMin) => {
                    const isSelected = screensaverTimeoutMin === optMin;
                    return (
                      <button
                        key={optMin}
                        type="button"
                        onClick={() => updateSettings({ idleScreensaverTimeoutMin: optMin })}
                        aria-pressed={isSelected}
                        className={`py-2 px-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-teal-600/30 border-teal-500 text-teal-200'
                            : 'bg-gray-900/70 border-gray-800 text-gray-400 hover:text-white hover:border-gray-700'
                        }`}
                      >
                        {optMin === 0 ? 'Off' : `${optMin}m`}
                      </button>
                    );
                  })}
                </div>
              </div>

              {screensaverTimeoutMin > 0 && (
                <div className="pt-2.5 border-t border-gray-800/80 space-y-3.5">
                  {/* Screensaver Source Mode */}
                  <div>
                    <span className="block text-[11px] font-semibold uppercase tracking-wider text-gray-400 mb-2">
                      Screensaver Source
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        {
                          id: 'photos' as const,
                          title: 'Photo Slideshow',
                          desc: 'Use Shared Photos with selectable display style',
                        },
                        {
                          id: 'canvas' as const,
                          title: 'Use a Canvas',
                          desc: 'Display a full-bleed configured board (dock hidden)',
                        },
                      ].map((opt) => {
                        const isSelected = screensaverMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => {
                              if (opt.id === 'canvas') {
                                updateSettings({
                                  idleScreensaverMode: 'canvas',
                                  ...(screensaverTabExists
                                    ? {}
                                    : {
                                        idleScreensaverTabId: pickDefaultScreensaverCanvasTabId(
                                          screensaverNonDeletedTabs,
                                          widgets
                                        ),
                                      }),
                                });
                              } else {
                                updateSettings({ idleScreensaverMode: 'photos' });
                              }
                            }}
                            className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-teal-600/20 border-teal-500 text-teal-100'
                                : 'bg-gray-950/70 border-gray-800 text-gray-300 hover:border-gray-700'
                            }`}
                          >
                            <div className="text-xs font-semibold">{opt.title}</div>
                            <div className="text-[10px] text-gray-400 mt-0.5">{opt.desc}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {screensaverMode === 'photos' ? (
                    <div className="space-y-3">
                      {/* Standalone Photo Presentation Mode */}
                      <div>
                        <span className="block text-[11px] font-semibold uppercase tracking-wider text-gray-400 mb-2">
                          Photo Layout Style
                        </span>
                        <div className="grid grid-cols-2 gap-2">
                          {[
                            { id: 'ken_burns' as const, label: 'Single Photo (Ken Burns Pan & Zoom)' },
                            { id: 'mosaic' as const, label: 'Mosaic Collage (4-Grid)' },
                            { id: 'polaroid' as const, label: 'Scattered Polaroids' },
                            { id: 'filmstrip' as const, label: 'Cinematic Filmstrip' },
                          ].map((styleOpt) => {
                            const isSelected = screensaverPhotoStyle === styleOpt.id;
                            return (
                              <button
                                key={styleOpt.id}
                                type="button"
                                aria-pressed={isSelected}
                                onClick={() =>
                                  updateSettings({ idleScreensaverPhotoStyle: styleOpt.id })
                                }
                                className={`p-2.5 rounded-xl border text-xs font-medium text-left transition-colors cursor-pointer ${
                                  isSelected
                                    ? 'bg-teal-600/25 border-teal-500 text-teal-200'
                                    : 'bg-gray-950/70 border-gray-800 text-gray-400 hover:text-white hover:border-gray-700'
                                }`}
                              >
                                {styleOpt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {screensaverPhotoStyle === 'mosaic' && (
                        <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-gray-950/70 border border-gray-800">
                          <div>
                            <span className="text-xs font-semibold text-gray-200 flex items-center gap-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-teal-400" />
                              <span>Ken Burns Pan & Zoom Effect</span>
                            </span>
                            <span className="text-[11px] text-gray-400 block">
                              Gentle pan & zoom focus motion on the active quadrant
                            </span>
                          </div>
                          <button
                            type="button"
                            aria-pressed={Boolean(settings.idleScreensaverMosaicKenBurns)}
                            onClick={() =>
                              updateSettings({
                                idleScreensaverMosaicKenBurns:
                                  !settings.idleScreensaverMosaicKenBurns,
                              })
                            }
                            className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out cursor-pointer ${
                              settings.idleScreensaverMosaicKenBurns ? 'bg-teal-600' : 'bg-gray-700'
                            }`}
                          >
                            <span
                              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                                settings.idleScreensaverMosaicKenBurns
                                  ? 'translate-x-5'
                                  : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                      )}

                      {screensaverPhotoStyle === 'polaroid' && (
                        <div className="p-3 rounded-xl bg-gray-950/70 border border-gray-800 space-y-3">
                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-xs font-semibold text-gray-300">
                                Polaroids Density ({screensaverPolaroidCount} Photos)
                              </span>
                              <span className="text-[10px] font-mono text-teal-400">
                                {screensaverPolaroidCount >= 30
                                  ? 'Fill Complete Screen'
                                  : `${screensaverPolaroidCount} Scattered`}
                              </span>
                            </div>
                            <div className="flex gap-1.5 mb-2">
                              {IDLE_SCREENSAVER_POLAROID_PRESETS.map((count) => {
                                const isSelected = screensaverPolaroidCount === count;
                                return (
                                  <button
                                    key={count}
                                    type="button"
                                    aria-pressed={isSelected}
                                    onClick={() =>
                                      updateSettings({ idleScreensaverPolaroidCount: count })
                                    }
                                    className={`flex-1 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                                      isSelected
                                        ? 'bg-teal-600 text-white'
                                        : 'bg-gray-900 border border-gray-800 text-gray-400 hover:text-white'
                                    }`}
                                  >
                                    {count}
                                  </button>
                                );
                              })}
                            </div>
                            <input
                              type="range"
                              min="4"
                              max="36"
                              step="2"
                              value={screensaverPolaroidCount}
                              onChange={(e) =>
                                updateSettings({
                                  idleScreensaverPolaroidCount: Number(e.target.value),
                                })
                              }
                              className="w-full accent-teal-500 cursor-pointer"
                            />
                          </div>

                          <div>
                            <span className="text-xs font-semibold text-gray-300 block mb-1.5">
                              Card Size Variation
                            </span>
                            <div className="grid grid-cols-2 gap-1.5">
                              {[
                                { id: 'mixed' as const, label: 'Random / Mixed Sizes' },
                                { id: 'uniform' as const, label: 'Uniform Medium' },
                                { id: 'small' as const, label: 'Compact Snapshots' },
                                { id: 'large' as const, label: 'Large Hero Prints' },
                              ].map((sz) => {
                                const isSelected = screensaverPolaroidSizeMode === sz.id;
                                return (
                                  <button
                                    key={sz.id}
                                    type="button"
                                    aria-pressed={isSelected}
                                    onClick={() =>
                                      updateSettings({ idleScreensaverPolaroidSizeMode: sz.id })
                                    }
                                    className={`p-2 rounded-lg border text-left text-[11px] font-medium transition-colors cursor-pointer ${
                                      isSelected
                                        ? 'bg-teal-600/25 border-teal-500 text-teal-200'
                                        : 'bg-gray-900 border-gray-800 text-gray-400 hover:text-white'
                                    }`}
                                  >
                                    {sz.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Rotation Speed & Order */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <span className="block text-[11px] font-semibold uppercase tracking-wider text-gray-400 mb-1.5">
                            Rotation Speed
                          </span>
                          <div className="flex gap-1">
                            {IDLE_SCREENSAVER_ROTATION_OPTIONS.map((sec) => {
                              const isSelected = screensaverRotationSec === sec;
                              return (
                                <button
                                  key={sec}
                                  type="button"
                                  aria-pressed={isSelected}
                                  onClick={() =>
                                    updateSettings({ idleScreensaverRotationIntervalSec: sec })
                                  }
                                  className={`flex-1 py-1.5 rounded-lg text-[11px] font-mono font-bold border transition-colors cursor-pointer ${
                                    isSelected
                                      ? 'bg-teal-600/30 border-teal-500 text-teal-200'
                                      : 'bg-gray-950/70 border-gray-800 text-gray-400 hover:text-white'
                                  }`}
                                >
                                  {sec >= 60 ? `${sec / 60}m` : `${sec}s`}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <span className="block text-[11px] font-semibold uppercase tracking-wider text-gray-400 mb-1.5">
                            Playback Order
                          </span>
                          <div className="grid grid-cols-2 gap-1.5">
                            {[
                              { id: 'random' as const, label: 'Shuffle' },
                              { id: 'sequential' as const, label: 'Sequential' },
                            ].map((ord) => {
                              const isSelected = screensaverPhotoOrder === ord.id;
                              return (
                                <button
                                  key={ord.id}
                                  type="button"
                                  aria-pressed={isSelected}
                                  onClick={() =>
                                    updateSettings({ idleScreensaverPhotoOrder: ord.id })
                                  }
                                  className={`py-1.5 px-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                                    isSelected
                                      ? 'bg-teal-600/30 border-teal-500 text-teal-200'
                                      : 'bg-gray-950/70 border-gray-800 text-gray-400 hover:text-white'
                                  }`}
                                >
                                  {ord.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      {/* Captions & Date Taken */}
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <span className="text-xs font-medium text-gray-200 block">
                            Album Name & Captions
                          </span>
                          <span className="text-[11px] text-gray-400 block">
                            Show photo captions, album title, and slide counter
                          </span>
                        </div>
                        <button
                          type="button"
                          aria-pressed={settings.idleScreensaverShowCaptions !== false}
                          onClick={() =>
                            updateSettings({
                              idleScreensaverShowCaptions:
                                settings.idleScreensaverShowCaptions === false,
                            })
                          }
                          className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out cursor-pointer ${
                            settings.idleScreensaverShowCaptions !== false
                              ? 'bg-teal-600'
                              : 'bg-gray-700'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                              settings.idleScreensaverShowCaptions !== false
                                ? 'translate-x-5'
                                : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <span className="text-xs font-medium text-gray-200 block">
                            Show Date Taken
                          </span>
                          <span className="text-[11px] text-gray-400 block">
                            Display capture date or year when available in EXIF metadata
                          </span>
                        </div>
                        <button
                          type="button"
                          aria-pressed={screensaverShowDateTaken}
                          onClick={() =>
                            updateSettings({
                              idleScreensaverShowDateTaken: !screensaverShowDateTaken,
                            })
                          }
                          className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out cursor-pointer ${
                            screensaverShowDateTaken ? 'bg-teal-600' : 'bg-gray-700'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                              screensaverShowDateTaken ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>

                      {/* Clock & Weather Pills */}
                      <div className="pt-2 border-t border-gray-800/80 space-y-2.5">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <span className="text-xs font-medium text-gray-200 block">
                              Floating Clock Pill
                            </span>
                            <span className="text-[11px] text-gray-400 block">
                              Subtle time & date overlay that shifts periodically to protect screens
                            </span>
                          </div>
                          <button
                            type="button"
                            aria-pressed={settings.idleScreensaverShowClock !== false}
                            onClick={() =>
                              updateSettings({
                                idleScreensaverShowClock:
                                  settings.idleScreensaverShowClock === false,
                              })
                            }
                            className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out cursor-pointer ${
                              settings.idleScreensaverShowClock !== false
                                ? 'bg-teal-600'
                                : 'bg-gray-700'
                            }`}
                          >
                            <span
                              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                                settings.idleScreensaverShowClock !== false
                                  ? 'translate-x-5'
                                  : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <span className="text-xs font-medium text-gray-200 block">
                              Local Weather Pill
                            </span>
                            <span className="text-[11px] text-gray-400 block">
                              Displays current conditions & active weather alerts from your Weather widget
                            </span>
                          </div>
                          <button
                            type="button"
                            aria-pressed={settings.idleScreensaverShowWeather !== false}
                            onClick={() =>
                              updateSettings({
                                idleScreensaverShowWeather:
                                  settings.idleScreensaverShowWeather === false,
                              })
                            }
                            className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out cursor-pointer ${
                              settings.idleScreensaverShowWeather !== false
                                ? 'bg-teal-600'
                                : 'bg-gray-700'
                            }`}
                          >
                            <span
                              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                                settings.idleScreensaverShowWeather !== false
                                  ? 'translate-x-5'
                                  : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                      </div>

                      <p className="text-[11px] text-gray-500">
                        Slideshow cycles photos from the{' '}
                        <button
                          type="button"
                          onClick={() => setActiveTab('photos')}
                          className="text-teal-400 hover:text-teal-300 underline cursor-pointer"
                        >
                          Shared Photos
                        </button>{' '}
                        library tab.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div>
                        <span className="block text-[11px] font-semibold uppercase tracking-wider text-gray-400 mb-2">
                          Designated Screensaver Canvas
                        </span>
                        {!screensaverTabExists && (
                          <div className="mb-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                            No saved screensaver canvas is selected yet — screensaver falls back to Photo Slideshow until you choose a canvas below.
                          </div>
                        )}
                        <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                          {screensaverNonDeletedTabs.map((t) => {
                            const matchedIcon =
                              CANVAS_ICONS.find((i) => i.id === t.icon) || CANVAS_ICONS[0];
                            const TabIcon = matchedIcon.icon;
                            const isSelected = screensaverSelectedTabId === t.id;
                            const isHiddenFromDock =
                              t.id === 'tab-overview' ? !t.enabled : t.enabled === false;
                            const hasPhotoTile = photoCanvasTabIds.has(t.id);
                            return (
                              <button
                                key={t.id}
                                type="button"
                                aria-pressed={isSelected}
                                onClick={() =>
                                  updateSettings({
                                    idleScreensaverMode: 'canvas',
                                    idleScreensaverTabId: t.id,
                                  })
                                }
                                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                                  isSelected
                                    ? 'bg-teal-600/20 border-teal-500 text-teal-100'
                                    : 'bg-gray-950/70 border-gray-800 text-gray-300 hover:border-gray-700'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <TabIcon className="w-4 h-4 text-teal-400 shrink-0" />
                                  <span className="text-xs font-semibold truncate">{t.name}</span>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {hasPhotoTile && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                      Photos
                                    </span>
                                  )}
                                  {isHiddenFromDock && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-800 text-gray-400 border border-gray-700">
                                      Hidden from Dock
                                    </span>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                        <p className="text-[11px] text-gray-500 mt-1.5">
                          Hides the Navigation Dock while idle and restores your prior board on wake. Falls back to Photo Slideshow automatically if this canvas is deleted.
                        </p>
                      </div>

                      <div className="pt-2 border-t border-gray-800/80 space-y-2.5">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <span className="text-xs font-medium text-gray-200 block">
                              Show Floating Clock & Weather Overlay
                            </span>
                            <span className="text-[11px] text-gray-400 block">
                              Optional corner pill over Canvas mode (off by default to avoid duplicate clocks)
                            </span>
                          </div>
                          <button
                            type="button"
                            aria-pressed={Boolean(settings.idleScreensaverCanvasShowOverlay)}
                            onClick={() =>
                              updateSettings({
                                idleScreensaverCanvasShowOverlay:
                                  !settings.idleScreensaverCanvasShowOverlay,
                              })
                            }
                            className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out cursor-pointer ${
                              settings.idleScreensaverCanvasShowOverlay
                                ? 'bg-teal-600'
                                : 'bg-gray-700'
                            }`}
                          >
                            <span
                              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                                settings.idleScreensaverCanvasShowOverlay
                                  ? 'translate-x-5'
                                  : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>

                        {Boolean(settings.idleScreensaverCanvasShowOverlay) && (
                          <div className="pl-3 border-l border-gray-800 space-y-2">
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-xs text-gray-300">Floating Clock Pill</span>
                              <button
                                type="button"
                                aria-pressed={settings.idleScreensaverShowClock !== false}
                                onClick={() =>
                                  updateSettings({
                                    idleScreensaverShowClock:
                                      settings.idleScreensaverShowClock === false,
                                  })
                                }
                                className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out cursor-pointer ${
                                  settings.idleScreensaverShowClock !== false
                                    ? 'bg-teal-600'
                                    : 'bg-gray-700'
                                }`}
                              >
                                <span
                                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                                    settings.idleScreensaverShowClock !== false
                                      ? 'translate-x-4'
                                      : 'translate-x-0'
                                  }`}
                                />
                              </button>
                            </div>
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-xs text-gray-300">Local Weather Pill</span>
                              <button
                                type="button"
                                aria-pressed={settings.idleScreensaverShowWeather !== false}
                                onClick={() =>
                                  updateSettings({
                                    idleScreensaverShowWeather:
                                      settings.idleScreensaverShowWeather === false,
                                  })
                                }
                                className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out cursor-pointer ${
                                  settings.idleScreensaverShowWeather !== false
                                    ? 'bg-teal-600'
                                    : 'bg-gray-700'
                                }`}
                              >
                                <span
                                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                                    settings.idleScreensaverShowWeather !== false
                                      ? 'translate-x-4'
                                      : 'translate-x-0'
                                  }`}
                                />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* External Browser Links (Device-Local Policy) */}
            <div className="p-4 rounded-xl bg-gray-800/40 border border-gray-800 space-y-3">
              <div className="flex items-start gap-2">
                <ExternalLink className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                <div>
                  <span className="text-sm font-semibold text-white block">
                    External Browser Links (This Device)
                  </span>
                  <span className="text-[11px] text-gray-400 block">
                    Controls whether links in the in-app web viewer can open a full browser tab, or stay inside Kiosk QR / Copy handoff to avoid Kiosk Jail. Saved only for this display.
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {[
                  {
                    id: 'auto' as const,
                    title: 'Auto (Kiosk-Safe)',
                    desc: 'Allow on laptops & phones; hide when fullscreen or PIN-locked',
                  },
                  {
                    id: 'always' as const,
                    title: 'Always Allow',
                    desc: 'Show Open in Browser (exits fullscreen automatically)',
                  },
                  {
                    id: 'kiosk_qr_only' as const,
                    title: 'Kiosk QR Only',
                    desc: 'Always use Open on Phone (QR) & Copy Link on this screen',
                  },
                ].map((opt) => {
                  const isSelected =
                    normalizeExternalBrowserLinksPolicy(settings.externalBrowserLinksPolicy) ===
                    opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => updateSettings({ externalBrowserLinksPolicy: opt.id })}
                      className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-blue-600/20 border-blue-500 text-blue-100'
                          : 'bg-gray-950/70 border-gray-800 text-gray-300 hover:border-gray-700'
                      }`}
                    >
                      <div className="text-xs font-semibold">{opt.title}</div>
                      <div className="text-[10px] text-gray-400 mt-0.5 leading-snug">{opt.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>
            </>
            )}

            {/* TAB 3: Common Photo Library */}
            {activeTab === 'photos' && (
            <div className="p-4 rounded-xl bg-gray-800/40 border border-gray-800 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 text-amber-400" />
                  <div>
                    <span className="text-sm font-semibold text-white block">
                      Common Photo Library
                    </span>
                    <span className="text-[11px] text-gray-400">
                      Shared album used by all photo frame widgets configured to use the shared board library
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCommonPhotoModalOpen(true)}
                  className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer shadow"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Configure Common Photos</span>
                </button>
              </div>

              {photoSyncState?.isActive && (
                <div className="flex items-center justify-between p-3 rounded-xl bg-blue-500/10 border border-blue-500/25 text-xs text-blue-200">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Loader2 className="w-4 h-4 animate-spin text-blue-400 shrink-0" />
                    <div className="truncate">
                      <span className="font-semibold text-white">Indexing in background: </span>
                      <span>{photoSyncState.statusMessage}</span>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-blue-300 font-semibold shrink-0">
                    {photoSyncState.loadedCount.toLocaleString()} photos
                  </span>
                </div>
              )}

              {(() => {
                const commonRescannable = isTargetRescannable(
                  settings.commonPhotoSourceType,
                  settings.commonPhotoSourceUrl,
                  settings.commonPhotoPlexConfig,
                  settings.commonPhotoSourceLabel
                );
                const commonMeta = photoSyncMeta['common'];
                const commonCooldownMs = getManualRescanCooldownRemainingMs(commonMeta, photoSyncNowTick);
                const isSyncBusy = Boolean(photoSyncState?.isActive);
                const currentAutoInterval: PhotoAutoSyncInterval = settings.photoAutoSyncInterval ?? 'daily';

                return (
                  <>
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-3 py-2.5 rounded-lg bg-gray-900/60 border border-gray-800 text-gray-300">
                        <span className="text-gray-400">Current Shared Source:</span>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-amber-300">
                            {settings.commonPhotoSourceLabel || 'Curated Ambient'}
                            {settings.commonPhotos && settings.commonPhotos.length > 0 && ` (${settings.commonPhotos.length.toLocaleString()} photos)`}
                          </span>
                          {commonRescannable && (
                            <button
                              type="button"
                              disabled={isSyncBusy || commonCooldownMs > 0}
                              onClick={async () => {
                                setPhotoRescanNotice('');
                                const res = await photoSyncService.rescanTarget({ reason: 'manual' });
                                setPhotoRescanNotice(res.message);
                              }}
                              className="text-[10px] text-blue-300 hover:text-blue-200 disabled:opacity-50 disabled:cursor-not-allowed bg-blue-500/15 hover:bg-blue-500/25 px-2 py-0.5 rounded border border-blue-500/30 cursor-pointer transition-all font-semibold inline-flex items-center gap-1"
                              title={
                                commonCooldownMs > 0
                                  ? `Cooldown prevents rapid rescans. Available again in ${formatCooldownRemaining(commonCooldownMs)}.`
                                  : 'Check Google Photos, Google Drive, or Plex for new photos'
                              }
                            >
                              <RefreshCw className={`w-3 h-3 ${isSyncBusy ? 'animate-spin' : ''}`} />
                              <span>
                                {isSyncBusy
                                  ? 'Syncing…'
                                  : commonCooldownMs > 0
                                  ? `Rescan in ${formatCooldownRemaining(commonCooldownMs)}`
                                  : 'Rescan Now'}
                              </span>
                            </button>
                          )}
                          {settings.commonPhotos && settings.commonPhotos.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setPhotoRescanNotice('');
                                applyCommonPhotosToAllWidgets([], undefined, undefined, 'curated');
                              }}
                              className="text-[10px] text-red-400 hover:text-red-300 bg-red-500/10 hover:bg-red-500/20 px-2 py-0.5 rounded border border-red-500/20 cursor-pointer transition-all font-semibold"
                              title="Reset shared library back to default Curated Scenery"
                            >
                              Reset to Default
                            </button>
                          )}
                        </div>
                      </div>
                      {(commonRescannable || photoRescanNotice) && (
                        <div className="flex flex-wrap items-center justify-between gap-2 px-3 text-[11px] text-gray-400">
                          <span>
                            Last synced:{' '}
                            <strong className="text-gray-200">
                              {formatRelativeSyncTime(commonMeta?.lastSuccessAt, photoSyncNowTick)}
                            </strong>
                            {commonMeta?.lastResultSummary && ` • ${commonMeta.lastResultSummary}`}
                          </span>
                          {(photoRescanNotice || commonMeta?.lastError) && (
                            <span
                              className={
                                commonMeta?.lastError &&
                                (!commonMeta.lastSuccessAt ||
                                  (commonMeta.lastErrorAt || 0) > commonMeta.lastSuccessAt)
                                  ? 'text-amber-300'
                                  : 'text-emerald-300'
                              }
                            >
                              {photoRescanNotice || commonMeta?.lastError}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Automatic Background Library Rescan Cadence */}
                    <div className="p-3.5 rounded-xl bg-gray-900/60 border border-gray-800 space-y-2.5">
                      <div className="space-y-0.5">
                        <div className="text-xs font-semibold text-white flex items-center gap-2">
                          <RefreshCw className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Automatic Library Rescan</span>
                        </div>
                        <p className="text-[11px] text-gray-400">
                          Quietly check connected Google Photos, Google Drive, and Plex libraries for new pictures in the background. Skipped during Night Mode, and manual rescans have a 15-minute cooldown.
                        </p>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {(
                          [
                            ['daily', 'Daily (24h)', 'Recommended for kiosks'],
                            ['weekly', 'Weekly (7d)', 'Lightest network use'],
                            ['manual', 'Manual Only', 'Only when clicked'],
                          ] as const
                        ).map(([value, label, hint]) => {
                          const isSelected = currentAutoInterval === value;
                          return (
                            <button
                              key={value}
                              type="button"
                              onClick={() => updateSettings({ photoAutoSyncInterval: value })}
                              className={`py-2 px-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                                isSelected
                                  ? 'bg-emerald-500/15 border-emerald-500/80 text-emerald-200 shadow-xs'
                                  : 'bg-gray-950/60 border-gray-800 text-gray-400 hover:text-white hover:border-gray-700'
                              }`}
                            >
                              <div className="text-xs font-semibold leading-tight">{label}</div>
                              <div className="text-[10px] text-gray-500 mt-0.5 truncate">{hint}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </>
                );
              })()}

              {/* Common Library Date Taken Toggle */}
              <div className="flex items-center justify-between p-3.5 rounded-xl bg-gray-900/60 border border-gray-800">
                <div className="space-y-0.5 pr-3">
                  <div className="text-xs font-semibold text-white flex items-center gap-2">
                    <Calendar className="w-3.5 h-3.5 text-blue-400" />
                    <span>Show Date Taken by Default</span>
                  </div>
                  <div className="text-[11px] text-gray-400">
                    {settings.commonPhotoShowDateTaken
                      ? 'Displaying capture date or year taken on photos across shared frames'
                      : 'Capture date hidden unless enabled on specific tiles'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => updateSettings({ commonPhotoShowDateTaken: !settings.commonPhotoShowDateTaken })}
                  className={`w-11 h-6 rounded-full transition-colors relative cursor-pointer shrink-0 ${
                    settings.commonPhotoShowDateTaken ? 'bg-blue-600' : 'bg-gray-700'
                  }`}
                  title={settings.commonPhotoShowDateTaken ? 'Hide date taken' : 'Show date taken across all shared photo frames'}
                >
                  <div
                    className={`w-4 h-4 rounded-full bg-white transition-transform absolute top-1 ${
                      settings.commonPhotoShowDateTaken ? 'left-6' : 'left-1'
                    }`}
                  />
                </button>
              </div>
            </div>
            )}

            {/* TAB 4: Cloud Sync & Local Backup */}
            {activeTab === 'sync' && (
              <>
            {/* Cloud SaaS Sync Section */}
            <div className="p-4 rounded-xl bg-gray-800/40 border border-gray-800 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Cloud className="w-4 h-4 text-cyan-400" />
                  Cloud Sync & Family Mobile Access
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      runWithParentPinGuard(
                        () => setIsShareOpen(true),
                        {
                          title: 'Parent PIN Required',
                          subtitle: 'Enter current parent PIN to manage household access',
                        }
                      )
                    }
                    className="px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
                  >
                    <Shield className="w-3.5 h-3.5" />
                    <span>Household Access</span>
                  </button>
                  {user && (
                    <button
                      type="button"
                      onClick={() => setIsSignOutConfirmOpen((prev) => !prev)}
                      className="flex items-center gap-1 text-xs text-red-400 hover:underline cursor-pointer"
                    >
                      <LogOut className="w-3 h-3" /> Sign Out
                    </button>
                  )}
                </div>
              </div>

              {user ? (
                <div className="space-y-3">
                  {isSignOutConfirmOpen ? (
                    <div className="p-3.5 rounded-xl bg-red-950/40 border border-red-500/40 space-y-3">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                        <div className="space-y-1">
                          <div className="text-xs font-bold text-red-200">Sign Out of Cloud Sync</div>
                          <div className="text-[11px] text-gray-300 leading-relaxed">
                            Choose what happens to this device's local dashboard:
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                        <button
                          type="button"
                          onClick={handleSignOutKeepLocal}
                          disabled={isResetting}
                          className="p-2.5 rounded-lg bg-gray-900/90 hover:bg-gray-800 border border-gray-700 hover:border-gray-600 text-left transition-all cursor-pointer space-y-1 group"
                        >
                          <div className="text-xs font-bold text-gray-200 group-hover:text-white flex items-center justify-between">
                            <span>Keep Local Board</span>
                            <span className="text-[10px] text-blue-400 font-mono">Offline</span>
                          </div>
                          <div className="text-[10px] text-gray-400 leading-snug">
                            Disconnect from cloud sync, but keep current widgets, notes, and photos running locally.
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={handleSignOutAndWipe}
                          disabled={isResetting}
                          className="p-2.5 rounded-lg bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 hover:border-red-500 text-left transition-all cursor-pointer space-y-1 group"
                        >
                          <div className="text-xs font-bold text-red-300 group-hover:text-red-200 flex items-center justify-between">
                            <span>Wipe & Clean Slate</span>
                            <span className="text-[10px] text-red-400 font-mono">Reset</span>
                          </div>
                          <div className="text-[10px] text-red-300/80 leading-snug">
                            Wipe all local widgets, notes, and cache from this machine. Resets to factory defaults.
                          </div>
                        </button>
                      </div>

                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          onClick={() => setIsSignOutConfirmOpen(false)}
                          className="text-[11px] text-gray-400 hover:text-gray-200 px-2 py-0.5 rounded cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : null}

                  <p className="text-xs text-emerald-400">
                    Signed in as: <span className="font-mono text-gray-200">{user.email}</span>
                  </p>
                  <p className="text-[11px] text-gray-400">
                    Your widgets, notes, and settings stay synchronized across all your signed-in devices.
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      onClick={handleSyncCloud}
                      disabled={syncLoading}
                      className="flex-1 min-w-[115px] py-1.5 px-3 rounded-lg bg-emerald-600/25 border border-emerald-500/50 hover:bg-emerald-600/35 text-xs font-semibold text-emerald-200 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${syncLoading ? 'animate-spin' : ''}`} />
                      Sync Now
                    </button>
                    <button
                      onClick={handlePushCloud}
                      disabled={syncLoading}
                      className="flex-1 min-w-[130px] py-1.5 px-3 rounded-lg bg-cyan-600/30 border border-cyan-500/50 hover:bg-cyan-600/40 text-xs font-semibold text-cyan-200 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Cloud className="w-3.5 h-3.5" />
                      Back Up to Cloud
                    </button>
                    <button
                      onClick={handlePullCloud}
                      disabled={syncLoading}
                      className="flex-1 min-w-[130px] py-1.5 px-3 rounded-lg bg-gray-800 hover:bg-gray-700 text-xs font-semibold text-gray-300 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      Restore from Cloud
                    </button>
                  </div>
                </div>
              ) : authStep === 'otp' ? (
                /* Step 2: 6-Digit OTP Code Verification */
                <div className="space-y-3 pt-1">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-1.5 text-gray-300">
                      <Mail className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span>Code sent to <strong className="text-white font-mono">{emailInput}</strong></span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthStep('email');
                        setAuthMessage('');
                      }}
                      className="text-[11px] text-cyan-400 hover:text-cyan-300 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowLeft className="w-3 h-3" />
                      <span>Change</span>
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        autoComplete="one-time-code"
                        maxLength={10}
                        autoFocus
                        placeholder="••••••••"
                        value={otpInput}
                        onChange={(e) => {
                          const val = e.target.value.replace(/\D/g, '').slice(0, 10);
                          setOtpInput(val);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleVerifyOtp();
                        }}
                        className="flex-1 bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-center text-lg font-mono font-bold tracking-[0.25em] text-white placeholder-gray-600 focus:outline-none focus:border-cyan-500 shadow-inner"
                      />
                      <button
                        type="button"
                        onClick={handleVerifyOtp}
                        disabled={isVerifyingOtp || otpInput.trim().length < 6}
                        className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-white rounded-lg flex items-center gap-1.5 transition-all cursor-pointer shadow-sm shrink-0"
                      >
                        {isVerifyingOtp ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <KeyRound className="w-3.5 h-3.5" />
                        )}
                        <span>Verify & Sign In</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-gray-400 pt-1">
                      <span>Setting up another display? Enter the 6 or 8 digits from your email.</span>
                      <button
                        type="button"
                        onClick={handleSendMagicLink}
                        disabled={isSendingCode || (turnstileEnabled && !captchaToken)}
                        className="text-cyan-400 hover:text-cyan-300 hover:underline disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer font-medium"
                      >
                        {isSendingCode ? 'Sending...' : 'Resend Code'}
                      </button>
                    </div>
                    {turnstileEnabled && (
                      <TurnstileWidget
                        onToken={setCaptchaToken}
                        resetKey={captchaResetKey}
                        className="pt-1"
                      />
                    )}
                  </div>
                </div>
              ) : (
                /* Step 1: Email Input */
                <div className="space-y-2">
                  <p className="text-xs text-gray-400">
                    Sign in with your email to automatically sync your dashboard across your phone, tablet, and smart displays.
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="email"
                      placeholder="name@example.com"
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSendMagicLink();
                      }}
                      className="flex-1 bg-gray-900 border border-gray-700 rounded-lg px-3 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-cyan-500"
                    />
                    <button
                      type="button"
                      onClick={handleSendMagicLink}
                      disabled={isSendingCode || !emailInput.trim() || (turnstileEnabled && !captchaToken)}
                      className="px-3.5 py-1.5 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold text-white rounded-lg flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
                    >
                      {isSendingCode ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <LogIn className="w-3.5 h-3.5" />
                      )}
                      <span>{isSendingCode ? 'Sending...' : 'Send Login Code'}</span>
                    </button>
                  </div>
                  {turnstileEnabled && (
                    <TurnstileWidget
                      onToken={setCaptchaToken}
                      resetKey={captchaResetKey}
                      className="pt-1"
                    />
                  )}
                </div>
              )}
              {authMessage && (
                <div
                  className={`p-2.5 rounded-lg text-xs flex items-start gap-2 mt-2 ${
                    authMessage.toLowerCase().includes('fail') ||
                    authMessage.toLowerCase().includes('error') ||
                    authMessage.toLowerCase().includes('invalid')
                      ? 'bg-rose-500/10 border border-rose-500/20 text-rose-300'
                      : authMessage.toLowerCase().includes('success') ||
                        authMessage.toLowerCase().includes('sent')
                      ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-300'
                      : 'bg-cyan-500/10 border border-cyan-500/20 text-cyan-300'
                  }`}
                >
                  {authMessage.toLowerCase().includes('fail') ||
                  authMessage.toLowerCase().includes('error') ||
                  authMessage.toLowerCase().includes('invalid') ? (
                    <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                  ) : authMessage.toLowerCase().includes('success') ? (
                    <Check className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
                  ) : null}
                  <span className="leading-relaxed">{authMessage}</span>
                </div>
              )}
            </div>

            {/* Local Backup & Restore Hub */}
            <div className="p-4 rounded-xl bg-gray-800/40 border border-gray-800 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <FolderSync className="w-4 h-4 text-emerald-400" />
                    <span>Local Backup & Restore (No Cloud Needed)</span>
                  </div>
                  <p className="text-xs text-gray-400 mt-0.5">
                    Download a full JSON snapshot of your dashboard, restore an existing file, or auto-sync.
                  </p>
                </div>
              </div>

              {backupStatus && (
                <div className="p-2 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-300 text-xs font-medium">
                  {backupStatus}
                </div>
              )}

              <input
                ref={restoreFileRef}
                type="file"
                accept=".json"
                onChange={handleRestoreFile}
                className="hidden"
              />

              <div className="pt-0.5 pb-1">
                <label className="flex items-center gap-2 cursor-pointer text-xs text-gray-300 select-none">
                  <input
                    type="checkbox"
                    checked={resetPinOnRestore}
                    onChange={(e) => setResetPinOnRestore(e.target.checked)}
                    className="rounded border-gray-700 bg-gray-900 text-blue-500 focus:ring-0 focus:ring-offset-0 cursor-pointer"
                  />
                  <span className="text-gray-400">
                    Clear PIN & kiosk locks on restored dashboard (prevents lockouts across devices)
                  </span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleExportBackup}
                  className="py-2 px-3 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/30 text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Backup</span>
                </button>

                <button
                  type="button"
                  onClick={() => restoreFileRef.current?.click()}
                  className="py-2 px-3 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Restore from File</span>
                </button>

                <button
                  type="button"
                  onClick={handleBindLocalFile}
                  title={
                    fileSync.status === 'connected'
                      ? `Auto-syncing to ${fileSync.fileName}. Click to change file.`
                      : fileSync.status === 'needs_permission'
                      ? `Click to reconnect auto-sync to ${fileSync.fileName}`
                      : 'Mirror dashboard to a local file on your computer'
                  }
                  className={`py-2 px-3 rounded-lg border text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    fileSync.status === 'connected'
                      ? 'bg-emerald-600/25 hover:bg-emerald-600/35 text-emerald-300 border-emerald-500/40'
                      : fileSync.status === 'needs_permission'
                      ? 'bg-amber-500/25 hover:bg-amber-500/35 text-amber-300 border-amber-500/40 animate-pulse'
                      : 'bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border-emerald-500/30'
                  }`}
                >
                  <FolderSync className="w-3.5 h-3.5" />
                  <span>
                    {fileSync.status === 'connected'
                      ? 'PC Sync Active'
                      : fileSync.status === 'needs_permission'
                      ? 'Reconnect Sync'
                      : 'PC Auto-Sync'}
                  </span>
                </button>
              </div>

              {/* Live PC Auto-Sync Status Details */}
              {fileSync.status === 'connected' && (
                <div className="flex items-center justify-between text-[11px] text-emerald-400/90 pt-1">
                  <span>
                    Live mirroring to <strong className="font-mono text-white">{fileSync.fileName}</strong>
                    {fileSync.lastSyncedAt && ` (${new Date(fileSync.lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`}
                  </span>
                  <button
                    type="button"
                    onClick={disconnectLocalFile}
                    className="text-gray-400 hover:text-red-400 text-[10px] underline cursor-pointer"
                  >
                    Disconnect
                  </button>
                </div>
              )}

              {fileSync.status === 'needs_permission' && (
                <div className="flex items-center justify-between text-[11px] text-amber-300/90 pt-1">
                  <span>
                    Previous file: <strong className="font-mono text-white">{fileSync.fileName}</strong> (paused after reload)
                  </span>
                  <button
                    type="button"
                    onClick={handleBindLocalFile}
                    className="text-amber-400 hover:text-amber-300 font-bold underline text-[10px] cursor-pointer"
                  >
                    Reconnect Now
                  </button>
                </div>
              )}
            </div>

            {/* Software Version, Updates & Panel Refresh */}
            <div className="p-4 rounded-xl bg-gray-800/40 border border-gray-800 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <RotateCw className="w-4 h-4 text-cyan-400" />
                    <span>App Version & Updates</span>
                  </div>
                  <span className="text-[11px] text-gray-400 block mt-0.5">
                    Ambiently automatically checks for newer releases and updates in the background.
                  </span>
                </div>
                <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/30">
                  Installed: v{APP_VERSION}
                </span>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg bg-gray-900/60 border border-gray-800">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                    {isUpdateAvailable ? (
                      <>
                        <Sparkles className="w-3.5 h-3.5 text-cyan-400 animate-pulse" />
                        <span className="text-cyan-300 font-bold">New Version Available: v{latestVersion}</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-gray-300">Ambiently is up to date (v{APP_VERSION})</span>
                      </>
                    )}
                  </div>
                  <div className="text-[10.5px] text-gray-500 font-mono">
                    {checkFeedback || (lastChecked ? `Last checked: ${new Date(lastChecked).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Auto-checking every 5 minutes')}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      setCheckFeedback('Checking for updates...');
                      const hasUp = await checkForUpdates();
                      setCheckFeedback(hasUp ? `Update found: v${useUpdateChecker.getState().latestVersion}!` : 'You are on the newest version!');
                      setTimeout(() => setCheckFeedback(''), 4000);
                    }}
                    disabled={isChecking}
                    className="py-1.5 px-3 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 border border-gray-700"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
                    <span>{isChecking ? 'Checking...' : 'Check Now'}</span>
                  </button>

                  {isUpdateAvailable ? (
                    <button
                      type="button"
                      onClick={applyUpdate}
                      className="py-1.5 px-3 rounded-lg bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 text-white text-xs font-bold transition-all cursor-pointer shadow-md shadow-blue-600/30 flex items-center gap-1.5"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>Refresh & Update</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => window.location.reload()}
                      className="py-1.5 px-3 rounded-lg bg-gray-800/80 hover:bg-gray-700 text-gray-300 text-xs font-medium transition-all cursor-pointer flex items-center gap-1.5 border border-gray-700/80"
                      title="Reload all dashboard panels and web assets"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>Refresh Panel</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Support & Donate Panel */}
            <SupportPanel />

            {/* Danger Zone: Factory Reset */}
            <div className="p-4 rounded-xl bg-red-950/20 border border-red-500/20 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-red-400">
                  <AlertTriangle className="w-4 h-4 text-red-400" />
                  <span>Danger Zone: Factory Reset</span>
                </div>
              </div>
              <p className="text-xs text-gray-400 leading-relaxed">
                Permanently wipes all customized tiles, notes, Plex credentials, local folders, and custom layouts, restoring Ambiently to its fresh out-of-the-box state.
              </p>

              {!isConfirmingReset ? (
                <button
                  onClick={() => setIsConfirmingReset(true)}
                  className="py-2 px-4 rounded-lg bg-red-500/10 hover:bg-red-500/25 text-red-400 hover:text-red-300 border border-red-500/30 text-xs font-bold transition-all cursor-pointer flex items-center gap-2"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Start From Scratch (Factory Reset)</span>
                </button>
              ) : (
                <div className="p-3 bg-red-950/60 rounded-xl border border-red-500/40 space-y-2.5">
                  <p className="text-xs font-bold text-red-300">
                    ⚠️ Are you absolutely sure? All tiles and notes will be permanently erased.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleFactoryReset}
                      disabled={isResetting}
                      className="py-1.5 px-3 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold transition-all cursor-pointer shadow-lg shadow-red-600/30 flex items-center gap-1.5"
                    >
                      {isResetting ? (
                        <>
                          <RefreshCw className="w-3 h-3 animate-spin" />
                          <span>Resetting...</span>
                        </>
                      ) : (
                        <span>Yes, Wipe Everything & Reset</span>
                      )}
                    </button>
                    <button
                      onClick={() => setIsConfirmingReset(false)}
                      disabled={isResetting}
                      className="py-1.5 px-3 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-xs font-medium transition-all cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
            </>
            )}

            {/* TAB 5: Household Profiles & PIN Security */}
            {activeTab === 'system' && (
              <>
            {/* Prominent Calm Science Trigger Card: Household Profile & Avatar Studio */}
            <div className="p-4 rounded-xl bg-slate-800/45 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <Users className="w-4 h-4 text-emerald-300/90 shrink-0" />
                  <span>Household Profile &amp; Avatar Studio</span>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Manage family members, roles, display order, Calm Science accent swatches, and circular 256×256 WebP photo avatars.
                </p>
                {householdProfiles.length > 0 && (
                  <div className="flex items-center gap-1.5 pt-1 flex-wrap">
                    {householdProfiles.map((hp) => (
                      <ProfileAvatar
                        key={hp.id}
                        profile={hp}
                        size="xs"
                        showName
                        className="px-2 py-0.5 rounded-full bg-slate-900/70 border border-white/10 text-slate-200"
                      />
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setIsProfilesModalOpen(true)}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600/25 hover:bg-emerald-600/35 text-emerald-100 border border-emerald-500/35 text-xs font-semibold transition-all cursor-pointer flex items-center justify-center gap-2 shrink-0"
              >
                <Users className="w-4 h-4 text-emerald-300" />
                <span>Open Household Profile &amp; Avatar Studio</span>
              </button>
            </div>

            {/* Global Household Members & Avatars */}
            <HouseholdProfileManager />

            {/* Kid Protection & Kiosk Security */}
            <div className="p-4 rounded-xl bg-gray-800/40 border border-gray-800 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <Shield className="w-4 h-4 text-blue-400" />
                    <span>Kid Protection & Kiosk Lock</span>
                  </div>
                  <span className="text-[11px] text-gray-400 block mt-0.5">
                    Configure granular locks independently to prevent kids or visitors from altering layouts or exiting kiosk mode.
                  </span>
                </div>
                {settings.pinLockEnabled && (
                  <button
                    onClick={handleDisablePin}
                    className="text-xs text-red-400 hover:underline cursor-pointer"
                  >
                    Disable PIN
                  </button>
                )}
              </div>

              {/* PIN Status / Setup */}
              <div className="p-3 rounded-lg bg-gray-900/60 border border-gray-800">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-medium text-gray-300">Parent PIN Authorization</span>
                  {settings.pinLockEnabled ? (
                    <span className="text-xs text-emerald-400 font-semibold flex items-center gap-1">
                      <Lock className="w-3.5 h-3.5" /> PIN Active ({resolveStoredPinLength(settings)}-digit)
                    </span>
                  ) : (
                    <span className="text-xs text-gray-400">No PIN configured</span>
                  )}
                </div>

                {!settings.pinLockEnabled || isChangingPin ? (
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-gray-400 mr-1">PIN Length:</span>
                      {([4, 6] as const).map((len) => (
                        <button
                          key={len}
                          type="button"
                          onClick={() => {
                            if (pinLengthChoice === len) return;
                            setPinLengthChoice(len);
                            setPinInput('');
                            setPinConfirmInput('');
                          }}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                            pinLengthChoice === len
                              ? 'bg-blue-600 text-white'
                              : 'bg-gray-800 text-gray-400 hover:text-white'
                          }`}
                        >
                          {len} digits
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={pinLengthChoice}
                        aria-label={
                          isChangingPin
                            ? `New ${pinLengthChoice}-digit PIN`
                            : `Enter ${pinLengthChoice}-digit PIN`
                        }
                        placeholder={
                          isChangingPin
                            ? `New ${pinLengthChoice}-digit PIN`
                            : `Enter ${pinLengthChoice}-digit PIN`
                        }
                        value={pinInput}
                        onChange={(e) => {
                          const next = sanitizePinDigits(e.target.value, pinLengthChoice);
                          setPinInput(next);
                          if (next.length === pinLengthChoice && pinInput.length < pinLengthChoice) {
                            pinConfirmRef.current?.focus();
                          }
                        }}
                        className="bg-gray-900 border border-gray-700 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-blue-500 w-44 font-mono tracking-widest text-center"
                      />
                      <input
                        ref={pinConfirmRef}
                        type="password"
                        inputMode="numeric"
                        maxLength={pinLengthChoice}
                        aria-label={`Confirm ${pinLengthChoice}-digit PIN`}
                        placeholder="Confirm PIN"
                        value={pinConfirmInput}
                        onChange={(e) =>
                          setPinConfirmInput(sanitizePinDigits(e.target.value, pinLengthChoice))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && pinValidation.canSubmit) {
                            e.preventDefault();
                            void handleSavePin();
                          }
                        }}
                        className={`bg-gray-900 border rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none w-44 font-mono tracking-widest text-center ${
                          pinValidation.hasMismatch
                            ? 'border-rose-500/70 focus:border-rose-400'
                            : 'border-gray-700 focus:border-blue-500'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => void handleSavePin()}
                        disabled={!pinValidation.canSubmit}
                        className="py-1.5 px-3 rounded-lg bg-blue-600 disabled:opacity-40 text-xs font-medium text-white hover:bg-blue-500 transition-all cursor-pointer"
                      >
                        {isChangingPin && settings.pinLockEnabled ? 'Update PIN' : 'Set PIN'}
                      </button>
                      {isChangingPin && settings.pinLockEnabled && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsChangingPin(false);
                            setPinInput('');
                            setPinConfirmInput('');
                          }}
                          className="py-1.5 px-2.5 rounded-lg border border-gray-700 text-xs font-medium text-gray-300 hover:bg-gray-800 transition-colors cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                    {pinValidation.errorMessage && (
                      <span className="text-xs text-rose-400 mt-2 block">
                        {pinValidation.errorMessage}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] text-gray-400">
                      Forgot it? Choose Forgot PIN on the PIN pad to get a code by email (needs cloud sign-in).
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setPinLengthChoice(resolveStoredPinLength(settings));
                        setPinInput('');
                        setPinConfirmInput('');
                        setPinSuccess(false);
                        setPinDisabledMessage('');
                        setIsChangingPin(true);
                      }}
                      className="text-xs text-blue-400 hover:text-blue-300 underline cursor-pointer"
                    >
                      Change PIN
                    </button>
                  </div>
                )}
                {pinSuccess && (
                  <span className="text-xs text-emerald-400 mt-2 block">PIN successfully saved!</span>
                )}
                {pinDisabledMessage && (
                  <span className="text-xs text-amber-300 mt-2 block">{pinDisabledMessage}</span>
                )}
              </div>

              {/* Independent Protection Toggles */}
              <div className="space-y-2.5 pt-1">
                {/* 1. Lock Canvas Editing (Independent) */}
                <div className="flex items-center justify-between p-3 rounded-lg bg-gray-900/60 border border-gray-800">
                  <div className="space-y-0.5 pr-4">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                      <Lock className="w-3.5 h-3.5 text-amber-400" />
                      <span>Lock Canvas Layout & Content</span>
                    </div>
                    <span className="text-[11px] text-gray-400 block leading-tight">
                      Disables modifying canvases. Freezes tiles in place — disables moving, resizing, rotating, deleting, adding widgets/canvases, or auto-organizing. Interactive widgets & chore checkboxes remain usable.
                    </span>
                    {!hasActiveParentPin && (
                      <span className="text-[11px] text-amber-300/90 block pt-0.5">
                        Configure and enable a Parent PIN (4 or 6 digits) above to use layout lock.
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={!hasActiveParentPin}
                    aria-checked={Boolean(hasActiveParentPin && settings.lockCanvasEditing)}
                    title={
                      hasActiveParentPin
                        ? 'Toggle canvas layout lock'
                        : 'Set a Parent PIN above first'
                    }
                    onClick={() => {
                      if (!hasActiveParentPin) return;
                      const nextLock = !settings.lockCanvasEditing;
                      runWithParentPinGuard(
                        () => updateSettings({ lockCanvasEditing: nextLock }),
                        {
                          title: 'Parent PIN Required',
                          subtitle: 'Enter current parent PIN to change canvas layout lock',
                        }
                      );
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
                      !hasActiveParentPin
                        ? 'bg-gray-800 opacity-50 cursor-not-allowed'
                        : settings.lockCanvasEditing
                          ? 'bg-amber-600 cursor-pointer'
                          : 'bg-gray-700 cursor-pointer'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                        hasActiveParentPin && settings.lockCanvasEditing ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* 2. Windows OS Kiosk Account Setup Guide */}
                <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-gray-900/60 border border-gray-800">
                  <div className="space-y-0.5 pr-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                      <Shield className="w-3.5 h-3.5 text-blue-400" />
                      <span>Windows Fullscreen Kiosk Mode (Assigned Access)</span>
                    </div>
                    <span className="text-[11px] text-gray-400 block leading-tight">
                      To prevent kids from exiting fullscreen or closing the browser on Windows, set up a dedicated Windows Kiosk account.
                    </span>
                  </div>
                  <a
                    href="https://youtu.be/Z8alME1nRmQ?si=pVA-x4f0n25gTy1C"
                    target="_blank"
                    rel="noopener noreferrer"
                    data-native-link="true"
                    className="px-3 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-300 text-xs font-semibold shrink-0 transition-colors cursor-pointer"
                  >
                    Watch Setup Video ↗
                  </a>
                </div>

                {/* 3. Raspberry Pi Kiosk & Docker Self-Hosting Guide */}
                <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-gray-900/60 border border-gray-800">
                  <div className="space-y-0.5 pr-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                      <Server className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Raspberry Pi Kiosk & Docker Self-Hosting</span>
                    </div>
                    <span className="text-[11px] text-gray-400 block leading-tight">
                      Auto-boot a Raspberry Pi 4/5 wall display (Wayland/X11) with our 1-command installer, or self-host via Docker Compose (amd64 & arm64).
                    </span>
                  </div>
                  <a
                    href="https://github.com/Genghis1227/ambiently/blob/main/RASPBERRY_PI.md"
                    target="_blank"
                    rel="noopener noreferrer"
                    data-native-link="true"
                    className="px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-semibold shrink-0 transition-colors cursor-pointer"
                  >
                    Install Guide ↗
                  </a>
                </div>

                {/* 4. Require PIN for Settings */}
                {(() => {
                  const isSettingsPinEnabled = !settings.settingsPinOptOut && settings.lockSettingsAccess !== false;
                  return (
                    <div className="flex items-center justify-between p-3 rounded-lg bg-gray-900/60 border border-gray-800">
                      <div className="space-y-0.5 pr-4">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                          <Settings className="w-3.5 h-3.5 text-purple-400" />
                          <span>Require PIN for Command Center Settings</span>
                        </div>
                        <span className="text-[11px] text-gray-400 block leading-tight">
                          Prompts for parent PIN before opening settings, wallpaper configurations, and photo library controls.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          runWithParentPinGuard(
                            () =>
                              updateSettings({
                                lockSettingsAccess: !isSettingsPinEnabled,
                                settingsPinOptOut: isSettingsPinEnabled,
                              }),
                            {
                              title: 'Parent PIN Required',
                              subtitle: 'Enter current parent PIN to change Settings PIN protection',
                            }
                          )
                        }
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
                          isSettingsPinEnabled ? 'bg-purple-600' : 'bg-gray-700'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                            isSettingsPinEnabled ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })()}
              </div>
            </div>
            </>
            )}
          </div>

          {/* Subtle Attribution Footer */}
          <div className="px-6 py-3 border-t border-gray-800/80 bg-gray-950/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500 shrink-0">
            <div className="flex items-center gap-1.5">
              <span>
                Powered by <strong className="text-gray-300 font-semibold">Ambiently</strong> v{APP_VERSION}
              </span>
              <span>•</span>
              <a
                href="https://trinhism.com"
                target="_blank"
                rel="noopener noreferrer"
                className="text-gray-400 hover:text-white hover:underline transition-colors"
              >
                trinhism.com
              </a>
            </div>
            <div className="flex items-center gap-3">
              {onOpenQuickStart && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenQuickStart();
                    }}
                    className="text-emerald-400 hover:text-emerald-300 hover:underline transition-colors cursor-pointer font-medium"
                  >
                    Quick Start & How-To
                  </button>
                  <span>•</span>
                </>
              )}
              <button
                type="button"
                onClick={() => setIsChangelogOpen(true)}
                className="text-gray-400 hover:text-blue-400 hover:underline transition-colors cursor-pointer"
              >
                Release Notes
              </button>
              <span>•</span>
              <a
                href="https://github.com/Genghis1227/ambiently"
                target="_blank"
                rel="noopener noreferrer"
                className="text-gray-400 hover:text-cyan-400 hover:underline transition-colors"
              >
                Source (AGPLv3)
              </a>
            </div>
          </div>
        </div>
      </div>

      {/* Create Canvas Modal */}
      <CreateCanvasModal
        isOpen={isCreateCanvasOpen}
        onClose={() => setIsCreateCanvasOpen(false)}
        existingCanvasCount={tabs.length}
        onCreateCanvas={(name, icon, theme, wallpaperUrl, dimLevel, blueprintId) => {
          addTab(name, icon, theme, wallpaperUrl, dimLevel, blueprintId);
        }}
      />

      <React.Suspense fallback={null}>
        {/* Dedicated Changelog Modal */}
        {isChangelogOpen && (
          <ChangelogModal
            isOpen={isChangelogOpen}
            onClose={() => setIsChangelogOpen(false)}
          />
        )}
        {isShareOpen && (
          <ShareBoardModal
            isOpen={isShareOpen}
            onClose={() => setIsShareOpen(false)}
          />
        )}
      </React.Suspense>

      {/* Common Photo Sources Hub */}
      {isCommonPhotoModalOpen && (
        <React.Suspense fallback={null}>
          <PhotoSourcesModal
            isOpen={isCommonPhotoModalOpen}
            onClose={() => setIsCommonPhotoModalOpen(false)}
            isCommonSource={true}
            initialWebUrls={settings.commonPhotoSourceType === 'web' ? (settings.commonPhotoSourceUrl || '') : ''}
            currentSourceLabel={settings.commonPhotoSourceLabel}
            currentSourceType={settings.commonPhotoSourceType}
            currentCuratedCategoryId={settings.commonPhotoCuratedCategory}
            currentPhotoCount={settings.commonPhotos?.length}
            onPhotosLoaded={(photos, sourceLabel, sourceUrl, sourceType, _applyToAll, plexSyncConfig, curatedCategoryId) => {
              applyCommonPhotosToAllWidgets(photos, sourceLabel, sourceUrl, sourceType, plexSyncConfig, curatedCategoryId);
            }}
          />
        </React.Suspense>
      )}
      {/* Dedicated Household Profile & Avatar Studio Modal */}
      <HouseholdProfilesModal
        isOpen={isProfilesModalOpen}
        onClose={() => setIsProfilesModalOpen(false)}
      />
    </>
  );
};
