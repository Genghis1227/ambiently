import React, { useEffect, useRef } from 'react';
import { getTurnstileSiteKey, TURNSTILE_SCRIPT_URL } from '../../utils/turnstile';

interface TurnstileRenderOptions {
  sitekey: string;
  theme?: 'dark' | 'light' | 'auto';
  callback?: (token: string) => void;
  'expired-callback'?: () => void;
  'error-callback'?: () => void;
}

interface TurnstileApi {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let turnstileScriptPromise: Promise<TurnstileApi | null> | null = null;

function loadTurnstileScript(): Promise<TurnstileApi | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  if (window.turnstile) {
    return Promise.resolve(window.turnstile);
  }
  if (turnstileScriptPromise) {
    return turnstileScriptPromise;
  }

  turnstileScriptPromise = new Promise<TurnstileApi | null>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-ambiently-turnstile="1"]'
    );
    if (existing) {
      if (window.turnstile) {
        resolve(window.turnstile);
        return;
      }
      existing.addEventListener('load', () => resolve(window.turnstile ?? null), { once: true });
      existing.addEventListener(
        'error',
        () => {
          turnstileScriptPromise = null;
          resolve(null);
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = TURNSTILE_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.dataset.ambientlyTurnstile = '1';
    script.onload = () => resolve(window.turnstile ?? null);
    script.onerror = () => {
      turnstileScriptPromise = null;
      resolve(null);
    };
    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

export interface TurnstileWidgetProps {
  onToken: (token: string | null) => void;
  /** Increment to reset the widget after a single-use token is consumed */
  resetKey?: number;
  theme?: 'dark' | 'light' | 'auto';
  className?: string;
}

/**
 * Opt-in Cloudflare Turnstile challenge widget.
 * Renders nothing and loads no external script unless a site key is configured.
 */
export const TurnstileWidget: React.FC<TurnstileWidgetProps> = ({
  onToken,
  resetKey = 0,
  theme = 'dark',
  className = '',
}) => {
  const siteKey = getTurnstileSiteKey();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenRef = useRef(onToken);

  useEffect(() => {
    onTokenRef.current = onToken;
  }, [onToken]);

  useEffect(() => {
    if (!siteKey) return;
    let cancelled = false;

    void loadTurnstileScript().then((api) => {
      if (cancelled || !api || !containerRef.current) return;
      try {
        widgetIdRef.current = api.render(containerRef.current, {
          sitekey: siteKey,
          theme,
          callback: (token: string) => onTokenRef.current(token),
          'expired-callback': () => onTokenRef.current(null),
          'error-callback': () => onTokenRef.current(null),
        });
      } catch {
        onTokenRef.current(null);
      }
    });

    return () => {
      cancelled = true;
      const widgetId = widgetIdRef.current;
      widgetIdRef.current = null;
      if (widgetId && typeof window !== 'undefined' && window.turnstile) {
        try {
          window.turnstile.remove(widgetId);
        } catch {
          // Ignore teardown errors if DOM node was already removed
        }
      }
      onTokenRef.current(null);
    };
  }, [siteKey, theme]);

  useEffect(() => {
    if (!siteKey || resetKey === 0) return;
    const widgetId = widgetIdRef.current;
    if (widgetId && typeof window !== 'undefined' && window.turnstile) {
      try {
        window.turnstile.reset(widgetId);
      } catch {
        // Ignore reset errors
      }
    }
    onTokenRef.current(null);
  }, [siteKey, resetKey]);

  if (!siteKey) return null;

  return <div ref={containerRef} className={className} />;
};
