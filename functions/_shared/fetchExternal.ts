// Shared by the calendar, RSS and photo functions. They fetch an address that a user typed, so:
// - every address is checked before it is fetched, including each redirect, since a public page can
//   redirect to a private one
// - the wait and the size of the answer are capped, so one huge or slow feed can't tie up the function
// - requests from other websites are refused, so other sites can't use these functions for their visitors
// This module exports no request handler, so Pages doesn't make it a route.

export class ExternalFetchError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// Names that only mean something inside a home or office network
const PRIVATE_NAME_ENDINGS = ['localhost', 'local', 'internal', 'intranet', 'lan', 'home', 'localdomain', 'home.arpa'];

/** True for a one-word name or a name that ends in one of PRIVATE_NAME_ENDINGS: nobody can own one in public DNS. */
export function isHomeNetworkName(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return !host.includes('.') || PRIVATE_NAME_ENDINGS.some((end) => host === end || host.endsWith(`.${end}`));
}

// Loopback, "this network", link-local (cloud metadata), Alibaba IMDS, multicast and reserved — ALWAYS blocked even in LAN mode
const ALWAYS_BLOCKED_IPV4: [number, number][] = [
  [0x00000000, 8], [0x646464c8, 32], [0x7f000000, 8], [0xa9fe0000, 16],
  [0xc0000000, 24], [0xc0000200, 24], [0xc6120000, 15],
  [0xc6336400, 24], [0xcb007100, 24], [0xe0000000, 4], [0xf0000000, 4],
];

// RFC1918 LAN & Tailscale/CGNAT ranges — blocked on public deployments, optionally allowed in self-hosted LAN mode
const LAN_IPV4: [number, number][] = [
  [0x0a000000, 8], [0x64400000, 10], [0xac100000, 12], [0xc0a80000, 16],
];

function matchesIpv4Ranges(host: string, ranges: [number, number][]): boolean {
  const parts = host.split('.').map(Number);
  const value = ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
  return ranges.some(([base, bits]) => (value >>> (32 - bits)) === (base >>> (32 - bits)));
}

function isPrivateFeedsSettingOn(): boolean {
  return (
    typeof process !== 'undefined' &&
    typeof process.env !== 'undefined' &&
    process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS === 'true'
  );
}

// The self-hosted server sets this to say whether the request it is handling may reach the home
// network (server/index.ts). It says no when the dashboard was opened under a name that someone
// else could own: a web page on that name can point the name at this server (DNS rebinding) and
// then use the server to look around the home network.
let homeNetworkGate: (() => boolean) | null = null;

export function setHomeNetworkGate(gate: (() => boolean) | null): void {
  homeNetworkGate = gate;
}

/** Whether the request being handled may reach the home network. */
export function isHomeNetworkAllowed(): boolean {
  return isPrivateFeedsSettingOn() && (homeNetworkGate === null || homeNetworkGate());
}

/** True when AMBIENTLY_ALLOW_PRIVATE_FEEDS=true but the dashboard was opened under a name that isn't trusted. */
export function isHomeNetworkRefusedForHost(): boolean {
  return isPrivateFeedsSettingOn() && homeNetworkGate !== null && !homeNetworkGate();
}

export const HOME_NETWORK_HOST_HINT =
  'Home network addresses work only when the dashboard is opened by its IP address, a one-word name, or a name ending in .local or .lan. To open it under another name, add that name to AMBIENTLY_ALLOWED_HOSTS.';

function withHomeNetworkHint(message: string, allowPrivateNetwork: boolean, allowedHosts?: string[]): string {
  return allowPrivateNetwork && !allowedHosts && isHomeNetworkRefusedForHost()
    ? `${message} ${HOME_NETWORK_HOST_HINT}`
    : message;
}

/**
 * Throws unless the address is HTTPS on the public internet (and, if given, one of allowedHosts).
 * With allowPrivateNetwork, a self-hosted server that set AMBIENTLY_ALLOW_PRIVATE_FEEDS=true may
 * also reach home-network calendar and RSS servers. Only the calendar and RSS functions ask for it,
 * so the web preview, reader and link previews never reach the home network.
 */
