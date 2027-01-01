import {
  DEFAULT_SETTINGS,
  type CameraMode,
  type QualityPreference,
  type UserSettings,
} from '../contracts';

export const SETTINGS_STORAGE_KEY = 'frieren_duel_settings_v1';

const VALID_QUALITY = new Set<QualityPreference>(['auto', 'low', 'medium', 'high']);
const VALID_CAMERA_MODE = new Set<CameraMode>(['dynamic', 'over_shoulder', 'side_bias']);

function clampUnit(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(0, Math.min(1, value));
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asQuality(value: unknown, fallback: QualityPreference): QualityPreference {
  return typeof value === 'string' && VALID_QUALITY.has(value as QualityPreference)
    ? (value as QualityPreference)
    : fallback;
}

function asCameraMode(value: unknown, fallback: CameraMode): CameraMode {
  return typeof value === 'string' && VALID_CAMERA_MODE.has(value as CameraMode)
    ? (value as CameraMode)
    : fallback;
}

export function sanitizeSettings(raw: unknown): UserSettings {
  const src = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    masterVolume: clampUnit(src.masterVolume, DEFAULT_SETTINGS.masterVolume),
    sfxVolume: clampUnit(src.sfxVolume, DEFAULT_SETTINGS.sfxVolume),
    musicVolume: clampUnit(src.musicVolume, DEFAULT_SETTINGS.musicVolume),
    muted: asBoolean(src.muted, DEFAULT_SETTINGS.muted),
    quality: asQuality(src.quality, DEFAULT_SETTINGS.quality),
    bloomEnabled: asBoolean(src.bloomEnabled, DEFAULT_SETTINGS.bloomEnabled),
    cameraMode: asCameraMode(src.cameraMode, DEFAULT_SETTINGS.cameraMode),
    showDamageNumbers: asBoolean(src.showDamageNumbers, DEFAULT_SETTINGS.showDamageNumbers),
    showHitboxes: asBoolean(src.showHitboxes, DEFAULT_SETTINGS.showHitboxes),
    fettyWapMode: asBoolean(src.fettyWapMode, DEFAULT_SETTINGS.fettyWapMode),
  };
}

export function cloneDefaultSettings(): UserSettings {
  return { ...DEFAULT_SETTINGS };
}

function getStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadSettings(): UserSettings {
  const storage = getStorage();
  if (!storage) {
    return cloneDefaultSettings();
  }
  try {
    const raw = storage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      return cloneDefaultSettings();
    }
    const parsed: unknown = JSON.parse(raw);
    return sanitizeSettings(parsed);
  } catch {
    return cloneDefaultSettings();
  }
}

export function saveSettings(settings: UserSettings): boolean {
  const storage = getStorage();
  if (!storage) {
    return false;
  }
  try {
    const clean = sanitizeSettings(settings);
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(clean));
    return true;
  } catch {
    return false;
  }
}

export function resetSettings(): UserSettings {
  const defaults = cloneDefaultSettings();
  saveSettings(defaults);
  return defaults;
}
