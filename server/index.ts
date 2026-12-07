import { AsyncLocalStorage } from 'node:async_hooks';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { pipeline } from 'node:stream';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

import {
  onRequestGet as handleIcal,
  onRequestPost as handleIcalPost,
} from '../functions/api/ical';
import { onRequestGet as handleRss } from '../functions/api/rss';
import {
  onRequestGet as handleGphotos,
  onRequestPost as handleGphotosPost,
} from '../functions/api/gphotos';
import {
  onRequestGet as handleGdrive,
  onRequestPost as handleGdrivePost,
} from '../functions/api/gdrive';
import { onRequestGet as handleReader } from '../functions/api/reader';
import { onRequestGet as handleWebProxy } from '../functions/api/web-proxy';
import { onRequestGet as handleMetadata } from '../functions/api/metadata';
import { onRequestGet as handleFinance } from '../functions/api/finance';
import { onRequestGet as handleSports } from '../functions/api/sports';
import { onRequestGet as handleDiscovery } from '../functions/api/discovery';
import {
  onRequestGet as handleHomelabGet,
  onRequestPost as handleHomelabPost,
} from '../functions/api/homelab';
import { isHomeNetworkName, setHomeNetworkGate } from '../functions/_shared/fetchExternal';
import { installAddressGuard } from './addressGuard';

type ApiHandler = (ctx: { request: Request }) => Promise<Response>;

const API_ROUTES: Record<string, ApiHandler> = {
  ical: handleIcal,
  rss: handleRss,
  gphotos: handleGphotos,
  gdrive: handleGdrive,
  reader: handleReader,
  'web-proxy': handleWebProxy,
  metadata: handleMetadata,
  finance: handleFinance,
  sports: handleSports,
  discovery: handleDiscovery,
  homelab: handleHomelabGet,
};

const API_POST_ROUTES: Record<string, ApiHandler> = {
  ical: handleIcalPost,
  gphotos: handleGphotosPost,
  gdrive: handleGdrivePost,
  homelab: handleHomelabPost,
};

const MAX_API_POST_BODY_BYTES = 64 * 1024;
const MAX_CONCURRENT_API_REQUESTS = 12;
const MAX_SERVER_CONNECTIONS = 128;

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
};

const COMPRESSIBLE_EXTENSIONS = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.json',
  '.webmanifest',
  '.svg',
  '.xml',
  '.txt',
]);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');

function getDistRoot(): string {
  return path.resolve(process.env.AMBIENTLY_DIST_DIR || path.join(projectRoot, 'dist'));
}