export function checkPublicHttpsUrl(raw: string, allowedHosts?: string[], allowPrivateNetwork: boolean = false): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ExternalFetchError('Malformed URL.', 400);
  }

  const allowLan = allowPrivateNetwork && !allowedHosts && isHomeNetworkAllowed();
  const homeNetworkRefusal = (message: string) =>
    new ExternalFetchError(withHomeNetworkHint(message, allowPrivateNetwork, allowedHosts), 400);
  if (url.protocol !== 'https:' && !(allowLan && url.protocol === 'http:')) {
    throw url.protocol === 'http:'
      ? homeNetworkRefusal('Only HTTPS addresses are allowed.')
      : new ExternalFetchError('Only HTTPS addresses are allowed.', 400);
  }

  // The URL parser has already turned forms like 2130706433 or 0x7f.1 into dotted IPv4
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (allowedHosts && !allowedHosts.includes(host)) {
    throw new ExternalFetchError(`Only ${allowedHosts.join(', ')} addresses are allowed.`, 400);
  }
  if (host.startsWith('[')) {
    throw new ExternalFetchError('IP addresses are not allowed. Use the server name instead.', 400);
  }
  if (host === 'localhost' || host.endsWith('.localhost')) {
    throw new ExternalFetchError('Private or internal network addresses are not allowed.', 400);
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    if (matchesIpv4Ranges(host, ALWAYS_BLOCKED_IPV4)) {
      throw new ExternalFetchError('Private or internal network addresses are not allowed.', 400);
    }
    if (!allowLan && matchesIpv4Ranges(host, LAN_IPV4)) {
      throw homeNetworkRefusal('Private or internal network addresses are not allowed.');
    }
  } else if (!allowLan && isHomeNetworkName(host)) {
    throw homeNetworkRefusal('Private or internal network addresses are not allowed.');
  }
  return url;
}

const MAX_TRACKED_CLIENT_KEYS = 2048;
const rateLimitBuckets = new Map<string, { windowStartMs: number; count: number }>();

function getClientIp(request: Request): string {
  const cfIp = (request.headers.get('CF-Connecting-IP') || '').trim();
  if (cfIp) return cfIp;
  const xff = request.headers.get('X-Forwarded-For') || '';
  const rightmost = xff.split(',').at(-1)?.trim();
  if (rightmost) return rightmost;
  return 'local';
}

