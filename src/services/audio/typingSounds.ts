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

function isEditorTypingTarget(
  eventTarget: EventTarget | null,
  paperEl: HTMLElement | Document
): boolean {
  if (!eventTarget) return false;
  if (eventTarget === paperEl) return true;
  if (eventTarget instanceof Node && paperEl.contains(eventTarget)) {
    return true;
  }
  // During Enter/Backspace block creation/deletion, focus briefly rests on body before rAF focuses the next block.
  if (
    eventTarget === document.body ||
    eventTarget === document.documentElement ||
    eventTarget === document
  ) {
    return !document.querySelector(
      '[role="dialog"]:not([aria-label="Script actions and reading settings"])'
    );
  }
  return false;
}

function shouldForwardKeyDown(
  ke: KeyboardEvent,
  paperEl: HTMLElement | Document
): boolean {
  if (!ke.code || ke.repeat || ke.isComposing) return false;
  if (ke.ctrlKey || ke.metaKey) return false;
  return isEditorTypingTarget(ke.target, paperEl);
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
 * Wraps `clackety` for an editor writing container using a passive capture EventTarget bridge:
 * - Preserves `clackety`'s native pressed/release pairing across intra-editor block transitions
 *   (avoids child-block `blur` wipes and ~16ms rAF `document.body` focus gaps on Enter/Backspace).
 * - Filters out Ctrl/Cmd shortcut chords while preserving all typing, Shift, Space, Enter, and Backspace cadence.
 * - Preloads switches, keeps `AudioContext` awake, and serializes async sync calls.
 */
export function createTypingSoundController(
  target: HTMLElement | Document,
  initial: TypingSoundPrefs,
  onUnavailable?: () => void
): TypingSoundController {
  const normalized = normalizeTypingSoundPrefs(initial);
  let latestPrefs = normalized;
  let keyboard: Keyboard | null = null;
  let bridge: EventTarget | null = null;
  let appliedEnabled = false;
  let appliedSwitchId: SwitchName | null = null;
  let appliedVolume: number | null = null;
  let activeDomAbort: AbortController | null = null;
  let opChain: Promise<void> = Promise.resolve();
  let destroyed = false;

  const detachDomListeners = () => {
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
      if (!shouldForwardKeyDown(ke, target)) return;
      eventBridge.dispatchEvent(
        new KeyboardEvent('keydown', {
          code: ke.code,
          repeat: false,
          isComposing: false,
        })
      );
    };

    // Always forward non-composing keyups so clackety pairs releases cleanly even if focus moved across blocks.
    const handleKeyUp = (e: Event) => {
      const ke = e as KeyboardEvent;
      if (!ke.code || ke.isComposing) return;
      eventBridge.dispatchEvent(
        new KeyboardEvent('keyup', {
          code: ke.code,
          isComposing: false,
        })
      );
    };

    const handlePointerWake = () => {
      kb.resume();
    };

    const handleFocusIn = (e: Event) => {
      if (isEditorTypingTarget(e.target, target)) {
        kb.resume();
      } else {
        eventBridge.dispatchEvent(new Event('blur'));
      }
    };

    const capturePassive: AddEventListenerOptions = {
      capture: true,
      passive: true,
      signal: ac.signal,
    };

    document.addEventListener('keydown', handleKeyDown, capturePassive);
    document.addEventListener('keyup', handleKeyUp, capturePassive);
    document.addEventListener('focusin', handleFocusIn, capturePassive);
    document.addEventListener('pointerdown', handlePointerWake, capturePassive);
  };

  const ensureInstance = (): Keyboard | null => {
    if (destroyed || !isTypingAudioSupported()) {
      onUnavailable?.();
      return null;
    }
    if (!keyboard) {
      try {
        const eventBridge = new EventTarget();
        const initialSwitch = resolveSafeSwitchId(latestPrefs.switchId);
        const initialVolume = clampTypingSoundVolume(latestPrefs.volume);
        keyboard = clackety({
          // clackety only calls addEventListener on target; typing narrows EventTarget to HTMLElement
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

  const runSync = async (): Promise<void> => {
    if (destroyed) return;
    const safe = latestPrefs;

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
      if (appliedSwitchId !== nextSwitch) {
        appliedSwitchId = nextSwitch;
        await kb.setSwitch(nextSwitch);
      }
      if (!destroyed && latestPrefs.enabled) {
        const enableTask = !kb.enabled ? kb.enable() : kb.preload();
        attachDomListeners(kb, bridge);
        await enableTask;
        if (!destroyed && latestPrefs.enabled) {
          appliedEnabled = true;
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

  const enqueueSync = (next: TypingSoundPrefs): Promise<void> => {
    latestPrefs = normalizeTypingSoundPrefs(next);
    opChain = opChain.then(() => runSync(), () => runSync());
    return opChain;
  };

  if (normalized.enabled) {
    void enqueueSync(normalized);
  }

  return {
    syncPrefs: enqueueSync,
    async previewSample(overrideSwitch?: string) {
      if (destroyed || !isTypingAudioSupported()) return;
      opChain = opChain.then(async () => {
        if (destroyed || !isTypingAudioSupported()) return;
        const kb = ensureInstance();
        if (!kb) return;
        try {
          const targetSwitch = resolveSafeSwitchId(overrideSwitch ?? latestPrefs.switchId);
          if (appliedSwitchId !== targetSwitch) {
            appliedSwitchId = targetSwitch;
            await kb.setSwitch(targetSwitch);
          }
          const targetVol = clampTypingSoundVolume(latestPrefs.volume);
          if (appliedVolume !== targetVol) {
            kb.setVolume(targetVol);
            appliedVolume = targetVol;
          }
          kb.resume();
          await kb.play('Space', 'down');
        } catch {
          // Ignore gesture/autoplay rejection gracefully
        }
      });
      return opChain;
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
