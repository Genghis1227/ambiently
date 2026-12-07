import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import {
  fetchExternal,
  refuseOtherSites,
  resetApiRateLimitsForTests,
  setGuardedFetch,
  setHomeNetworkGate,
} from '../functions/_shared/fetchExternal';
import { onRequestGet as handleReader } from '../functions/api/reader';
import { onRequestGet as handleIcal } from '../functions/api/ical';
import { createAmbientlyServer } from '../server/index';
import { stripHomelabCredentialsFromConfig } from '../src/utils/mediaOptimization';
import {
  sanitizeChoreEngineSnapshot,
  sanitizeHouseholdProfilesSnapshot,
  sanitizeMealPlannerSnapshot,
} from '../src/utils/snapshotSanitize';

describe('Security & 24/7 Kiosk Performance Hardening Regressions', () => {
  it('refuseOtherSites normalizes percent-encoded and /functions/api/* rate-limit buckets and blocks Origin: null on GET', () => {
    resetApiRateLimitsForTests();
    const nullOriginReq = new Request('https://dashboard.trinhism.com/api/rss?url=https://example.com', {
      method: 'GET',
      headers: {
        Origin: 'null',
        'CF-Connecting-IP': '198.51.100.10',
      },
    });
    const nullOriginRes = refuseOtherSites(nullOriginReq);
    assert.equal(nullOriginRes?.status, 403);

    // Exhaust a tight 2-req bucket using 3 differently encoded pathnames for the same route
    const variants = [
      'https://dashboard.trinhism.com/api/rss?url=https://example.com',
      'https://dashboard.trinhism.com/%61pi/rss?url=https://example.com',
      'https://dashboard.trinhism.com/functions/api/%72ss?url=https://example.com',
    ];
    const results = variants.map((url) =>
      refuseOtherSites(
        new Request(url, {
          method: 'GET',
          headers: { 'CF-Connecting-IP': '198.51.100.11' },
        }),
        { maxRequestsPerMinute: 2 }
      )
    );
    assert.equal(results[0], null);
    assert.equal(results[1], null);
    assert.equal(results[2]?.status, 429);
    resetApiRateLimitsForTests();
  });

  it('fetchExternal blocks public-to-private redirect pivots and HTTP downgrade even when AMBIENTLY_ALLOW_PRIVATE_FEEDS=true', async () => {
    const prevPrivate = process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS;
    process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS = 'true';
    setHomeNetworkGate(() => true);
    const stubFetch = async () =>
      new Response(null, {
        status: 302,
        headers: { Location: 'http://192.168.1.10/secret.ics' },
      });
    setGuardedFetch({ publicOnly: stubFetch, privateAllowed: stubFetch });
    try {
      await assert.rejects(
        () =>
          fetchExternal('https://public.example.com/feed.ics', {
            maxBytes: 1024 * 1024,
            allowPrivateNetwork: true,
          }),
        /Redirected to an address that isn't allowed/i
      );
    } finally {
      setGuardedFetch(null);
      setHomeNetworkGate(null);
      if (prevPrivate === undefined) delete process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS;
      else process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS = prevPrivate;
    }
  });

  it('/api/reader handles ReDoS-shaped HTML linearly and rejects non-HTML Content-Type with 415', async () => {
    resetApiRateLimitsForTests();
    const redosHtml = `<!doctype html><html><body><article><p>${' '.repeat(40000)}style="unterminated${'a'.repeat(40000)}</p></article></body></html>`;
    setGuardedFetch({
      publicOnly: async (url) => {
        if (url.includes('binary.example.com')) {
          return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
            status: 200,
            headers: { 'Content-Type': 'application/octet-stream' },
          });
        }
        return new Response(redosHtml, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      },
      privateAllowed: async () => new Response('', { status: 404 }),
    });

    try {
      const startMs = Date.now();
      const res = await handleReader({
        request: new Request('https://dashboard.trinhism.com/api/reader?url=https://redos.example.com/post', {
          headers: { 'CF-Connecting-IP': '198.51.100.12' },
        }),
      });
      const elapsedMs = Date.now() - startMs;
      assert.equal(res.status, 200);
      assert.ok(elapsedMs < 1500, `Expected linear sanitization (<1500ms), took ${elapsedMs}ms`);

      const binRes = await handleReader({
        request: new Request('https://dashboard.trinhism.com/api/reader?url=https://binary.example.com/file.bin', {
          headers: { 'CF-Connecting-IP': '198.51.100.12' },
        }),
      });
      assert.equal(binRes.status, 415);
    } finally {
      setGuardedFetch(null);
      resetApiRateLimitsForTests();
    }
  });

  it('/api/ical caps per-event field lengths during recurring expansion', async () => {
    resetApiRateLimitsForTests();
    const bigDesc = 'X'.repeat(12000);
    const now = new Date();
    const y = now.getUTCFullYear();
    const m = String(now.getUTCMonth() + 1).padStart(2, '0');
    const d = String(now.getUTCDate()).padStart(2, '0');
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:cap-test-1',
      `DTSTART:${y}${m}${d}T100000Z`,
      `DTEND:${y}${m}${d}T110000Z`,
      'RRULE:FREQ=DAILY;COUNT=3',
      `SUMMARY:${'S'.repeat(1000)}`,
      `DESCRIPTION:${bigDesc}`,
      `LOCATION:${'L'.repeat(1000)}`,
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    setGuardedFetch({
      publicOnly: async () =>
        new Response(ics, { status: 200, headers: { 'Content-Type': 'text/calendar' } }),
      privateAllowed: async () =>
        new Response(ics, { status: 200, headers: { 'Content-Type': 'text/calendar' } }),
    });

    try {
      const res = await handleIcal({
        request: new Request('https://dashboard.trinhism.com/api/ical?url=https://cal.example.com/cap-test.ics', {
          headers: { 'CF-Connecting-IP': '198.51.100.13' },
        }),
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as { events: Array<{ summary: string; description: string; location: string }> };
      assert.ok(body.events.length >= 1);
      assert.ok(body.events[0].summary.length <= 512);
      assert.ok(body.events[0].description.length <= 4096);
      assert.ok(body.events[0].location.length <= 512);
    } finally {
      setGuardedFetch(null);
      resetApiRateLimitsForTests();
    }
  });

  it('self-hosted server enforces AMBIENTLY_ALLOWED_HOSTS on /config.js and preserves Vary on gzipped /api/web-proxy', async () => {
    const prevAllowed = process.env.AMBIENTLY_ALLOWED_HOSTS;
    process.env.AMBIENTLY_ALLOWED_HOSTS = 'allowed.local';
    const server = createAmbientlyServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;

    const sendRawRequest = (
      reqPath: string,
      headers: Record<string, string>
    ): Promise<{ status: number; headers: http.IncomingHttpHeaders }> =>
      new Promise((resolve, reject) => {
        const req = http.request(
          { hostname: '127.0.0.1', port, path: reqPath, method: 'GET', headers },
          (res) => {
            res.resume();
            res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers }));
          }
        );
        req.on('error', reject);
        req.end();
      });

    try {
      // Blocked Host on /config.js
      const blockedRes = await sendRawRequest('/config.js', { Host: 'evil.example.com' });
      assert.equal(blockedRes.status, 403);

      // Loopback /api/health still succeeds for Docker HEALTHCHECK
      const healthRes = await sendRawRequest('/api/health', { Host: '127.0.0.1' });
      assert.equal(healthRes.status, 200);

      // Gzipped /api/web-proxy preserves Sec-Fetch-Dest, Sec-Fetch-Site, Origin in Vary
      const largeHtml = `<!doctype html><html><head><title>T</title></head><body><p>${'Hello world '.repeat(250)}</p></body></html>`;
      setGuardedFetch({
        publicOnly: async () =>
          new Response(largeHtml, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
        privateAllowed: async () => new Response('', { status: 404 }),
      });

      const proxyRes = await sendRawRequest(
        `/api/web-proxy?url=${encodeURIComponent('https://example.com/page')}`,
        {
          Host: 'allowed.local',
          'Sec-Fetch-Dest': 'iframe',
          'Sec-Fetch-Site': 'same-origin',
          'Accept-Encoding': 'gzip',
        }
      );
      assert.equal(proxyRes.status, 200);
      const vary = String(proxyRes.headers.vary || '').toLowerCase();
      assert.ok(vary.includes('sec-fetch-dest'), `Expected Vary to keep Sec-Fetch-Dest, got: ${vary}`);
      assert.ok(vary.includes('accept-encoding'), `Expected Vary to include Accept-Encoding, got: ${vary}`);
    } finally {
      setGuardedFetch(null);
      if (prevAllowed === undefined) delete process.env.AMBIENTLY_ALLOWED_HOSTS;
      else process.env.AMBIENTLY_ALLOWED_HOSTS = prevAllowed;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('stripHomelabCredentialsFromConfig scrubs nested homeAssistant tokens and snapshot sanitizers reject unsafe image URLs', () => {
    const cleaned = stripHomelabCredentialsFromConfig({
      homeAssistant: {
        baseUrl: 'https://user:pass@ha.local:8123',
        accessToken: 'secret-token',
        haAccessToken: 'secret-2',
        token: 'secret-3',
      },
    });
    assert.equal(cleaned.homeAssistant.baseUrl, 'https://ha.local:8123/');
    assert.equal('accessToken' in cleaned.homeAssistant, false);
    assert.equal('haAccessToken' in cleaned.homeAssistant, false);
    assert.equal('token' in cleaned.homeAssistant, false);

    const profiles = sanitizeHouseholdProfilesSnapshot([
      { id: 'p1', name: 'Kid', role: 'kid', color: '#fff', avatarDataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' },
      { id: 'p2', name: 'Parent', role: 'parent', color: '#000', avatarDataUrl: 'https://example.com/a.png' },
      { bad: true },
    ]);
    assert.equal(profiles.length, 2);
    assert.equal(profiles[0].avatarDataUrl, undefined);
    assert.equal(profiles[1].avatarDataUrl, 'https://example.com/a.png');

    const chores = sanitizeChoreEngineSnapshot({
      id: 'household_chores',
      profiles: [],
      templates: [],
      instances: [],
      rewards: [{ id: 'r1', title: 'Toy', imageUrl: 'javascript:alert(1)', url: 'javascript:alert(1)' }],
      trophies: [{ id: 't1', itemName: 'Cup', imageUrl: 'data:image/svg+xml;base64,abc' }],
      ledger: [],
      householdSettings: {},
    });
    assert.equal(chores?.rewards[0].imageUrl, undefined);
    assert.equal(chores?.rewards[0].url, undefined);
    assert.equal(chores?.trophies[0].imageUrl, undefined);

    const meals = sanitizeMealPlannerSnapshot({
      id: 'household_meals',
      recipes: [{ id: 'rec1', title: 'Soup', imageUrl: 'data:text/html;base64,abc', sourceUrl: 'ftp://bad' }],
      scheduledMeals: [],
      shoppingItems: [],
      staples: [],
    });
    assert.equal(meals?.recipes[0].imageUrl, undefined);
    assert.equal(meals?.recipes[0].sourceUrl, undefined);
  });

  it('Supabase schema & migration serialize board quota checks and strip camera/service credentials', () => {
    const schemaSql = fs.readFileSync(path.join(process.cwd(), 'supabase', 'schema.sql'), 'utf8');
    const migrationSql = fs.readFileSync(
      path.join(process.cwd(), 'supabase', 'migrations', '20261207_harden_board_limits_and_camera_secrets.sql'),
      'utf8'
    );
    for (const sql of [schemaSql, migrationSql]) {
      assert.match(sql, /pg_advisory_xact_lock/i);
      assert.match(sql, /'cameras'/i);
      assert.match(sql, /'username',\s*'password'/i);
    }
  });
});