function timingSafeEqualUtf8(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const len = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < len; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

function extractCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    if (part.slice(0, eq).trim() === name) {
      const rawVal = part.slice(eq + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return null;
}

/** Resets in-memory API rate limit buckets (intended for automated tests). */
export function resetApiRateLimitsForTests(): void {
  rateLimitBuckets.clear();
}

/**
 * Enforces an optional shared-secret API key (`AMBIENTLY_API_KEY`) when configured on a
 * self-hosted server via `X-Ambiently-Key`, `Authorization: Bearer <key>`, or `ambiently_api_key` cookie.
 */
export function verifyOptionalServerApiKey(request: Request): Response | null {
  const configuredKey =
    typeof process !== 'undefined' && typeof process.env !== 'undefined'
      ? (process.env.AMBIENTLY_API_KEY || '').trim()
      : '';
  if (!configuredKey) return null;

  const headerKey = (request.headers.get('X-Ambiently-Key') || '').trim();
  const authHeader = (request.headers.get('Authorization') || '').trim();
  const bearerKey = /^Bearer\s+/i.test(authHeader)
    ? authHeader.replace(/^Bearer\s+/i, '').trim()
    : '';
  const cookieKey = (extractCookieValue(request.headers.get('Cookie'), 'ambiently_api_key') || '').trim();
  const supplied = headerKey || bearerKey || cookieKey;

  if (!supplied || !timingSafeEqualUtf8(supplied, configuredKey)) {
    const rateLimited = checkApiRateLimit(request, 'api-key-auth-fail', 20, 60_000);
    if (rateLimited) return rateLimited;
    return new Response(JSON.stringify({ error: 'Valid server API key required.' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
    });
  }
  return null;
}

/** Bounded per-IP sliding-window rate limiter across proxy endpoints. */
export function checkApiRateLimit(
  request: Request,
  bucket: string,
  maxRequests: number = 120,
  windowMs: number = 60_000
): Response | null {
  const key = `${bucket}:${getClientIp(request)}`;
  const now = Date.now();
  const existing = rateLimitBuckets.get(key);

  if (!existing || now - existing.windowStartMs >= windowMs) {
    if (rateLimitBuckets.has(key)) {
      rateLimitBuckets.delete(key);
    } else if (rateLimitBuckets.size >= MAX_TRACKED_CLIENT_KEYS) {
      const oldestKey = rateLimitBuckets.keys().next().value;
      if (oldestKey !== undefined) rateLimitBuckets.delete(oldestKey);
    }
    rateLimitBuckets.set(key, { windowStartMs: now, count: 1 });
    return null;
  }

  existing.count += 1;
  if (existing.count > maxRequests) {
    return new Response(JSON.stringify({ error: 'Too many requests. Please slow down.' }), {
      status: 429,
      headers: {
        'Content-Type': 'application/json',
        'Retry-After': '60',
        'Cache-Control': 'private, no-store',
      },
    });
  }
  return null;
}

export interface RefuseOtherSitesOptions {
  maxRequestsPerMinute?: number;
  bucket?: string;
}

/** A 401/403/429 response if unauthorized, cross-site, or rate-limited; otherwise null. */
export function refuseOtherSites(
  request: Request,
  options?: RefuseOtherSitesOptions
): Response | null {
  const keyError = verifyOptionalServerApiKey(request);
  if (keyError) return keyError;

  if (request.headers.get('Sec-Fetch-Site') === 'cross-site') {
    return new Response(JSON.stringify({ error: 'Requests from other websites are not allowed.' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
    });
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(request.url);
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid request URL.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
    });
  }

  const origin = request.headers.get('Origin');
  if (origin !== null) {
    const method = (request.method || 'GET').toUpperCase();
    const expectedOrigin = parsedUrl.origin;
    if (origin !== expectedOrigin) {
      const errorMsg =
        method !== 'GET' && method !== 'HEAD'
          ? 'Cross-origin state-changing requests are not allowed.'
          : 'Requests from other websites are not allowed.';
      return new Response(JSON.stringify({ error: errorMsg }), {
        status: 403,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
      });
    }
  }

  const globalLimited = checkApiRateLimit(request, 'global-api', 240, 60_000);
  if (globalLimited) return globalLimited;

  let normalizedBucketPath = parsedUrl.pathname;
  try {
    normalizedBucketPath = decodeURIComponent(normalizedBucketPath);
  } catch {
    // keep raw pathname if malformed percent-encoding
  }
  normalizedBucketPath =
    normalizedBucketPath
      .toLowerCase()
      .replace(/^\/functions(?=\/api\/)/, '')
      .replace(/\/+$/, '') || '/';

  return checkApiRateLimit(
    request,
    options?.bucket || normalizedBucketPath,
    options?.maxRequestsPerMinute ?? 120,
    60_000
  );
}

export interface ExternalFetchOptions {
  maxBytes: number;
  timeoutMs?: number;
  maxRedirects?: number;
  allowedHosts?: string[];
  /** Calendar and RSS feeds only: see checkPublicHttpsUrl */
  allowPrivateNetwork?: boolean;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  responseType?: 'text' | 'bytes';
  signal?: AbortSignal;
}

export interface ExternalFetchResult {
  ok: boolean;
  status: number;
  statusText: string;
  url: string; // the address the answer finally came from
  text: string; // empty unless ok and responseType !== 'bytes'
  bytes?: Uint8Array; // populated when ok and responseType === 'bytes'
  contentType?: string;
  canEmbedDirectly?: boolean; // true if no X-Frame-Options or CSP frame-ancestors header blocks iframes
  etag?: string;
  lastModified?: string;
  retryAfterSeconds?: number;
}

function parseRetryAfterSeconds(headerVal: string | null): number | undefined {
  if (!headerVal) return undefined;
  const trimmed = headerVal.trim();
  if (!trimmed) return undefined;
  const numeric = Number(trimmed);
  if (Number.isFinite(numeric) && numeric >= 0) {
    return Math.min(3600, Math.max(60, Math.round(numeric)));
  }
  const parsedDate = Date.parse(trimmed);
  if (!Number.isNaN(parsedDate)) {
    const deltaSec = Math.round((parsedDate - Date.now()) / 1000);
    if (deltaSec > 0) {
      return Math.min(3600, Math.max(60, deltaSec));
    }
  }
  return undefined;
}

async function readCappedBytes(
  res: Response,
  maxBytes: number,
  signal: AbortSignal
): Promise<Uint8Array> {
  const tooBig = () =>
    new ExternalFetchError(`The answer is larger than ${Math.round(maxBytes / 1024 / 1024)} MB.`, 502);
  const declared = Number(res.headers.get('Content-Length'));
  if (declared > maxBytes) {
    await res.body?.cancel();
    throw tooBig();
  }
  if (!res.body) return new Uint8Array(0);

  const reader = res.body.getReader();
  // Stop reading when time runs out, even if this runtime doesn't end the body on abort
  const stop = () => {
    reader.cancel().catch(() => {});
  };
  signal.addEventListener('abort', stop);
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (signal.aborted) throw new Error('aborted');
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw tooBig();
      }
      chunks.push(value);
    }
  } finally {
    signal.removeEventListener('abort', stop);
  }
  const all = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return all;
}

