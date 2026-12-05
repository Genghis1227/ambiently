import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import {
  normalizeHomelabBaseUrl,
  parseStrictHomelabOrigin,
  resolveHomelabCameras,
  resolveHomelabServices,
} from '../src/utils/homelabEngine';
import { stripHomelabCredentialsFromConfig } from '../src/utils/mediaOptimization';
import {
  cleanupOrphanedSharedHomelabCredentials,
  deleteHomelabCredentialsFromVault,
  deleteSharedHomelabCredentialsFromVault,
  loadHomelabCredentialsWithSharedFallback,
  saveHomelabCredentialsToVault,
} from '../src/utils/homelabVault';
import { hasActiveParentPin, isSettingsPinRequired } from '../src/utils/pinValidation';
import {
  clearAllDisplayRoomPreferencesForTests,
  readDisplayRoomPreferences,
  resetDisplayRoomPreferences,
  writeDisplayRoomPreferences,
} from '../src/utils/displayRoomFilter';
import { SoundscapeAudioController } from '../src/utils/soundscapeEngine';
import { onRequestPost as homelabPost } from '../functions/api/homelab';
import { onRequest as apiMiddleware } from '../functions/api/_middleware';
import { onRequestGet as icalGet } from '../functions/api/ical';
import {
  refuseOtherSites,
  resetApiRateLimitsForTests,
  setGuardedFetch,
} from '../functions/_shared/fetchExternal';
import { isBlockedAddress } from '../server/addressGuard';
import { isHostAllowedByEnv, parseValidatedHostHeader } from '../server/index';
import type { DashboardWidget } from '../src/types/dashboard';

