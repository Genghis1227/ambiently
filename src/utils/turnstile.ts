export const TURNSTILE_SCRIPT_URL =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

interface AmbientlyRuntimeConfig {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  turnstileSiteKey?: string;
}

/**
 * Resolves the optional Cloudflare Turnstile site key from runtime `/config.js`
 * (`window.__AMBIENTLY_CONFIG__.turnstileSiteKey`) or build-time `VITE_TURNSTILE_SITE_KEY`.
 * Returns an empty string when Turnstile is not configured so zero-config/CI/local flows stay seamless.
 */
export function getTurnstileSiteKey(): string {
  const runtimeKey =
    typeof window !== 'undefined'
      ? (window as unknown as { __AMBIENTLY_CONFIG__?: AmbientlyRuntimeConfig }).__AMBIENTLY_CONFIG__
          ?.turnstileSiteKey
      : undefined;

  if (typeof runtimeKey === 'string' && runtimeKey.trim()) {
    return runtimeKey.trim();
  }

  const envKey = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_TURNSTILE_SITE_KEY;
  if (typeof envKey === 'string' && envKey.trim()) {
    return envKey.trim();
  }

  return '';
}

export function isTurnstileEnabled(): boolean {
  return getTurnstileSiteKey().length > 0;
}