export function encodeBytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

// checkPublicHttpsUrl only sees the name in the address. On Cloudflare that's enough, because a
// Worker can't reach private addresses. A self-hosted server can, and a public name can point at
// 127.0.0.1 or a home-network device (127.0.0.1.nip.io does). So the self-hosted server hands in a
// fetch that checks the address each connection really goes to (server/addressGuard.ts).
type GuardedFetch = (url: string, init: RequestInit) => Promise<Response>;
let guardedFetchPublic: GuardedFetch | null = null;
let guardedFetchPrivateAllowed: GuardedFetch | null = null;

/** Error code a guarded fetch's connection fails with when the address it resolved to isn't allowed. */
export const BLOCKED_ADDRESS_CODE = 'EAMBIENTLY_BLOCKED_ADDRESS';

export function setGuardedFetch(fetches: { publicOnly: GuardedFetch; privateAllowed: GuardedFetch } | null): void {
  guardedFetchPublic = fetches?.publicOnly ?? null;
  guardedFetchPrivateAllowed = fetches?.privateAllowed ?? null;
}

function isBlockedAddressError(err: unknown): boolean {
  for (let e: any = err, depth = 0; e && depth < 5; e = e.cause, depth++) {
    if (e.code === BLOCKED_ADDRESS_CODE) return true;
  }
  return false;
}

export function isPrivateOrHomeTargetUrl(url: URL): boolean {
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    return matchesIpv4Ranges(host, LAN_IPV4);
  }
  return isHomeNetworkName(host);
}

/** Thrown when the caller's AbortSignal cancels an in-flight external fetch (distinct from an upstream 504 timeout). */
export class ExternalFetchAbortError extends Error {
  readonly status = 499;
  constructor(message = 'Request cancelled by client.') {
    super(message);
    this.name = 'ExternalFetchAbortError';
  }
}

