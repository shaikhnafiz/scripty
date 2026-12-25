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

const MODIFIER_ONLY_CODES = new Set<string>([
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
  'OSLeft',
  'OSRight',
  'CapsLock',
  'ContextMenu',
  'Fn',
  'FnLock',
]);

const SUPPRESSED_CONTROL_CODES = new Set<string>([
  'Escape',
  'F1',
  'F2',
  'F3',
  'F4',
  'F5',
  'F6',
  'F7',
  'F8',
  'F9',
  'F10',
  'F11',
  'F12',
]);

function shouldPlayKeyDown(e: KeyboardEvent): boolean {
  const code = e.code;
  if (!code || e.repeat || e.isComposing || e.key === 'Process') return false;
  if (MODIFIER_ONLY_CODES.has(code) || SUPPRESSED_CONTROL_CODES.has(code)) return false;
  // Suppress editor/OS command shortcuts (Ctrl/Cmd+key, Alt+key except Scripty's Alt+Enter)
  if (e.ctrlKey || e.metaKey) return false;
  if (e.altKey && code !== 'Enter' && code !== 'NumpadEnter') return false;
  return true;
}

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
 * Wraps `clackety` for an editor writing container with an EventTarget bridge so
 * capture-phase key filtering, AudioContext pre-warming, native GainNode volume,
 * and offline bundled switches run with minimal hot-path overhead.
 */
export function createTypingSoundController(
  target: HTMLElement | Document,
  initial: TypingSoundPrefs,
  onUnavailable?: () => void
): TypingSoundController {
  const normalized = normalizeTypingSoundPrefs(initial);
  let currentPrefs = normalized;
  let keyboard: Keyboard | null = null;
  let bridge: EventTarget | null = null;
  let appliedEnabled = false;
  let appliedSwitchId: SwitchName | null = null;
  let appliedVolume: number | null = null;
  let activeDomAbort: AbortController | null = null;
  const activeDownCodes = new Set<string>();
  let destroyed = false;

  const detachDomListeners = () => {
    activeDownCodes.clear();
    if (activeDomAbort) {
      activeDomAbort.abort();
      activeDomAbort = null;
    }
  };

  const attachDomListeners = (kb: Keyboard, eventBridge: EventTarget) => {
    if (activeDomAbort) return;
    const ac = new AbortController();
    activeDomAbort = ac;

    const handleKeyDown = (e: Event) => {
      const ke = e as KeyboardEvent;
      if (!shouldPlayKeyDown(ke)) return;
      if (activeDownCodes.has(ke.code)) return;
      activeDownCodes.add(ke.code);
      eventBridge.dispatchEvent(
        new KeyboardEvent('keydown', {
          code: ke.code,
          repeat: false,
          isComposing: false,
        })
      );
    };

    const handleKeyUp = (e: Event) => {
      const ke = e as KeyboardEvent;
      if (!ke.code || !activeDownCodes.delete(ke.code)) return;
      eventBridge.dispatchEvent(
        new KeyboardEvent('keyup', {
          code: ke.code,
          isComposing: ke.isComposing,
        })
      );
    };

    const handleWake = () => {
      kb.resume();
    };

    const handleBlur = () => {
      activeDownCodes.clear();
      eventBridge.dispatchEvent(new FocusEvent('blur'));
    };

    const capturePassive: AddEventListenerOptions = {
      capture: true,
      passive: true,
      signal: ac.signal,
    };

    target.addEventListener('keydown', handleKeyDown, capturePassive);
    target.addEventListener('keyup', handleKeyUp, capturePassive);
    target.addEventListener('blur', handleBlur, capturePassive);
    target.addEventListener('focusin', handleWake, capturePassive);
    document.addEventListener('pointerdown', handleWake, capturePassive);
    document.addEventListener('visibilitychange', handleBlur, { signal: ac.signal });
  };

  const ensureInstance = (): Keyboard | null => {
    if (destroyed || !isTypingAudioSupported()) {
      onUnavailable?.();
      return null;
    }
    if (!keyboard) {
      try {
        const eventBridge = new EventTarget();
        const initialSwitch = resolveSafeSwitchId(currentPrefs.switchId);
        const initialVolume = clampTypingSoundVolume(currentPrefs.volume);
        keyboard = clackety({
          // clackety only invokes addEventListener on target; typing narrows EventTarget to HTMLElement
          target: eventBridge as unknown as HTMLElement,
          switch: initialSwitch,
          volume: initialVolume,
        });
        bridge = eventBridge;
        appliedSwitchId = initialSwitch;
        appliedVolume = initialVolume;
      } catch {
        onUnavailable?.();
        keyboard = null;
        bridge = null;
      }
    }
    return keyboard;
  };

  const applyPrefs = async (next: TypingSoundPrefs): Promise<void> => {
    if (destroyed) return;
    const safe = normalizeTypingSoundPrefs(next);
    currentPrefs = safe;

    if (!safe.enabled) {
      appliedEnabled = false;
      detachDomListeners();
      keyboard?.disable();
      return;
    }

    if (
      appliedEnabled &&
      keyboard?.enabled &&
      appliedSwitchId === safe.switchId &&
      appliedVolume === safe.volume
    ) {
      return;
    }

    const kb = ensureInstance();
    if (!kb || !bridge) return;

    try {
      if (appliedVolume !== safe.volume) {
        kb.setVolume(safe.volume);
        appliedVolume = safe.volume;
      }
      const nextSwitch = resolveSafeSwitchId(safe.switchId);
      const switchChanged = appliedSwitchId !== nextSwitch;
      if (switchChanged) {
        appliedSwitchId = nextSwitch;
        await kb.setSwitch(nextSwitch);
      }
      if (!destroyed && currentPrefs.enabled) {
        attachDomListeners(kb, bridge);
        if (!kb.enabled) {
          await kb.enable();
          appliedEnabled = true;
        } else {
          appliedEnabled = true;
          // Ensure pack is pre-decoded and AudioContext wakes cleanly after re-enable/switch
          await kb.preload();
          kb.resume();
        }
      }
    } catch {
      appliedEnabled = false;
      appliedSwitchId = null;
      appliedVolume = null;
      detachDomListeners();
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
        const targetSwitch = resolveSafeSwitchId(overrideSwitch ?? currentPrefs.switchId);
        if (appliedSwitchId !== targetSwitch) {
          appliedSwitchId = targetSwitch;
          await kb.setSwitch(targetSwitch);
        }
        const targetVol = clampTypingSoundVolume(currentPrefs.volume);
        if (appliedVolume !== targetVol) {
          kb.setVolume(targetVol);
          appliedVolume = targetVol;
        }
        kb.resume();
        await kb.play('Space', 'down');
      } catch {
        // Ignore gesture/autoplay rejection gracefully
      }
    },
    async destroy() {
      if (destroyed) return;
      destroyed = true;
      appliedEnabled = false;
      detachDomListeners();
      const inst = keyboard;
      keyboard = null;
      bridge = null;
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
