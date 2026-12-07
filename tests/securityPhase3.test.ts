import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';

import { getTurnstileSiteKey, isTurnstileEnabled } from '../src/utils/turnstile.ts';
import {
  applyPinLockTransition,
  isValidPinFormat,
  normalizePinLockSettings,
  resolveStoredPinLength,
  sanitizePinDigits,
  validatePinSetup,
} from '../src/utils/pinValidation.ts';
import { hashPinSecure, verifyPinSecure } from '../src/utils/pinSecurity.ts';
import {
  onRequestGet as icalGet,
  onRequestPost as icalPost,
} from '../functions/api/ical.ts';
import {
  onRequestGet as gphotosGet,
  onRequestPost as gphotosPost,
} from '../functions/api/gphotos.ts';
import {
  onRequestGet as gdriveGet,
  onRequestPost as gdrivePost,
} from '../functions/api/gdrive.ts';
import { clearFeedMemoryCaches, testCalendarFeed } from '../src/services/feeds.ts';
import { fetchGoogleDriveFolder, fetchGooglePhotosAlbum } from '../src/services/photos.ts';
import { buildRuntimeConfigScript, createAmbientlyServer } from '../server/index.ts';
import type { AppSettings } from '../src/types/dashboard';

function makePinSettings(overrides: Partial<AppSettings> = {}): AppSettings {
  return {
    id: 'global',
    dashboardTitle: 'Ambiently Command Center',
    dockPosition: 'left',
    carouselEnabled: true,
    defaultRotateDurationSec: 30,
    displayDensity: 1.0,
    wakeLockEnabled: true,
    nightModeEnabled: false,
    nightModeStart: '22:00',
    nightModeEnd: '07:00',
    nightModeStyle: 'dim',
    nightDimOpacity: 0.85,
    nightModeWakeTimeoutMin: 2,
    nightScheduleEnabled: true,
    snapToGrid: false,
    defaultWidgetStyle: 'auto',
    isDockHidden: false,
    autoHideCursor: true,
    cursorIdleTimeoutSec: 3,
    commonPhotos: [],
    photoAutoSyncInterval: 'daily',
    pinLockEnabled: false,
    pinHash: null,
    isLocked: false,
    lockFullscreenKiosk: true,
    lockCanvasEditing: false,
    lockSettingsAccess: true,
    settingsPinOptOut: false,
    updated_at: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('Phase 3.1: Opt-in Cloudflare Turnstile configuration & CSP', () => {
  it('returns empty site key when unconfigured and reads runtime window.__AMBIENTLY_CONFIG__', () => {
    const prevWindow = (globalThis as Record<string, unknown>).window;
    try {
      delete (globalThis as Record<string, unknown>).window;
      assert.equal(getTurnstileSiteKey(), '');
      assert.equal(isTurnstileEnabled(), false);

      (globalThis as Record<string, unknown>).window = {
        __AMBIENTLY_CONFIG__: { turnstileSiteKey: '  0x4AAAAAA_test_site_key  ' },
      };
      assert.equal(getTurnstileSiteKey(), '0x4AAAAAA_test_site_key');
      assert.equal(isTurnstileEnabled(), true);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as Record<string, unknown>).window;
      } else {
        (globalThis as Record<string, unknown>).window = prevWindow;
      }
    }
  });

  it('exposes optional TURNSTILE_SITE_KEY in server /config.js runtime script without leaking when unset', () => {
    const prevKey = process.env.TURNSTILE_SITE_KEY;
    const prevViteKey = process.env.VITE_TURNSTILE_SITE_KEY;
    try {
      delete process.env.TURNSTILE_SITE_KEY;
      delete process.env.VITE_TURNSTILE_SITE_KEY;
      const emptyScript = buildRuntimeConfigScript();
      assert.doesNotMatch(emptyScript, /turnstileSiteKey/);

      process.env.TURNSTILE_SITE_KEY = '0x4AAAAAA_runtime_key';
      const populatedScript = buildRuntimeConfigScript();
      assert.match(populatedScript, /"turnstileSiteKey":"0x4AAAAAA_runtime_key"/);
    } finally {
      if (prevKey === undefined) delete process.env.TURNSTILE_SITE_KEY;
      else process.env.TURNSTILE_SITE_KEY = prevKey;
      if (prevViteKey === undefined) delete process.env.VITE_TURNSTILE_SITE_KEY;
      else process.env.VITE_TURNSTILE_SITE_KEY = prevViteKey;
    }
  });

  it('allows Cloudflare Turnstile script origin in public/_headers CSP while keeping strict defaults', () => {
    const headersPath = path.resolve(process.cwd(), 'public', '_headers');
    const content = fs.readFileSync(headersPath, 'utf8');
    assert.match(content, /script-src 'self' https:\/\/challenges\.cloudflare\.com/);
    assert.match(content, /object-src 'none'/);
  });
});

