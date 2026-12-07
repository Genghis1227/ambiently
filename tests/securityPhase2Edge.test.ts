import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import {
  applyCspFrameAncestorsOverride,
  buildHealthPayload,
  createAmbientlyServer,
  isHttpsRequest,
  isTrustedProxyPeer,
  mayReachHomeNetwork,
  resolveClientIpFromRequest,
} from '../server/index';
import {
  fetchExternal,
  isPrivateOrHomeTargetUrl,
  refuseOtherSites,
  resetApiRateLimitsForTests,
  setGuardedFetch,
  setHomeNetworkGate,
} from '../functions/_shared/fetchExternal';
import { onRequestPost as homelabPost } from '../functions/api/homelab';
import { onRequestGet as icalGet } from '../functions/api/ical';
import { onRequestGet as readerGet } from '../functions/api/reader';
import { extractMetadataFromHtml } from '../functions/api/metadata';
import { onRequestGet as rssGet } from '../functions/api/rss';
import { onRequestGet as webProxyGet } from '../functions/api/web-proxy';
import { onRequestGet as financeGet, resetFinanceCacheForTests } from '../functions/api/finance';
import { onRequestGet as sportsGet } from '../functions/api/sports';

function makeMockReq(
  remoteAddress: string | undefined,
  headers: Record<string, string> = {},
  encrypted = false
): IncomingMessage {
  return {
    headers,
    socket: {
      remoteAddress,
      encrypted,
    },
  } as unknown as IncomingMessage;
}

