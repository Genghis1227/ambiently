// Local JSON Backup, File System Access API & Universal Export/Restore helper
import { useState, useEffect } from 'react';
import {
  db,
  DEFAULT_CALENDAR_EVENTS_SNAPSHOT,
  DEFAULT_ROUTINES_SNAPSHOT,
  DEFAULT_SETTINGS,
} from './db';
import type { AppSettings, DashboardTab, DashboardWidget, StickyNoteItem } from '../types/dashboard';
import type { ChoreEngineSnapshot } from '../types/chores';
import type { HouseholdProfile } from '../types/profiles';
import type { MealPlannerSnapshot } from '../types/meals';
import type { RoutinesSnapshot } from '../types/phase2Widgets';
import type { CalendarEventsSnapshot } from '../types/calendarEvents';
import { useChoreStore } from '../store/choreStore';
import { useProfileStore } from '../stores/useProfileStore';
import { useMealStore } from '../stores/useMealStore';
import { useKanbanStore } from '../stores/useKanbanStore';
import { useRoutinesStore, pickMigratableRoutineWidget } from '../stores/useRoutinesStore';
import { useCalendarEventsStore } from '../stores/useCalendarEventsStore';
import { sanitizeCalendarEventsSnapshot } from '../utils/calendarEventsEngine';
import { resolveRoutineItems } from '../utils/routinesEngine';
import type { KanbanEngineSnapshot } from '../types/kanban';
import { inferCuratedCategoryId } from '../data/curatedScenery';
import { sanitizeRestoredPhotoWidget } from '../utils/photoSourceIsolation';
import { normalizePinLockSettings } from '../utils/pinValidation';
import { collectVaultMediaMap, restoreVaultMediaMap } from '../utils/localMediaVault';
import { stripPlexTokens } from './plexLinks';
import { markDirtySettingsKeys, nextMonotonicIso } from './syncMerge';
import {
  stripHomelabCredentialsFromConfig,
  stripWifiCredentialsFromConfig,
} from '../utils/mediaOptimization';

function stripWidgetConfigSecrets(config: Record<string, any> | undefined): Record<string, any> {
  return stripPlexTokens(
    stripHomelabCredentialsFromConfig(stripWifiCredentialsFromConfig(config || {}))
  );
}

function isRecordWithId<T extends { id?: unknown }>(item: unknown): item is T & { id: string } {
  return (
    Boolean(item) &&
    typeof item === 'object' &&
    typeof (item as { id?: unknown }).id === 'string' &&
    (item as { id: string }).id.trim().length > 0
  );
}

/**
 * Strips device-local secrets (`pinHash`, lock flags, Plex tokens, Wi-Fi QR credentials,
 * and Home Assistant tokens) before serializing a backup payload to disk or download.
 */
export function sanitizePayloadForBackupExport(payload: LocalExportPayload): LocalExportPayload {
  const safeSettings: AppSettings = {
    ...stripPlexTokens(payload.settings),
    nightModeEnabled: false,
    pinLockEnabled: false,
    pinHash: null,
    lockCanvasEditing: false,
    lockFullscreenKiosk: false,
    lockSettingsAccess: true,
    settingsPinOptOut: false,
    externalBrowserLinksPolicy: 'auto',
  };

  const safeWidgets = Array.isArray(payload.widgets)
    ? payload.widgets.map((widget) => ({
        ...widget,
        config: stripWidgetConfigSecrets(widget.config),
      }))
    : [];

  return {
    ...payload,
    settings: safeSettings,
    widgets: safeWidgets,
  };
}

export interface LocalExportPayload {
  version: 1;
  exportedAt: string;
  settings: AppSettings;
  tabs: DashboardTab[];
  widgets: DashboardWidget[];
  notes: StickyNoteItem[];
  localMedia?: Record<string, string>;
  profiles?: HouseholdProfile[];
  chores?: ChoreEngineSnapshot;
  meals?: MealPlannerSnapshot;
  kanban?: KanbanEngineSnapshot;
  routines?: RoutinesSnapshot;
  calendarEvents?: CalendarEventsSnapshot;
}

export type FileSyncStatus = 'connected' | 'needs_permission' | 'unbound' | 'unsupported';