describe('Phase 3.2: Secret feed POST JSON endpoints & client callers', () => {
  it('/api/ical POST rejects cross-site, oversized (>8 KB), and invalid JSON bodies, and parses valid ICS', async () => {
    const crossSiteRes = await icalPost({
      request: new Request('https://dashboard.trinhism.com/api/ical', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Sec-Fetch-Site': 'cross-site',
        },
        body: JSON.stringify({ url: 'https://cal.example.com/secret.ics' }),
      }),
    });
    assert.equal(crossSiteRes.status, 403);

    const oversizedRes = await icalPost({
      request: new Request('https://dashboard.trinhism.com/api/ical', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Sec-Fetch-Site': 'same-origin',
        },
        body: JSON.stringify({ url: 'https://cal.example.com/' + 'a'.repeat(9000) }),
      }),
    });
    assert.equal(oversizedRes.status, 413);

    const badJsonRes = await icalPost({
      request: new Request('https://dashboard.trinhism.com/api/ical', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Sec-Fetch-Site': 'same-origin',
        },
        body: '{not-valid-json',
      }),
    });
    assert.equal(badJsonRes.status, 400);

    const now = new Date();
    const y = now.getUTCFullYear();
    const m = String(now.getUTCMonth() + 1).padStart(2, '0');
    const d = String(now.getUTCDate()).padStart(2, '0');
    const sampleIcs = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:phase3-post-test-1',
      `DTSTART:${y}${m}${d}T120000Z`,
      `DTEND:${y}${m}${d}T130000Z`,
      'SUMMARY:Phase 3 POST Calendar Event',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const prevFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () =>
        new Response(sampleIcs, {
          status: 200,
          headers: { 'Content-Type': 'text/calendar' },
        })) as typeof fetch;

      const postRes = await icalPost({
        request: new Request('https://dashboard.trinhism.com/api/ical', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Sec-Fetch-Site': 'same-origin',
          },
          body: JSON.stringify({
            url: 'https://cal.example.com/private-token-abc/basic.ics',
            refresh: true,
          }),
        }),
      });
      assert.equal(postRes.status, 200);
      const postJson = (await postRes.json()) as { events: { summary: string }[] };
      assert.equal(postJson.events.length, 1);
      assert.equal(postJson.events[0].summary, 'Phase 3 POST Calendar Event');

      // Backward-compatible GET continues working
      const getRes = await icalGet({
        request: new Request(
          'https://dashboard.trinhism.com/api/ical?url=' +
            encodeURIComponent('https://cal.example.com/private-token-get/basic.ics'),
          { headers: { 'Sec-Fetch-Site': 'same-origin' } }
        ),
      });
      assert.equal(getRes.status, 200);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  it('/api/gphotos POST enforces same-site, 8 KB body cap, host allowlist, and parses shared album HTML', async () => {
    const crossSiteRes = await gphotosPost({
      request: new Request('https://dashboard.trinhism.com/api/gphotos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site' },
        body: JSON.stringify({ url: 'https://photos.app.goo.gl/abc123' }),
      }),
    });
    assert.equal(crossSiteRes.status, 403);

    const oversizedRes = await gphotosPost({
      request: new Request('https://dashboard.trinhism.com/api/gphotos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' },
        body: JSON.stringify({ url: 'https://photos.app.goo.gl/' + 'x'.repeat(9000) }),
      }),
    });
    assert.equal(oversizedRes.status, 413);

    const badHostRes = await gphotosPost({
      request: new Request('https://dashboard.trinhism.com/api/gphotos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' },
        body: JSON.stringify({ url: 'https://evil.example.com/album' }),
      }),
    });
    assert.equal(badHostRes.status, 400);

    const sampleHtml = `
      <html>
        <head><meta property="og:title" content="Family Trip · Google Photos"></head>
        <body>
          <img src="https://lh3.googleusercontent.com/pw/ABC123456789xyz">
        </body>
      </html>
    `;
    const prevFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () =>
        new Response(sampleHtml, {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        })) as typeof fetch;

      const postRes = await gphotosPost({
        request: new Request('https://dashboard.trinhism.com/api/gphotos', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' },
          body: JSON.stringify({ url: 'https://photos.app.goo.gl/secretAlbum123', maxPhotos: 50 }),
        }),
      });
      assert.equal(postRes.status, 200);
      const data = (await postRes.json()) as { title: string; count: number; photos: { url: string }[] };
      assert.equal(data.title, 'Family Trip');
      assert.equal(data.count, 1);
      assert.match(data.photos[0].url, /lh3\.googleusercontent\.com\/pw\/ABC123456789xyz=w1920-h1080/);

      const getRes = await gphotosGet({
        request: new Request(
          'https://dashboard.trinhism.com/api/gphotos?url=' +
            encodeURIComponent('https://photos.app.goo.gl/secretAlbum123'),
          { headers: { 'Sec-Fetch-Site': 'same-origin' } }
        ),
      });
      assert.equal(getRes.status, 200);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  it('/api/gdrive POST enforces same-site, 8 KB body cap, and parses shared folder HTML', async () => {
    const crossSiteRes = await gdrivePost({
      request: new Request('https://dashboard.trinhism.com/api/gdrive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site' },
        body: JSON.stringify({ url: 'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQr' }),
      }),
    });
    assert.equal(crossSiteRes.status, 403);

    const oversizedRes = await gdrivePost({
      request: new Request('https://dashboard.trinhism.com/api/gdrive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' },
        body: JSON.stringify({ url: 'a'.repeat(9000) }),
      }),
    });
    assert.equal(oversizedRes.status, 413);

    const sampleDriveHtml = `
      <html>
        <head><title>Vacation Photos</title></head>
        <body>
          <div id="entry-FileId123456789"><div class="flip-entry-title">sunset.jpg</div></div>
        </body>
      </html>
    `;
    const prevFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () =>
        new Response(sampleDriveHtml, {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        })) as typeof fetch;

      const postRes = await gdrivePost({
        request: new Request('https://dashboard.trinhism.com/api/gdrive', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' },
          body: JSON.stringify({ url: 'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQr' }),
        }),
      });
      assert.equal(postRes.status, 200);
      const data = (await postRes.json()) as { title: string; count: number; photos: { id: string }[] };
      assert.equal(data.title, 'Vacation Photos');
      assert.equal(data.count, 1);
      assert.equal(data.photos[0].id, 'gdrive-FileId123456789');

      const getRes = await gdriveGet({
        request: new Request(
          'https://dashboard.trinhism.com/api/gdrive?folderId=1AbCdEfGhIjKlMnOpQr',
          { headers: { 'Sec-Fetch-Site': 'same-origin' } }
        ),
      });
      assert.equal(getRes.status, 200);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  it('client services send POST JSON bodies without putting secret URLs in query strings', async () => {
    clearFeedMemoryCaches();
    const calls: { url: string; method?: string; body?: string }[] = [];
    const prevFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const reqUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        calls.push({
          url: reqUrl,
          method: init?.method,
          body: typeof init?.body === 'string' ? init.body : undefined,
        });
        if (reqUrl === '/api/ical') {
          return new Response(JSON.stringify({ events: [], total: 0 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            title: 'Test Album',
            count: 1,
            totalAlbumCount: 1,
            photos: [{ id: 'p1', url: 'https://lh3.googleusercontent.com/pw/test=w1920-h1080', source: 'gdrive' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      await testCalendarFeed('https://calendar.google.com/calendar/ical/secret-token/basic.ics');
      await fetchGooglePhotosAlbum('https://photos.app.goo.gl/secretAlbumToken', 250);
      await fetchGoogleDriveFolder('https://drive.google.com/drive/folders/1SecretFolderId12345');

      assert.equal(calls.length, 3);
      assert.equal(calls[0].url, '/api/ical');
      assert.equal(calls[0].method, 'POST');
      assert.deepEqual(JSON.parse(calls[0].body || '{}'), {
        url: 'https://calendar.google.com/calendar/ical/secret-token/basic.ics',
      });

      assert.equal(calls[1].url, '/api/gphotos');
      assert.equal(calls[1].method, 'POST');
      assert.deepEqual(JSON.parse(calls[1].body || '{}'), {
        url: 'https://photos.app.goo.gl/secretAlbumToken',
        maxPhotos: 250,
      });

      assert.equal(calls[2].url, '/api/gdrive');
      assert.equal(calls[2].method, 'POST');
      assert.deepEqual(JSON.parse(calls[2].body || '{}'), {
        url: 'https://drive.google.com/drive/folders/1SecretFolderId12345',
      });
    } finally {
      globalThis.fetch = prevFetch;
      clearFeedMemoryCaches();
    }
  });

  it('self-hosted Node server routes POST /api/ical, /api/gphotos, and /api/gdrive', async () => {
    const server = createAmbientlyServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;
    try {
      for (const route of ['ical', 'gphotos', 'gdrive']) {
        const res = await fetch(`${baseUrl}/api/${route}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        // Route exists and invokes POST handler (returns 400 missing url, not 405 Method Not Allowed)
        assert.equal(res.status, 400, `POST /api/${route} should be routed to POST handler`);
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('Phase 3.3: Optional 6-digit Parent PIN support (backward compatible with 4-digit PINs)', () => {
  it('accepts both 4-digit and 6-digit numeric PIN formats and rejects invalid lengths/characters', () => {
    assert.equal(isValidPinFormat('2580'), true);
    assert.equal(isValidPinFormat('258042'), true);
    assert.equal(isValidPinFormat('123'), false);
    assert.equal(isValidPinFormat('12345'), false);
    assert.equal(isValidPinFormat('1234567'), false);
    assert.equal(isValidPinFormat('12ab'), false);
    assert.equal(isValidPinFormat('12345a'), false);
  });

  it('sanitizes and validates 6-digit PIN setup while keeping 4-digit defaults intact', () => {
    assert.equal(sanitizePinDigits('a1b2c3d4e5f6g7'), '1234');
    assert.equal(sanitizePinDigits('a1b2c3d4e5f6g7', 6), '123456');

    assert.deepEqual(validatePinSetup('12345', '1', 6), {
      canSubmit: false,
      hasMismatch: true,
      errorMessage: 'Enter a 6-digit PIN first.',
    });
    assert.deepEqual(validatePinSetup('123456', '123', 6), {
      canSubmit: false,
      hasMismatch: false,
      errorMessage: null,
    });
    assert.deepEqual(validatePinSetup('123456', '124', 6), {
      canSubmit: false,
      hasMismatch: true,
      errorMessage: 'PINs do not match.',
    });
    assert.deepEqual(validatePinSetup('123456', '123456', 6), {
      canSubmit: true,
      hasMismatch: false,
      errorMessage: null,
    });
    // Auto-inferred 6-digit validation when requiredLength is omitted
    assert.deepEqual(validatePinSetup('654321', '654321'), {
      canSubmit: true,
      hasMismatch: false,
      errorMessage: null,
    });
  });

  it('resolves stored pinLength with 4-digit fallback and transitions cleanly on enable/disable', () => {
    assert.equal(resolveStoredPinLength(undefined), 4);
    assert.equal(resolveStoredPinLength(makePinSettings()), 4);
    assert.equal(resolveStoredPinLength(makePinSettings({ pinLength: 6 })), 6);

    const base = makePinSettings();
    const enabled6 = applyPinLockTransition(base, 'pbkdf2$hash', 6);
    assert.equal(enabled6.pinLockEnabled, true);
    assert.equal(enabled6.pinLength, 6);

    const disabled = applyPinLockTransition({ ...base, ...enabled6 }, null);
    assert.equal(disabled.pinLockEnabled, false);
    assert.equal(disabled.pinHash, null);
    assert.equal(disabled.pinLength, undefined);

    const normalized = normalizePinLockSettings(
      makePinSettings({ pinLockEnabled: false, pinHash: null, pinLength: 6 })
    );
    assert.equal(normalized.repaired, true);
    assert.equal(normalized.settings.pinLength, undefined);
  });

  it('hashes and verifies 6-digit PINs with salted PBKDF2 while keeping 4-digit hashes compatible', async () => {
    const hash6 = await hashPinSecure('258042');
    assert.match(hash6, /^pbkdf2\$120000\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
    assert.deepEqual(await verifyPinSecure('258042', hash6), {
      valid: true,
      needsUpgrade: false,
    });
    assert.deepEqual(await verifyPinSecure('2580', hash6), {
      valid: false,
      needsUpgrade: false,
    });

    // Existing 4-digit legacy SHA-256 hash still verifies and requests transparent upgrade
    const legacy4 = crypto.createHash('sha256').update('2580').digest('hex');
    assert.deepEqual(await verifyPinSecure('2580', legacy4), {
      valid: true,
      needsUpgrade: true,
    });
  });
});
