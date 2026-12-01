import { useEffect, useRef, useSyncExternalStore } from 'react';

interface UseIdleCursorOptions {
  enabled?: boolean;
  timeoutMs?: number;
  nightModeTimeoutMs?: number;
  isNightMode?: boolean;
}

const SUPPRESSED_TITLE_ATTR = 'data-idle-suppressed-title';

let isIdleCursorHidden = false;
const idleCursorListeners = new Set<() => void>();

function subscribeIdleCursorHidden(callback: () => void): () => void {
  idleCursorListeners.add(callback);
  return () => {
    idleCursorListeners.delete(callback);
  };
}

function setIdleCursorHiddenStore(next: boolean): void {
  if (isIdleCursorHidden === next) return;
  isIdleCursorHidden = next;
  for (const listener of idleCursorListeners) {
    listener();
  }
}

/**
 * Reactive boolean reflecting whether the idle-cursor auto-hide layer is currently hiding the pointer.
 */
export function useIsCursorHidden(): boolean {
  return useSyncExternalStore(
    subscribeIdleCursorHidden,
    () => isIdleCursorHidden,
    () => false
  );
}

/**
 * Stashes an element's native `title` attribute into `data-idle-suppressed-title` and removes
 * `title` so Chromium cannot paint or retain a native hover tooltip while the cursor is hidden.
 */
export function suppressElementTooltip(el: Element): void {
  if (!el.hasAttribute('title')) return;
  const val = el.getAttribute('title');
  if (val !== null) {
    el.setAttribute(SUPPRESSED_TITLE_ATTR, val);
    el.removeAttribute('title');
  }
}

export function suppressDocumentTooltips(root: ParentNode): void {
  const targets = root.querySelectorAll('[title]');
  for (const el of targets) {
    suppressElementTooltip(el);
  }
}

export function restoreDocumentTooltips(root: ParentNode): void {
  const targets = root.querySelectorAll(`[${SUPPRESSED_TITLE_ATTR}]`);
  for (const el of targets) {
    const saved = el.getAttribute(SUPPRESSED_TITLE_ATTR);
    if (saved !== null && !el.hasAttribute('title')) {
      el.setAttribute('title', saved);
    }
    el.removeAttribute(SUPPRESSED_TITLE_ATTR);
  }
}

export interface IdleCursorWakeDecision {
  shouldRestoreDom: boolean;
  shouldResetTimer: boolean;
}

/**
 * Pure wake/throttle evaluator for pointer activity: only triggers DOM tooltip restoration
 * when transitioning out of hidden state, and coalesces idle timer resets while already awake
 * so high-rate pointer motion causes zero layout/DOM scan churn.
 */
export function shouldWakeOrThrottleIdleCursor(params: {
  isCurrentlyHidden: boolean;
  hasClassOnRoot: boolean;
  hasObserver: boolean;
  nowMs: number;
  lastResetMs: number;
  throttleMs?: number;
}): IdleCursorWakeDecision {
  const wasHidden =
    params.isCurrentlyHidden || params.hasClassOnRoot || params.hasObserver;
  const throttleWindow = params.throttleMs ?? 200;
  return {
    shouldRestoreDom: wasHidden,
    shouldResetTimer: wasHidden || params.nowMs - params.lastResetMs >= throttleWindow,
  };
}

/**
 * Defers auto-hiding the cursor outside Night Mode whenever an interactive modal/dialog
 * is open so users browsing pickers or forms never lose their pointer.
 */
export function shouldDeferIdleCursorHide(
  root: Pick<Document, 'querySelector'> | null | undefined,
  isNightMode: boolean
): boolean {
  if (isNightMode || !root) return false;
  return Boolean(root.querySelector('[role="dialog"], [aria-modal="true"]'));
}

/**
 * useIdleCursor
 *
 * Automatically hides the mouse cursor across the entire viewport after a period
 * of user inactivity, designed specifically for wall-mounted smart displays and ambient kiosks.
 *
 * - In Night Mode, the cursor hides immediately and stays hidden even during OLED pixel-shifts
 *   or background widget DOM refreshes.
 * - Filters out synthetic Chromium `mousemove`/`pointermove` events where the pointer coordinates
 *   have not physically moved (preventing clock ticks or layout updates from waking the cursor).
 * - Suppresses native browser `[title]` hover tooltips while hidden so rotating tiles or layout
 *   refreshes underneath a parked invisible pointer never pop up OS tooltips on kiosk screens.
 */