export interface FileSyncState {
  status: FileSyncStatus;
  fileName: string | null;
  lastSyncedAt: string | null;
  error?: string;
}

// In-memory active file handle
let activeFileHandle: FileSystemFileHandle | null = null;
let isWriting = false;
let pendingPayload: LocalExportPayload | null = null;

// IndexedDB storage keys for persistent FileSystemFileHandle across browser reloads
const IDB_SYNC_DB = 'ambiently_file_sync';
const IDB_SYNC_STORE = 'handles';
const IDB_SYNC_KEY = 'active_backup_handle';

function getHandleDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      return reject(new Error('IndexedDB not supported'));
    }
    const req = indexedDB.open(IDB_SYNC_DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(IDB_SYNC_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function storeFileHandle(handle: FileSystemFileHandle): Promise<void> {
  try {
    const db = await getHandleDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_SYNC_STORE, 'readwrite');
      tx.objectStore(IDB_SYNC_STORE).put(handle, IDB_SYNC_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('Failed to persist file handle in IndexedDB:', err);
  }
}

export async function getStoredFileHandle(): Promise<FileSystemFileHandle | null> {
  try {
    if (!('indexedDB' in window)) return null;
    const db = await getHandleDB();
    return new Promise((resolve) => {
      const tx = db.transaction(IDB_SYNC_STORE, 'readonly');
      const req = tx.objectStore(IDB_SYNC_STORE).get(IDB_SYNC_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function clearStoredFileHandle(): Promise<void> {
  try {
    if (!('indexedDB' in window)) return;
    const db = await getHandleDB();
    return new Promise((resolve) => {
      const tx = db.transaction(IDB_SYNC_STORE, 'readwrite');
      tx.objectStore(IDB_SYNC_STORE).delete(IDB_SYNC_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore error
  }
}

// Reactive status subscription system
let currentFileSyncState: FileSyncState = {
  status: typeof window !== 'undefined' && 'showSaveFilePicker' in window ? 'unbound' : 'unsupported',
  fileName: null,
  lastSyncedAt: null,
};

const listeners = new Set<(state: FileSyncState) => void>();

function updateFileSyncState(partial: Partial<FileSyncState>) {
  currentFileSyncState = { ...currentFileSyncState, ...partial };
  listeners.forEach((l) => l(currentFileSyncState));
}

export function getFileSyncState(): FileSyncState {
  return currentFileSyncState;
}

export function subscribeFileSync(listener: (state: FileSyncState) => void): () => void {
  listeners.add(listener);
  listener(currentFileSyncState);
  return () => {
    listeners.delete(listener);
  };
}

export function useFileSync(): FileSyncState {
  const [state, setState] = useState<FileSyncState>(getFileSyncState());
  useEffect(() => {
    return subscribeFileSync(setState);
  }, []);
  return state;
}

// 1. Universal One-Click Download Backup (.json) - Works on ALL browsers and mobile devices
export async function downloadBackupFile(
  settings: AppSettings,
  tabs: DashboardTab[],
  widgets: DashboardWidget[],
  notes: StickyNoteItem[]
): Promise<void> {
  const localMedia = await collectVaultMediaMap(widgets).catch(() => ({}));
  const payload = sanitizePayloadForBackupExport({
    version: 1,
    exportedAt: new Date().toISOString(),
    settings,
    tabs,
    widgets,
    notes,
    ...(Object.keys(localMedia).length > 0 ? { localMedia } : {}),
    profiles: useProfileStore.getState().profiles,
    chores: useChoreStore.getState().snapshot,
    meals: useMealStore.getState().snapshot,
    kanban: useKanbanStore.getState().snapshot,
    routines: useRoutinesStore.getState().snapshot,
    calendarEvents: useCalendarEventsStore.getState().snapshot,
  });

  const jsonStr = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  const dateStr = new Date().toISOString().split('T')[0];
  const a = document.createElement('a');
  a.href = url;
  a.download = `ambiently-backup-${dateStr}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const MAX_BACKUP_FILE_BYTES = 50 * 1024 * 1024;
const DANGEROUS_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// 2. Universal File Upload & Validation for Restore (.json)
export async function parseAndValidateBackup(
  file: File
): Promise<{ success: boolean; data?: LocalExportPayload; error?: string }> {
  try {
    if (typeof file.size === 'number' && file.size > MAX_BACKUP_FILE_BYTES) {
      return {
        success: false,
        error: `Backup file exceeds maximum supported size (${Math.round(MAX_BACKUP_FILE_BYTES / (1024 * 1024))} MB).`,
      };
    }
    const text = await file.text();
    const data = JSON.parse(text, (key, value) =>
      DANGEROUS_JSON_KEYS.has(key) ? undefined : value
    );

    if (!data || typeof data !== 'object') {
      return { success: false, error: 'Invalid JSON file.' };
    }

    if (!Array.isArray(data.tabs) || !Array.isArray(data.widgets) || !Array.isArray(data.notes)) {
      return {
        success: false,
        error: 'Incompatible backup format: missing tabs, widgets, or notes collections.',
      };
    }

    return { success: true, data: data as LocalExportPayload };
  } catch (err: any) {
    return { success: false, error: `Failed to parse file: ${err.message}` };
  }
}

// 3. Destructively restore backup payload into local IndexedDB
export async function restoreBackupToDatabase(
  payload: LocalExportPayload,
  options?: { clearPinLock?: boolean }
): Promise<{ success: boolean; error?: string }> {
  try {
    // 1. Restore Settings
    if (payload.settings) {
      const existingSettings = await db.settings.get('global');
      let settingsToSave: AppSettings = stripPlexTokens({
        ...DEFAULT_SETTINGS,
        ...payload.settings,
        id: 'global',
      });
      // Keep this device's runtime night-mode state and external browser link policy intact
      settingsToSave.nightModeEnabled = Boolean(existingSettings?.nightModeEnabled);
      settingsToSave.externalBrowserLinksPolicy =
        existingSettings?.externalBrowserLinksPolicy ||
        settingsToSave.externalBrowserLinksPolicy ||
        'auto';
      // Clear PIN locks only when explicitly requested, or when neither backup nor device has an active PIN.
      // Exported backups strip PIN hashes by design, so preserve the existing kiosk PIN when clearPinLock is false.
      if (options?.clearPinLock) {
        settingsToSave.pinLockEnabled = false;
        settingsToSave.pinHash = null;
        settingsToSave.lockCanvasEditing = false;
        settingsToSave.lockFullscreenKiosk = false;
        settingsToSave.lockSettingsAccess = true;
        settingsToSave.settingsPinOptOut = false;
      } else if (settingsToSave.pinLockEnabled && settingsToSave.pinHash) {
        settingsToSave = normalizePinLockSettings(settingsToSave).settings;
      } else if (existingSettings?.pinLockEnabled && existingSettings.pinHash) {
        settingsToSave.pinLockEnabled = true;
        settingsToSave.pinHash = existingSettings.pinHash;
        settingsToSave.lockCanvasEditing = Boolean(existingSettings.lockCanvasEditing);
        settingsToSave.lockFullscreenKiosk = existingSettings.lockFullscreenKiosk !== false;
        settingsToSave.lockSettingsAccess = existingSettings.lockSettingsAccess !== false;
        settingsToSave.settingsPinOptOut = Boolean(existingSettings.settingsPinOptOut);
        settingsToSave = normalizePinLockSettings(settingsToSave).settings;
      } else {
        settingsToSave.pinLockEnabled = false;
        settingsToSave.pinHash = null;
        settingsToSave.lockCanvasEditing = false;
        settingsToSave.lockFullscreenKiosk = false;
        settingsToSave.lockSettingsAccess = true;
        settingsToSave.settingsPinOptOut = false;
      }
      if (settingsToSave.commonPhotoSourceType === 'curated' && !settingsToSave.commonPhotoCuratedCategory) {
        settingsToSave.commonPhotoCuratedCategory =
          inferCuratedCategoryId(undefined, settingsToSave.commonPhotoSourceLabel) || 'all';
      }
      const restoredSettingsTime = Date.parse(settingsToSave.updated_at || '') || 0;
      settingsToSave.updated_at = nextMonotonicIso(
        existingSettings?.updated_at,
        Math.max(Date.now(), restoredSettingsTime)
      );
      markDirtySettingsKeys(Object.keys(payload.settings));
      await db.settings.put(settingsToSave);
    }

    // 2. Replace Tabs
    const validTabs = payload.tabs.filter((t): t is DashboardTab => isRecordWithId<DashboardTab>(t));
    await db.tabs.clear();
    if (validTabs.length > 0) {
      await db.tabs.bulkAdd(validTabs);
    }

    // 3. Replace Widgets
    const validWidgets = payload.widgets.filter((w): w is DashboardWidget =>
      isRecordWithId<DashboardWidget>(w)
    );
    await db.widgets.clear();
    if (validWidgets.length > 0) {
      const sanitizedWidgets = validWidgets.map((w) =>
        sanitizeRestoredPhotoWidget({
          ...w,
          config: stripWidgetConfigSecrets(w.config),
        }).widget
      );
      await db.widgets.bulkAdd(sanitizedWidgets);
    }

    // 3b. Restore any bundled uploaded media into local device vault
    await restoreVaultMediaMap(payload.localMedia);

    // 4. Replace Notes
    const validNotes = payload.notes.filter((n): n is StickyNoteItem =>
      isRecordWithId<StickyNoteItem>(n)
    );
    await db.notes.clear();
    if (validNotes.length > 0) {
      await db.notes.bulkAdd(validNotes);
    }

    // 5. Restore Global Household Profiles if present
    if (Array.isArray(payload.profiles) && payload.profiles.length > 0) {
      await db.profiles.clear();
      await db.profiles.bulkPut(payload.profiles);
      await useProfileStore.getState().initProfileStore();
    }

    // 6. Restore Chores if present
    if (payload.chores && payload.chores.id === 'household_chores') {
      await db.chores.put(payload.chores);
      await useChoreStore.getState().initChoreStore();
    }

    // 7. Restore Meals if present
    if (payload.meals && payload.meals.id === 'household_meals') {
      await db.meals.put(payload.meals);
      await useMealStore.getState().initMealStore();
    }

    // 8. Restore Kanban boards & cards if present
    if (payload.kanban && payload.kanban.id === 'household_kanban') {
      const snap = payload.kanban;
      await db.transaction('rw', [db.kanbanBoards, db.kanbanCards, db.kanban], async () => {
        await Promise.all([db.kanbanBoards.clear(), db.kanbanCards.clear()]);
        if (Array.isArray(snap.boards) && snap.boards.length > 0) {
          await db.kanbanBoards.bulkPut(snap.boards);
        }
        if (Array.isArray(snap.cards) && snap.cards.length > 0) {
          await db.kanbanCards.bulkPut(snap.cards);
        }
        await db.kanban.put(snap);
      });
      await useKanbanStore.getState().initKanbanStore();
    }

    // 9. Restore Household Routines (or migrate legacy per-widget routines snapshot)
    if (payload.routines && payload.routines.id === 'household_routines') {
      await db.routines.put(payload.routines);
      await useRoutinesStore.getState().initRoutinesStore();
    } else if (Array.isArray(payload.widgets)) {
      const legacyRoutineWidget = pickMigratableRoutineWidget(payload.widgets);
      const nextRoutinesSnapshot: RoutinesSnapshot = legacyRoutineWidget
        ? {
            id: 'household_routines',
            items: resolveRoutineItems(legacyRoutineWidget.config?.items),
            deletedRoutineIds: [],
            updated_at:
              legacyRoutineWidget.updated_at &&
              legacyRoutineWidget.updated_at !== '1970-01-01T00:00:00.000Z'
                ? legacyRoutineWidget.updated_at
                : new Date().toISOString(),
          }
        : DEFAULT_ROUTINES_SNAPSHOT;
      await db.routines.put(nextRoutinesSnapshot);
      await useRoutinesStore.getState().initRoutinesStore();
    }

    if (payload.calendarEvents) {
      await db.calendarEvents.put(sanitizeCalendarEventsSnapshot(payload.calendarEvents));
    } else {
      await db.calendarEvents.put(DEFAULT_CALENDAR_EVENTS_SNAPSHOT);
    }
    await useCalendarEventsStore.getState().initCalendarEventsStore();

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

// 4. Chromium Real-Time Auto-Sync File Binding with Session Persistence
export async function checkFileBindingStatus(): Promise<FileSyncState> {
  if (typeof window === 'undefined' || !('showSaveFilePicker' in window)) {
    updateFileSyncState({ status: 'unsupported', fileName: null });
    return currentFileSyncState;
  }

  if (activeFileHandle) {
    updateFileSyncState({ status: 'connected', fileName: activeFileHandle.name });
    return currentFileSyncState;
  }

  const stored = await getStoredFileHandle();
  if (!stored) {
    updateFileSyncState({ status: 'unbound', fileName: null });
    return currentFileSyncState;
  }

  try {
    // queryPermission is silent and does not prompt the user
    const perm = await (stored as any).queryPermission({ mode: 'readwrite' });
    if (perm === 'granted') {
      activeFileHandle = stored;
      updateFileSyncState({ status: 'connected', fileName: stored.name, error: undefined });
    } else {
      updateFileSyncState({ status: 'needs_permission', fileName: stored.name });
    }
  } catch {
    updateFileSyncState({ status: 'unbound', fileName: null });
  }

  return currentFileSyncState;
}

export async function reconnectStoredFile(): Promise<{
  success: boolean;
  handle?: FileSystemFileHandle;
  error?: string;
}> {
  const stored = await getStoredFileHandle();
  if (!stored) {
    return { success: false, error: 'No previously linked file found.' };
  }

  try {
    // requestPermission must be called from a user gesture
    const perm = await (stored as any).requestPermission({ mode: 'readwrite' });
    if (perm === 'granted') {
      activeFileHandle = stored;
      updateFileSyncState({ status: 'connected', fileName: stored.name, error: undefined });
      return { success: true, handle: stored };
    } else {
      updateFileSyncState({ status: 'needs_permission', fileName: stored.name });
      return { success: false, error: 'Permission was not granted to write to the file.' };
    }
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function openLocalFileBinding(): Promise<{
  success: boolean;
  handle?: FileSystemFileHandle;
  error?: string;
}> {
  try {
    if (typeof window === 'undefined' || !('showSaveFilePicker' in window)) {
      updateFileSyncState({ status: 'unsupported' });
      return { success: false, error: 'File System Access API is not supported on this browser.' };
    }

    const handle = await (window as any).showSaveFilePicker({
      suggestedName: 'ambiently-data.json',
      types: [
        {
          description: 'Ambiently JSON Backup',
          accept: { 'application/json': ['.json'] },
        },
      ],
    });

    activeFileHandle = handle;
    await storeFileHandle(handle);
    updateFileSyncState({ status: 'connected', fileName: handle.name, error: undefined });
    return { success: true, handle };
  } catch (err: any) {
    if (err.name === 'AbortError') {
      return { success: false, error: 'User cancelled file selection.' };
    }
    return { success: false, error: err.message };
  }
}

export async function disconnectLocalFile(): Promise<void> {
  activeFileHandle = null;
  await clearStoredFileHandle();
  updateFileSyncState({ status: 'unbound', fileName: null, lastSyncedAt: null, error: undefined });
}

// 5. Safe, Queued File Write Stream
export async function saveSnapshotToFile(
  payload: LocalExportPayload
): Promise<{ success: boolean; error?: string }> {
  if (!activeFileHandle) {
    return { success: false, error: 'No active local file bound.' };
  }

  // If a write is currently in-flight, coalesce payload into pending queue
  if (isWriting) {
    pendingPayload = payload;
    return { success: true };
  }

  isWriting = true;
  try {
    const sanitizedPayload = sanitizePayloadForBackupExport(payload);
    const writable = await (activeFileHandle as any).createWritable();
    await writable.write(JSON.stringify(sanitizedPayload, null, 2));
    await writable.close();
    const now = new Date().toISOString();
    updateFileSyncState({ lastSyncedAt: now, error: undefined });
    return { success: true };
  } catch (err: any) {
    updateFileSyncState({ error: err.message });
    return { success: false, error: err.message };
  } finally {
    isWriting = false;
    // Process any queued payload that arrived during the write
    if (pendingPayload) {
      const next = pendingPayload;
      pendingPayload = null;
      saveSnapshotToFile(next).catch(() => {});
    }
  }
}

export function hasActiveLocalFile(): boolean {
  return activeFileHandle !== null;
}
