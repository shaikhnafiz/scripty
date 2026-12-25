import { clackety, switches, type Keyboard, type SwitchName } from 'clackety';
import type { TypingSoundPrefs } from '../../types/scripty';

export const DEFAULT_TYPING_SWITCH: SwitchName = (switches as readonly string[]).includes(
  'drop-holy-panda'
)
  ? ('drop-holy-panda' as SwitchName)
  : (switches[0] ?? ('novelkeys-cream' as SwitchName));

export const DEFAULT_TYPING_VOLUME = 0.55;

const SWITCH_DISPLAY_NAMES: Record<string, string> = {
  'alps-skcm-blue': 'Alps SKCM Blue',
  'cherry-mx-black-abs': 'Cherry MX Black (ABS)',
  'cherry-mx-black-pbt': 'Cherry MX Black (PBT)',
  'cherry-mx-blue-abs': 'Cherry MX Blue (ABS)',
  'cherry-mx-blue-pbt': 'Cherry MX Blue (PBT)',
  'cherry-mx-brown-abs': 'Cherry MX Brown (ABS)',
  'cherry-mx-brown-pbt': 'Cherry MX Brown (PBT)',
  'cherry-mx-red-abs': 'Cherry MX Red (ABS)',
  'cherry-mx-red-pbt': 'Cherry MX Red (PBT)',
  'drop-holy-panda': 'Drop Holy Panda',
  'durock-alpaca': 'Durock Alpaca',
  'everglide-crystal-purple': 'Everglide Crystal Purple',
  'everglide-oreo': 'Everglide Oreo',
  'gateron-ink-black': 'Gateron Ink Black',
  'gateron-ink-red': 'Gateron Ink Red',
  'gateron-turquoise-tealios': 'Gateron Turquoise Tealios',
  'ibm-buckling-spring': 'IBM Buckling Spring',
  'kailh-box-navy': 'Kailh Box Navy',
  'novelkeys-cream': 'NovelKeys Cream',
  'quirky-quack': 'Quirky Quack',
  topre: 'Topre',
  'topre-purple-hybrid-pbt': 'Topre Purple Hybrid (PBT)',
  'type-joy': 'Type Joy',
};

export function formatSwitchDisplayName(switchId: string): string {
  if (SWITCH_DISPLAY_NAMES[switchId]) return SWITCH_DISPLAY_NAMES[switchId];
  return switchId
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export const CLACKETY_SWITCH_OPTIONS: Array<{ value: SwitchName; label: string }> = switches
  .map((id) => ({
    value: id,
    label: formatSwitchDisplayName(id),
  }))
  .sort((a, b) => a.label.localeCompare(b.label));

export function isTypingAudioSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const g = window as unknown as { AudioContext?: unknown; webkitAudioContext?: unknown };
  return typeof g.AudioContext === 'function' || typeof g.webkitAudioContext === 'function';
}

export function resolveSafeSwitchId(candidate?: string | null): SwitchName {
  if (candidate && (switches as readonly string[]).includes(candidate)) {
    return candidate as SwitchName;
  }
  return DEFAULT_TYPING_SWITCH;
}

export function clampTypingSoundVolume(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_TYPING_VOLUME;
  return Math.min(1, Math.max(0, Math.round(num * 100) / 100));
}

export function normalizeTypingSoundPrefs(
  prefs?: Partial<TypingSoundPrefs> | null
): TypingSoundPrefs {
  return {
    enabled: Boolean(prefs?.enabled),
    switchId: resolveSafeSwitchId(prefs?.switchId),
    volume: clampTypingSoundVolume(prefs?.volume ?? DEFAULT_TYPING_VOLUME),
  };
}

export interface TypingSoundController {
  syncPrefs: (next: TypingSoundPrefs) => Promise<void>;
  previewSample: (overrideSwitch?: string) => Promise<void>;
  destroy: () => Promise<void>;
}

/**
 * Safely wraps `clackety` for an editor writing container with offline bundled switches,
 * autoplay-safe user gesture activation, native GainNode volume, and clean teardown.
 */
export function createTypingSoundController(
  target: HTMLElement | Document,
  initial: TypingSoundPrefs,
  onUnavailable?: () => void
): TypingSoundController {
  const normalized = normalizeTypingSoundPrefs(initial);
  let currentPrefs = normalized;
  let keyboard: Keyboard | null = null;
  let destroyed = false;

  const ensureInstance = (): Keyboard | null => {
    if (destroyed || !isTypingAudioSupported()) {
      onUnavailable?.();
      return null;
    }
    if (!keyboard) {
      try {
        keyboard = clackety({
          target,
          switch: resolveSafeSwitchId(currentPrefs.switchId),
          volume: clampTypingSoundVolume(currentPrefs.volume),
        });
      } catch {
        onUnavailable?.();
        keyboard = null;
      }
    }
    return keyboard;
  };

  const applyPrefs = async (next: TypingSoundPrefs): Promise<void> => {
    if (destroyed) return;
    const prev = currentPrefs;
    const safe = normalizeTypingSoundPrefs(next);
    currentPrefs = safe;

    if (!safe.enabled) {
      keyboard?.disable();
      return;
    }

    const kb = ensureInstance();
    if (!kb) return;

    try {
      kb.setVolume(safe.volume);
      if (prev.switchId !== safe.switchId) {
        await kb.setSwitch(resolveSafeSwitchId(safe.switchId));
      }
      if (!destroyed && currentPrefs.enabled && !kb.enabled) {
        await kb.enable();
      }
    } catch {
      kb.disable();
      onUnavailable?.();
    }
  };

  if (normalized.enabled) {
    void applyPrefs(normalized);
  }

  return {
    syncPrefs: applyPrefs,
    async previewSample(overrideSwitch?: string) {
      if (destroyed || !isTypingAudioSupported()) return;
      const kb = ensureInstance();
      if (!kb) return;
      try {
        if (overrideSwitch) {
          await kb.setSwitch(resolveSafeSwitchId(overrideSwitch));
        }
        kb.setVolume(clampTypingSoundVolume(currentPrefs.volume));
        await kb.play('Space', 'down');
      } catch {
        // Ignore gesture/autoplay rejection gracefully
      }
    },
    async destroy() {
      if (destroyed) return;
      destroyed = true;
      const inst = keyboard;
      keyboard = null;
      if (inst) {
        try {
          await inst.destroy();
        } catch {
          // Ignore teardown errors
        }
      }
    },
  };
}