describe('Homelab origin & URL credential hardening', () => {
  it('enforces strict origin-only base URLs and strips embedded URL credentials', () => {
    assert.equal(parseStrictHomelabOrigin('http://HomeAssistant.local:8123///'), 'http://homeassistant.local:8123');
    assert.equal(normalizeHomelabBaseUrl('https://ha.example.com'), 'https://ha.example.com');
    assert.equal(parseStrictHomelabOrigin('http://user:pass@192.168.1.50:8123'), '');
    assert.equal(parseStrictHomelabOrigin('http://192.168.1.50:8123?token=abc'), '');
    assert.equal(parseStrictHomelabOrigin('http://192.168.1.50:8123#frag'), '');
    assert.equal(parseStrictHomelabOrigin('http://192.168.1.50:8123/lovelace'), '');

    const services = resolveHomelabServices([
      {
        id: 'svc-1',
        name: 'NAS',
        url: 'https://admin:hunter2@192.168.1.50:5000/webman',
        preset: 'nas',
        enabled: true,
      },
    ]);
    assert.equal(services[0].url, 'https://192.168.1.50:5000/webman');

    const cameras = resolveHomelabCameras([
      {
        id: 'cam-1',
        name: 'Driveway',
        sourceType: 'snapshot_url',
        snapshotUrl: 'http://cam:secret@192.168.1.60/snap.jpg',
        enabled: true,
      },
    ]);
    assert.equal(cameras[0].snapshotUrl, 'http://192.168.1.60/snap.jpg');

    const stripped = stripHomelabCredentialsFromConfig({
      haBaseUrl: 'http://user:pw@192.168.1.50:8123',
      services: [{ id: 's1', name: 'Svc', url: 'http://u:p@192.168.1.2/admin', enabled: true }],
      cameras: [{ id: 'c1', name: 'Cam', snapshotUrl: 'http://u:p@192.168.1.3/s.jpg', token: 'drop', enabled: true }],
    });
    assert.equal(stripped.haBaseUrl, 'http://192.168.1.50:8123/');
    assert.equal((stripped.services as Array<{ url: string }>)[0].url, 'http://192.168.1.2/admin');
    assert.equal((stripped.cameras as Array<{ snapshotUrl: string; token?: string }>)[0].snapshotUrl, 'http://192.168.1.3/s.jpg');
    assert.equal('token' in (stripped.cameras as Array<Record<string, unknown>>)[0], false);
  });

  it('rejects oversized homelab request bodies, validates raster magic bytes, and skips unchanged media artwork', async () => {
    const prevAllow = process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS;
    process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS = 'true';
    resetApiRateLimitsForTests();

    try {
      const oversizedRes = await homelabPost({
        request: new Request('https://ambiently.local/api/homelab', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pad: 'a'.repeat(34 * 1024) }),
        }),
      });
      assert.equal(oversizedRes.status, 413);

      // Valid PNG magic bytes for artwork caching test
      const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
      const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
      let artworkFetches = 0;

      setGuardedFetch({
        publicOnly: async () => new Response('unused', { status: 500 }),
        privateAllowed: async (targetUrl: string) => {
          if (targetUrl.endsWith('/api/states/media_player.living_room')) {
            return new Response(
              JSON.stringify({
                state: 'playing',
                attributes: {
                  friendly_name: 'Living Room',
                  media_title: 'Song A',
                  entity_picture: '/api/media_player_proxy/media_player.living_room?token=abc',
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (targetUrl.endsWith('/api/states/media_player.spoofed')) {
            return new Response(
              JSON.stringify({
                state: 'playing',
                attributes: {
                  friendly_name: 'Spoofed',
                  media_title: 'Bad Image',
                  entity_picture: '/api/media_player_proxy/media_player.spoofed?token=bad',
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (targetUrl.endsWith('/api/states/media_player.traversal')) {
            return new Response(
              JSON.stringify({
                state: 'playing',
                attributes: {
                  friendly_name: 'Traversal',
                  media_title: 'Bad Path',
                  entity_picture: '/api/%2e%2e/secrets#frag',
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (targetUrl.includes('media_player.living_room')) {
            artworkFetches += 1;
            return new Response(pngBytes, { status: 200, headers: { 'Content-Type': 'image/png' } });
          }
          if (targetUrl.includes('media_player.spoofed')) {
            artworkFetches += 1;
            return new Response(svgBytes, { status: 200, headers: { 'Content-Type': 'image/png' } });
          }
          artworkFetches += 1;
          return new Response('should-not-fetch', { status: 404 });
        },
      });

      const firstRes = await homelabPost({
        request: new Request('https://ambiently.local/api/homelab', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'ha_media_player',
            baseUrl: 'http://192.168.1.50:8123',
            accessToken: 'ha-token-1234',
            entityId: 'media_player.living_room',
          }),
        }),
      });
      assert.equal(firstRes.status, 200);
      const firstBody = (await firstRes.json()) as {
        artworkDataUrl?: string;
        artworkKey?: string;
        artworkUnchanged?: boolean;
      };
      assert.ok(firstBody.artworkDataUrl?.startsWith('data:image/png;base64,'));
      assert.ok(firstBody.artworkKey);
      assert.equal(firstBody.artworkUnchanged, undefined);
      assert.equal(artworkFetches, 1);

      // Sending matching lastArtworkKey skips redundant image fetch + base64 encoding
      const cachedRes = await homelabPost({
        request: new Request('https://ambiently.local/api/homelab', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'ha_media_player',
            baseUrl: 'http://192.168.1.50:8123',
            accessToken: 'ha-token-1234',
            entityId: 'media_player.living_room',
            lastArtworkKey: firstBody.artworkKey,
          }),
        }),
      });
      const cachedBody = (await cachedRes.json()) as {
        artworkDataUrl?: string;
        artworkUnchanged?: boolean;
      };
      assert.equal(cachedBody.artworkUnchanged, true);
      assert.equal(cachedBody.artworkDataUrl, undefined);
      assert.equal(artworkFetches, 1);

      // Spoofed SVG bytes under image/png Content-Type are dropped
      const spoofedRes = await homelabPost({
        request: new Request('https://ambiently.local/api/homelab', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'ha_media_player',
            baseUrl: 'http://192.168.1.50:8123',
            accessToken: 'ha-token-1234',
            entityId: 'media_player.spoofed',
          }),
        }),
      });
      const spoofedBody = (await spoofedRes.json()) as { artworkDataUrl?: string };
      assert.equal(spoofedBody.artworkDataUrl, undefined);

      // Encoded traversal / fragment paths are never fetched
      const prevFetches = artworkFetches;
      const traversalRes = await homelabPost({
        request: new Request('https://ambiently.local/api/homelab', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'ha_media_player',
            baseUrl: 'http://192.168.1.50:8123',
            accessToken: 'ha-token-1234',
            entityId: 'media_player.traversal',
          }),
        }),
      });
      const traversalBody = (await traversalRes.json()) as { artworkDataUrl?: string };
      assert.equal(traversalBody.artworkDataUrl, undefined);
      assert.equal(artworkFetches, prevFetches);
    } finally {
      setGuardedFetch(null);
      resetApiRateLimitsForTests();
      if (prevAllow === undefined) delete process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS;
      else process.env.AMBIENTLY_ALLOW_PRIVATE_FEEDS = prevAllow;
    }
  });
});