/** Fetches an address a user chose, following redirects only to addresses that pass the same check. */
export async function fetchExternal(rawUrl: string, options: ExternalFetchOptions): Promise<ExternalFetchResult> {
  const { maxBytes, timeoutMs = 10_000, maxRedirects = 5, allowedHosts, signal: externalSignal } = options;
  const allowPrivateNetwork = Boolean(options.allowPrivateNetwork);
  let url = checkPublicHttpsUrl(rawUrl, allowedHosts, allowPrivateNetwork);
  const initialAllowsLan = allowPrivateNetwork && !allowedHosts && isHomeNetworkAllowed();
  // Only allow private/LAN socket resolution when the target URL itself is a private RFC1918/CGNAT IP
  // or home-network name — so a public domain can never resolve to a LAN IP on hop 0 or via 302.
  const allowPrivateForTarget = initialAllowsLan && isPrivateOrHomeTargetUrl(url);
  let allowLanForHop = allowPrivateForTarget;
  let method = options.method || 'GET';
  let body = options.body;

  const controller = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      throw new ExternalFetchAbortError();
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    for (let hop = 0; ; hop++) {
      const doFetch: GuardedFetch = (allowLanForHop ? guardedFetchPrivateAllowed : guardedFetchPublic) ?? fetch;
      const res = await doFetch(url.toString(), {
        method,
        body,
        headers: options.headers,
        redirect: 'manual',
        signal: controller.signal,
      });

      const location = res.headers.get('Location');
      if (res.status >= 300 && res.status < 400 && location) {
        await res.body?.cancel();
        if (hop >= maxRedirects) {
          throw new ExternalFetchError('Too many redirects.', 502);
        }
        try {
          url = checkPublicHttpsUrl(
            new URL(location, url).toString(),
            allowedHosts,
            allowPrivateForTarget
          );
        } catch (err) {
          throw new ExternalFetchError(`Redirected to an address that isn't allowed: ${(err as Error).message}`, 502);
        }
        allowLanForHop = allowPrivateForTarget && isPrivateOrHomeTargetUrl(url);
        // Like a browser, follow a redirect with a plain GET
        method = 'GET';
        body = undefined;
        continue;
      }

      const etag = (res.headers.get('etag') || '').trim() || undefined;
      const lastModified = (res.headers.get('last-modified') || '').trim() || undefined;
      const retryAfterSeconds = parseRetryAfterSeconds(res.headers.get('retry-after'));

      if (!res.ok) {
        await res.body?.cancel();
        return {
          ok: false,
          status: res.status,
          statusText: res.statusText,
          url: url.toString(),
          text: '',
          etag,
          lastModified,
          retryAfterSeconds,
        };
      }
      const xfo = (res.headers.get('x-frame-options') || '').trim();
      const csp = (res.headers.get('content-security-policy') || '').trim();
      const contentType = (res.headers.get('content-type') || '').trim() || undefined;
      const hasFrameBlock = Boolean(xfo) || /frame-ancestors/i.test(csp);
      const rawBytes = await readCappedBytes(res, maxBytes, controller.signal);
      const isBinary = options.responseType === 'bytes';
      return {
        ok: true,
        status: res.status,
        statusText: res.statusText,
        url: url.toString(),
        text: isBinary ? '' : new TextDecoder().decode(rawBytes),
        ...(isBinary ? { bytes: rawBytes } : {}),
        contentType,
        canEmbedDirectly: !hasFrameBlock,
        etag,
        lastModified,
        retryAfterSeconds,
      };
    }
  } catch (err) {
    if (err instanceof ExternalFetchError) throw err;
    if (isBlockedAddressError(err)) {
      throw new ExternalFetchError(
        withHomeNetworkHint('Private or internal network addresses are not allowed.', allowPrivateNetwork, allowedHosts),
        400
      );
    }
    if (controller.signal.aborted) {
      if (timedOut) {
        throw new ExternalFetchError(`No answer within ${Math.round(timeoutMs / 1000)} seconds.`, 504);
      }
      throw new ExternalFetchAbortError();
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

/** The JSON error response for an ExternalFetchError, or null for any other error. */
export function externalFetchErrorResponse(err: unknown): Response | null {
  if (!(err instanceof ExternalFetchError)) return null;
  return new Response(JSON.stringify({ error: err.message }), {
    status: err.status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
  });
}