export function useIdleCursor({
  enabled = true,
  timeoutMs = 3000,
  nightModeTimeoutMs = 800,
  isNightMode = false,
}: UseIdleCursorOptions = {}) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastMousePosRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const active = enabled || isNightMode;
    if (!active) {
      document.documentElement.classList.remove('idle-cursor-hidden');
      restoreDocumentTooltips(document);
      setIdleCursorHiddenStore(false);
      return;
    }

    const currentTimeout = isNightMode ? nightModeTimeoutMs : timeoutMs;
    let observer: MutationObserver | null = null;
    let lastTimerResetMs = 0;

    const attachTooltipObserver = () => {
      if (observer || typeof MutationObserver === 'undefined') return;
      observer = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          if (mutation.type === 'attributes' && mutation.attributeName === 'title') {
            const target = mutation.target as Element;
            if (target.nodeType === 1 && target.hasAttribute('title')) {
              suppressElementTooltip(target);
            }
          } else if (mutation.type === 'childList') {
            for (const node of mutation.addedNodes) {
              if (node.nodeType !== 1) continue;
              const el = node as Element;
              suppressElementTooltip(el);
              if (typeof el.querySelectorAll === 'function') {
                suppressDocumentTooltips(el);
              }
            }
          }
        }
      });
      observer.observe(document.documentElement, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['title'],
      });
    };

    const hideCursor = () => {
      document.documentElement.classList.add('idle-cursor-hidden');
      suppressDocumentTooltips(document);
      attachTooltipObserver();
      setIdleCursorHiddenStore(true);
    };

    const forceShowCursor = () => {
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      document.documentElement.classList.remove('idle-cursor-hidden');
      restoreDocumentTooltips(document);
      setIdleCursorHiddenStore(false);
    };

    const scheduleHideTimer = () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }

      timerRef.current = setTimeout(() => {
        if (shouldDeferIdleCursorHide(document, isNightMode)) {
          if (
            isIdleCursorHidden ||
            document.documentElement.classList.contains('idle-cursor-hidden')
          ) {
            forceShowCursor();
          }
          scheduleHideTimer();
          return;
        }
        hideCursor();
      }, currentTimeout);
    };

    const resetTimer = () => {
      const nowMs = Date.now();
      const decision = shouldWakeOrThrottleIdleCursor({
        isCurrentlyHidden: isIdleCursorHidden,
        hasClassOnRoot: document.documentElement.classList.contains('idle-cursor-hidden'),
        hasObserver: observer !== null,
        nowMs,
        lastResetMs: lastTimerResetMs,
      });

      if (decision.shouldRestoreDom) {
        forceShowCursor();
      }
      if (!decision.shouldResetTimer) {
        return;
      }
      lastTimerResetMs = nowMs;
      scheduleHideTimer();
    };

    // When Night Mode engages, hide cursor immediately without waiting for mouse movement
    if (isNightMode) {
      if (timerRef.current) clearTimeout(timerRef.current);
      hideCursor();
    } else {
      resetTimer();
    }

    const handleMove = (e: MouseEvent | PointerEvent) => {
      const prev = lastMousePosRef.current;
      if (prev) {
        const dist = Math.hypot(e.clientX - prev.x, e.clientY - prev.y);
        // Ignore synthetic browser hit-test move events caused by DOM re-renders / pixel shifts
        if (dist < 4) {
          return;
        }
      }
      lastMousePosRef.current = { x: e.clientX, y: e.clientY };
      resetTimer();
    };

    const handleDiscreteActivity = () => {
      resetTimer();
    };

    const moveEvent =
      typeof window !== 'undefined' && 'PointerEvent' in window ? 'pointermove' : 'mousemove';
    const downEvent =
      typeof window !== 'undefined' && 'PointerEvent' in window ? 'pointerdown' : 'mousedown';
    const listenerOpts = { capture: true, passive: true } as const;

    window.addEventListener(moveEvent, handleMove, listenerOpts);
    window.addEventListener(downEvent, handleDiscreteActivity, listenerOpts);
    window.addEventListener('touchstart', handleDiscreteActivity, listenerOpts);
    window.addEventListener('wheel', handleDiscreteActivity, listenerOpts);
    window.addEventListener('keydown', handleDiscreteActivity, listenerOpts);

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      window.removeEventListener(moveEvent, handleMove, true);
      window.removeEventListener(downEvent, handleDiscreteActivity, true);
      window.removeEventListener('touchstart', handleDiscreteActivity, true);
      window.removeEventListener('wheel', handleDiscreteActivity, true);
      window.removeEventListener('keydown', handleDiscreteActivity, true);
      forceShowCursor();
    };
  }, [enabled, timeoutMs, nightModeTimeoutMs, isNightMode]);
}