describe('Phase 2 server hardening (server/index.ts)', () => {
  it('refuses LAN reachability when AMBIENTLY_ALLOWED_HOSTS contains a public domain without API key or unsafe opt-in', () => {
    assert.equal(mayReachHomeNetwork('dash.example.com', 'dash.example.com', '', ''), false);
    assert.equal(mayReachHomeNetwork('ambiently.local', 'ambiently.local, dash.example.com', '', ''), false);
    assert.equal(mayReachHomeNetwork('dash.example.com', 'dash.example.com', 'secret-api-key', ''), true);
    assert.equal(mayReachHomeNetwork('dash.example.com', 'dash.example.com', '', 'true'), true);
    assert.equal(mayReachHomeNetwork('ambiently.local', 'ambiently.local, 192.168.1.20', '', ''), true);
  });

  it('only trusts forwarded headers from loopback, RFC1918/ULA peers, or AMBIENTLY_TRUSTED_PROXY_IPS', () => {
    assert.equal(isTrustedProxyPeer('127.0.0.1', ''), true);
    assert.equal(isTrustedProxyPeer('::1', ''), true);
    assert.equal(isTrustedProxyPeer('::ffff:127.0.0.1', ''), true);
    assert.equal(isTrustedProxyPeer('10.0.0.5', ''), true);
    assert.equal(isTrustedProxyPeer('172.20.0.2', ''), true);
    assert.equal(isTrustedProxyPeer('192.168.1.1', ''), true);
    assert.equal(isTrustedProxyPeer('fd12:3456::1', ''), true);
    assert.equal(isTrustedProxyPeer('198.51.100.10', ''), false);
    assert.equal(isTrustedProxyPeer('198.51.100.10', '198.51.100.10, 203.0.113.2'), true);

    const untrustedPeerReq = makeMockReq('198.51.100.44', {
      'cf-connecting-ip': '203.0.113.99',
      'x-forwarded-for': '203.0.113.88',
      'x-real-ip': '203.0.113.77',
      'x-forwarded-proto': 'https',
    });
    assert.equal(resolveClientIpFromRequest(untrustedPeerReq, 'cloudflare', ''), '198.51.100.44');
    assert.equal(resolveClientIpFromRequest(untrustedPeerReq, 'true', ''), '198.51.100.44');
    assert.equal(isHttpsRequest(untrustedPeerReq, 'true', ''), false);

    // Explicitly whitelisted proxy IP is trusted
    assert.equal(resolveClientIpFromRequest(untrustedPeerReq, 'cloudflare', '198.51.100.44'), '203.0.113.99');
    assert.equal(isHttpsRequest(untrustedPeerReq, 'true', '198.51.100.44'), true);

    // RFC1918 proxy peer is trusted when AMBIENTLY_TRUST_PROXY=true
    const privatePeerReq = makeMockReq('172.18.0.2', {
      'x-forwarded-for': '203.0.113.1, 203.0.113.2',
      'x-forwarded-proto': 'https',
    });
    assert.equal(resolveClientIpFromRequest(privatePeerReq, 'true', ''), '203.0.113.2');
    assert.equal(isHttpsRequest(privatePeerReq, 'true', ''), true);
  });

  it('overrides CSP frame-ancestors safely and rejects injection characters', () => {
    const baseCsp = "default-src 'self'; frame-ancestors 'self'; object-src 'none'";
    assert.equal(
      applyCspFrameAncestorsOverride(baseCsp, "'self' https://ha.home.arpa"),
      "default-src 'self'; frame-ancestors 'self' https://ha.home.arpa; object-src 'none'"
    );
    assert.equal(
      applyCspFrameAncestorsOverride(baseCsp, "'self'; script-src 'unsafe-inline'"),
      baseCsp,
      'semicolon injection must be ignored'
    );
    assert.equal(
      applyCspFrameAncestorsOverride(baseCsp, "'self'\r\nX-Injected: 1"),
      baseCsp,
      'CRLF injection must be ignored'
    );
  });

  it('returns minimal health JSON for non-loopback peers and full metadata for loopback peers', () => {
    const externalHealth = JSON.parse(buildHealthPayload(false)) as Record<string, unknown>;
    assert.deepEqual(externalHealth, { status: 'ok' });

    const loopbackHealth = JSON.parse(buildHealthPayload(true)) as Record<string, unknown>;
    assert.equal(loopbackHealth.status, 'ok');
    assert.equal(typeof loopbackHealth.version, 'string');
    assert.equal(typeof loopbackHealth.uptimeSec, 'number');
  });

  it('sets server.maxConnections=128 and enforces 12-request in-flight /api/* semaphore with 503 Retry-After: 5', async () => {
    resetApiRateLimitsForTests();
    const server = createAmbientlyServer();
    assert.equal(server.maxConnections, 128);

    const releaseFetchers: Array<() => void> = [];
    setGuardedFetch({
      publicOnly: async () =>
        new Promise<Response>((resolve) => {
          releaseFetchers.push(() =>
            resolve(
              new Response('<?xml version="1.0"?><rss><channel><title>T</title></channel></rss>', {
                status: 200,
                headers: { 'Content-Type': 'application/xml' },
              })
            )
          );
        }),
      privateAllowed: async () => new Response('', { status: 500 }),
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const pending: Array<Promise<Response>> = [];
      for (let i = 0; i < 12; i += 1) {
        pending.push(
          fetch(`${baseUrl}/api/rss?url=${encodeURIComponent(`https://example.org/slow-${i}.xml`)}`)
        );
      }

      // Wait until all 12 requests are actively parked inside the upstream fetch
      const deadline = Date.now() + 3000;
      while (releaseFetchers.length < 12 && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 15));
      }
      assert.equal(releaseFetchers.length, 12);

      // 13th concurrent /api/* call must immediately fail with 503 + Retry-After: 5
      const saturated = await fetch(`${baseUrl}/api/rss?url=${encodeURIComponent('https://example.org/13.xml')}`);
      assert.equal(saturated.status, 503);
      assert.equal(saturated.headers.get('retry-after'), '5');

      // Release all 12 in-flight requests
      for (const release of releaseFetchers) release();
      const responses = await Promise.all(pending);
      for (const res of responses) {
        assert.equal(res.status, 200);
      }
    } finally {
      for (const release of releaseFetchers) release();
      setGuardedFetch(null);
      resetApiRateLimitsForTests();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('Phase 2 fetchExternal hardening', () => {
  it('checks only hostname/IP in isPrivateOrHomeTargetUrl and keeps public domains on publicOnly hop 0', async () => {
    assert.equal(isPrivateOrHomeTargetUrl(new URL('http://public.example.com/feed.ics')), false);
    assert.equal(isPrivateOrHomeTargetUrl(new URL('https://public.example.com/feed.ics')), false);
    assert.equal(isPrivateOrHomeTargetUrl(new URL('http://192.168.1.50/cal.ics')), true);
    assert.equal(isPrivateOrHomeTargetUrl(new URL('https://100.64.0.10/cal.ics')), true);
    assert.equal(isPrivateOrHomeTargetUrl(new URL('https://nextcloud.local/cal.ics')), true);

    const prevPrivate = process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS;
    process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS = 'true';
    setHomeNetworkGate(() => true);

    let publicCalls = 0;
    let privateCalls = 0;
    setGuardedFetch({
      publicOnly: async () => {
        publicCalls += 1;
        return new Response('public-ok', { status: 200 });
      },
      privateAllowed: async () => {
        privateCalls += 1;
        return new Response('private-ok', { status: 200 });
      },
    });

    try {
      const pubRes = await fetchExternal('http://public.example.com/feed.ics', {
        maxBytes: 1024,
        allowPrivateNetwork: true,
      });
      assert.equal(pubRes.text, 'public-ok');
      assert.equal(publicCalls, 1);
      assert.equal(privateCalls, 0);

      const lanRes = await fetchExternal('http://192.168.1.50/cal.ics', {
        maxBytes: 1024,
        allowPrivateNetwork: true,
      });
      assert.equal(lanRes.text, 'private-ok');
      assert.equal(privateCalls, 1);
    } finally {
      setGuardedFetch(null);
      setHomeNetworkGate(null);
      if (prevPrivate === undefined) delete process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS;
      else process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS = prevPrivate;
    }
  });

  it('enforces shared global-api 240/min bucket across routes and strips trailing slashes', () => {
    resetApiRateLimitsForTests();
    try {
      // Trailing slash normalization shares the same route bucket
      const ipA = '198.51.100.201';
      assert.equal(
        refuseOtherSites(new Request('https://ambiently.example/api/rss', { headers: { 'CF-Connecting-IP': ipA } }), {
          maxRequestsPerMinute: 2,
        }),
        null
      );
      assert.equal(
        refuseOtherSites(new Request('https://ambiently.example/api/rss///', { headers: { 'CF-Connecting-IP': ipA } }), {
          maxRequestsPerMinute: 2,
        }),
        null
      );
      const slashLimited = refuseOtherSites(
        new Request('https://ambiently.example/api/rss/', { headers: { 'CF-Connecting-IP': ipA } }),
        { maxRequestsPerMinute: 2 }
      );
      assert.equal(slashLimited?.status, 429);

      // Global bucket caps total requests at 240/min across distinct routes
      const ipB = '198.51.100.202';
      for (let i = 0; i < 240; i += 1) {
        const routeIdx = i % 4;
        const res = refuseOtherSites(
          new Request(`https://ambiently.example/api/route-${routeIdx}`, {
            headers: { 'CF-Connecting-IP': ipB },
          }),
          { maxRequestsPerMinute: 120 }
        );
        assert.equal(res, null);
      }
      const globalBlocked = refuseOtherSites(
        new Request('https://ambiently.example/api/route-99', {
          headers: { 'CF-Connecting-IP': ipB },
        }),
        { maxRequestsPerMinute: 120 }
      );
      assert.equal(globalBlocked?.status, 429);
    } finally {
      resetApiRateLimitsForTests();
    }
  });
});

describe('Phase 2 API handler hardening (homelab, ical, reader, metadata, rss, web-proxy, finance, sports)', () => {
  it('/api/homelab caps services to 6 and normalizes unexpected errors when !lanAllowed', async () => {
    const prevAllow = process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS;
    delete process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS;
    resetApiRateLimitsForTests();

    let fetchedCount = 0;
    setGuardedFetch({
      publicOnly: async () => {
        fetchedCount += 1;
        throw new Error('getaddrinfo ENOTFOUND secret-internal.corp.lan');
      },
      privateAllowed: async () => new Response('unused', { status: 500 }),
    });

    try {
      const services = Array.from({ length: 10 }, (_, idx) => ({
        id: `svc-${idx}`,
        name: `Service ${idx}`,
        url: `https://svc-${idx}.example.org/health`,
        enabled: true,
      }));
      const res = await homelabPost({
        request: new Request('https://ambiently.example/api/homelab', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' },
          body: JSON.stringify({ services }),
        }),
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as { services: Array<{ detail?: string }> };
      assert.equal(body.services.length, 6);
      assert.equal(fetchedCount, 6);
      for (const svc of body.services) {
        assert.equal(svc.detail, 'Upstream unreachable');
      }
    } finally {
      setGuardedFetch(null);
      resetApiRateLimitsForTests();
      if (prevAllow !== undefined) process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS = prevAllow;
    }
  });

  it('/api/ical rate-limits ?refresh=1 at 5/min and caps cold-cache negative cooldowns to <= 120s', async () => {
    resetApiRateLimitsForTests();
    const putCalls: Array<{ cacheControl: string | null }> = [];
    const prevCaches = (globalThis as unknown as { caches?: unknown }).caches;
    (globalThis as unknown as { caches: unknown }).caches = {
      default: {
        match: async () => undefined,
        put: async (_req: Request, res: Response) => {
          putCalls.push({ cacheControl: res.headers.get('Cache-Control') });
        },
      },
    };

    setGuardedFetch({
      publicOnly: async () =>
        new Response('rate limited', {
          status: 429,
          headers: { 'Retry-After': '900' },
        }),
      privateAllowed: async () => new Response('unused', { status: 500 }),
    });

    try {
      const uniqueUrl = `https://example.org/cold-429-${Date.now()}.ics`;
      const res429 = await icalGet({
        request: new Request(
          `https://ambiently.example/api/ical?url=${encodeURIComponent(uniqueUrl)}`,
          { headers: { 'CF-Connecting-IP': '198.51.100.210' } }
        ),
      });
      assert.equal(res429.status, 429);
      const payload = (await res429.json()) as { retryAfterSeconds: number };
      assert.ok(payload.retryAfterSeconds <= 120, `Expected <= 120s, got ${payload.retryAfterSeconds}`);
      assert.equal(putCalls.length, 1);
      const maxAgeMatch = putCalls[0].cacheControl?.match(/max-age=(\d+)/);
      assert.ok(maxAgeMatch && Number(maxAgeMatch[1]) <= 120);

      // Tighten ?refresh=1 to 5/min per IP
      for (let i = 0; i < 5; i += 1) {
        const r = await icalGet({
          request: new Request(
            `https://ambiently.example/api/ical?url=${encodeURIComponent(`https://example.org/ref-${i}.ics`)}&refresh=1`,
            { headers: { 'CF-Connecting-IP': '198.51.100.211' } }
          ),
        });
        assert.equal(r.status, 429); // upstream 429, NOT our rate limiter yet
      }
      const sixth = await icalGet({
        request: new Request(
          `https://ambiently.example/api/ical?url=${encodeURIComponent('https://example.org/ref-6.ics')}&refresh=1`,
          { headers: { 'CF-Connecting-IP': '198.51.100.211' } }
        ),
      });
      assert.equal(sixth.status, 429);
      assert.equal(sixth.headers.get('retry-after'), '60');
    } finally {
      (globalThis as unknown as { caches?: unknown }).caches = prevCaches;
      setGuardedFetch(null);
      resetApiRateLimitsForTests();
    }
  });

  it('/api/reader and /api/metadata validate extracted image URLs via checkPublicHttpsUrl and reader uses <= 2 UAs', async () => {
    resetApiRateLimitsForTests();
    const seenUas: string[] = [];
    setGuardedFetch({
      publicOnly: async (targetUrl: string, init: RequestInit) => {
        const ua = (init.headers as Record<string, string>)?.['User-Agent'] || '';
        seenUas.push(ua);
        if (targetUrl.includes('403-test')) {
          return new Response('forbidden', { status: 403 });
        }
        return new Response(
          `<!doctype html><html><head>
            <title>Test Article</title>
            <meta property="og:image" content="http://192.168.1.50/private-og.jpg" />
          </head><body><article>
            <p>${'Readable article body text with enough words for Readability. '.repeat(20)}</p>
            <img src="http://example.org/insecure.jpg" />
            <img src="https://192.168.1.50/lan.jpg" />
            <img src="https://cdn.example.org/safe.jpg" />
          </article></body></html>`,
          { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
        );
      },
      privateAllowed: async () => new Response('unused', { status: 500 }),
    });

    try {
      const readerRes = await readerGet({
        request: new Request(
          `https://ambiently.example/api/reader?url=${encodeURIComponent('https://example.org/article')}`,
          { headers: { 'CF-Connecting-IP': '198.51.100.212' } }
        ),
      });
      assert.equal(readerRes.status, 200);
      const readerBody = (await readerRes.json()) as { leadImageUrl: string | null; contentHtml: string };
      assert.equal(readerBody.leadImageUrl, null, 'private HTTP og:image must be stripped');
      assert.ok(!readerBody.contentHtml.includes('insecure.jpg'));
      assert.ok(!readerBody.contentHtml.includes('192.168.1.50'));
      assert.ok(readerBody.contentHtml.includes('https://cdn.example.org/safe.jpg'));

      // 403 fallback must try at most 2 UAs and never Googlebot/facebookexternalhit
      seenUas.length = 0;
      const blockedRes = await readerGet({
        request: new Request(
          `https://ambiently.example/api/reader?url=${encodeURIComponent('https://example.org/403-test')}`,
          { headers: { 'CF-Connecting-IP': '198.51.100.212' } }
        ),
      });
      assert.equal(blockedRes.status, 403);
      assert.equal(seenUas.length, 2);
      for (const ua of seenUas) {
        assert.doesNotMatch(ua, /Googlebot|facebookexternalhit/i);
      }

      // metadata.ts drops non-HTTPS or private imageUrl
      const metaPrivate = extractMetadataFromHtml(
        '<html><head><title>Item</title><meta property="og:image" content="https://192.168.1.50/secret.png" /></head></html>',
        'https://example.org/item'
      );
      assert.equal(metaPrivate.imageUrl, undefined);
      const metaHttp = extractMetadataFromHtml(
        '<html><head><title>Item</title><meta property="og:image" content="http://example.org/plain.png" /></head></html>',
        'https://example.org/item'
      );
      assert.equal(metaHttp.imageUrl, undefined);
      const metaHttps = extractMetadataFromHtml(
        '<html><head><title>Item</title><meta property="og:image" content="https://cdn.example.org/ok.png" /></head></html>',
        'https://example.org/item'
      );
      assert.equal(metaHttps.imageUrl, 'https://cdn.example.org/ok.png');
    } finally {
      setGuardedFetch(null);
      resetApiRateLimitsForTests();
    }
  });

  it('/api/rss enforces 2 MB cap and /api/web-proxy enforces 5 MB cap', async () => {
    resetApiRateLimitsForTests();
    setGuardedFetch({
      publicOnly: async (targetUrl: string) => {
        if (targetUrl.includes('big-rss')) {
          return new Response('x', {
            status: 200,
            headers: { 'Content-Type': 'application/xml', 'Content-Length': String(3 * 1024 * 1024) },
          });
        }
        return new Response('x', {
          status: 200,
          headers: { 'Content-Type': 'text/html', 'Content-Length': String(6 * 1024 * 1024) },
        });
      },
      privateAllowed: async () => new Response('unused', { status: 500 }),
    });

    try {
      const rssRes = await rssGet({
        request: new Request(
          `https://ambiently.example/api/rss?url=${encodeURIComponent('https://example.org/big-rss.xml')}`,
          { headers: { 'CF-Connecting-IP': '198.51.100.213' } }
        ),
      });
      assert.equal(rssRes.status, 502);

      const proxyRes = await webProxyGet({
        request: new Request(
          `https://ambiently.example/api/web-proxy?url=${encodeURIComponent('https://example.org/big-page.html')}`,
          {
            headers: {
              'CF-Connecting-IP': '198.51.100.213',
              'Sec-Fetch-Dest': 'iframe',
              'Sec-Fetch-Site': 'same-origin',
            },
          }
        ),
      });
      assert.equal(proxyRes.status, 502);
    } finally {
      setGuardedFetch(null);
      resetApiRateLimitsForTests();
    }
  });

  it('/api/finance skips query2 fallback on 404 and negative-caches invalid symbols for 5 minutes', async () => {
    resetApiRateLimitsForTests();
    resetFinanceCacheForTests();
    const fetchedUrls: string[] = [];

    setGuardedFetch({
      publicOnly: async (targetUrl: string) => {
        fetchedUrls.push(targetUrl);
        return new Response(JSON.stringify({ chart: { result: null, error: { code: 'Not Found' } } }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      },
      privateAllowed: async () => new Response('unused', { status: 500 }),
    });

    try {
      const res1 = await financeGet({
        request: new Request('https://ambiently.example/api/finance?symbols=INVALIDSYM', {
          headers: { 'CF-Connecting-IP': '198.51.100.214' },
        }),
      });
      assert.equal(res1.status, 200);
      assert.equal(fetchedUrls.length, 1, '404 must skip query2 fallback');
      assert.ok(fetchedUrls[0].includes('query1.finance.yahoo.com'));

      // Second request within 5 minutes must hit negative cache (0 new fetches)
      const res2 = await financeGet({
        request: new Request('https://ambiently.example/api/finance?symbols=INVALIDSYM', {
          headers: { 'CF-Connecting-IP': '198.51.100.214' },
        }),
      });
      assert.equal(res2.status, 200);
      assert.equal(fetchedUrls.length, 1, 'negative cache must prevent repeated upstream fetches');
    } finally {
      setGuardedFetch(null);
      resetFinanceCacheForTests();
      resetApiRateLimitsForTests();
    }
  });

  it('/api/sports bounds dates=YYYYMMDD to ±30 days from today', async () => {
    resetApiRateLimitsForTests();
    setGuardedFetch({
      publicOnly: async () =>
        new Response(JSON.stringify({ events: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      privateAllowed: async () => new Response('unused', { status: 500 }),
    });

    try {
      const farPast = await sportsGet({
        request: new Request('https://ambiently.example/api/sports?leagues=nfl&dates=20200101', {
          headers: { 'CF-Connecting-IP': '198.51.100.215' },
        }),
      });
      assert.equal(farPast.status, 400);

      const invalidCalendar = await sportsGet({
        request: new Request('https://ambiently.example/api/sports?leagues=nfl&dates=20260231', {
          headers: { 'CF-Connecting-IP': '198.51.100.215' },
        }),
      });
      assert.equal(invalidCalendar.status, 400);

      const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const validToday = await sportsGet({
        request: new Request(`https://ambiently.example/api/sports?leagues=nfl&dates=${today}`, {
          headers: { 'CF-Connecting-IP': '198.51.100.215' },
        }),
      });
      assert.equal(validToday.status, 200);
    } finally {
      setGuardedFetch(null);
      resetApiRateLimitsForTests();
    }
  });

  it('hardens public/_headers CSP and compose.yaml resource limits & env pass-throughs', () => {
    const headersText = fs.readFileSync(path.resolve(process.cwd(), 'public/_headers'), 'utf8');
    assert.match(headersText, /frame-ancestors 'self'/);
    assert.match(headersText, /img-src 'self' https: data: blob:/);
    assert.match(headersText, /connect-src 'self' https: wss: data: blob:/);

    const composeText = fs.readFileSync(path.resolve(process.cwd(), 'compose.yaml'), 'utf8');
    assert.match(composeText, /mem_limit:\s*512m/);
    assert.match(composeText, /pids_limit:\s*128/);
    assert.match(composeText, /AMBIENTLY_FRAME_ANCESTORS/);
    assert.match(composeText, /AMBIENTLY_TRUSTED_PROXY_IPS/);
  });
});