function readPackageVersion(): string {
  try {
    const pkgRaw = fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8');
    const parsed = JSON.parse(pkgRaw) as { version?: string };
    return parsed.version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

const APP_VERSION = readPackageVersion();
const gzipAsync = promisify(zlib.gzip);
const staticGzipCache = new Map<string, { etag: string; buf: Buffer }>();
const GZIP_API_MIN_BYTES = 1024;
const COMPRESSIBLE_API_MIME_RE = /^(?:application\/json|application\/xml|text\/)/i;

/**
 * Validates that an HTTP Host header matches a plain hostname[:port] or [ipv6][:port]
 * without userinfo (`@`), path separators, query strings, fragments, or whitespace.
 */
export function parseValidatedHostHeader(rawHost: string | undefined): string | null {
  const host = (rawHost || '').trim();
  if (!host || host.length > 255) return null;
  if (/[\s@/?#\\]/.test(host)) return null;
  if (!/^(\[[0-9a-fA-F:]+\]|[a-zA-Z0-9.-]+)(?::(\d{1,5}))?$/.test(host)) {
    return null;
  }
  const portMatch = host.match(/:(\d{1,5})$/);
  if (portMatch) {
    const port = Number(portMatch[1]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  }
  return host;
}

function parseAllowedHosts(allowedHostsRaw: string | undefined): string[] {
  return (allowedHostsRaw || '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

/** The name or address in a checked Host header, without the port ([::1] keeps its brackets). */
function hostnameWithoutPort(validHost: string): string {
  const normalizedHost = validHost.toLowerCase();
  return normalizedHost.startsWith('[')
    ? normalizedHost.replace(/\]:\d+$/, ']')
    : normalizedHost.replace(/:\d+$/, '');
}

/**
 * Checks optional `AMBIENTLY_ALLOWED_HOSTS` allowlist (comma-separated hostnames or host:port).
 */
export function isHostAllowedByEnv(validHost: string, allowedHostsRaw = process.env.AMBIENTLY_ALLOWED_HOSTS): boolean {
  const allowed = parseAllowedHosts(allowedHostsRaw);
  if (allowed.length === 0) return true;
  return allowed.includes(validHost.toLowerCase()) || allowed.includes(hostnameWithoutPort(validHost));
}

function isPublicDomainHostEntry(entry: string): boolean {
  const hostname = hostnameWithoutPort(entry);
  if (!hostname) return false;
  if (hostname.startsWith('[') || net.isIPv4(hostname)) return false;
  return !isHomeNetworkName(hostname);
}

export function hasPublicDomainInAllowedHosts(
  allowedHostsRaw = process.env.AMBIENTLY_ALLOWED_HOSTS
): boolean {
  return parseAllowedHosts(allowedHostsRaw).some(isPublicDomainHostEntry);
}

let warnedPublicLanRefusal = false;

/**
 * Whether an /api request that came in under this Host header may reach the home network when
 * AMBIENTLY_ALLOW_PRIVATE_FEEDS=true. A web page can point a name its owner controls at this server
 * (DNS rebinding), and the browser then lets that page read this server's answers. So unless
 * AMBIENTLY_ALLOWED_HOSTS lists the names this server answers to, or AMBIENTLY_API_KEY makes every
 * request carry a key such a page doesn't have, only names that nobody can own in public DNS count:
 * IP addresses, one-word names, and names like ambiently.local or pi.lan.
 *
 * When AMBIENTLY_ALLOWED_HOSTS contains a public domain (non-IP, non-home-network name), private
 * LAN reachability is refused unless AMBIENTLY_API_KEY is set or AMBIENTLY_UNSAFE_PUBLIC_LAN=true.
 */
export function mayReachHomeNetwork(
  validHost: string,
  allowedHostsRaw = process.env.AMBIENTLY_ALLOWED_HOSTS,
  apiKeyRaw = process.env.AMBIENTLY_API_KEY,
  unsafePublicLanRaw = process.env.AMBIENTLY_UNSAFE_PUBLIC_LAN
): boolean {
  const allowed = parseAllowedHosts(allowedHostsRaw);
  const hasApiKey = Boolean((apiKeyRaw || '').trim());
  const allowUnsafePublicLan = (unsafePublicLanRaw || '').trim().toLowerCase() === 'true';

  if (allowed.length > 0) {
    if (!isHostAllowedByEnv(validHost, allowedHostsRaw)) {
      return false;
    }
    if (allowed.some(isPublicDomainHostEntry) && !hasApiKey && !allowUnsafePublicLan) {
      if (process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS === 'true' && !warnedPublicLanRefusal) {
        warnedPublicLanRefusal = true;
        console.error(
          '[ambiently-security] Refusing AMBIENTLY_ALLOW_PRIVATE_FEEDS=true because AMBIENTLY_ALLOWED_HOSTS includes a public domain without AMBIENTLY_API_KEY. Set AMBIENTLY_API_KEY (recommended) or AMBIENTLY_UNSAFE_PUBLIC_LAN=true to explicitly opt in.'
        );
      }
      return false;
    }
    return true;
  }
  if (hasApiKey) return true;
  const hostname = hostnameWithoutPort(validHost);
  if (hostname.startsWith('[') || net.isIPv4(hostname)) return true;
  return isHomeNetworkName(hostname);
}

// For the /api request being handled: may it reach the home network? (mayReachHomeNetwork)
const homeNetworkScope = new AsyncLocalStorage<boolean>();
const MAX_GZIP_CACHE_ITEMS = 96;
const MAX_DYNAMIC_GZIP_BYTES = 2 * 1024 * 1024;
const FAST_GZIP_THRESHOLD_BYTES = 128 * 1024;
const ACCEPT_GZIP_RE = /\bgzip\b(?!\s*;\s*q\s*=\s*0(?:\.0+)?(?:\s*,|\s*$))/i;

function isLoopbackPeer(req: IncomingMessage): boolean {
  const peer = (req.socket?.remoteAddress || '').trim().toLowerCase();
  return peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1';
}

function isPrivateRfc1918Ipv4(ip: string): boolean {
  if (!net.isIPv4(ip)) return false;
  const parts = ip.split('.').map(Number);
  if (parts[0] === 10) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  return false;
}

function isUlaIpv6(ip: string): boolean {
  return net.isIPv6(ip) && /^f[cd][0-9a-f]{2}:/i.test(ip);
}

/**
 * Only trust forwarded proxy headers when the direct TCP peer is loopback, RFC1918/ULA private,
 * or explicitly listed in `AMBIENTLY_TRUSTED_PROXY_IPS`.
 */
export function isTrustedProxyPeer(
  remoteAddress: string | undefined,
  trustedProxyIpsRaw = process.env.AMBIENTLY_TRUSTED_PROXY_IPS
): boolean {
  const peer = (remoteAddress || '').trim().toLowerCase();
  if (!peer) return false;
  const ipv4 = peer.startsWith('::ffff:') ? peer.slice(7) : peer;
  if (peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1' || ipv4.startsWith('127.')) {
    return true;
  }
  if (isPrivateRfc1918Ipv4(ipv4) || isUlaIpv6(peer)) {
    return true;
  }
  const extraTrusted = (trustedProxyIpsRaw || '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  return extraTrusted.includes(peer) || extraTrusted.includes(ipv4);
}

export function applyCspFrameAncestorsOverride(
  cspValue: string,
  overrideRaw = process.env.AMBIENTLY_FRAME_ANCESTORS
): string {
  const trimmed = (overrideRaw || '').trim();
  if (!trimmed || /[;\r\n]/.test(trimmed)) {
    return cspValue;
  }
  if (/\bframe-ancestors\b/i.test(cspValue)) {
    return cspValue.replace(/\bframe-ancestors\s+[^;]+/i, `frame-ancestors ${trimmed}`);
  }
  return `${cspValue}; frame-ancestors ${trimmed}`;
}

export function buildHealthPayload(isLoopback: boolean): string {
  if (!isLoopback) {
    return JSON.stringify({ status: 'ok' });
  }
  return JSON.stringify({
    status: 'ok',
    version: APP_VERSION,
    uptimeSec: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
}

function appendVaryHeader(res: ServerResponse, token: string): void {
  const existing = res.getHeader('Vary');
  const rawList = Array.isArray(existing) ? existing.join(',') : String(existing || '');
  const tokens = rawList
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (!tokens.some((part) => part.toLowerCase() === token.toLowerCase())) {
    tokens.push(token);
  }
  res.setHeader('Vary', tokens.join(', '));
}

export function buildRuntimeConfigScript(): string {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  const turnstileSiteKey = (
    process.env.TURNSTILE_SITE_KEY ||
    process.env.VITE_TURNSTILE_SITE_KEY ||
    ''
  ).trim();

  const cfg: Record<string, string> = {};
  if (supabaseUrl && supabaseAnonKey) {
    cfg.supabaseUrl = supabaseUrl;
    cfg.supabaseAnonKey = supabaseAnonKey;
  }
  if (turnstileSiteKey) {
    cfg.turnstileSiteKey = turnstileSiteKey;
  }

  const safeJson = JSON.stringify(cfg).replace(/</g, '\\u003c');
  return `window.__AMBIENTLY_CONFIG__ = ${safeJson};\n`;
}

function getCacheControl(urlPathname: string): string {
  if (urlPathname.startsWith('/assets/')) {
    return 'public, max-age=31536000, immutable';
  }
  if (
    urlPathname === '/' ||
    urlPathname === '/index.html' ||
    urlPathname === '/sw.js' ||
    urlPathname === '/registerSW.js' ||
    urlPathname === '/version.json' ||
    urlPathname === '/manifest.webmanifest' ||
    /^\/workbox-[a-zA-Z0-9_-]+\.js$/.test(urlPathname)
  ) {
    return 'no-cache';
  }
  return 'public, max-age=3600';
}

// The response headers Cloudflare Pages sends from public/_headers (Content-Security-Policy,
// Permissions-Policy, HSTS...), so a self-hosted copy gets the same protection. Read from the build
// (dist/_headers), or from public/_headers when the build doesn't have it.
type HeaderRule = { pattern: string; headers: [string, string][] };
let headerRules: HeaderRule[] | null = null;

function parseHeadersFile(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      rules.push({ pattern: line.trim(), headers: [] });
    } else if (rules.length > 0) {
      const idx = line.indexOf(':');
      if (idx > 0) rules[rules.length - 1].headers.push([line.slice(0, idx).trim(), line.slice(idx + 1).trim()]);
    }
  }
  return rules;
}

function loadHeaderRules(): HeaderRule[] {
  if (headerRules) return headerRules;
  for (const file of [path.join(getDistRoot(), '_headers'), path.join(projectRoot, 'public', '_headers')]) {
    try {
      headerRules = parseHeadersFile(fs.readFileSync(file, 'utf8'));
      return headerRules;
    } catch {
      // Try the next place
    }
  }
  console.warn('[ambiently-server] No _headers file found; pages are served without a Content-Security-Policy.');
  headerRules = [];
  return headerRules;
}

function getTrustProxyMode(
  trustProxyEnv = process.env.AMBIENTLY_TRUST_PROXY
): 'false' | 'true' | 'cloudflare' {
  const normalized = (trustProxyEnv || '').trim().toLowerCase();
  if (normalized === 'cloudflare') return 'cloudflare';
  if (normalized === 'true') return 'true';
  return 'false';
}

function isTrustedProxyEnabled(): boolean {
  return getTrustProxyMode() !== 'false';
}

function firstHeaderValue(raw: string | string[] | undefined): string {
  return (Array.isArray(raw) ? raw[0] : raw || '').trim();
}

/**
 * Resolves the canonical client IP for rate limiting: ignores forwarded headers when untrusted
 * or when the TCP peer is not a trusted proxy (loopback, RFC1918/ULA, or AMBIENTLY_TRUSTED_PROXY_IPS),
 * reads rightmost X-Forwarded-For / X-Real-IP under `AMBIENTLY_TRUST_PROXY=true`, and trusts
 * `CF-Connecting-IP` only under `AMBIENTLY_TRUST_PROXY=cloudflare`.
 */
export function resolveClientIpFromRequest(
  req: IncomingMessage,
  trustProxyEnv = process.env.AMBIENTLY_TRUST_PROXY,
  trustedProxyIpsRaw = process.env.AMBIENTLY_TRUSTED_PROXY_IPS
): string {
  const mode = getTrustProxyMode(trustProxyEnv);
  const peerIp = (req.socket?.remoteAddress || '').trim() || 'local';
  if (mode === 'false' || !isTrustedProxyPeer(req.socket?.remoteAddress, trustedProxyIpsRaw)) {
    return peerIp;
  }
  if (mode === 'cloudflare') {
    const cfIp = firstHeaderValue(req.headers['cf-connecting-ip']);
    if (cfIp) return cfIp;
  }
  const rawXff = firstHeaderValue(req.headers['x-forwarded-for']);
  const rightmostXff = rawXff
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .at(-1);
  if (rightmostXff) return rightmostXff;
  const realIp = firstHeaderValue(req.headers['x-real-ip']);
  return realIp || peerIp;
}

export function isHttpsRequest(
  req?: IncomingMessage,
  trustProxyEnv = process.env.AMBIENTLY_TRUST_PROXY,
  trustedProxyIpsRaw = process.env.AMBIENTLY_TRUSTED_PROXY_IPS
): boolean {
  if ((req?.socket as { encrypted?: boolean } | undefined)?.encrypted) {
    return true;
  }
  if (getTrustProxyMode(trustProxyEnv) === 'false') {
    return false;
  }
  if (!isTrustedProxyPeer(req?.socket?.remoteAddress, trustedProxyIpsRaw)) {
    return false;
  }
  const rawProto = req?.headers['x-forwarded-proto'];
  const proto = Array.isArray(rawProto) ? rawProto.join(',') : String(rawProto || '');
  const rightmostProto = proto
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean)
    .at(-1);
  return rightmostProto === 'https';
}

function applySecurityHeaders(
  res: ServerResponse,
  urlPathname?: string,
  req?: IncomingMessage
): void {
  const httpsReq = isHttpsRequest(req);
  if (urlPathname) {
    for (const rule of loadHeaderRules()) {
      const p = rule.pattern;
      const matches =
        p === '/*' ||
        p === urlPathname ||
        (p.endsWith('/*') && urlPathname.startsWith(p.slice(0, -1)));
      if (matches) {
        for (const [name, value] of rule.headers) {
          const lowerName = name.toLowerCase();
          if (lowerName === 'strict-transport-security' && !httpsReq) {
            continue;
          }
          const finalValue =
            lowerName === 'content-security-policy'
              ? applyCspFrameAncestorsOverride(value)
              : value;
          res.setHeader(name, finalValue);
        }
      }
    }
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
}

function applyApiSecurityHeaders(res: ServerResponse): void {
  if (!res.hasHeader('X-Content-Type-Options')) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
  }
  if (!res.hasHeader('Referrer-Policy')) {
    res.setHeader('Referrer-Policy', 'no-referrer');
  }
  if (!res.hasHeader('X-Robots-Tag')) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  }
  if (res.statusCode >= 400 && !res.hasHeader('Cache-Control')) {
    res.setHeader('Cache-Control', 'private, no-store');
  }
  if ((process.env.AMBIENTLY_API_KEY || '').trim()) {
    const existingCc = String(res.getHeader('Cache-Control') || '');
    if (/\bpublic\b/i.test(existingCc)) {
      const downgraded = existingCc
        .replace(/\bpublic\b/gi, 'private')
        .replace(/,\s*s-maxage=\d+/gi, '')
        .replace(/\bs-maxage=\d+\s*,?\s*/gi, '')
        .trim();
      res.setHeader('Cache-Control', downgraded || 'private, no-store');
    }
  }
}

async function serveStaticFile(
  req: IncomingMessage,
  res: ServerResponse,
  filePath: string,
  urlPathname: string
): Promise<boolean> {
  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(filePath);
  } catch {
    return false;
  }
  if (!stat.isFile()) return false;

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl = getCacheControl(urlPathname);
  const etag = `W/"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;

  applySecurityHeaders(res, urlPathname, req);
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('ETag', etag);

  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304);
    res.end();
    return true;
  }

  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  const canGzip =
    COMPRESSIBLE_EXTENSIONS.has(ext) &&
    stat.size >= 1024 &&
    ACCEPT_GZIP_RE.test(acceptEncoding);

  if (canGzip) {
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('Content-Encoding', 'gzip');

    if (req.method === 'HEAD') {
      res.writeHead(200);
      res.end();
      return true;
    }

    const cached = staticGzipCache.get(filePath);
    let compressed: Buffer;
    if (cached && cached.etag === etag) {
      staticGzipCache.delete(filePath);
      staticGzipCache.set(filePath, cached);
      compressed = cached.buf;
    } else {
      const raw = await fs.promises.readFile(filePath);
      compressed = await gzipAsync(raw, { level: 6 });
      if (staticGzipCache.size >= MAX_GZIP_CACHE_ITEMS) {
        const oldest = staticGzipCache.keys().next().value;
        if (oldest !== undefined) staticGzipCache.delete(oldest);
      }
      staticGzipCache.set(filePath, { etag, buf: compressed });
    }

    res.setHeader('Content-Length', compressed.byteLength);
    res.writeHead(200);
    res.end(compressed);
    return true;
  }

  res.setHeader('Content-Length', stat.size);
  if (req.method === 'HEAD') {
    res.writeHead(200);
    res.end();
    return true;
  }

  res.writeHead(200);
  pipeline(fs.createReadStream(filePath), res, () => {});
  return true;
}

async function readBoundedRequestBody(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > maxBytes) {
      const tooLargeErr = new Error('Request payload too large.') as Error & { statusCode?: number };
      tooLargeErr.statusCode = 413;
      throw tooLargeErr;
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

async function handleApiRoute(
  req: IncomingMessage,
  res: ServerResponse,
  routeName: string
): Promise<void> {
  const method = (req.method || 'GET').toUpperCase();
  const getHandler = Object.hasOwn(API_ROUTES, routeName) ? API_ROUTES[routeName] : undefined;
  const postHandler = Object.hasOwn(API_POST_ROUTES, routeName)
    ? API_POST_ROUTES[routeName]
    : undefined;
  if (!getHandler && !postHandler) {
    applyApiSecurityHeaders(res);
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Not found' }));
    return;
  }

  const handler = method === 'POST' ? postHandler : method === 'GET' ? getHandler : undefined;
  if (!handler) {
    const allowedMethods = [getHandler ? 'GET' : '', postHandler ? 'POST' : ''].filter(Boolean).join(', ');
    applyApiSecurityHeaders(res);
    res.writeHead(405, {
      'Content-Type': 'application/json; charset=utf-8',
      Allow: allowedMethods || 'GET',
    });
    res.end(JSON.stringify({ error: 'Method Not Allowed' }));
    return;
  }

  try {
    const protocol = isHttpsRequest(req) ? 'https' : 'http';
    const rawHost = req.headers.host;
    const host = parseValidatedHostHeader(typeof rawHost === 'string' ? rawHost : undefined);
    if (!host) {
      applyApiSecurityHeaders(res);
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Bad Request: Invalid Host header' }));
      return;
    }
    if (!isHostAllowedByEnv(host)) {
      applyApiSecurityHeaders(res);
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Forbidden: Host is not in AMBIENTLY_ALLOWED_HOSTS' }));
      return;
    }
    let fullUrl: URL;
    try {
      const rawReqUrl = req.url || '/';
      const queryIdx = rawReqUrl.indexOf('?');
      const search = queryIdx >= 0 ? rawReqUrl.slice(queryIdx) : '';
      fullUrl = new URL(`/api/${routeName}${search}`, `${protocol}://${host}`);
    } catch {
      applyApiSecurityHeaders(res);
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Bad Request: Invalid Host or URL' }));
      return;
    }

    const trustProxy = isTrustedProxyEnabled() && isTrustedProxyPeer(req.socket?.remoteAddress);
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      const lower = key.toLowerCase();
      if (
        lower === 'cf-connecting-ip' ||
        lower === 'x-forwarded-for' ||
        lower === 'x-real-ip' ||
        (!trustProxy && lower === 'x-forwarded-proto')
      ) {
        continue;
      }
      if (typeof value === 'string') {
        headers.set(key, value);
      } else if (Array.isArray(value)) {
        headers.set(key, value.join(', '));
      }
    }
    headers.set('cf-connecting-ip', resolveClientIpFromRequest(req));

    const requestBody =
      method === 'POST' ? await readBoundedRequestBody(req, MAX_API_POST_BODY_BYTES) : undefined;
    const reqAbortController = new AbortController();
    const onClientClose = () => {
      if (!res.writableEnded) {
        reqAbortController.abort();
      }
    };
    res.on('close', onClientClose);
    let webResponse: Response;
    try {
      const webRequest = new Request(fullUrl, {
        method,
        headers,
        signal: reqAbortController.signal,
        ...(requestBody ? { body: new Uint8Array(requestBody) } : {}),
      });
      webResponse = await homeNetworkScope.run(mayReachHomeNetwork(host), () =>
        handler({ request: webRequest })
      );
    } finally {
      res.off('close', onClientClose);
    }

    res.statusCode = webResponse.status;
    webResponse.headers.forEach((val, key) => {
      res.setHeader(key, val);
    });
    applyApiSecurityHeaders(res);
    let bodyBuffer: Buffer<ArrayBufferLike> = Buffer.from(await webResponse.arrayBuffer());
    const contentType = (webResponse.headers.get('content-type') || '').trim();
    const hasEncoding = webResponse.headers.has('content-encoding');
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    if (
      !hasEncoding &&
      ACCEPT_GZIP_RE.test(acceptEncoding) &&
      bodyBuffer.byteLength >= GZIP_API_MIN_BYTES &&
      bodyBuffer.byteLength <= MAX_DYNAMIC_GZIP_BYTES &&
      COMPRESSIBLE_API_MIME_RE.test(contentType)
    ) {
      const gzipLevel = bodyBuffer.byteLength >= FAST_GZIP_THRESHOLD_BYTES ? 1 : 6;
      const compressed = await gzipAsync(bodyBuffer, { level: gzipLevel });
      if (compressed.byteLength < bodyBuffer.byteLength) {
        bodyBuffer = compressed;
        res.setHeader('Content-Encoding', 'gzip');
        appendVaryHeader(res, 'Accept-Encoding');
      }
    }
    res.setHeader('Content-Length', bodyBuffer.byteLength);
    res.end(bodyBuffer);
  } catch (err) {
    const statusCode =
      typeof (err as { statusCode?: unknown })?.statusCode === 'number'
        ? (err as { statusCode: number }).statusCode
        : 500;
    if (statusCode === 500) {
      console.error(`[ambiently-server] Error in /api/${routeName}:`, err);
    }
    if (!res.headersSent) {
      applyApiSecurityHeaders(res);
      res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
    }
    res.end(
      JSON.stringify({
        error: statusCode === 413 ? 'Payload Too Large' : 'Internal server error',
      })
    );
  }
}

export function createAmbientlyServer(): http.Server {
  installAddressGuard();
  setHomeNetworkGate(() => homeNetworkScope.getStore() ?? false);
  const activeDistRoot = getDistRoot();
  let inFlightApiRequests = 0;
  const server = http.createServer(async (req, res) => {
    const rawUrl = req.url || '/';
    let pathname = '/';
    try {
      pathname = decodeURIComponent(rawUrl.split('?')[0] || '/');
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    // 0. Global Host header & AMBIENTLY_ALLOWED_HOSTS guard (exempt loopback /api/health for Docker HEALTHCHECK)
    const isLoopbackHealthCheck = pathname === '/api/health' && isLoopbackPeer(req);
    if (!isLoopbackHealthCheck) {
      const rawHost = req.headers.host;
      const validHost = parseValidatedHostHeader(typeof rawHost === 'string' ? rawHost : undefined);
      if (!validHost) {
        applyApiSecurityHeaders(res);
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Bad Request: Invalid Host header' }));
        return;
      }
      if (!isHostAllowedByEnv(validHost)) {
        applyApiSecurityHeaders(res);
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Forbidden: Host is not in AMBIENTLY_ALLOWED_HOSTS' }));
        return;
      }
    }

    // 1. Container & Raspberry Pi Kiosk Healthcheck (full metadata only for loopback peers)
    if (pathname === '/api/health') {
      const payload = buildHealthPayload(isLoopbackPeer(req));
      applySecurityHeaders(res, pathname, req);
      applyApiSecurityHeaders(res);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Length': Buffer.byteLength(payload),
      });
      res.end(req.method === 'HEAD' ? undefined : payload);
      return;
    }

    // 2. Dynamic Runtime Config (/config.js) for zero-rebuild Docker Supabase configuration
    if (pathname === '/config.js') {
      const script = buildRuntimeConfigScript();
      applySecurityHeaders(res, pathname, req);
      res.writeHead(200, {
        'Content-Type': 'text/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Length': Buffer.byteLength(script),
      });
      res.end(req.method === 'HEAD' ? undefined : script);
      return;
    }

    // 3. Serverless Proxy Endpoints (/api/* and /functions/api/*) with in-flight concurrency semaphore
    const apiMatch = pathname.match(/^(?:\/functions)?\/api\/([a-z0-9-]+)$/);
    if (apiMatch) {
      if (inFlightApiRequests >= MAX_CONCURRENT_API_REQUESTS) {
        applyApiSecurityHeaders(res);
        res.writeHead(503, {
          'Content-Type': 'application/json; charset=utf-8',
          'Retry-After': '5',
          'Cache-Control': 'private, no-store',
        });
        res.end(JSON.stringify({ error: 'Server busy. Please retry shortly.' }));
        return;
      }
      inFlightApiRequests += 1;
      try {
        await handleApiRoute(req, res, apiMatch[1]);
      } finally {
        inFlightApiRequests = Math.max(0, inFlightApiRequests - 1);
      }
      return;
    }

    if (pathname.startsWith('/api/') || pathname.startsWith('/functions/')) {
      applyApiSecurityHeaders(res);
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'API endpoint not found' }));
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end('Method Not Allowed');
      return;
    }

    // 4. Static PWA Assets from dist/ with strict path-traversal guard
    const relativeTarget = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const resolvedPath = path.resolve(activeDistRoot, relativeTarget);
    if (resolvedPath !== activeDistRoot && !resolvedPath.startsWith(activeDistRoot + path.sep)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    if (await serveStaticFile(req, res, resolvedPath, pathname === '/' ? '/index.html' : pathname)) {
      return;
    }

    // 5. SPA Fallback to dist/index.html for client-side routes (skip missing explicit asset extensions)
    if (!path.extname(pathname)) {
      const indexHtmlPath = path.join(activeDistRoot, 'index.html');
      if (await serveStaticFile(req, res, indexHtmlPath, '/index.html')) {
        return;
      }
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  });
  server.headersTimeout = 15_000;
  server.requestTimeout = 30_000;
  server.keepAliveTimeout = 5_000;
  server.maxConnections = MAX_SERVER_CONNECTIONS;
  return server;
}

