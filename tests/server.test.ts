import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import {
  checkPublicHttpsUrl,
  ExternalFetchError,
  isHomeNetworkAllowed,
  resetApiRateLimitsForTests,
  setGuardedFetch,
  setHomeNetworkGate,
} from '../functions/_shared/fetchExternal';
import { mayReachHomeNetwork, parseValidatedHostHeader } from '../server/index';

/** fetch() can't set Host, so this sends the request the way a page on another name would arrive. */
function requestWithHost(
  baseUrl: string,
  method: 'GET' | 'POST',
  pathAndQuery: string,
  host: string,
  body?: unknown
): Promise<{ status: number; json: any }> {
  const { port } = new URL(baseUrl);
  const payload = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: Number(port),
        method,
        path: pathAndQuery,
        headers: {
          Host: host,
          'Sec-Fetch-Site': 'same-origin',
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
        },
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => (text += chunk));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode || 0, json: JSON.parse(text) });
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on('error', reject);
    req.end(payload);
  });
}

describe('Home network access only under names nobody else can own (DNS rebinding)', () => {
  it('trusts IP addresses, one-word names and home-network names, but not public names', () => {
    for (const host of [
      '192.168.1.20:8080',
      '100.101.102.103',
      '[fd7a:115c:a1e0::1]:8080',
      'raspberrypi:8080',
      'localhost:8080',
      'ambiently.local',
      'AMBIENTLY.LOCAL.',
      'pi.lan:8080',
      'dash.home.arpa',
    ]) {
      assert.equal(mayReachHomeNetwork(host, '', ''), true, `${host} should be trusted`);
    }
    for (const host of [
      'attacker.example',
      'attacker.example:8080',
      '192.168.1.20.nip.io',
      'ambiently.local.attacker.example',
      'pi.tail1234.ts.net',
      'evil.com.',
    ]) {
      assert.equal(mayReachHomeNetwork(host, '', ''), false, `${host} must not be trusted`);
    }
    // A list of local/IP names, or an API key (or explicit AMBIENTLY_UNSAFE_PUBLIC_LAN=true), keeps a rebinding page out;
    // public domains in AMBIENTLY_ALLOWED_HOSTS refuse LAN reachability without AMBIENTLY_API_KEY or explicit opt-in.
    assert.equal(mayReachHomeNetwork('dashboard.example.com', 'dashboard.example.com', ''), false);
    assert.equal(mayReachHomeNetwork('dashboard.example.com', 'dashboard.example.com', 'some-key'), true);
    assert.equal(mayReachHomeNetwork('dashboard.example.com', 'dashboard.example.com', '', 'true'), true);
    assert.equal(mayReachHomeNetwork('ambiently.local', 'ambiently.local', ''), true);
    assert.equal(mayReachHomeNetwork('attacker.example', 'dashboard.example.com', 'some-key'), false);
    assert.equal(mayReachHomeNetwork('attacker.example', '', 'some-key'), true);
    // Missing Host headers must not validate
    assert.equal(parseValidatedHostHeader(undefined), null);
    // A list with no real entries is no list
    assert.equal(mayReachHomeNetwork('attacker.example', ' , ', ''), false);
  });

  it('refuses home-network addresses with a hint when the server says this name is not trusted', () => {
    process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS = 'true';
    try {
      setHomeNetworkGate(() => false);
      assert.equal(isHomeNetworkAllowed(), false);
      for (const url of ['http://192.168.1.50:5232/cal.ics', 'https://192.168.1.50/cal.ics', 'https://nextcloud.local/cal.ics']) {
        assert.throws(
          () => checkPublicHttpsUrl(url, undefined, true),
          (err: unknown) => err instanceof ExternalFetchError && /AMBIENTLY_ALLOWED_HOSTS/.test(err.message),
          url
        );
      }
      // Loopback is refused whatever the name, so no hint
      assert.throws(
        () => checkPublicHttpsUrl('https://127.0.0.1/', undefined, true),
        (err: unknown) => err instanceof ExternalFetchError && !/AMBIENTLY_ALLOWED_HOSTS/.test(err.message)
      );

      setHomeNetworkGate(() => true);
      assert.equal(isHomeNetworkAllowed(), true);
      assert.doesNotThrow(() => checkPublicHttpsUrl('http://192.168.1.50:5232/cal.ics', undefined, true));
    } finally {
      setHomeNetworkGate(null);
      delete process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS;
    }
  });
});

