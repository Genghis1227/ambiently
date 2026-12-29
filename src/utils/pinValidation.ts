import type { AppSettings } from '../types/dashboard';

export type PinLength = 4 | 6;

export const VALID_PIN_LENGTHS: readonly PinLength[] = [4, 6];

export interface PinValidationResult {
  canSubmit: boolean;
  hasMismatch: boolean;
  errorMessage: string | null;
}

/**
 * Returns true when `pin` is a valid 4-digit or 6-digit numeric Parent PIN.
 */
export function isValidPinFormat(pin: string): boolean {
  return /^\d{4}$|^\d{6}$/.test(pin);
}

/**
 * Resolves the active PIN digit length for a device, defaulting to 4 for backward compatibility.
 */
export function resolveStoredPinLength(
  settings: Pick<AppSettings, 'pinLength'> | null | undefined
): PinLength {
  return settings?.pinLength === 6 ? 6 : 4;
}

/**
 * Strips non-digit characters and caps a PIN draft to `maxLength` numeric digits (4 by default, or 6).
 */
export function sanitizePinDigits(raw: string, maxLength: PinLength = 4): string {
  return raw.replace(/\D/g, '').slice(0, maxLength);
}

/**
 * Validates double-entry 4-digit or 6-digit PIN setup or change drafts without revealing masked digits.
 */
export function validatePinSetup(
  pin: string,
  confirmPin: string,
  requiredLength?: PinLength
): PinValidationResult {
  if (confirmPin.length === 0) {
    return { canSubmit: false, hasMismatch: false, errorMessage: null };
  }

  if (requiredLength) {
    const exactPattern = requiredLength === 6 ? /^\d{6}$/ : /^\d{4}$/;
    if (!exactPattern.test(pin)) {
      return {
        canSubmit: false,
        hasMismatch: true,
        errorMessage: `Enter a ${requiredLength}-digit PIN first.`,
      };
    }

    if (confirmPin.length < requiredLength) {
      if (!/^\d+$/.test(confirmPin) || !pin.startsWith(confirmPin)) {
        return { canSubmit: false, hasMismatch: true, errorMessage: 'PINs do not match.' };
      }
      return { canSubmit: false, hasMismatch: false, errorMessage: null };
    }

    if (confirmPin.length === requiredLength && pin === confirmPin) {
      return { canSubmit: true, hasMismatch: false, errorMessage: null };
    }

    return { canSubmit: false, hasMismatch: true, errorMessage: 'PINs do not match.' };
  }

  if (!isValidPinFormat(pin)) {
    return {
      canSubmit: false,
      hasMismatch: true,
      errorMessage: pin.length === 5 ? 'Enter a 4- or 6-digit PIN first.' : 'Enter a 4-digit PIN first.',
    };
  }

  const targetLength = pin.length;

  if (confirmPin.length < targetLength) {
    if (!/^\d+$/.test(confirmPin) || !pin.startsWith(confirmPin)) {
      return { canSubmit: false, hasMismatch: true, errorMessage: 'PINs do not match.' };
    }
    return { canSubmit: false, hasMismatch: false, errorMessage: null };
  }

  if (confirmPin.length === targetLength && pin === confirmPin) {
    return { canSubmit: true, hasMismatch: false, errorMessage: null };
  }

  return { canSubmit: false, hasMismatch: true, errorMessage: 'PINs do not match.' };
}

/**
 * Repairs legacy or disabled PIN lock fields so `lockSettingsAccess` cannot stay stuck at `false`
 * unless the user explicitly opted out via `settingsPinOptOut`.
 */
