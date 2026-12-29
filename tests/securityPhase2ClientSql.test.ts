import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  formatHomeAssistantEntityReading,
  resolveHomeAssistantEntities,
} from '../src/utils/homelabEngine';
import { sanitizeSnapshotImageUrl } from '../src/utils/snapshotSanitize';
import {
  buildPlexItemUrl,
  getPlexPhotoLibraries,
  getPlexPhotosFromSection,
  getPlexSectionFolders,
  getPlexSectionTotalPhotos,
  getPlexSectionYears,
} from '../src/services/plex';

describe('Phase 2 Client Security & Supabase SQL Hardening', () => {
  it('1. always enforces Parent PIN on sensitive Home Assistant domains regardless of synced requirePin: false', () => {
    const entities = resolveHomeAssistantEntities([
      { id: 'e-lock', entityId: 'lock.front_door', allowControl: true, requirePin: false },
      { id: 'e-cover', entityId: 'cover.garage_door', allowControl: true, requirePin: false },
      {
        id: 'e-alarm',
        entityId: 'alarm_control_panel.home',
        allowControl: true,
        requirePin: false,
      },
      { id: 'e-light', entityId: 'light.living_room', allowControl: true, requirePin: false },
      { id: 'e-switch', entityId: 'switch.desk_lamp', allowControl: true, requirePin: true },
    ]);

    assert.equal(entities.length, 5);
    assert.equal(entities[0].requirePin, true, 'lock.* must always require PIN');
    assert.equal(entities[1].requirePin, true, 'cover.* must always require PIN');
    assert.equal(entities[2].requirePin, true, 'alarm_control_panel.* must always require PIN');
    assert.equal(entities[3].requirePin, false, 'non-sensitive light.* may opt out of PIN');
    assert.equal(entities[4].requirePin, true, 'non-sensitive switch.* may opt in to PIN');

    // Direct target passed to formatHomeAssistantEntityReading with requirePin: false still enforces PIN
    const lockReading = formatHomeAssistantEntityReading(
      { id: 'e-lock', entityId: 'lock.front_door', allowControl: true, requirePin: false, enabled: true },
      { state: 'locked' }
    );
    assert.equal(lockReading.requiresPin, true);

    const coverReading = formatHomeAssistantEntityReading(
      { id: 'e-cover', entityId: 'cover.garage_door', allowControl: true, requirePin: false, enabled: true },
      { state: 'closed' }
    );
    assert.equal(coverReading.requiresPin, true);

    const alarmReading = formatHomeAssistantEntityReading(
      {
        id: 'e-alarm',
        entityId: 'alarm_control_panel.home',
        allowControl: true,
        requirePin: false,
        enabled: true,
      },
      { state: 'armed_home' }
    );
    assert.equal(alarmReading.requiresPin, true);

    const lightReading = formatHomeAssistantEntityReading(
      { id: 'e-light', entityId: 'light.living_room', allowControl: true, requirePin: false, enabled: true },
      { state: 'on' }
    );
    assert.equal(lightReading.requiresPin, false);
  });

  it('2. ShareBoardModal exposes Viewer (Read-Only) vs Editor role selector and confirms invitation switch', () => {
    const modalSrc = readFileSync(
      resolve(process.cwd(), 'src/components/settings/ShareBoardModal.tsx'),
      'utf8'
    );

    // Role selector options and state passed to addHouseholdMember (no hardcoded 'editor')
    assert.match(modalSrc, /Viewer \(Read-Only\)/);
    assert.match(modalSrc, /<option value="viewer">Viewer \(Read-Only\)<\/option>/);
    assert.match(modalSrc, /<option value="editor">Editor<\/option>/);
    assert.match(modalSrc, /addHouseholdMember\(newMemberEmail\.trim\(\),\s*chosenRole\)/);
    assert.doesNotMatch(modalSrc, /addHouseholdMember\(newMemberEmail\.trim\(\),\s*'editor'\)/);

    // Explicit confirmation step before accepting an invitation showing inviter email and board switch notice
    assert.match(modalSrc, /pendingAcceptInvitation/);
    assert.match(modalSrc, /pendingAcceptInvitation\.owner_email/);
    assert.match(modalSrc, /switches this local display to their shared board/i);
    assert.match(modalSrc, /setPendingAcceptInvitation\(invitation\)/);
    assert.match(modalSrc, /handleAcceptInvitation\(pendingAcceptInvitation\.id\)/);
  });

  it('3. MediaEmbedWidget removes clipboard-write and allow-forms from iframe permissions', () => {
    const embedSrc = readFileSync(
      resolve(process.cwd(), 'src/components/widgets/MediaEmbedWidget.tsx'),
      'utf8'
    );

    assert.ok(!embedSrc.includes('clipboard-write'), 'iframe allow must not include clipboard-write');
    assert.ok(!embedSrc.includes('allow-forms'), 'iframe sandbox constants must not include allow-forms');
    assert.match(
      embedSrc,
      /EMBED_SANDBOX_WITH_POPUPS\s*=\s*'allow-scripts allow-same-origin allow-presentation allow-popups'/
    );
    assert.match(
      embedSrc,
      /EMBED_SANDBOX_NO_POPUPS\s*=\s*'allow-scripts allow-same-origin allow-presentation'/
    );
  });

  it('4. Supabase client uses PKCE auth flow and sanitizes Realtime household_profiles avatar_data_url', () => {
    const supabaseSrc = readFileSync(resolve(process.cwd(), 'src/services/supabase.ts'), 'utf8');

    assert.match(
      supabaseSrc,
      /createClient\(url,\s*anonKey,\s*\{\s*auth:\s*\{\s*flowType:\s*'pkce'\s*,?\s*\}\s*,?\s*\}\)/s
    );
    assert.match(
      supabaseSrc,
      /avatarDataUrl:\s*sanitizeSnapshotImageUrl\(raw\.avatar_data_url\)/
    );

    // Verify sanitizeSnapshotImageUrl blocks unsafe protocols/SVGs while allowing safe image URLs
    assert.equal(sanitizeSnapshotImageUrl('javascript:alert(1)'), undefined);
    assert.equal(sanitizeSnapshotImageUrl('data:image/svg+xml,<svg onload=alert(1)>'), undefined);
    assert.equal(sanitizeSnapshotImageUrl('data:text/html,<h1>x</h1>'), undefined);
    assert.equal(
      sanitizeSnapshotImageUrl('https://cdn.example.com/avatar.png'),
      'https://cdn.example.com/avatar.png'
    );
    assert.equal(
      sanitizeSnapshotImageUrl('data:image/png;base64,iVBORw0KGgo='),
      'data:image/png;base64,iVBORw0KGgo='
    );
  });

  it('5. Plex API fetch calls send X-Plex-Token in request headers instead of URL query strings', async () => {
    const origFetch = globalThis.fetch;
    const calls: Array<{ url: string; headers: Record<string, string> }> = [];
    const token = 'plex-secret-header-token-999';
    const serverUri = 'https://plex.example.com:32400';

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const hdrs: Record<string, string> = {};
      if (init?.headers) {
        if (init.headers instanceof Headers) {
          init.headers.forEach((v, k) => {
            hdrs[k] = v;
          });
        } else if (Array.isArray(init.headers)) {
          for (const [k, v] of init.headers) hdrs[k] = v;
        } else {
          Object.assign(hdrs, init.headers);
        }
      }
      calls.push({ url, headers: hdrs });

      if (url.includes('/library/sections/1/year')) {
        return new Response(
          JSON.stringify({ MediaContainer: { Directory: [{ title: '2025' }, { title: '2024' }] } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/library/sections/1/folder')) {
        return new Response(
          JSON.stringify({
            MediaContainer: {
              Directory: [{ key: '/library/sections/1/folder?parent=2', title: 'Vacations', type: 'folder' }],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/library/sections/1/all')) {
        return new Response(
          JSON.stringify({
            MediaContainer: {
              totalSize: 1,
              Metadata: [
                {
                  ratingKey: '501',
                  type: 'photo',
                  title: 'Sunset',
                  Media: [{ Part: [{ key: '/library/parts/501/file.jpg', file: '/photos/sunset.jpg' }] }],
                },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          MediaContainer: {
            Directory: [{ key: '1', type: 'photo', title: 'Family Photos' }],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    try {
      const libs = await getPlexPhotoLibraries(serverUri, token);
      assert.equal(libs.length, 1);

      const folders = await getPlexSectionFolders(serverUri, token, '1');
      assert.ok(folders.length >= 1);

      const years = await getPlexSectionYears(serverUri, token, '1');
      assert.deepEqual(years, [2025, 2024]);

      const total = await getPlexSectionTotalPhotos(serverUri, token, '1');
      assert.equal(total, 1);

      const photos = await getPlexPhotosFromSection(serverUri, token, '1');
      assert.equal(photos.length, 1);

      assert.ok(calls.length >= 5, 'expected multiple Plex API fetch calls');
      for (const call of calls) {
        assert.ok(
          !call.url.toLowerCase().includes('x-plex-token'),
          `fetch URL must not contain X-Plex-Token query param: ${call.url}`
        );
        assert.equal(
          call.headers['X-Plex-Token'],
          token,
          `fetch headers must include X-Plex-Token for ${call.url}`
        );
      }

      // buildPlexItemUrl without tokenParam omits X-Plex-Token cleanly
      assert.equal(
        buildPlexItemUrl(serverUri, '/library/metadata/42'),
        'https://plex.example.com:32400/library/metadata/42?includeDetails=1&includeAdvanced=1&checkFiles=1'
      );
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('6. Supabase schema, Phase 2 migration, and security-check enforce quotas, title cap, invite cap, and board_usage guard', () => {
    const schemaSql = readFileSync(resolve(process.cwd(), 'supabase/schema.sql'), 'utf8');
    const migrationSql = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/20261207_phase2_quotas_invites_and_usage_guard.sql'),
      'utf8'
    );
    const checkSql = readFileSync(resolve(process.cwd(), 'supabase/security-check.sql'), 'utf8');

    for (const [label, sql] of [
      ['schema.sql', schemaSql],
      ['migration', migrationSql],
    ] as const) {
      // 25 MB board quota
      assert.match(
        sql,
        /board_limit_bytes\(\)\s+returns\s+bigint[\s\S]*?\(25\s*\*\s*1024\s*\*\s*1024\)::bigint/i,
        `${label} must set board_limit_bytes() to 25 MB`
      );
      assert.doesNotMatch(
        sql,
        /\(100\s*\*\s*1024\s*\*\s*1024\)::bigint/,
        `${label} must not retain 100 MB board_limit_bytes()`
      );

      // Dashboard title length check + pre-trim
      assert.match(sql, /update\s+public\.dashboards\s+set\s+title\s*=\s*left\(title,\s*120\)/i, `${label} must trim oversized titles`);
      assert.match(sql, /dashboards_title_length_check[\s\S]*?check\s*\(char_length\(title\)\s*<=\s*120\)/i, `${label} must enforce title <= 120 chars`);

      // get_my_invitations LIMIT 50
      assert.match(
        sql,
        /function\s+public\.get_my_invitations\(\)[\s\S]*?order\s+by\s+m\.created_at\s+limit\s+50/i,
        `${label} must cap get_my_invitations() with limit 50`
      );

      // Per-recipient pending invitation cap (20) returning HTTP 429
      assert.match(
        sql,
        /recipient_pending_invite_limit\(\)\s+returns\s+bigint[\s\S]*?20::bigint/i,
        `${label} must define recipient_pending_invite_limit() as 20`
      );
      assert.match(
        sql,
        /count_pending_invitations_for_email[\s\S]*?accepted_at\s+is\s+null/i,
        `${label} must count pending (accepted_at is null) invitations across boards`
      );
      assert.match(
        sql,
        /recipient_invites_full[\s\S]*?'status',\s*429/i,
        `${label} must return HTTP 429 on recipient_invites_full`
      );

      // board_usage defense-in-depth authorization guard
      assert.match(
        sql,
        /function\s+private\.board_usage\([\s\S]*?(?:current_user|session_user)\s*=\s*'authenticated'[\s\S]*?not\s+private\.can_read_dashboard\(target\)[\s\S]*?raise\s+exception/i,
        `${label} must guard private.board_usage(target) with can_read_dashboard(target)`
      );
    }

    // security-check.sql audits all 5 invariants
    assert.match(checkSql, /Board storage limit exceeds 25 MB/);
    assert.match(checkSql, /dashboards_title_length_check/);
    assert.match(checkSql, /get_my_invitations is missing LIMIT 50/);
    assert.match(checkSql, /board_usage is missing authenticated authorization guard/);
    assert.match(checkSql, /check_board_limits is missing recipient pending invite cap/);
  });
});