describe('Self-hosted LAN feed URL validation (fetchExternal)', () => {
  it('blocks private LAN and HTTP addresses by default', () => {
    delete process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS;
    assert.throws(() => checkPublicHttpsUrl('http://192.168.1.50:8080/cal.ics'), ExternalFetchError);
    assert.throws(() => checkPublicHttpsUrl('https://192.168.1.50/cal.ics'), ExternalFetchError);
    assert.throws(() => checkPublicHttpsUrl('https://nextcloud.local/cal.ics'), ExternalFetchError);
    assert.doesNotThrow(() => checkPublicHttpsUrl('https://calendar.google.com/calendar/ical/basic.ics'));
  });

  it('allows RFC1918 LAN & mDNS addresses when AMBIENTLY_ALLOW_PRIVATE_FEEDS=true, while still blocking loopback and metadata IPs', () => {
    process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS = 'true';
    try {
      // Only the calendar and RSS functions ask for the home network (allowPrivateNetwork)
      assert.doesNotThrow(() => checkPublicHttpsUrl('http://192.168.1.50:5232/user/cal.ics', undefined, true));
      assert.doesNotThrow(() => checkPublicHttpsUrl('http://10.0.0.12:8080/rss.xml', undefined, true));
      assert.doesNotThrow(() =>
        checkPublicHttpsUrl('https://nextcloud.local/remote.php/dav/public-calendars/abc?export', undefined, true)
      );
      // The web preview, reader and link previews don't, so they stay off the home network
      assert.throws(() => checkPublicHttpsUrl('http://192.168.1.50:5232/user/cal.ics'), ExternalFetchError);
      assert.throws(() => checkPublicHttpsUrl('https://nextcloud.local/admin'), ExternalFetchError);

      // Loopback & link-local cloud metadata must NEVER be allowed
      assert.throws(() => checkPublicHttpsUrl('http://127.0.0.1:8080/secret', undefined, true), ExternalFetchError);
      assert.throws(() => checkPublicHttpsUrl('http://localhost:8080/secret', undefined, true), ExternalFetchError);
      assert.throws(() => checkPublicHttpsUrl('http://169.254.169.254/latest/meta-data/', undefined, true), ExternalFetchError);

      // Google-restricted functions (allowedHosts) must still enforce HTTPS on Google hosts
      assert.throws(
        () => checkPublicHttpsUrl('http://192.168.1.50/album', ['photos.google.com']),
        ExternalFetchError
      );
    } finally {
      delete process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS;
    }
  });
});