// Start listener when invoked directly as the server entry point
const isMainEntry =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainEntry) {
  const port = Number(process.env.PORT || 8080);
  const host = process.env.HOST || '0.0.0.0';
  const server = createAmbientlyServer();

  server.listen(port, host, () => {
    console.log(
      `🚀 Ambiently v${APP_VERSION} self-hosted server listening on http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`
    );
    if (
      process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS === 'true' &&
      hasPublicDomainInAllowedHosts(process.env.AMBIENTLY_ALLOWED_HOSTS) &&
      !process.env.AMBIENTLY_API_KEY?.trim() &&
      process.env.AMBIENTLY_UNSAFE_PUBLIC_LAN !== 'true'
    ) {
      console.error(
        '[ambiently-security] Refusing AMBIENTLY_ALLOW_PRIVATE_FEEDS=true because AMBIENTLY_ALLOWED_HOSTS includes a public domain without AMBIENTLY_API_KEY. Set AMBIENTLY_API_KEY (recommended) or AMBIENTLY_UNSAFE_PUBLIC_LAN=true to explicitly opt in.'
      );
    } else if (
      process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS === 'true' &&
      parseAllowedHosts(process.env.AMBIENTLY_ALLOWED_HOSTS).length === 0 &&
      !process.env.AMBIENTLY_API_KEY?.trim()
    ) {
      console.warn(
        '[ambiently-security] AMBIENTLY_ALLOW_PRIVATE_FEEDS=true: home network addresses work only when the dashboard is opened by its IP address, a one-word name, or a name ending in .local or .lan. To open it under another name, add that name to AMBIENTLY_ALLOWED_HOSTS.'
      );
    }
  });

  const shutdown = (signal: string) => {
    console.log(`\nReceived ${signal}, shutting down Ambiently server...`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}