export function normalizePinLockSettings(settings: AppSettings): {
  settings: AppSettings;
  repaired: boolean;
} {
  const hasActivePin = Boolean(settings.pinLockEnabled && settings.pinHash);
  const settingsPinOptOut = Boolean(settings.settingsPinOptOut);
  const expectedLockSettings = !settingsPinOptOut;

  if (!hasActivePin) {
    const normalized: AppSettings = {
      ...settings,
      pinLockEnabled: false,
      pinHash: null,
      pinLength: undefined,
      lockCanvasEditing: false,
      lockFullscreenKiosk: false,
      settingsPinOptOut,
      lockSettingsAccess: expectedLockSettings,
    };
    const repaired =
      settings.pinLockEnabled !== normalized.pinLockEnabled ||
      (settings.pinHash ?? null) !== normalized.pinHash ||
      settings.pinLength !== normalized.pinLength ||
      settings.lockCanvasEditing !== normalized.lockCanvasEditing ||
      settings.lockFullscreenKiosk !== normalized.lockFullscreenKiosk ||
      settings.settingsPinOptOut !== normalized.settingsPinOptOut ||
      settings.lockSettingsAccess !== normalized.lockSettingsAccess;
    return { settings: repaired ? normalized : settings, repaired };
  }

  if (settings.lockSettingsAccess !== expectedLockSettings) {
    return {
      settings: {
        ...settings,
        lockSettingsAccess: expectedLockSettings,
      },
      repaired: true,
    };
  }

  return { settings, repaired: false };
}

/**
 * Produces the PIN and kiosk lock field updates when setting or clearing the Parent PIN.
 */
export function applyPinLockTransition(
  current: AppSettings,
  nextPinHash: string | null,
  nextPinLength?: PinLength
): Pick<
  AppSettings,
  | 'pinLockEnabled'
  | 'pinHash'
  | 'pinLength'
  | 'lockCanvasEditing'
  | 'lockFullscreenKiosk'
  | 'lockSettingsAccess'
  | 'settingsPinOptOut'
> {
  if (nextPinHash) {
    const settingsPinOptOut = Boolean(current.settingsPinOptOut);
    return {
      pinLockEnabled: true,
      pinHash: nextPinHash,
      pinLength: nextPinLength ?? (current.pinLength === 6 ? 6 : 4),
      lockCanvasEditing: Boolean(current.lockCanvasEditing),
      lockFullscreenKiosk: true,
      settingsPinOptOut,
      lockSettingsAccess: !settingsPinOptOut,
    };
  }

  return {
    pinLockEnabled: false,
    pinHash: null,
    pinLength: undefined,
    lockCanvasEditing: false,
    lockFullscreenKiosk: false,
    lockSettingsAccess: true,
    settingsPinOptOut: false,
  };
}

/**
 * Returns true whenever a Parent PIN is currently configured and enabled on this device,
 * independent of `settingsPinOptOut`.
 */
export function hasActiveParentPin(
  settings: Pick<AppSettings, 'pinLockEnabled' | 'pinHash'> | null | undefined
): boolean {
  return Boolean(settings?.pinLockEnabled && settings?.pinHash);
}

/**
 * Returns true when opening Command Center Settings / Share / Plex Pairing must prompt for the Parent PIN.
 */
export function isSettingsPinRequired(
  settings: Pick<AppSettings, 'pinLockEnabled' | 'pinHash' | 'lockSettingsAccess' | 'settingsPinOptOut'>
): boolean {
  return Boolean(
    hasActiveParentPin(settings) &&
      !settings.settingsPinOptOut &&
      settings.lockSettingsAccess !== false
  );
}

/**
 * Returns true when security-sensitive actions inside Command Center Settings
 * (disabling/changing the Parent PIN, toggling layout/settings locks, opening Household Access,
 * signing out, wiping/factory-resetting, or restoring a backup with `clearPinLock`) must prompt
 * for the current Parent PIN because Settings itself was opened without PIN verification
 * (for example when `settingsPinOptOut` is enabled).
 */
export function isSensitiveSettingsActionPinRequired(
  settings: Pick<AppSettings, 'pinLockEnabled' | 'pinHash'>,
  settingsSessionPinVerified: boolean
): boolean {
  return Boolean(hasActiveParentPin(settings) && !settingsSessionPinVerified);
}

/**
 * Returns true when canvas layout editing is locked by an active Parent PIN.
 */
export function isCanvasPinLocked(
  settings: Pick<AppSettings, 'pinLockEnabled' | 'pinHash' | 'lockCanvasEditing'>
): boolean {
  return Boolean(settings.pinLockEnabled && settings.pinHash && settings.lockCanvasEditing);
}