describe('Standalone Ambiently HTTP Server (server/index.ts)', () => {
  let tmpDistDir: string;
  let baseUrl: string;
  let closeServer: () => Promise<void>;

  before(async () => {
    tmpDistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ambiently-dist-test-'));
    fs.mkdirSync(path.join(tmpDistDir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(tmpDistDir, 'index.html'), '<!doctype html><html><body>Ambiently Test</body></html>');
    fs.writeFileSync(path.join(tmpDistDir, 'assets', 'app-12345.js'), 'console.log("hello ".repeat(300));');

    process.env.AMBIENTLY_DIST_DIR = tmpDistDir;
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'anon-key-<test>';

    const { createAmbientlyServer } = await import('../server/index');
    const server = createAmbientlyServer();

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });

    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
  });

  after(async () => {
    delete process.env.AMBIENTLY_DIST_DIR;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
    if (closeServer) await closeServer();
    setHomeNetworkGate(null);
    if (tmpDistDir) fs.rmSync(tmpDistDir, { recursive: true, force: true });
  });

  it('serves /api/health with status ok', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { status: string; version: string };
    assert.equal(body.status, 'ok');
    assert.equal(typeof body.version, 'string');
  });

  it('serves dynamic runtime /config.js with XSS-safe escaping and no-store cache header', async () => {
    const res = await fetch(`${baseUrl}/config.js`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const text = await res.text();
    assert.match(text, /window\.__AMBIENTLY_CONFIG__ = /);
    assert.match(text, /https:\/\/example\.supabase\.co/);
    assert.ok(!text.includes('<test>'), 'Expected < to be unicode-escaped');
    assert.ok(text.includes('\\u003ctest>'));
  });

  it('serves immutable hashed assets with gzip compression and SPA fallback for client routes', async () => {
    const assetRes = await fetch(`${baseUrl}/assets/app-12345.js`, {
      headers: { 'Accept-Encoding': 'gzip' },
    });
    assert.equal(assetRes.status, 200);
    assert.equal(assetRes.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    const assetText = await assetRes.text();
    assert.match(assetText, /hello/);

    const spaRes = await fetch(`${baseUrl}/board/kitchen`);
    assert.equal(spaRes.status, 200);
    assert.equal(spaRes.headers.get('cache-control'), 'no-cache');
    const spaHtml = await spaRes.text();
    assert.match(spaHtml, /Ambiently Test/);
  });

  it('returns 400 on /api/rss without url param and 404 on unknown /api routes', async () => {
    const rssRes = await fetch(`${baseUrl}/api/rss`);
    assert.equal(rssRes.status, 400);

    const sportsMissingRes = await fetch(`${baseUrl}/api/sports`);
    assert.equal(sportsMissingRes.status, 400);

    const sportsCrossSiteRes = await fetch(`${baseUrl}/api/sports?leagues=nfl`, {
      headers: { 'Sec-Fetch-Site': 'cross-site' },
    });
    assert.equal(sportsCrossSiteRes.status, 403);

    const discoveryBadMonthRes = await fetch(`${baseUrl}/api/discovery?month=13&day=1`);
    assert.equal(discoveryBadMonthRes.status, 400);

    const unknownApiRes = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(unknownApiRes.status, 404);
  });

  it('lets only trusted dashboard names reach the home network when AMBIENTLY_ALLOW_PRIVATE_FEEDS=true', async () => {
    const { port } = new URL(baseUrl);
    const check = {
      mode: 'check',
      services: [{ id: 'nas', name: 'NAS', url: 'http://192.168.1.50:8080/', enabled: true }],
      cameras: [{ id: 'door', name: 'Door', sourceType: 'snapshot_url', snapshotUrl: 'http://192.168.1.60/snap.jpg', enabled: true }],
    };
    process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS = 'true';
    try {
      // A page on a name its owner pointed at this server (DNS rebinding)
      const rebound = `attacker.example:${port}`;
      const caps = await requestWithHost(baseUrl, 'GET', '/api/homelab', rebound);
      assert.equal(caps.status, 200);
      assert.equal(caps.json.lanAllowed, false);
      assert.equal(caps.json.lanBlockedByHost, true);

      const probe = await requestWithHost(baseUrl, 'POST', '/api/homelab', rebound, check);
      assert.equal(probe.status, 200);
      assert.equal(probe.json.lanBlockedByHost, true);
      assert.equal(probe.json.services[0].blockedByLanGate, true);
      assert.match(probe.json.services[0].detail, /AMBIENTLY_ALLOWED_HOSTS/);
      assert.equal(probe.json.cameras[0].blockedByLanGate, true);
      assert.match(probe.json.cameras[0].error, /AMBIENTLY_ALLOWED_HOSTS/);
      assert.equal(probe.json.cameras[0].imageDataUrl, undefined);

      const ical = await requestWithHost(
        baseUrl,
        'GET',
        `/api/ical?url=${encodeURIComponent('http://192.168.1.50/cal.ics')}`,
        rebound
      );
      assert.equal(ical.status, 400);
      assert.match(ical.json.error, /AMBIENTLY_ALLOWED_HOSTS/);

      // Opened by IP address or a .local name: allowed
      for (const host of [`127.0.0.1:${port}`, `ambiently.local:${port}`, 'raspberrypi']) {
        const res = await requestWithHost(baseUrl, 'GET', '/api/homelab', host);
        assert.equal(res.json.lanAllowed, true, host);
        assert.equal(res.json.lanBlockedByHost, undefined, host);
      }

      // A public domain on AMBIENTLY_ALLOWED_HOSTS without AMBIENTLY_API_KEY refuses LAN reachability,
      // while AMBIENTLY_UNSAFE_PUBLIC_LAN=true explicitly opts in; unlisted names return 403.
      process.env.AMBIENTLY_ALLOWED_HOSTS = 'dashboard.example.com';
      const listedRefused = await requestWithHost(baseUrl, 'GET', '/api/homelab', `dashboard.example.com:${port}`);
      assert.equal(listedRefused.json.lanAllowed, false);
      process.env.AMBIENTLY_UNSAFE_PUBLIC_LAN = 'true';
      const listedOptIn = await requestWithHost(baseUrl, 'GET', '/api/homelab', `dashboard.example.com:${port}`);
      assert.equal(listedOptIn.json.lanAllowed, true);
      delete process.env.AMBIENTLY_UNSAFE_PUBLIC_LAN;
      const unlisted = await requestWithHost(baseUrl, 'GET', '/api/homelab', rebound);
      assert.equal(unlisted.status, 403);
      delete process.env.AMBIENTLY_ALLOWED_HOSTS;

      // With the setting off, the old message stays
      delete process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS;
      const off = await requestWithHost(baseUrl, 'GET', '/api/homelab', `127.0.0.1:${port}`);
      assert.equal(off.json.lanAllowed, false);
      assert.equal(off.json.lanBlockedByHost, undefined);
    } finally {
      delete process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS;
      delete process.env.AMBIENTLY_ALLOWED_HOSTS;
    }
  });

  it('prevents /api/ical server cache and split-horizon feeds from leaking across Host trust boundaries', async () => {
    const { port } = new URL(baseUrl);
    const trustedHost = `127.0.0.1:${port}`;
    const untrustedHost = `attacker.example:${port}`;
    const todayStamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const lanIcsUrl = 'http://192.168.1.50/cached-lan.ics';
    const splitIcsUrl = 'https://split.example/cached-split.ics';

    const makeCalendar = (summary: string) =>
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Ambiently//Test//EN',
        'BEGIN:VEVENT',
        `UID:${summary}@example.org`,
        `DTSTART:${todayStamp}T120000Z`,
        `DTEND:${todayStamp}T130000Z`,
        `SUMMARY:${summary}`,
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n');

    let publicCalls = 0;
    let privateCalls = 0;
    process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS = 'true';
    resetApiRateLimitsForTests();
    setGuardedFetch({
      publicOnly: async () => {
        publicCalls += 1;
        return new Response(makeCalendar('public-event'), {
          status: 200,
          headers: { 'Content-Type': 'text/calendar' },
        });
      },
      privateAllowed: async (targetUrl: string) => {
        privateCalls += 1;
        const label = targetUrl === lanIcsUrl ? 'private-lan-event' : 'private-split-event';
        return new Response(makeCalendar(label), {
          status: 200,
          headers: { 'Content-Type': 'text/calendar' },
        });
      },
    });

    try {
      // 1. Trusted host warms /api/ical cache with a private LAN calendar
      const trustedLan = await requestWithHost(
        baseUrl,
        'GET',
        `/api/ical?url=${encodeURIComponent(lanIcsUrl)}`,
        trustedHost
      );
      assert.equal(trustedLan.status, 200);
      assert.equal(trustedLan.json.events[0]?.summary, 'private-lan-event');
      assert.equal(privateCalls, 1);

      // Untrusted Host requesting that same cached LAN URL must still be rejected (never a 200 cache hit)
      const untrustedLan = await requestWithHost(
        baseUrl,
        'GET',
        `/api/ical?url=${encodeURIComponent(lanIcsUrl)}`,
        untrustedHost
      );
      assert.equal(untrustedLan.status, 400);
      assert.match(untrustedLan.json.error, /AMBIENTLY_ALLOWED_HOSTS/);

      // 2. Public domains MUST always use publicOnly on hop 0 even when AMBIENTLY_ALLOW_PRIVATE_FEEDS=true
      const trustedSplit = await requestWithHost(
        baseUrl,
        'GET',
        `/api/ical?url=${encodeURIComponent(splitIcsUrl)}`,
        trustedHost
      );
      assert.equal(trustedSplit.status, 200);
      assert.equal(trustedSplit.json.events[0]?.summary, 'public-event');
      assert.equal(publicCalls, 1);

      // Untrusted Host also uses publicOnly and never touches privateAllowed
      const untrustedSplit = await requestWithHost(
        baseUrl,
        'GET',
        `/api/ical?url=${encodeURIComponent(splitIcsUrl)}`,
        untrustedHost
      );
      assert.equal(untrustedSplit.status, 200);
      assert.equal(untrustedSplit.json.events[0]?.summary, 'public-event');
      assert.equal(publicCalls, 2);
      assert.equal(privateCalls, 1);
    } finally {
      setGuardedFetch(null);
      resetApiRateLimitsForTests();
      delete process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS;
    }
  });
});
