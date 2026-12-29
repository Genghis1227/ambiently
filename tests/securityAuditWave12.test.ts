import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractMetadataFromHtml } from '../functions/api/metadata';
import { parseSrcsetUrls } from '../functions/api/reader';
import { parseStrictHomelabOrigin } from '../src/utils/homelabEngine';
import { isBlockedAddress } from '../server/addressGuard';
import {
  ExternalFetchAbortError,
  ExternalFetchError,
  fetchExternal,
  setGuardedFetch,
} from '../functions/_shared/fetchExternal';
import { onRequestGet as icalGet } from '../functions/api/ical';
import { isSensitiveSettingsActionPinRequired } from '../src/utils/pinValidation';
import { useDashboardStore } from '../src/store/dashboardStore';
import { useMealStore } from '../src/stores/useMealStore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

describe('Wave 1 & Wave 2 Security Audit Hardening', () => {
  afterEach(() => {
    setGuardedFetch(null);
  });

  it('H1: handles pathological trailing repetition in metadata, reader srcset, and homelab origin in linear time', () => {
    const startMs = Date.now();

    // 1. /api/metadata JSON-LD trailing semicolon stress input
    const evilJsonLd = `<script type="application/ld+json">${';'.repeat(40_000)}x</script><title>Safe</title>`;
    const meta = extractMetadataFromHtml(evilJsonLd, 'https://example.com/item');
    assert.equal(meta.title, 'Safe');

    // Valid JSON-LD with trailing semicolons still parses cleanly
    const validSemi = `<script type="application/ld+json">{"@type":"Product","name":"Kettle"};;;  </script>`;
    const meta2 = extractMetadataFromHtml(validSemi, 'https://example.com/kettle');
    assert.equal(meta2.title, 'Kettle');

    // 2. /api/reader srcset trailing comma stress input
    const evilSrcset = `https://example.com/${','.repeat(40_000)}x, https://example.com/ok.jpg 2x`;
    const urls = parseSrcsetUrls(evilSrcset);
    assert.ok(urls.includes('https://example.com/ok.jpg'));

    // 3. homelabEngine origin trailing slash stress input
    const evilOrigin = `https://ha.example.com/${'/'.repeat(40_000)}x`;
    assert.equal(parseStrictHomelabOrigin(evilOrigin), '');
    assert.equal(parseStrictHomelabOrigin('https://ha.example.com///'), 'https://ha.example.com');

    const elapsedMs = Date.now() - startMs;
    assert.ok(elapsedMs < 1500, `Expected linear-time parsing (<1500ms), took ${elapsedMs}ms`);
  });

  it('H2: requires current Parent PIN for sensitive Settings actions when Settings opened without PIN verification', () => {
    const withActivePin = { pinLockEnabled: true, pinHash: 'pbkdf2$sha256$120000$aa$bb' };
    const withoutPin = { pinLockEnabled: false, pinHash: null };

    assert.equal(isSensitiveSettingsActionPinRequired(withActivePin, false), true);
    assert.equal(isSensitiveSettingsActionPinRequired(withActivePin, true), false);
    assert.equal(isSensitiveSettingsActionPinRequired(withoutPin, false), false);
    assert.equal(isSensitiveSettingsActionPinRequired(withoutPin, true), false);
  });

  it('M4: blocks canonical and non-canonical IPv4-mapped IPv6 loopback/metadata addresses', () => {
    // Loopback & cloud metadata must ALWAYS be blocked even when allowHomeNetwork=true
    for (const addr of [
      '::ffff:127.0.0.1',
      '0:0:0:0:0:ffff:7f00:1',
      '0:0:0:0:0:ffff:127.0.0.1',
      '0::ffff:127.0.0.1',
      '0::ffff:169.254.169.254',
      '0000:0000:0000:0000:0000:ffff:a9fe:a9fe',
    ]) {
      assert.equal(isBlockedAddress(addr, false), true, `Expected ${addr} blocked (public mode)`);
      assert.equal(isBlockedAddress(addr, true), true, `Expected ${addr} blocked (home mode)`);
    }

    // RFC1918 LAN IPv4-mapped IPv6 respects allowHomeNetwork
    assert.equal(isBlockedAddress('0:0:0:0:0:ffff:192.168.1.50', false), true);
    assert.equal(isBlockedAddress('0:0:0:0:0:ffff:192.168.1.50', true), false);

    // Public IPv4-mapped IPv6 remains reachable
    assert.equal(isBlockedAddress('0:0:0:0:0:ffff:8.8.8.8', false), false);
  });

  it('M1: distinguishes caller AbortSignal (499) from upstream timeout (504) and prevents /api/ical disconnect cache poisoning', async () => {
    // 1. Direct fetchExternal caller abort -> ExternalFetchAbortError (NOT 504)
    const preAborted = new AbortController();
    preAborted.abort();
    await assert.rejects(
      () =>
        fetchExternal('https://example.com/cal.ics', {
          maxBytes: 1024,
          timeoutMs: 5000,
          signal: preAborted.signal,
        }),
      (err: unknown) => err instanceof ExternalFetchAbortError && err.status === 499
    );

    // 2. Genuine upstream timeout -> ExternalFetchError(504)
    setGuardedFetch({
      publicOnly: async (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
      privateAllowed: async (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    });
    await assert.rejects(
      () =>
        fetchExternal('https://example.com/slow.ics', {
          maxBytes: 1024,
          timeoutMs: 30,
        }),
      (err: unknown) => err instanceof ExternalFetchError && err.status === 504
    );

    // 3. Coalesced /api/ical request: first caller drops socket -> gets 499, second caller gets 200, no negative cooldown
    const sampleIcs = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:wave1-abort-test',
      'DTSTART:20261229T100000Z',
      'DTEND:20261229T110000Z',
      'SUMMARY:Family Dinner',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    let resolveUpstream!: (res: Response) => void;
    const upstreamReady = new Promise<Response>((resolve) => {
      resolveUpstream = resolve;
    });
    const guarded = async () => upstreamReady;
    setGuardedFetch({ publicOnly: guarded, privateAllowed: guarded });

    const calUrl = `https://example.com/disconnect-test-${Date.now()}.ics`;
    const caller1Abort = new AbortController();
    const req1 = new Request(`https://dashboard.trinhism.com/api/ical?url=${encodeURIComponent(calUrl)}`, {
      headers: { 'CF-Connecting-IP': '203.0.113.55', 'Sec-Fetch-Site': 'same-origin' },
      signal: caller1Abort.signal,
    });
    const req2 = new Request(`https://dashboard.trinhism.com/api/ical?url=${encodeURIComponent(calUrl)}`, {
      headers: { 'CF-Connecting-IP': '203.0.113.56', 'Sec-Fetch-Site': 'same-origin' },
    });

    const p1 = icalGet({ request: req1 });
    await new Promise((r) => setTimeout(r, 10));
    const p2 = icalGet({ request: req2 });
    caller1Abort.abort();

    const res1 = await p1;
    assert.equal(res1.status, 499);

    resolveUpstream(
      new Response(sampleIcs, { status: 200, headers: { 'Content-Type': 'text/calendar' } })
    );
    const res2 = await p2;
    assert.equal(res2.status, 200);
    const json2 = (await res2.json()) as { events: Array<{ summary: string }> };
    assert.equal(json2.events.length, 1);
    assert.equal(json2.events[0].summary, 'Family Dinner');
  });

  it('M8: sanitizes malicious URLs inside Realtime system-row widget snapshots', async () => {
    const appliedSnapshots: Array<unknown> = [];
    const originalApply = useMealStore.getState().applyRemoteMealSnapshot;
    useMealStore.setState({
      applyRemoteMealSnapshot: async (snap) => {
        appliedSnapshots.push(snap);
      },
    });
    try {
      useDashboardStore.getState().syncRemoteWidgetChange(
        {
          id: '__ambiently_meal_planner__',
          tabId: 'tab-1',
          type: 'meals',
          title: 'Meals',
          gridPos: { x: 0, y: 0, w: 4, h: 4 },
          freeformPos: {},
          config: {
            id: 'household_meals',
            recipes: [
              {
                id: 'r1',
                title: 'Tacos',
                sourceUrl: 'javascript:alert(1)',
                imageUrl: 'data:image/svg+xml,<svg/>',
                ingredients: [],
              },
            ],
            scheduledMeals: [],
            shoppingItems: [],
            staples: [],
            updatedAt: new Date().toISOString(),
          },
          updated_at: new Date().toISOString(),
        },
        'UPDATE'
      );
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(appliedSnapshots.length, 1);
      const snap = appliedSnapshots[0] as { recipes: Array<{ sourceUrl?: string; imageUrl?: string }> };
      assert.equal(snap.recipes[0].sourceUrl, undefined);
      assert.equal(snap.recipes[0].imageUrl, undefined);
    } finally {
      useMealStore.setState({ applyRemoteMealSnapshot: originalApply });
    }
  });

  it('H3 & H4: keeps board_usage authorization guard across all SQL migrations and binds member user_id on accept', () => {
    const boardUsageFiles = [
      'supabase/schema.sql',
      'supabase/migrations/phase1_profiles_chores_meals.sql',
      'supabase/migrations/kanban_boards_and_cards.sql',
      'supabase/migrations/20261117_board_limit_counts_every_table.sql',
      'supabase/migrations/20261108_board_limit_every_write.sql',
      'supabase/migrations/20261229_bind_member_uid_and_audit_hardening.sql',
    ];
    for (const rel of boardUsageFiles) {
      const sql = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.match(sql, /can_read_dashboard\(target\)/, `${rel} must guard private.board_usage with can_read_dashboard(target)`);
      assert.match(sql, /session_user = 'authenticated'/, `${rel} must check session_user (not dead current_user) in SECURITY DEFINER`);
    }

    for (const rel of [
      'supabase/schema.sql',
      'supabase/migrations/20261229_bind_member_uid_and_audit_hardening.sql',
    ]) {
      const sql = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.match(sql, /create or replace function private\.bind_member_on_accept\(\)/);
      assert.match(sql, /new\.user_id := auth\.uid\(\);/);
      assert.match(sql, /when member_user_id is not null then member_user_id = auth\.uid\(\)/);
      assert.match(sql, /check \(email = lower\(trim\(email\)\) and email <> ''\)/);
    }

    const auditSql = fs.readFileSync(path.join(ROOT, 'supabase/security-check.sql'), 'utf8');
    assert.match(auditSql, /information_schema\.column_privileges/);
    assert.match(auditSql, /bind_member_on_accept/);
    assert.match(auditSql, /'serviceHeaders'/);
  });
});