describe('Edge middleware, Host validation, SSRF ranges, auth throttling, and iCal caps', () => {
  it('applies baseline security and error cache-control headers in /api/_middleware', async () => {
    const okRes = await apiMiddleware({
      request: new Request('https://ambiently.example/api/health'),
      next: async () => new Response('{"ok":true}', { status: 200 }),
    });
    assert.equal(okRes.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.equal(okRes.headers.get('Referrer-Policy'), 'no-referrer');
    assert.equal(okRes.headers.get('X-Robots-Tag'), 'noindex, nofollow');

    const errRes = await apiMiddleware({
      request: new Request('https://ambiently.example/api/rss'),
      next: async () => new Response('error', { status: 502 }),
    });
    assert.equal(errRes.headers.get('Cache-Control'), 'private, no-store');
  });

  it('validates Host headers and AMBIENTLY_ALLOWED_HOSTS allowlist', () => {
    assert.equal(parseValidatedHostHeader('ambiently.local:8080'), 'ambiently.local:8080');
    assert.equal(parseValidatedHostHeader('[::1]:8080'), '[::1]:8080');
    assert.equal(parseValidatedHostHeader('user@evil.example'), null);
    assert.equal(parseValidatedHostHeader('good.example/path'), null);
    assert.equal(parseValidatedHostHeader('bad.example:99999'), null);

    assert.equal(isHostAllowedByEnv('anything.local', ''), true);
    assert.equal(isHostAllowedByEnv('ambiently.local:8080', 'ambiently.local, dashboard.trinhism.com'), true);
    assert.equal(isHostAllowedByEnv('evil.example', 'ambiently.local, dashboard.trinhism.com'), false);
  });

  it('blocks cloud metadata, NAT64, Teredo, and transition IP ranges', () => {
    for (const ip of ['100.100.100.200', 'fd00:ec2::254', '2001::1', '::192.168.1.1', '64:ff9b::8.8.8.8', '100::1', '2001:2::1']) {
      assert.equal(isBlockedAddress(ip, true), true, `${ip} must always be blocked`);
    }
  });

  it('rate-limits repeated failed AMBIENTLY_API_KEY attempts at 20 failures per minute', () => {
    resetApiRateLimitsForTests();
    const prevKey = process.env.AMBIENTLY_API_KEY;
    process.env.AMBIENTLY_API_KEY = 'strong-test-key-xyz';
    try {
      for (let i = 0; i < 20; i++) {
        const res = refuseOtherSites(
          new Request('https://ambiently.example/api/homelab', {
            headers: { 'Sec-Fetch-Site': 'same-origin', 'X-Ambiently-Key': 'wrong' },
          })
        );
        assert.equal(res?.status, 401);
      }
      const throttled = refuseOtherSites(
        new Request('https://ambiently.example/api/homelab', {
          headers: { 'Sec-Fetch-Site': 'same-origin', 'X-Ambiently-Key': 'wrong' },
        })
      );
      assert.equal(throttled?.status, 429);
    } finally {
      if (prevKey === undefined) delete process.env.AMBIENTLY_API_KEY;
      else process.env.AMBIENTLY_API_KEY = prevKey;
      resetApiRateLimitsForTests();
    }
  });

  it('caps parsed iCal events globally to avoid runaway feed expansion', async () => {
    resetApiRateLimitsForTests();
    const todayStamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Ambiently//Test//EN',
    ];
    for (let i = 0; i < 5020; i++) {
      lines.push(
        'BEGIN:VEVENT',
        `UID:evt-${i}@example.org`,
        `DTSTART:${todayStamp}T100000Z`,
        `DTEND:${todayStamp}T110000Z`,
        `SUMMARY:Event ${i}`,
        'END:VEVENT'
      );
    }
    lines.push('END:VCALENDAR');
    const hugeIcs = lines.join('\r\n');

    setGuardedFetch({
      publicOnly: async () => new Response(hugeIcs, { status: 200, headers: { 'Content-Type': 'text/calendar' } }),
      privateAllowed: async () => new Response('unused', { status: 500 }),
    });
    try {
      const res = await icalGet({
        request: new Request(
          'https://ambiently.example/api/ical?url=' +
            encodeURIComponent('https://example.org/huge-test-v2.ics'),
          { headers: { 'Sec-Fetch-Site': 'same-origin' } }
        ),
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as { events: unknown[] };
      assert.ok(body.events.length <= 5000);
      assert.equal(body.events.length, 5000);
    } finally {
      setGuardedFetch(null);
      resetApiRateLimitsForTests();
    }
  });
});

describe('Reader sanitizer, PIN helper, vault cleanup, room prefs, and lazy soundscape audio', () => {
  it('configures DOMPurify with ALLOW_DATA_ATTR: false and forbidden download/target attributes', async () => {
    const prevWindow = (globalThis as unknown as { window?: unknown }).window;
    const dom = parseHTML('<!doctype html><html><body></body></html>');
    (globalThis as unknown as { window: unknown }).window = dom.window;
    try {
      const { default: createDOMPurify } = await import('dompurify');
      const instance = (
        typeof createDOMPurify === 'function' ? createDOMPurify(dom.window as unknown as Window) : createDOMPurify
      ) as { sanitize?: (html: string, cfg: Record<string, unknown>) => string; isSupported?: boolean };
      if (instance?.isSupported && typeof instance.sanitize === 'function') {
        const clean = instance.sanitize(
          '<p><a href="https://example.org/file.pdf" download="evil.exe" target="_blank" data-track="1">Link</a></p>',
          {
            USE_PROFILES: { html: true },
            ALLOW_DATA_ATTR: false,
            FORBID_TAGS: ['form', 'input', 'button', 'textarea', 'select', 'option', 'style', 'link', 'meta', 'base', 'iframe', 'frame', 'frameset', 'object', 'embed', 'noscript', 'template'],
            FORBID_ATTR: ['style', 'srcdoc', 'formaction', 'action', 'download', 'target'],
          }
        );
        assert.ok(!clean.includes('download'));
        assert.ok(!clean.includes('target='));
        assert.ok(!clean.includes('data-track'));
      }
      const { readFileSync } = await import('node:fs');
      const { resolve } = await import('node:path');
      const src = readFileSync(resolve(process.cwd(), 'src/utils/readerSanitize.ts'), 'utf8');
      assert.match(src, /ALLOW_DATA_ATTR:\s*false/);
      assert.match(src, /'download'/);
      assert.match(src, /'target'/);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as unknown as { window?: unknown }).window;
      } else {
        (globalThis as unknown as { window: unknown }).window = prevWindow;
      }
    }
  });

  it('distinguishes hasActiveParentPin from settingsPinOptOut', () => {
    const optOutSettings = {
      pinLockEnabled: true,
      pinHash: 'pbkdf2$1$salt$hash',
      settingsPinOptOut: true,
      lockSettingsAccess: false,
    };
    assert.equal(hasActiveParentPin(optOutSettings), true);
    assert.equal(isSettingsPinRequired(optOutSettings), false);
    assert.equal(hasActiveParentPin({ pinLockEnabled: false, pinHash: null }), false);
  });

  it('cleans up orphaned shared homelab credentials while preserving in-use origins', async () => {
    await deleteHomelabCredentialsFromVault('w1');
    await deleteSharedHomelabCredentialsFromVault();
    await saveHomelabCredentialsToVault('w1', {
      haAccessToken: 'shared-ha-token-1234',
      boundOrigin: 'http://ha.local:8123',
    });

    // Different origin does NOT wipe shared token
    await deleteSharedHomelabCredentialsFromVault('http://other.local:8123');
    assert.equal(
      (await loadHomelabCredentialsWithSharedFallback('w2', 'http://ha.local:8123'))?.haAccessToken,
      'shared-ha-token-1234'
    );

    // When another active widget still uses the origin, cleanup keeps the shared token
    const remainingWidget = {
      id: 'w2',
      tabId: 'tab-1',
      type: 'homelab',
      title: 'Homelab',
      config: { haBaseUrl: 'http://ha.local:8123' },
    } as unknown as DashboardWidget;
    await cleanupOrphanedSharedHomelabCredentials([remainingWidget]);
    assert.equal(
      (await loadHomelabCredentialsWithSharedFallback('w2', 'http://ha.local:8123'))?.haAccessToken,
      'shared-ha-token-1234'
    );

    // When no remaining widget uses http://ha.local:8123, cleanup revokes shared token
    await cleanupOrphanedSharedHomelabCredentials([]);
    assert.equal(await loadHomelabCredentialsWithSharedFallback('w2', 'http://ha.local:8123'), null);
    await deleteHomelabCredentialsFromVault('w1');
  });

  it('persists and resets per-board display room preferences cleanly', () => {
    clearAllDisplayRoomPreferencesForTests();
    writeDisplayRoomPreferences({ roomName: 'Kitchen', localHomeTabId: 'tab-2' }, 'board-a');
    assert.equal(readDisplayRoomPreferences('board-a').roomName, 'Kitchen');
    assert.equal(readDisplayRoomPreferences('board-b').roomName, '');
    resetDisplayRoomPreferences('board-a');
    assert.equal(readDisplayRoomPreferences('board-a').roomName, '');
    clearAllDisplayRoomPreferencesForTests();
  });

  it('lazily constructs only non-zero soundscape channels and tears down muted channels', () => {
    const prevWindow = (globalThis as unknown as { window?: unknown }).window;
    let startedSources = 0;
    let stoppedSources = 0;
    let createdOscillators = 0;

    class FakeAudioParam {
      value = 0;
      setValueAtTime(v: number) {
        this.value = v;
      }
      setTargetAtTime(v: number) {
        this.value = v;
      }
      cancelScheduledValues() {}
      exponentialRampToValueAtTime() {}
    }

    class FakeAudioNode {
      connect() {}
      disconnect() {}
    }

    class FakeGainNode extends FakeAudioNode {
      gain = new FakeAudioParam();
    }

    class FakeBiquadFilter extends FakeAudioNode {
      type = 'lowpass';
      frequency = new FakeAudioParam();
      Q = new FakeAudioParam();
      gain = new FakeAudioParam();
    }

    class FakeBufferSource extends FakeAudioNode {
      buffer: unknown = null;
      loop = false;
      playbackRate = new FakeAudioParam();
      start() {
        startedSources += 1;
      }
      stop() {
        stoppedSources += 1;
      }
    }

    class FakeOscillator extends FakeAudioNode {
      type = 'sine';
      frequency = new FakeAudioParam();
      start() {
        createdOscillators += 1;
      }
      stop() {
        stoppedSources += 1;
      }
    }

    class FakeAudioContext {
      sampleRate = 48000;
      currentTime = 0;
      state: 'running' | 'suspended' | 'closed' = 'running';
      destination = {};
      createGain() {
        return new FakeGainNode();
      }
      createBiquadFilter() {
        return new FakeBiquadFilter();
      }
      createBuffer(_ch: number, len: number) {
        return {
          getChannelData: () => new Float32Array(len),
        };
      }
      createBufferSource() {
        return new FakeBufferSource();
      }
      createOscillator() {
        return new FakeOscillator();
      }
      async resume() {}
      async close() {
        this.state = 'closed';
      }
    }

    (globalThis as unknown as { window: unknown }).window = {
      AudioContext: FakeAudioContext,
      setTimeout: (fn: () => void) => {
        fn();
        return 1;
      },
      clearTimeout: () => {},
    };

    try {
      const controller = new SoundscapeAudioController();
      controller.start(
        { rain: 60, fireplace: 0, brown_noise: 0, ocean: 0, forest_wind: 0 },
        70
      );
      assert.equal(startedSources, 1, 'only active rain channel source should start');
      assert.equal(createdOscillators, 0, 'muted ocean/wind oscillators must stay dormant');

      controller.updateMix(
        { rain: 0, fireplace: 0, brown_noise: 0, ocean: 0, forest_wind: 0 },
        70
      );
      assert.equal(stoppedSources, 1, 'muting rain channel to 0 must tear down its source');

      controller.dispose();
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as unknown as { window?: unknown }).window;
      } else {
        (globalThis as unknown as { window: unknown }).window = prevWindow;
      }
    }
  });
});
