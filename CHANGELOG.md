# Changelog

All notable changes to the **Ambiently** smart-display and command center platform will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [0.8.21] - 2026-12-29

### Security
- **ReDoS, IPv6 Address Guard & `/api/ical` Disconnect Hardening (`functions/api/metadata.ts`, `functions/api/reader.ts`, `src/utils/homelabEngine.ts`, `server/addressGuard.ts`, `functions/_shared/fetchExternal.ts`, `functions/api/ical.ts`):** Replaced quadratic trailing-repetition regexes with linear O(N) loops across `/api/metadata`, `/api/reader`, and `parseStrictHomelabOrigin`, upgraded `mappedIpv4()` to parse all canonical and non-canonical IPv4-mapped IPv6 addresses, recomputed `allowLanForHop` per redirect hop, introduced `ExternalFetchAbortError` (`499`) distinct from `504` timeouts, and decoupled shared `/api/ical` in-flight fetches from single-caller aborts so dropped connections cannot poison coalesced requests or cooldown caches.
- **Settings PIN Bypass Fix, Realtime Snapshot Sanitization & Dependency Updates (`src/utils/pinValidation.ts`, `src/App.tsx`, `src/components/settings/SettingsModal.tsx`, `src/services/supabase.ts`, `src/store/dashboardStore.ts`, `package-lock.json`):** Required current Parent PIN confirmation for security-sensitive actions inside Settings whenever Settings opened without PIN verification (`settingsPinOptOut: true`), enforced full `snapshotSanitize` + `stripPlexTokens` / `sanitizeRestoredPhotoWidget` hygiene on live Supabase Realtime `widgets` and `tabs` events, and patched 7 dependency advisories (`dompurify`, `fast-xml-parser`, `css-what`, `vite`, `cross-spawn`, `semver`, `terser`) via `npm audit fix`.
- **Supabase Member `user_id` Binding & Migration Guard Parity (`supabase/schema.sql`, `supabase/migrations/20261229_bind_member_uid_and_audit_hardening.sql`, `supabase/migrations/*`, `supabase/security-check.sql`, `README.md`, `ARCHITECTURE.md`):** Added `bind_member_on_accept` trigger to bind `dashboard_members.user_id := auth.uid()` and server-side `accepted_at` on acceptance, tightened `private.is_me` to match bound memberships strictly by `user_id`, restored the `can_read_dashboard(target)` guard (using `session_user = 'authenticated'`) across all older `private.board_usage` migration definitions, exempted invitation acceptance updates from byte-quota checks, and expanded `security-check.sql` with column-level privilege, `ssid`/`serviceHeaders`, and trigger/binding audits.

## [0.8.20] - 2026-12-25

### Added
- **Media Search Load More Pagination (`src/services/mediaSearch.ts`, `src/components/widgets/MediaSearchModal.tsx`, `tests/mediaSearchPagination.test.ts`):** Added offset-based **Load More** pagination across GIPHY GIFs, GIPHY Stickers, and Wikimedia Commons Photos & Art with duplicate-safe page merging, Wikimedia relevance sorting (`page.index`) and automatic continuation over non-raster batches, result counters, inline retry handling on transient errors, and abort/epoch guards on tab switches or query updates.

## [0.8.19] - 2026-12-07

### Security
- **Opt-In Cloudflare Turnstile Auth Integration (`src/utils/turnstile.ts`, `src/components/common/TurnstileWidget.tsx`, `src/services/supabase.ts`, `SettingsModal.tsx`, `ShareBoardModal.tsx`, `PinOverlay.tsx`, `server/index.ts`, `public/_headers`, `.env.example`):** Added optional Cloudflare Turnstile bot protection configured via runtime `TURNSTILE_SITE_KEY` (`window.__AMBIENTLY_CONFIG__`) or build-time `VITE_TURNSTILE_SITE_KEY`, wired optional `captchaToken` into `sendMagicLink` and `sendPinResetCode`, added `https://challenges.cloudflare.com` to CSP `script-src`, and kept zero-config/CI/local deployments 100% seamless when unset.
- **Secret Feed Proxy Migration to `POST` JSON Bodies (`functions/_shared/boundedJsonBody.ts`, `functions/api/ical.ts`, `functions/api/gphotos.ts`, `functions/api/gdrive.ts`, `server/index.ts`, `vite.config.ts`, `src/services/feeds.ts`, `src/services/photos.ts`):** Added `onRequestPost` handlers with an 8 KB bounded JSON body reader and `refuseOtherSites` protection (sharing `/api/ical`'s `5/min` refresh rate limit across GET and POST), registered `POST` routes in `server/index.ts` and Vite dev middleware, and migrated client calendar/Google Photos/Google Drive fetches from GET query strings to POST JSON bodies while keeping `onRequestGet` backward-compatible.
- **Optional 6-Digit Parent PIN Support (`src/utils/pinValidation.ts`, `src/utils/pinSecurity.ts`, `src/types/dashboard.ts`, `src/store/dashboardStore.ts`, `src/services/supabase.ts`, `src/services/syncMerge.ts`, `PinOverlay.tsx`, `SettingsModal.tsx`):** Added device-local `pinLength?: 4 | 6` support so parents can choose a 4-digit or 6-digit numeric PIN with seamless backward compatibility for existing 4-digit PIN hashes.

## [0.8.18] - 2026-12-07

### Security
- **Self-Hosted Server, Edge API, CSP & Container Hardening (`server/index.ts`, `functions/_shared/fetchExternal.ts`, `functions/api/*`, `public/_headers`, `compose.yaml`):** Refused `AMBIENTLY_ALLOW_PRIVATE_FEEDS=true` when `AMBIENTLY_ALLOWED_HOSTS` includes a public domain without `AMBIENTLY_API_KEY` (or explicit `AMBIENTLY_UNSAFE_PUBLIC_LAN=true`), gated forwarded IP/protocol headers to loopback, RFC1918/ULA peers, or `AMBIENTLY_TRUSTED_PROXY_IPS`, added a 12-request `/api/*` concurrency semaphore (`503` + `Retry-After: 5`) and `server.maxConnections = 128`, minimized non-loopback `/api/health` responses, locked hop-0 public domains to `guardedFetchPublic` in `fetchExternal.ts` with a shared `global-api` (`240/min`) rate-limit bucket, capped `!lanAllowed` Homelab probes (`6` services, `maxRedirects: 1`) and normalized upstream errors, tightened `/api/ical` (`5 MB`, `10,000` VEVENTs, `2500ms` parse budget, `<= 120s` cold cooldown, `5/min` `?refresh=1` limit), `/api/reader` (`4 MB`, max 2 UAs, public HTTPS image validation), `/api/metadata` (`checkPublicHttpsUrl` image validation), `/api/rss` (`2 MB`, 1 MB Atom XHTML guard), `/api/web-proxy` (`5 MB`), `/api/finance` (5-minute negative cache on invalid/404 symbols), and `/api/sports` (`dates=YYYYMMDD` bounded to ±30 days), added `frame-ancestors 'self'` (overridable via `AMBIENTLY_FRAME_ANCESTORS`) and tightened `img-src`/`connect-src` in `public/_headers`, and added `mem_limit: 512m` + `pids_limit: 128` to `compose.yaml`.
- **Client Auth, Embed, Plex & Home Assistant PIN Hardening (`src/utils/homelabEngine.ts`, `src/components/settings/ShareBoardModal.tsx`, `src/components/widgets/MediaEmbedWidget.tsx`, `src/services/supabase.ts`, `src/services/plex.ts`):** Always enforced Parent PIN on sensitive Home Assistant domains (`lock.*`, `cover.*`, `alarm_control_panel.*`) regardless of synced `requirePin: false`, added a `Viewer (Read-Only)` vs `Editor` role selector and explicit board-switch confirmation dialog to `ShareBoardModal`, removed `clipboard-write` and `allow-forms` from `MediaEmbedWidget` iframes, switched Supabase client auth to PKCE (`flowType: 'pkce'`) and sanitized Realtime `household_profiles.avatar_data_url`, and moved `X-Plex-Token` from query strings into request headers across all Plex JSON/XML `fetch()` calls.
- **Supabase Quotas, Invite Caps & Usage Guard (`supabase/schema.sql`, `supabase/migrations/20261207_phase2_quotas_invites_and_usage_guard.sql`, `supabase/security-check.sql`):** Lowered `private.board_limit_bytes()` from 100 MB to 25 MB, constrained `public.dashboards.title` to `<= 120` chars, bounded `public.get_my_invitations()` to `LIMIT 50`, enforced a per-recipient cap of 20 pending invitations across all boards (HTTP `429`) in `private.check_board_limits()`, and added a `private.can_read_dashboard(target)` authorization guard to `private.board_usage(target)`.

## [0.8.17] - 2026-12-07

### Security
- **Server, Edge API, Docker & Dev Middleware Hardening (`server/index.ts`, `functions/_shared/fetchExternal.ts`, `functions/api/reader.ts`, `functions/api/ical.ts`, `functions/api/gphotos.ts`, `functions/api/web-proxy.ts`, `compose.yaml`, `vite.config.ts`):** Canonicalized `/api/*` pathnames and decoded/normalized per-IP rate-limit buckets to block percent-encoded bypasses, blocked `Origin: null` on `GET`, locked public-to-private redirect hops under `AMBIENTLY_ALLOW_PRIVATE_FEEDS=true`, replaced regex HTML stripping in `/api/reader` with a linear `linkedom` DOM pass + `Content-Type` `415` check + `<img src>` URL sanitization, capped `/api/ical` per-event fields (512/4096 chars), output bytes (3 MB), and memory cache bytes (16 MB), preserved `Vary` headers when gzipping `/api/web-proxy` and `/api/metadata`, enforced `AMBIENTLY_ALLOWED_HOSTS` globally (exempting loopback `/api/health`) and passed it through `compose.yaml`, parsed rightmost `X-Forwarded-Proto`, enforced `private, no-store` on API errors and `private` caching when `AMBIENTLY_API_KEY` is configured, and installed `addressGuard` + proxy header stripping in the Vite dev middleware.
- **Supabase Quota Serialization & Credential Trigger Parity (`supabase/schema.sql`, `supabase/migrations/20261207_harden_board_limits_and_camera_secrets.sql`, `supabase/security-check.sql`, `src/utils/mediaOptimization.ts`):** Serialized concurrent per-board 100 MB / 50-member quota checks via `pg_advisory_xact_lock`, extended `strip_plex_tokens_from_config()` to scrub `services[*]` `username`/`password` and `cameras[*]` credentials, and aligned client-side `stripHomelabCredentialsFromConfig()` to scrub nested `homeAssistant` tokens and URL userinfo.
- **Kiosk Canvas Lock, Backup Restore, Web Viewer & Snapshot Validation (`Corkboard.tsx`, `CookingModeModal.tsx`, `MealPlannerWidget.tsx`, `MobileCompanion.tsx`, `ShoppingListNoteBody.tsx`, `KanbanWidget.tsx`, `KanbanBoardView.tsx`, `CalendarWidget.tsx`, `RoutinesWidget.tsx`, `TextBoxWidget.tsx`, `LayoutUndoToast.tsx`, `fileSync.ts`, `supabase.ts`, `snapshotSanitize.ts`, `InAppWebViewerModal.tsx`, `MediaEmbedWidget.tsx`, `externalLinksPolicy.ts`, `ImageWidget.tsx`, `App.tsx`):** Blocked locked kiosk users from persisting widget configs, spawning timers/notes, or deleting household data; prevented untrusted backup JSON from overwriting local Parent PINs or lock flags; validated and sanitized restored/pulled household snapshots and added `referrerPolicy="no-referrer"` on user-supplied images; added per-load nonce + origin/mode validation to `InAppWebViewerModal` `postMessage` navigation; tracked `fullscreenchange` in `MediaEmbedWidget`; enforced `isKioskPinLocked` ahead of `externalBrowserLinksPolicy: 'always'`; validated custom image URLs and removed user email console logging.

### Performance
- **24/7 Kiosk Idle, Precache, Cache-Dedup & Server Resource Optimizations (`App.tsx`, `MediaEmbedWidget.tsx`, `PhotoFrameWidget.tsx`, `FinanceWidget.tsx`, `SportsWidget.tsx`, `finance.ts`, `sports.ts`, `airQuality.ts`, `updateChecker.ts`, `NavigationDock.tsx`, `UpdateNotificationBanner.tsx`, `ChoreWidget.tsx`, `MealPlannerWidget.tsx`, `TimerWidget.tsx`, `QuotesWidget.tsx`, `WeatherWidget.tsx`, `NightMode.tsx`, `ClockWidget.tsx`, `ClockWeatherWidget.tsx`, `WorldClockWidget.tsx`, `ConfettiCelebration.tsx`, `server/index.ts`):** Paused tab auto-carousel during Night Mode and hidden tabs, suspended `MediaEmbedWidget` iframes when occluded and throttled YouTube `sessionStorage` writes, deduplicated unshuffled `PhotoFrameWidget` album precaching, normalized polaroid `zIndex` inside an `isolate` container with a shared `FaceDetector`, added `maxAgeMs` fresh-cache short-circuiting and in-flight deduplication to Finance, Sports, and Air Quality services, replaced root `App` 60s trash-count polling and midnight-rollover intervals with single scheduled `setTimeout`s, paused idle `TimerWidget` clocks and downgraded seconds-off clocks to `'minute'`, fixed `updateChecker` cleanup/Night Mode polling and narrowed Zustand selectors, fixed Wake Lock unmount races, propagated client disconnects + wall-clock deadlines to `/api/gphotos` and `/api/reader`, and capped dynamic API gzip compression above 2 MB.

## [0.8.16] - 2026-12-06

### Security
- **Self-Hosted DNS-Rebinding Protection for Home Network APIs (`server/index.ts`, `functions/_shared/fetchExternal.ts`, `functions/api/homelab.ts`, `functions/api/ical.ts`, `HomelabWidget.tsx`, `NowPlayingWidget.tsx`, `Phase5WidgetSettingsPanel.tsx`):** Gated home-network access under `AMBIENTLY_ALLOW_PRIVATE_FEEDS=true` per request via `AsyncLocalStorage` (`mayReachHomeNetwork` / `setHomeNetworkGate`) so LAN endpoints, HA controls, camera snapshots, and LAN feeds work only when opened by IP literal, single-label hostname, or private suffix (`.local`, `.lan`, `.home.arpa`, `.internal`, etc.) unless listed in `AMBIENTLY_ALLOWED_HOSTS` or authenticated with `AMBIENTLY_API_KEY`; surfaced `lanBlockedByHost` UI hints; validated `/api/ical` URLs before checking server caches and partitioned `cacheKeyHash` by `isHomeNetworkAllowed()` to close cache and split-horizon bypasses; tightened `mayReachHomeNetwork` allowlist checks and rejected missing `Host` headers in `handleApiRoute` with `400`.

## [0.8.15] - 2026-12-05

### Security
- **Edge Middleware, Host Header Validation & SSRF Range Hardening (`functions/api/_middleware.ts`, `functions/_shared/fetchExternal.ts`, `server/index.ts`, `server/addressGuard.ts`):** Added `/api/*` baseline security response headers (`nosniff`, `no-referrer`, `noindex, nofollow`, `private, no-store` on HTTP `>= 400`), added strict `Host` header syntax parsing + optional `AMBIENTLY_ALLOWED_HOSTS` DNS-rebinding allowlist enforcement, rate-limited failed `AMBIENTLY_API_KEY` attempts (`20/min`), sanitized 500 error payloads across all `/api/*` handlers with global iCal expansion bounds (`50,000` occurrences / `5,000` events), and blocked additional metadata/transition IP ranges (`100.100.100.200`, `fd00:ec2::254`, IPv4-compatible, Teredo, NAT64, 6to4, discard/benchmarking).
- **Homelab, Web Proxy, Reader & Vault Isolation (`functions/api/homelab.ts`, `functions/api/web-proxy.ts`, `src/utils/readerSanitize.ts`, `src/utils/homelabEngine.ts`, `src/utils/homelabVault.ts`, `src/services/fileSync.ts`):** Enforced a 32 KB streaming request cap (`413`), raster MIME + magic-byte checks, strict `entity_picture` validation, and origin-only HA base URL normalization with embedded URL credential stripping; unconditionally blocked `Sec-Fetch-Site: cross-site`, removed `allow-popups` from proxy sandbox CSP, switched proxied links to parent-validated `postMessage`, set `ALLOW_DATA_ATTR: false` and forbade `download`/`target` in Reader DOMPurify sanitization, fixed `new URL(...).origin` link checks in `App.tsx`, preserved local Parent PIN locks across backup restores when `!clearPinLock`, and cleaned orphaned shared HA vault tokens on widget/canvas deletion.
- **Expanded Kiosk PIN & Canvas Lock Coverage (`src/utils/pinValidation.ts`, `src/App.tsx`, `src/components/layout/Corkboard.tsx`, `src/components/mobile/MobileCompanion.tsx`, widget components):** Added `hasActiveParentPin` checks for smart-home/media controls and `lockFullscreenKiosk` exits, gated Dock visibility toggle (`\` hotkey & button) behind Parent PIN verification, and enforced `isCanvasLocked` consistently across desktop Corkboard cards/notes and Mobile Companion tiles/notes.

### Performance
- **24/7 Kiosk Render, Canvas, Clock & Audio Optimizations (`src/App.tsx`, `CalendarWidget.tsx`, `ChalkboardWidget.tsx`, `PhotoFrameWidget.tsx`, `Corkboard.tsx`, `soundscapeEngine.ts`, `vite.config.ts`, `server/index.ts`):** Eliminated unconditional root/screen-idle minute re-renders (`<CanvasScheduleController>`, `useActiveCanvasTrashCount`, `<ClockReadout>`, `<ScreensaverCornerPill>`, `<NowPlayingProgressBar>`, `nightWakeSnoozeUntilRef`, gated expiring-note/widget clocks), added view-gated single-pass calendar event bucketing + memoized `TimelineGridView`, offscreen committed-stroke canvas caching + incremental points in `ChalkboardWidget`, `topZIndexRef` + pruned pointer listeners in `Corkboard`, lazy per-channel Web Audio nodes in `soundscapeEngine.ts`, `ha_media_player` `lastArtworkKey` artwork-skip diffing, 3-worker photo caching + `React.memo` on `PhotoFrameWidget`, Workbox `NowPlayingSettingsPanel` chunk exclusion + single root icon precaching, and async gzip compression on compressible `/api/*` responses.

## [0.8.14] - 2026-12-01

### Fixed
- **Disappearing Mouse Cursor in GIF Picker & Modal Dialogs (`useIdleCursor.ts`, `MediaSearchModal.tsx`, `Corkboard.tsx`):** Registered `useIdleCursor` window activity listeners in the capture phase (`{ capture: true, passive: true }`), deferred non-Night-Mode idle cursor hiding while `[role="dialog"]` or `[aria-modal="true"]` modals remain open (`shouldDeferIdleCursorHide`), removed pointer-movement/hover `stopPropagation()` handlers on `MediaSearchModal`, and added `isPortalEvent(e)` guards to `Corkboard` card pointer move/up/cancel handlers so cursors stay visible while browsing and selecting GIFs or media.

## [0.8.13] - 2026-11-30

### Fixed
- **Settings Toolbar Gear Visibility with Corner Lock Badge (`NavigationDock.tsx`, `MobileCompanion.tsx`, `AmbientQuickMenu.tsx`):** Replaced the full icon swap from `<Settings />` to `<Lock />` with an always-visible Settings gear icon carrying a circular corner lock badge when PIN protection is enabled (plus a compact `<Lock /> PIN` badge on the **Settings & Boards Manager** row in `AmbientQuickMenu`), keeping Settings immediately recognizable on touchscreens and distinct from the Canvas Lock padlock.

## [0.8.12] - 2026-11-24

### Added
- **Phase 3 — Time-of-Day Canvas Scheduling, Interactive Home Assistant Controls & Cameras, Now Playing Widget, and Per-Room Display Filtering (`Closes #178`):**
  - **Time-of-Day Canvas Scheduling (`canvasSchedule.ts`, `App.tsx`, `SettingsModal.tsx`, `dashboard.ts`, `db.ts`):** Added configurable local `HH:MM` schedule rules with weekday filters and overnight ranges (`start > end`) that switch active canvases automatically, pin auto-carousel rotation during active rules (`isSchedulePinned`), and snooze temporarily (`canvasScheduleSnoozeMin`) on manual tap/swipe/hotkey switches.
  - **Interactive Home Assistant Controls & LAN Camera Snapshots (`functions/api/homelab.ts`, `functions/_shared/fetchExternal.ts`, `homelabEngine.ts`, `homelab.ts`, `HomelabWidget.tsx`, `Phase5WidgetSettingsPanel.tsx`):** Added opt-in allowlisted Home Assistant service execution (`mode: 'ha_service'`) with default Parent PIN protection on sensitive domains (`lock.*`, `cover.*`, `alarm_control_panel.*`), and `AMBIENTLY_ALLOW_PRIVATE_FEEDS=true`-gated LAN camera snapshots supporting raster image verification and a portal lightbox modal.
  - **Now Playing Media Widget (`NowPlayingWidget.tsx`, `NowPlayingSettingsPanel.tsx`, `services/nowPlaying.ts`, `types/nowPlaying.ts`, `homelabVault.ts`, `widgetCatalog.ts`):** Added the `now_playing` widget backed by Home Assistant `media_player.*` entities (with origin-matched shared vault token fallback and transport controls) or live Plex `/status/sessions` playback.
  - **Per-Display / Per-Room Canvas Filtering (`displayRoomFilter.ts`, `App.tsx`, `SettingsModal.tsx`):** Added board-scoped device-local room preferences (`localHomeTabId`, `hiddenTabIds`, `followCanvasSchedule`, and room label) so wall displays filter canvases per room while keeping always-at-least-one-visible-tab safeguards.

## [0.8.11] - 2026-11-24

### Security
- **Supabase Household Invite & Secret-Trigger Hardening (`supabase/schema.sql`, `supabase/migrations/20261124_harden_members_and_nested_secrets.sql`, `supabase.ts`):** Restricted `dashboard_members` `INSERT` grants to `(dashboard_id, email, role)` with RLS preventing self-invites and owner invitation self-acceptance, added runtime ownership/member validation in `resolveActiveDashboardId()`, and extended `private.strip_plex_tokens_from_config()` to strip nested `homeAssistant` and `services[*]` credentials.
- **Proxy IP Trust Modes, Private RSS Caching, Plex Path Validation & Parser Hardening (`server/index.ts`, `functions/api/*`, `plex.ts`, `photoSyncService.ts`, `fileSync.ts`, `plexLinks.ts`, `syncMerge.ts`, `htmlEntities.ts`):** Added `resolveClientIpFromRequest()` supporting `AMBIENTLY_TRUST_PROXY` (`false`, `true`, `cloudflare`) with incoming proxy header stripping, switched `/api/rss` responses to `Cache-Control: private`, enforced strict `serverClientIdentifier` matching (`matchPlexServerFromList`) and path-segment/traversal checks (`sanitizePlexKeySegment`, `buildPlexItemUrl`), eliminated ReDoS patterns in metadata/proxy/HTML stripping, capped JSON backup imports at 50 MB (`MAX_BACKUP_FILE_BYTES`), and stripped `__proto__`/`constructor`/`prototype` keys across backup/sync parsers.
- **Expanded Parent PIN Kiosk Gating (`App.tsx`, `Corkboard.tsx`, `NavigationDock.tsx`, `AmbientQuickMenu.tsx`, `MobileCompanion.tsx`):** Gated Widget Settings, Photo Sources, Canvas Carousel toggle, Snap to Grid, and Dock Visibility behind `handleAuthorizeSettingsAction` across desktop and Mobile Companion viewports with automatic re-lock on close.

### Changed
- **Bundle Reduction, Synchronous Canvas Batching & 24/7 Kiosk Hibernation (`PhotoFrameWidget.tsx`, `IdlePhotoScreensaver.tsx`, `index.css`, `dashboardStore.ts`, `Corkboard.tsx`, `timezoneFormat.ts`, `photos.ts`, `feeds.ts`, `displayActivity.ts`, `vite.config.ts`):** Replaced `framer-motion` transitions with GPU CSS keyframes and removed `framer-motion` from runtime dependencies, lazy-loaded `Corkboard`, split timezone formatting into `timezoneFormat.ts`, added async gzip ETag static streaming in `server/index.ts` and Workbox `NetworkFirst` caching for `/config.js`, parallelized `initStore()` Dexie reads, batched canvas z-order and mobile ordering updates synchronously (`applyCanvasZOrderUpdates`, `reorderMobileWidgets`), eliminated idle-cursor React prop cascades via CSS (`data-kiosk-edit-chrome`), capped local folder scans at 1,500 photos while pruning dead cross-session `blob:` URLs, deduplicated concurrent in-flight RSS requests, and paused background widget clocks/pollers when occluded by `photo_screensaver`.

## [0.8.10] - 2026-11-23

### Fixed
- **Idle Photo & Canvas Screensaver Settings Persistence (`dashboardStore.ts`, `syncMerge.ts`, `supabase.ts`, `fileSync.ts`, `updateChecker.ts`, `App.tsx`, `SettingsModal.tsx`):**
  - Isolated runtime `nightModeEnabled` state into `setNightModeActive` (preserved device-locally via `deviceOwnSettings`, stripped in `cloudSafeSettings`, and kept across `mergeCloudSettingsForLocal`) so Night Mode schedule checks, tap-to-wake, and manual toggles no longer bump `settings.updated_at` or overwrite saved cloud screensaver settings with defaults on boot/restore.
  - Added field-level `dirtySettingsKeys` tracking (`markDirtySettingsKeys`, `getDirtySettingsKeys`, `clearDirtySettingsKeys`) and `mergeConcurrentCloudSettings` so pushing unrelated changes (`dockPosition`, `commonPhotos`, `canvasThemes`, etc.) merges with newer cloud settings instead of clobbering `idleScreensaver*` fields.
  - Fixed `shouldAcceptCloudSettings` and `pullFromCloudOnce` so initial syncs with explicit `cloudSettings.updated_at` compare against `cloudTime` rather than board `updated_at`, member displays compare against `knownCloudSettingsTime`, and newer local settings trigger `hasUnsyncedLocalChanges` pushback on boot.
  - Updated settings mutators in `dashboardStore.ts` to apply monotonic timestamps (`nextMonotonicIso`) and synchronous Zustand updates ahead of Dexie writes, flushed pending cloud pushes when closing Settings, previewing Screensaver, or applying PWA updates (`registerBeforeUpdateReload` / `invokeBeforeUpdateReload`), hardened JSON backup export/restore (`restoreBackupToDatabase`), and fixed `SettingsModal` to reflect the real saved `idleScreensaverTabId` with a clear fallback hint banner.

## [0.8.9] - 2026-11-23

### Added
- **Phase 2 — True Portrait (`9:16`) Wall Display Layout Support (`displayOrientation.ts`, `useDisplayOrientation.ts`, `autoLayout.ts`, `canvasBlueprints.ts`, `dashboardStore.ts`, `App.tsx`, `Closes #177`):**
  - Added desktop portrait orientation detection (`useDisplayOrientation` + `resolveViewportLayoutMode`, tagging `data-display-orientation`) and device-local persistence for the **Desktop View** override (`ambiently_force_desktop_mode`) so rotated `720×1280` displays keep Desktop Portrait mode across reloads without changing phone Mobile Companion defaults.
  - Added portrait-aware placement algorithms across **Smart Bento Grid** (vertical stacking for `n = 2`, full-width top hero over 2 side-by-side cards for `n = 3`, capped `<= 2`-column visual aspect grids for `n >= 4`), **Split Zones** (top live widgets `68%` above a bottom horizontal sticky-note strip `26%`), and **Keep Sizes & Pack** (readable `>= 0.28` width floor), plus dedicated portrait starter geometries in `materializeCanvasBlueprint` (`family_command`, `kitchen_meals`, `photo_gallery`) and widened portrait default tile spawn ratios.
- **Vertical Hubs & Container-Measured Multi-Column Widgets (`ChoreDashboardView.tsx`, `KanbanBoardView.tsx`, `CalendarWidget.tsx`, `MealPlannerWidget.tsx`, `FinanceWidget.tsx`):**
  - Rendered **ChoreDashboardView** as a simultaneously visible 3-tier vertical wall stack on desktop portrait displays (compact horizontal Point Bank pills + quick trays over stacked **Daily Chores** and **Reward Store**) and stacked **KanbanBoardView** swimlanes vertically in portrait viewports.
  - Added `ResizeObserver`-measured container responsiveness in `CalendarWidget` (vertical stacking / horizontal scrolling for narrow **3-Day** and **Weekly** views), `MealPlannerWidget` (`1` / `2` / `3` column Full-Week adaptation), and `FinanceWidget` (list preference on tall narrow portrait cards).

## [0.8.8] - 2026-11-22

### Fixed
- **Full-Screen Chores & Kanban Persistence (`Corkboard.tsx`, `ChoreWidget.tsx`, `KanbanWidget.tsx`, `ChoreDashboardView.tsx`, `WidgetSettingsModal.tsx`, `autoLayout.ts`, `dashboardStore.ts`):**
  - Wired the header **Maximize (`Maximize2`)** button on unlocked desktop Chores and Project Board tiles (and a **Tile (`Minimize2`)** restore button inside canvas-mode `ChoreDashboardView`) to persist `freeformPos.isFullScreen` and `config.displayMode` (`'hub'` / `'view'` <-> `'tile'`) to IndexedDB and Cloud Sync, while locked canvases and Mobile Companion continue opening temporary overlays.
  - Preserved explicit `overrideFreeformPos.isFullScreen` selections in `computeMovedWidgetPosition` when moving Chores or Kanban widgets to an existing or new canvas via Tile Settings, initialized Kanban display mode from `freeformPos.isFullScreen` alongside `displayMode`, and synchronized `displayMode` in `autoOrganizeCanvas` and `undoLayoutChange`.
- **Horizontal Canvas Swipe on Full-Screen Chores & Kanban Overlays (`index.css`, `ChoreDashboardView.tsx`, `RewardStorePanel.tsx`, `KanbanBoardView.tsx`, `App.tsx`):**
  - Added `overscroll-behavior-x: none` on `body` and extended `touch-action: pan-y pinch-zoom; overscroll-behavior-x: none;` to `[data-fullscreen-widget-overlay="true"]` and its descendants so horizontal canvas swipes are not canceled by browser panning or history navigation.
  - Constrained vertical scroll columns (`overflow-y-auto overflow-x-hidden min-w-0`) in `ChoreDashboardView`, `RewardStorePanel`, and `KanbanBoardView` so vertical scroll panes never compute `overflowX: 'auto'` and suppress canvas swipes, and wrapped Mobile Companion overlay renders in `onPointerDownCapture={handleCanvasSwipePointerDown}`.

## [0.8.7] - 2026-11-22

### Added
- **Configurable Idle Photo Screensaver Layouts & Canvas-Based Mode (`IdlePhotoScreensaver.tsx`, `idleScreensaver.ts`, `SettingsModal.tsx`, `App.tsx`, `dashboard.ts`, `db.ts`):**
  - Added full presentation parity to the standalone **Photo Slideshow** screensaver: choose **Single Photo (Ken Burns)**, **Mosaic Collage (4-Grid)** (with optional Ken Burns pan & zoom), **Scattered Polaroids** (with density `4`–`36` presets/slider and card size variation), or **Cinematic Filmstrip**, plus configurable rotation speed (`5s`–`1m`), Shuffle/Sequential playback order, captions, and EXIF date-taken toggles.
  - Added **Use a Canvas** screensaver mode (`idleScreensaverTabId`) allowing any non-deleted board—including hidden-from-dock boards—to serve as the edge-to-edge idle screensaver via the single root `<Corkboard>` (hiding `<NavigationDock />` cleanly while idle, suspending background rendering in photo slideshow mode, offering an independent default-off overlay toggle for Canvas clock/weather pills, and falling back to Photo Slideshow if the selected board is deleted), plus a 1-click **Preview** button in **Settings → Display & Kiosk**.
- **Kiosk-Safe External Browser Links & Phone QR Handoff (`InAppWebViewerModal.tsx`, `externalLinksPolicy.ts`, `SettingsModal.tsx`, `App.tsx`):**
  - Added **Copy Link**, **Open on Phone (QR)** (`QRCodeSVG` handoff overlay), and kiosk-aware **Open in Browser** (`data-native-link="true"`) actions in the in-app web viewer header as well as the reader-unavailable and summary-only panels (including Mobile Companion mounts).
  - Automatically hides external browser tab escapes when running in document fullscreen, Chromium `--kiosk` / fullscreen display mode, or when Parent PIN Fullscreen Kiosk Lock is active so locked wall displays never enter "Kiosk Jail", paired with a device-local **External Browser Links** policy (`Auto (Kiosk-Safe)`, `Always Allow`, `Kiosk QR Only`) isolated from Cloud Sync and JSON restores.

## [0.8.6] - 2026-11-22

### Added
- **Idle Photo Screensaver Mode (`IdlePhotoScreensaver.tsx`, `idleScreensaver.ts`, `SettingsModal.tsx`, `App.tsx`):**
  - Added configurable inactivity timeout options (`Off`, `5m`, `10m`, `15m`, `30m`) in **Settings → Display & Kiosk** along with independent toggles for the burn-in-safe floating **Clock Pill** and **Local Weather Pill** (including active severe alert badges).
  - Fullscreen ambient slideshow cycles the household's **Shared Photos** library (`PhotoFrameWidget`, Ken Burns transition), pauses canvas auto-rotation / swipes / `Ctrl+Z` while active, yields automatically to Night Mode, modal dialogs, fullscreen overlays, and timer alarms, and wakes cleanly on any pointer or key event without clicking through to underlying tiles.
- **Calendar Header Filters & Synced Local Family Events (`CalendarWidget.tsx`, `LocalEventModal.tsx`, `useCalendarEventsStore.ts`, `calendarEventsEngine.ts`, `db.ts`):**
  - Added a 1-tap scrollable header filter chip strip across configured `.ics` / `webcal://` calendars, **Family Events**, **Meals**, and tagged household members (`ProfileAvatar` chips) plus an **All** quick reset chip across Agenda, 3-Day, Weekly, Monthly, and Timeline views.
  - Added persistent offline-first local household events (`db.calendarEvents` Dexie v6, Cloud Sync via `__ambiently_calendar_events__`, Realtime updates, and JSON backup import/export) with `+ Event` header creation, click-any-day event entry, member tagging, multi-day all-day support, inline editing, and tombstone-aware concurrent LWW merge.
- **Hourly Weather Strip & Zero-Key NOAA/NWS Severe Weather Alerts (`weather.ts`, `WeatherWidget.tsx`, `ClockWeatherWidget.tsx`, `WeatherAlertModal.tsx`):**
  - Extended Open-Meteo forecasts with a `5-Day | Hourly` strip toggle in `WeatherWidget` displaying 12-hour temperature and precipitation probabilities alongside a 6-hour peak precipitation badge in `ClockWeatherWidget`.
  - Added non-blocking zero-key **NOAA / National Weather Service** active weather alerts (`https://api.weather.gov/alerts/active` for US coordinates with silent international/offline fallback) surfaced via clickable severity banners and an expandable safety details modal (`WeatherAlertModal`).

## [0.8.5] - 2026-11-21

### Fixed
- **Fullscreen Widget Overlays, Rotation, Hotkeys & Dock Access (`App.tsx`, `fullscreenWidgetOverlay.ts`, `ChoreDashboardView.tsx`, `KanbanBoardView.tsx`, `useChoreStore.ts`, `useKanbanStore.ts`):**
  - Converted expanded **Chores** (`ChoreDashboardView`) and **Project Board / Kanban** (`KanbanBoardView`) full-screen overlays from blocking `isAnyOverlayOpen` / `role="dialog"` layers into tab-scoped non-modal regions (`role="region"`, `z-[60]`) rendered cleanly below the **Navigation Dock** & hidden-toolbar expand arrow (`z-[65]`), swipe preview pill, Night Mode (`z-[70]`), and modal dialogs.
  - Restored auto-carousel canvas rotation, `1`–`0` / `\` keyboard shortcuts (indexing `visibleTabs` cleanly even when disabled tabs exist), horizontal canvas swiping, cross-tab kitchen timer alarm switching, visible dock clearance (`dockPaddingClass`), and nested dialog `Escape` precedence while Chores or Kanban is expanded fullscreen.
  - Cleared Chores/Kanban fullscreen overlays and parent drawer state cleanly inside `resetForBoardSwitch()` during board switches.
- **Fullscreen Canvas Widget Padding & Geometry Restore (`Corkboard.tsx`, `WidgetSettingsModal.tsx`, `dashboard.ts`):**
  - Added `resolveFullScreenCardLayoutClasses()` so maximized interactive widgets (`calendar`, `rss`, `finance`, `meals`, `chalkboard`, etc.) clear visible Navigation Dock rails without clipping while keeping `photo_frame`, `image`, and `embed` edge-to-edge full-bleed.
  - Snapshotted `restorePos` on `FreeformPosition` (`buildMaximizedFreeformPos()` / `buildRestoredFreeformPos()`) so minimizing any maximized widget from the floating toolbar or Tile Settings restores its exact prior position, size, and rotation.

## [0.8.4] - 2026-11-21

### Fixed
- **Canvas Widget Toolbar & Tile Expand Deduplication (`widgetToolbarPlacement.ts`, `Corkboard.tsx`, `ChoreWidget.tsx`):**
  - Removed the duplicate floating canvas toolbar **Maximize** button for **Chores** (`chores`) and **Project Board (Kanban)** (`kanban`) tiles while in tile mode (`shouldShowWidgetToolbarFullscreenButton`), keeping their built-in 1-tap header expand buttons and preserving the compact-pill **Minimize** restore button when active in fullscreen canvas mode via Tile Settings.
  - Guarded the floating canvas widget controls container (`hasAnyToolbarActions`) so locked `chores`/`kanban` tiles in tile mode no longer render an empty hover pill or `⋯` button.
  - Added `data-no-drag="true"` and pointer-down propagation stop protection to `ChoreWidget` top-right header controls (Review pill and Maximize button) so tapping header controls never triggers a canvas card drag.

## [0.8.3] - 2026-11-21

### Fixed
- **RSS / Atom / RDF Feed & Entity Parsing (`htmlEntities.ts`, `functions/api/rss.ts`, `feeds.ts`, `RssWidget.tsx`):**
  - Fixed XML entity normalization (`decodeXmlEntities`) and HTML tag stripping (`stripHtmlToText`) so XML-escaped feeds (like Hugo) no longer leave `<p>`/`</p>` tags or `&rsquo;` literal in article snippets, while keeping `processEntities: false` active against DTD expansion and preserving prose with `<` / `</3` or `&lt;p&gt;`.
  - Added recursive XHTML text extraction (`type="xhtml"`), RFC 4287 default `rel="alternate"` selection with relative URL resolution, RSS 1.0 (`rdf:RDF` / `dc:date`) support, uppercase `&#X` numeric entity support, and `http://` preservation for private/LAN feeds.
  - Bumped RSS client cache version (`RSS_CACHE_VERSION = 2`) with `&v=2`/`&refresh=1` manual cache bypass and eliminated duplicate client entity decoding in `RssWidget.tsx`.
- **Cloud Sync, Household Stores & Board-Switch Isolation (`supabase.ts`, `useProfileStore.ts`, `useChoreStore.ts`, `choreEngine.ts`, `useMealStore.ts`, `useKanbanStore.ts`, `useRoutinesStore.ts`, `dashboardStore.ts`, `feeds.ts`, `weather.ts`, `airQuality.ts`):**
  - Reset all five initialized household Zustand stores (`resetForBoardSwitch`), `feeds.ts` memory caches, and `ambiently_cal_cache_*`/`ambiently_cal_ok_*` keys on board switch (`clearLocalBoard`), and applied authoritative remote replacement (`overwriteLocal || switchingBoards`) so Board A data never merges into or pushes to Board B.
  - Stopped remote profile sync events from bumping `useChoreStore` `updated_at` / overwriting pending kid chore submissions, fixed `useChoreStore` reading `db.settings.get('global')`, preserved `canRevert: false` across reverted chore ledger merges, bumped `useMealStore` timestamps when offline meal edits merge cleanly, fixed Kanban direct table pull `latestIso` and un-awaited Dexie persistence, fixed Realtime `household_profiles` `DELETE` payload detection, preserved `keepLocalTabFields` / soft-deleted widget Trash configs, restored `hasPendingCloudPush` on failed auto-push retries, and replaced cold-boot `localStorage` cache pruning with LRU eviction.
- **Photo Sync, Scrapers, Uploads, PIN Controls & Widgets:**
  - Fixed `resolveWebAndCloudPhotoUrls` / `startWebBackgroundSync` TDZ `ReferenceError` and inline-awaited cancellable Google Photos deep pagination; preserved `targetWidgetId` when unchecking `"Apply to all shared photo frames"`, kept saved Plex folder checkmarks on modal open, and reset stale polaroids in `PhotoFrameWidget.tsx`.
  - Fixed `SoundscapeWidget.tsx` sleep timer fade loop (`sleepFadingRef` + `clearInterval`), gated `MobileCompanion.tsx` edit/add/reorder/TextBox actions on `isCanvasLocked` alongside sequential `mobileOrder` swaps and missing `ClockWidget`/`MediaEmbedWidget` props, and disabled Lock Canvas Layout toggles in `SettingsModal.tsx` until a Parent PIN is active.
  - Fixed apostrophe truncation in `/api/metadata`, comma-safe `srcset` parsing in `/api/reader`, Reader modal reload abort & anchor placeholder titles in `InAppWebViewerModal.tsx`, empty-MIME / `image/jpg` / `.heic` raster upload handling + inline error banners, sticker mode saving for `chalkboard`/`soundscape`/`homelab`, `WeatherWidget` `km/h`/refresh/WMO 80–86 icons, YouTube `postMessage` mute without iframe reload, Calendar timeline DST wall-clock placement, `x=0`/`y=0` resize cap, Shopping List duplication, unpinned note layout exclusion, and Settings/ticker live sync across `WifiQrWidget`, `DecisionMakerWidget`, `SportsWidget`, and `FinanceWidget`.

## [0.8.2] - 2026-11-20

### Security & Reliability
- **Same-Origin Plex Token Binding & Board-Switch Vault Purge (`plex.ts`, `supabase.ts`):**
  - Updated `buildPlexItemUrl()` to enforce exact `origin` matching against the configured server URI before attaching `X-Plex-Token`, rejecting foreign `https://` or scheme-relative (`//`) folder keys during background rescans.
  - Updated `clearLocalBoard()` in `supabase.ts` to purge board-scoped `db.vault` entries (`wifi-cred:*`, `homelab-cred:*`, `local-media:*`) and cached `localStorage` feed/homelab entries cleanly when switching accounts or accepting invitations.
- **Reverse-Proxy Trust Boundary & Container Isolation (`server/index.ts`, `compose.yaml`, `fetchExternal.ts`, `web-proxy.ts`, `ical.ts`):**
  - Added opt-in `AMBIENTLY_TRUST_PROXY=true` gating (default `false` for direct LAN/Pi deployments): untrusted requests strip client-spoofable `CF-Connecting-IP` / `X-Forwarded-For` / `X-Real-IP` / `X-Forwarded-Proto` headers, anchor rate limits to `req.socket.remoteAddress`, and return `400` JSON on malformed `Host` headers instead of `500`.
  - Updated `/api/web-proxy` to validate upstream `contentType` and reject non-HTML streams with `415`, bounded `ianaZoneCache` in `/api/ical` at `256` entries (skipping malformed TZIDs >128 chars), and hardened `compose.yaml` with `read_only: true` and `cap_drop: [ALL]`.
- **Parser, Viewer & Embed Hardening (`rss.ts`, `metadata.ts`, `reader.ts`, `InAppWebViewerModal.tsx`, `MediaEmbedWidget.tsx`, `imageUpload.ts`):**
  - Disabled DTD entity expansion (`processEntities: false`) in `/api/rss`; bounded numeric HTML character entities (`0 <= code <= 0x10ffff`) and JSON-LD recursion depth (`<= 16`) and removed `Origin: null` reflection in `/api/metadata`.
  - Enforced `sanitizeExternalHttpUrl`, HTML-escaped JSON-LD body fallbacks, and `Cache-Control: private` in `/api/reader`; prevented duplicate `/api/reader` fetches and stale races via `AbortController` + `isSafeExternalEmbedUrl` self-framing guards in `InAppWebViewerModal.tsx` and `MediaEmbedWidget.tsx` (with strict YouTube `postMessage` origin/source checks).
  - Restricted `processUploadedWallpaper()` to raster MIME types and applied `safeCssBackgroundUrl()` in `CreateCanvasModal.tsx` and `SettingsModal.tsx`.
- **Server-Side Postgres Secret Guards (`supabase/schema.sql`, `supabase/security-check.sql`, `supabase/migrations/20261120_strip_vault_and_pin_secrets.sql`):**
  - Extended `strip_plex_tokens` triggers and `security-check.sql` audits to strip/flag `pinHash`, `pinLockEnabled`, and device-local Home Assistant / Wi-Fi secret keys in `public.dashboards` and `public.widgets`.

## [0.8.1] - 2026-11-20

### Security
- **Origin-Bound Home Assistant Vault Tokens (`homelabVault.ts`, `HomelabWidget.tsx`, `WidgetSettingsModal.tsx`):**
  - Bound stored `homelab-cred:<widgetId>` access tokens to the normalized `boundOrigin` (`http:` / `https:`) saved in `db.vault` (`extractHomelabOrigin` + `resolveBoundHomelabToken`), refusing automatic Bearer token attachment and surfacing an in-tile re-save warning whenever `widget.config.haBaseUrl` changes origin via Cloud Sync or backup restore.
- **Edge & Self-Hosted Proxy Hardening (`fetchExternal.ts`, `homelab.ts`, `web-proxy.ts`, `server/index.ts`, `public/_headers`):**
  - Added `frame-ancestors 'self'` to `/api/web-proxy` CSP headers alongside stricter `Sec-Fetch-Dest: iframe|frame`, same-origin `Origin`/`Referer` validation (preserving anonymous sandboxed child link navigation), and upstream `<base>` tag stripping.
  - Added sliding-window per-IP API rate limiting (`checkApiRateLimit`, `60/min` on `/api/homelab` & `/api/web-proxy`, `120/min` default on other `/api/*` routes), `Origin` verification on state-changing requests, and optional shared-secret `AMBIENTLY_API_KEY` authentication (`X-Ambiently-Key`, `Authorization: Bearer`, or `ambiently_api_key` cookie).
  - Hardened `server/index.ts` with bounded HTTP server timeouts (`headersTimeout = 15s`, `requestTimeout = 30s`, `keepAliveTimeout = 5s`), API security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`) across all `/api/*` routes, HTTPS-conditional `Strict-Transport-Security` (`X-Forwarded-Proto: https`), and `Referrer-Policy: no-referrer` in `public/_headers`.
- **Salted PBKDF2 PIN Hashing, Brute-Force Lockout & Shared-Board Guidance (`pinSecurity.ts`, `dashboardStore.ts`, `PinOverlay.tsx`, `ShareBoardModal.tsx`):**
  - Upgraded Kiosk Parent PIN storage from unsalted SHA-256 to salted `PBKDF2-SHA-256` (`120,000` iterations, WebCrypto with FIPS 180-4 fallback for plain HTTP LAN displays and transparent upgrade on unlock for legacy hashes) plus persisted exponential cooldowns starting after 5 failed attempts (`30s` -> `60s` -> `120s` -> `300s`).
  - Added role-boundary guidance in **Household Sharing** clarifying that invited emails receive full **Board Editor** access.
- **URL/CSS Sanitization, Redacted Local Backups, Vault Media Validation & Pi Installer Hardening (`urlSecurity.ts`, `fileSync.ts`, `localMediaVault.ts`, `scripts/pi-kiosk-setup.sh`):**
  - Enforced strict `http:` / `https:` URL validation on external `<a href>` sinks (`ImageWidget`, `RssWidget`, `WidgetSettingsModal`, `/api/rss`) and strict scheme + CSS character escaping (`safeCssBackgroundUrl`) on wallpaper/slideshow `backgroundImage` sinks (`Corkboard`, `PhotoFrameWidget`).
  - Added `sanitizePayloadForBackupExport` to strip `pinHash`, lock flags, Plex tokens, Wi-Fi QR secrets, and Homelab tokens from exported and auto-synced JSON backups, and restricted `db.vault` local media uploads/restores to bounded raster image data URLs (rejecting SVG/HTML payloads).
  - Added `--port` (`1`–`65535`) and `--url` (`http(s)://`) validation and quoted `printf '%q'` + `<<'EOF'` heredoc emission in `scripts/pi-kiosk-setup.sh`.

## [0.8.0] - 2026-11-20

### Added & Improved
- **Low-Power Kiosk GPU Mode (*Reduce Blur & GPU Effects*, `Settings → Display & Kiosk`, `reduceVisualEffects`):**
  - Added a dedicated kiosk performance toggle that disables per-frame `backdrop-filter` frosted-glass blurs (`html.reduce-visual-effects`) across widget cards, sticky action bars, and overlays, substituting crisp high-contrast opaque card surfaces for smooth 60fps rendering on Raspberry Pi 4/5 and 4K wall displays.
- **Zero-Flow `translate3d` Dragging & `O(1)` Memoized Canvas Cards (`Corkboard.tsx`, `cardDragTransform.ts`):**
  - Split card frames into `MemoizedCanvasWidgetCard` and `MemoizedCanvasStickyNoteCard` (`React.memo`) with stable ref-backed callbacks and card-scoped drag/resize/rotate props so manipulating a single tile only re-renders that card (`O(1)`) while untouched siblings skip rendering cleanly.
  - Anchored freeform card `left`/`top` base coordinates during active drags and translated pointer deltas strictly via GPU-composited `transform: translate3d(dx, dy, 0)` to eliminate per-frame layout reflow.
- **Zero-CORS-Refetch Photo Framing & Bounded Focal Caches (`PhotoFrameWidget.tsx`, `photoFocal.ts`):**
  - Guarded canvas pixel saliency analysis (`canReadCanvasPixelsWithoutCorsRefetch`) to run only on same-origin, `blob:`, or `data:` images—preventing cross-origin album hosts (Google Photos, Google Drive, Plex) from triggering duplicate full-resolution `crossOrigin="anonymous"` HTTP downloads—reusing a single 64×64 saliency canvas, skipping redundant `'center center'` React state updates, bounding focal caches (`400` LRU / `120` state keys), and enabling `decoding="async"` on slideshow frames.
- **Idle-Cursor Wake Coalescing, CSS Edit-Chrome Hiding & App Selector Boundaries (`useIdleCursor.ts`, `index.css`, `dashboardStore.ts`, `App.tsx`, `GlobalTimerAlarmOverlay.tsx`):**
  - Eliminated full-document `restoreDocumentTooltips` DOM scans on awake pointer moves (`shouldWakeOrThrottleIdleCursor`), consolidated `pointermove`/`mousemove` listeners, hid canvas edit chrome via pure CSS (`html.idle-cursor-hidden [data-kiosk-edit-chrome="true"]`), moved the carousel pause timeout out of reactive Zustand state without redundant updates, memoized `visibleTabs`/`tabWidgets`/`activeCanvasNotes`, scoped `GlobalTimerAlarmOverlay` with `useShallow` strictly to active `timer` widgets, added a 1-minute cadence to `useSharedClock`, and resolved React Compiler render-purity/ref warnings down to 94 total lint warnings (`0` errors).
- **Broader Code Splitting, Idle Background Canvas Pre-Warming & Leaner Workbox Precache (`Corkboard.tsx`, `MobileCompanion.tsx`, `WidgetSettingsModal.tsx`, `widgetPreloader.ts`, `vite.config.ts`):**
  - Lazy-loaded secondary canvas widgets (`WorldClockWidget`, `WeatherWidget`, `CountdownWidget`, `QuotesWidget`, `MediaEmbedWidget`, `ImageWidget`) and heavy `WidgetSettingsModal` sub-modals/phase panels (`MediaSearchModal`, `CalendarUrlGuideModal`, Phase 2–5 panels), added an idle-time pre-warmer (`getBackgroundCanvasWidgetTypes` + `preloadWidgetChunksForTypes`) for inactive tabs before carousel rotation, and moved editor-only modal chunks out of cold Workbox precaching into `ambiently-lazy-chunks-v1`.
- **Dirty-Scope Incremental Cloud Auto-Push & Throttled Tombstone Purges (`supabase.ts`, `syncMerge.ts`, `dashboardStore.ts`):**
  - Scoped background debounced `pushToCloud` passes (`DirtySyncScopes` + `resolveEffectiveSyncScopes`) after initial baseline sync to query and reconcile only modified Dexie/Supabase collections (`notes`, `widgets`, `tabs`, `settings`, `householdStores`), and throttled background 30-day expired tombstone `DELETE` sweeps per board to once every 30 minutes.

## [0.7.26] - 2026-11-20

### Added
- **Phase 5 — Home Lab Uptime & Home Assistant Glance (`HomelabWidget.tsx`, `/api/homelab`, `homelabEngine.ts`, `homelabVault.ts`):**
  - Added a self-hosted **Home Lab & Home Assistant** glance tile with 1-click presets (*Plex*, *NAS*, *Pi-hole*, *Immich*, *Uptime Kuma*, *Jellyfin*, *Proxmox*, *Home Assistant UI*), `Up` / `Slow` / `Down` status badges with response latency (`ms`), and read-only Home Assistant entity cards (`/api/states/<entity_id>`) for sensors, doors/covers, power metrics, and locks.
  - Strictly isolated Home Assistant Long-Lived Access Tokens in device-local `db.vault` (`homelab-cred:<widgetId>`) with unconditional stripping in `sanitizeWidgetConfigForCloud` / `supabase.ts` and automatic vault purging on widget/tab deletion.
  - Hardened `/api/homelab` (`POST` + `GET` capability check, `Cache-Control: private, no-store`, strict `entity_id` validation, `maxRedirects: 0` with Bearer auth) behind `AMBIENTLY_ALLOW_PRIVATE_FEEDS=true` while keeping loopback (`127.0.0.1`, `::1`, `localhost`) and cloud metadata (`169.254.169.254`) permanently blocked in `fetchExternal.ts` and `server/addressGuard.ts`.
  - Added `POST` API routing support in `server/index.ts` and `vite.config.ts`, Mobile Companion parity, unit + SSRF test coverage (`tests/phase5Homelab.test.ts`), and Docker / Raspberry Pi documentation updates.

## [0.7.25] - 2026-11-19

### Added
- **Phase 4 — Family Chalkboard & Doodle Pad (`ChalkboardWidget.tsx`, `chalkboardEngine.ts`):**
  - Added an interactive touch-, stylus-, and mouse-smoothed drawing canvas with soft **Chalk**, crisp **Ink Marker**, and transparent `destination-out` **Eraser** tools, 8 chalk/ink colors, brush thickness presets, multi-step **Undo**, optional two-tap **Clear** confirmation, and Kiosk PIN lock drawing overrides.
  - Supports **Slate Chalkboard**, **Warm Cork**, **Whiteboard**, and frameless **Sticker / No Outline Mode** surfaces, persisting strokes as compact RDP-simplified `0..1000` normalized vector paths for instant **Mobile Companion** <-> wall display sync.
- **Phase 4 — Offline Ambient Soundscape Mixer (`SoundscapeWidget.tsx`, `soundscapeEngine.ts`):**
  - Added a 100% offline, zero-API procedural Web Audio mixer blending **Rain**, **Fireplace Crackle**, **Brown Noise**, **Ocean Waves**, and **Forest Wind** with per-channel volume sliders/mutes, master volume, 1-tap scene presets (*Cozy Hearth*, *Rainy Study*, *Coastal Breeze*, *Forest Morning*, *Deep Slumber*), optional Sleep Timer (`15m`–`90m`), **Sticker / No Outline Mode**, and **automatic fade-out when Scheduled Night Mode activates**.

## [0.7.24] - 2026-11-19

### Fixed
- **Non-Overlapping Floating Widget Action Bar (`src/utils/widgetToolbarPlacement.ts`, `src/components/layout/Corkboard.tsx`, `tests/widgetToolbarPlacement.test.ts`, `FEATURES.md`):**
  - Updated `Corkboard` to float every widget's 5-icon hover toolbar (`Rotate`, `Settings`, `Layers`, `Maximize`, `Remove`) strictly **outside** the card bounds by default (`outside-top` with a transparent pointer hover bridge) and flip strictly outside below (`outside-bottom`, clearing the bottom-right resize grip) when a tile sits near the top screen edge (including Smart Bento Grid top rows), preventing overlap with Sticker Mode headers and internal top-right widget controls across all 25 widget types.
  - Added a collapsible top-center `⋯` (`MoreHorizontal`) trigger pill (`compact-pill`) for fullscreen tiles and full-height Bento columns spanning both viewport edges, offset narrow-card rotate handles cleanly (`left-3`), and hid hover toolbars, rotate handles, and resize dots whenever `useIsCursorHidden()` is active.

## [0.7.23] - 2026-11-19

### Added
- **Live Sports Scoreboard (`SportsWidget.tsx`, `/api/sports`, `src/services/sports.ts`):**
  - Added a zero-API-key live sports scoreboard supporting NFL, NBA, MLB, NHL, MLS, Premier League (EPL), NCAA Football, and NCAA Basketball (`site.api.espn.com` allowlist with `a.espncdn.com` logo sanitization, 45s scoreboard / 6h teams bounded edge cache, and offline `localStorage` fallback).
  - Supports favorite teams search and pinning (`MAX_FOLLOWED_TEAMS`), *Show Only Favorites* filtering, league filter pills, team season records and TV broadcast tags, adaptive **Single-Team Card**, **Scoreboard Grid**, and **Ticker Strip** layouts, Night Mode polling suspension, **Sticker / No Outline Mode**, and Mobile Companion parity.
- **Daily Discovery: Trivia, Word of the Day & "On This Day" (`DailyDiscoveryWidget.tsx`, `/api/discovery`, `src/utils/dailyDiscoveryData.ts`, `src/services/dailyDiscovery.ts`):**
  - Added an interactive table-talk card featuring tap-to-reveal **Trivia & Riddles** across Science, History, Nature, Geography, and Wordplay categories, a daily **Vocabulary Word of the Day** card (phonetic guide, example, etymology), and Wikimedia **"On This Day"** history milestones (`api.wikimedia.org` / `en.wikipedia.org` with `upload.wikimedia.org` thumbnails) backed by a curated 12-month offline fallback pack so cold offline boots never render empty.
  - Supports configurable auto-rotation intervals (`Off`, `15s`, `30s`, `60s`), interaction/Night Mode rotation suspension, **Sticker / No Outline Mode**, and Mobile Companion parity.

### Fixed
- **Idle-Cursor Native Tooltip Suppression (`src/hooks/useIdleCursor.ts`, `src/components/widgets/PhotoFrameWidget.tsx`, `tests/idleCursorTooltips.test.ts`):**
  - Suppressed native Chromium hover tooltips while the idle cursor or Night Mode hides the pointer (`idle-cursor-hidden`) by stashing `[title]` attributes into `data-idle-suppressed-title`, monitoring dynamic updates via an idle-only `MutationObserver`, restoring all titles cleanly on wake, and gating photo/navigation tooltips directly via `useIsCursorHidden()`.

## [0.7.22] - 2026-11-18

### Fixed
- **Weekly — Any Day Chore Rollover After Late Approval (`src/utils/choreEngine.ts`, `tests/choreEngineAndStore.test.ts`):**
  - `isWeeklyChoreCompletedInWeek` now attributes `chore_completion` ledger entries containing a `<choreId>_<YYYY-MM-DD>` suffix strictly to the week of that scheduled date instead of falling back to the approval timestamp, preventing a prior-week chore approved after week rollover from expiring the new week's pending instance.
- **Multi-Device Household Routines Merge & Uncheck Sync (`src/stores/useRoutinesStore.ts`, `src/utils/routinesEngine.ts`, `src/types/phase2Widgets.ts`, `tests/trashAndRoutinesStore.test.ts`):**
  - `mergeRoutinesSnapshots` now preserves routines added offline on an older snapshot unless listed in `deletedRoutineIds`, merges `completions` across devices with deterministic tie-breaking, tracks bounded `uncheckedSlots` (max 14 entries, monotonic against skewed device clocks) across `toggleRoutineCheckIn`, `clearAllCompletions`, and `setRoutineItems`, and advances `updated_at` in `applyRemoteRoutinesSnapshot` only when merged content differs so all devices converge cleanly.
- **Countdown Local-Midnight Default Target Date (`src/utils/countdownTarget.ts`, `src/components/widgets/CountdownWidget.tsx`, `src/components/widgets/WidgetSettingsModal.tsx`, `src/services/db.ts`, `src/utils/widgetCatalog.ts`, `tests/widgetCatalogAndBlueprints.test.ts`):**
  - Removed the hardcoded `'2026-12-25T00:00:00Z'` UTC default from new and starter countdowns; unset or legacy default values now resolve to the next Dec 25 at local midnight (`nextChristmasLocal`) while preserving any user-chosen date saved in Settings.
- **Shopping List Singularization & Bracketed Package Sizes (`src/utils/ingredientAggregator.ts`, `tests/ingredientAggregator.test.ts`):**
  - Replaced the blanket `-ves` → `-f` rule with explicit irregulars (`leaf`, `loaf`, `half`, `knife`, `shelf`, `calf`, `wolf`, `scarf`) so *olives*, *chives*, *cloves*, and *endives* keep their names and grocery aisles, added `-sses` → `-ss` singularization (*glasses* → *glass*), and updated `parseIngredient` to extract units following a leading bracketed package size (e.g., `1 (14 oz) can diced tomatoes` → unit `can`, note `14 oz`).

### Maintenance
- **Contributor Guardrails & Indexing Hygiene (`tests/validate-guardrails.js`, `.github/workflows/guardrails.yml`, `.github/CODEOWNERS`, `.github/pull_request_template.md`, `public/_headers`, `public/robots.txt`):**
  - Added automated repository security/zero-cost/version/asset/attribution guardrails, CI enforcement, `CODEOWNERS`, contributor PR checklist, and `noindex` rules for internal repository metadata.

## [0.7.21] - 2026-11-18

### Security & Database Hygiene
- **Full-Schema Supabase Audit (`supabase/security-check.sql`, `README.md`, `ARCHITECTURE.md`):**
  - Replaced the hardcoded 5-table `app_tables` list with dynamic `pg_class` discovery across every non-extension `public` table (covering all 19 core, Phase 1 profiles/chores/meals, and Kanban tables plus any future additions).
  - Expanded read-only checks to verify RLS policies exist on every RLS-enabled table, `private.board_usage(text)` accounts for every table, statement-level `touch_dashboard_on_<table>_{insert,update,delete}` revision triggers are enabled, `private.touch_dashboard_updated_at()` uses transition tables (`new_rows`), and no legacy duplicate revision triggers remain attached.
- **Legacy Revision Trigger Cleanup & Automated SQL Tests (`supabase/schema.sql`, `supabase/migrations/20261109_touch_board_once_per_save.sql`, `tests/securityHardening.test.ts`):**
  - Updated `schema.sql` and `20261109_touch_board_once_per_save.sql` to drop legacy `touch_dashboard_{insert,update,delete}` triggers and `private.touch_dashboard_from_transition()`.
  - Added automated coverage tests verifying every `public` table in `schema.sql` and `supabase/migrations/*.sql` is included in `private.board_usage(text)` and dynamically checked by `supabase/security-check.sql`.

## [0.7.20] - 2026-11-17

### Security
- **Sandboxed Web Preview Proxy (`functions/api/web-proxy.ts`, `src/components/common/InAppWebViewerModal.tsx`):**
  - Every `/api/web-proxy` response now carries `Content-Security-Policy: sandbox allow-scripts allow-forms allow-popups`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: same-origin`, and `Vary: Sec-Fetch-Dest`, isolating proxied pages in an opaque anonymous origin with no access to Ambiently's `localStorage` or IndexedDB, refusing non-frame (`Sec-Fetch-Dest`) requests with `403`, removing `allow-same-origin` on proxied viewer iframes, and HTML-escaping `<base href>` and error responses.
- **Browser-Side Reader View HTML Sanitization (`src/utils/readerSanitize.ts`, `src/components/common/InAppWebViewerModal.tsx`):**
  - Added client-side `DOMPurify` (`USE_PROFILES: { html: true }`) sanitization right before rendering Reader View HTML, blocking parser-differential mXSS, forms, frames, embedded objects, and inline styles.
- **Self-Hosted Server Security Headers & DNS/IP Address Guard (`server/index.ts`, `server/addressGuard.ts`, `functions/_shared/fetchExternal.ts`, `functions/api/ical.ts`, `functions/api/rss.ts`):**
  - Self-hosted Node/Docker deployments now serve the full `public/_headers` security policy (`Content-Security-Policy`, `Permissions-Policy`, `Strict-Transport-Security`), validate every resolved IPv4/IPv6/IPv4-mapped/NAT64/6to4 address via an `undici` lookup guard against loopback/link-local/metadata/private ranges (preventing DNS rebinding), and scope `AMBIENTLY_ALLOW_PRIVATE_FEEDS=true` strictly to `/api/ical` and `/api/rss`.
- **Unified 19-Table Board Size Accounting (`supabase/schema.sql`, `supabase/migrations/20261117_board_limit_counts_every_table.sql`, `phase1_profiles_chores_meals.sql`, `kanban_boards_and_cards.sql`):**
  - Unified `private.board_usage` across `schema.sql` and all migrations so re-running any SQL file in any order keeps all 19 board tables counted toward the 100 MB board limit, plus added `tests/securityHardening.test.ts`.

## [0.7.19] - 2026-11-17

### Fixed & Added
- **Pending Reward Point Deductions & Over-Claim Prevention (`src/types/chores.ts`, `src/utils/choreEngine.ts`, `src/stores/useChoreStore.ts`):**
  - Claimed rewards awaiting Parent PIN (`pending_fulfillment`) now reserve their `pointsCost` chronologically as a pending deduction against spendable available balance (`availableBalance = Math.max(0, bankBalance - pendingPoints)`), leaving the append-only ledger unchanged until fulfillment.
  - Other rewards remain `'unlocked'` only when remaining `availableBalance` covers their cost, preventing over-claiming multiple rewards past a child's points balance while still allowing multiple claims if leftover available points cover them, and automatically demoting excess pending claims if points drop or offline syncs conflict.
- **Self-Service Claim Cancellation & Pending UI Badges (`RewardStorePanel.tsx`, `ChoreDashboardView.tsx`, `ChoreWidget.tsx`, `ParentChoreDrawer.tsx`, `FEATURES.md`, `tests/choreEngineAndStore.test.ts`):**
  - Added `unclaimPendingReward` and a **Cancel Claim** button on `pending_fulfillment` reward cards so users can release reserved points and choose a different reward prior to Parent PIN confirmation, alongside clear pending-deduction and available-balance readouts across the Hub, Reward Store, Widget, and Parent Fulfillment tab.

## [0.7.18] - 2026-11-17

### Fixed & Changed
- **Universal Canvas Swiping Across Widgets**: Starting a slow or fast horizontal swipe anywhere on a widget (including full-screen widgets, buttons, links, images, and Kanban boards, except interactive Kanban card drags, inputs/sliders/modals, and mobile horizontal scrollers) smoothly switches dashboard tabs (`canvasSwipe.ts`, `useCanvasSwipe.ts`, `index.css`, `CalendarWidget.tsx`, `PhotoFrameWidget.tsx`).
- **Press-and-Hold (~230ms) Widget Dragging**: Moving widgets on the canvas now requires a ~230ms press-and-hold (cancels cleanly if movement exceeds 12px before pickup), preventing accidental drags during canvas swipes while keeping instant resize/rotate handles (`Corkboard.tsx`).

### Added
- **Multi-Step Layout Undo (`Ctrl+Z` / `Cmd+Z`) & 1-Tap Undo Toast**: Moving, resizing, or rotating widgets/sticky notes or running Smart Auto-Organize pushes onto a 20-step per-tab undo stack with keyboard undo (`Ctrl+Z` / `Cmd+Z`), a 5-second dismissible Undo toast, and Navigation Dock undo support (`dashboardStore.ts`, `LayoutUndoToast.tsx`, `App.tsx`, `FEATURES.md`, `ARCHITECTURE.md`, `tests/canvasSwipe.test.ts`, `tests/layoutUndo.test.ts`).

## [0.7.17] - 2026-11-16

### Fullscreen, Screen-Edge & Long-Swipe Canvas Switching
* **Fullscreen Widget Swipes (`Corkboard.tsx`, `canvasSwipe.ts`):**
  * Added `data-canvas-fullscreen="true"` and `touchAction: 'pan-y'` on maximized/fullscreen widget wrappers so standard horizontal swipes work anywhere over fullscreen Photo Frames, Chores Hubs, Kanban Views, Calendars, and Meal Planners while preserving vertical scrolling and Kanban card drags (`[data-kanban-card-id]`).
  * Refined `INTERACTIVE_SWIPE_BLOCKER_SELECTOR` so non-input tappable buttons/rows remain swipeable while dialogs, `nav`, text inputs, sliders, Kanban cards, `[data-no-canvas-swipe="true"]` handles, and horizontal scrollers stay protected.
* **Dock-Aware `36px` Screen-Edge Swipe Zone (`canvasSwipe.ts`, `Corkboard.tsx`, `App.tsx`):**
  * Added `EDGE_SWIPE_ZONE_PX = 36` and `isPointInCanvasEdgeSwipeZone` (accounting for the `80px` Left/Right Navigation Dock inset when visible) plus `shouldYieldToEdgeSwipe` on widgets and sticky notes, and `data-no-canvas-swipe="true"` on all 5 resize/rotate handles.
* **Velocity-Guarded Long Swipe Override & Snap-Back (`canvasSwipe.ts`, `useCanvasSwipe.ts`, `Corkboard.tsx`, `App.tsx`, `MobileCompanion.tsx`):**
  * Added `classifyCanvasSwipeStartTarget`, `computeLongSwipeCommitThresholdPx` (`~32%` width, `220–420px`), `computeLongSwipeFastFlickMinPx` (`~22%` width, `170–290px`), capture-phase `onPointerDownCapture` + `pointerup` + post-swipe synthetic `click` suppression, and synchronous `subscribeCancelActiveCardDrag` / `requestCancelActiveCardDrag` so brisk horizontal swipes across unlocked cards snap the card back untouched and switch canvases while slow/diagonal/paused drags move widgets normally.
* **Documentation & Verification (`FEATURES.md`, `ARCHITECTURE.md`, `tests/canvasSwipe.test.ts`):**
  * Updated documentation and expanded `tests/canvasSwipe.test.ts` (`151 / 151` passing across `41` suites).

---

## [0.7.16] - 2026-11-16

### Canvas-to-Canvas Swipe Gesture Across Desktop, Mobile & Trackpad
* **Settings Schema & Toggle (`dashboard.ts`, `db.ts`, `SettingsModal.tsx`):**
  * Added `canvasSwipeEnabled` to `AppSettings` (defaulting to `true` in `DEFAULT_SETTINGS`) and added a **Swipe Between Canvases** toggle under **Settings → Display & Kiosk**.
* **Pure Swipe Engine, Preview Pill & Hook (`canvasSwipe.ts`, `useCanvasSwipe.ts`, `CanvasSwipePreviewPill.tsx`, `index.css`):**
  * Added `canvasSwipe.ts` (`isCanvasSwipeEnabled`, `resolveAdjacentCanvasTab` continuous wrap-around, `computeSwipeCommitThresholdPx`, `evaluatePointerSwipeProgress`, `shouldCommitPointerSwipeRelease`, `evaluateWheelHorizontalSwipe` with `520ms` cooldown against inertial trackpad tails, and `shouldIgnoreCanvasSwipeTarget` protecting unlocked cards, Kanban drags, dialogs, interactive inputs, and horizontal scroll containers).
  * Created `useCanvasSwipe.ts` and portal-mounted `CanvasSwipePreviewPill.tsx` with a live progress bar, target canvas name, and directional `180ms` entrance keyframes (respecting `prefers-reduced-motion`).
* **Desktop & Mobile Integration (`App.tsx`, `MobileCompanion.tsx`, `CorkboardContextMenu.tsx`):**
  * Wired `useCanvasSwipe` across Desktop/Kiosk and Mobile Companion (excluding tab pills and context menus with `data-no-canvas-swipe="true"`).
* **Documentation & Verification (`FEATURES.md`, `ARCHITECTURE.md`, `README.md`, `tests/canvasSwipe.test.ts`):**
  * Updated documentation and added unit tests covering settings defaults, wrap-around resolution, pointer drag/flick thresholds, trackpad wheel cooldown, and target isolation (`147 / 147` passing across `40` suites).

---

## [0.7.15] - 2026-11-16

### Parent Drawer Backdrop Dismiss, Widget Trash Recovery & Shared Household Rhythms Store
* **Parent Command Drawer Backdrop & `Escape` Dismiss (`ParentChoreDrawer.tsx`, `tests/modalBackdropGuard.test.ts`):**
  * Attached `createBackdropDismissHandlers(handleCloseDrawer)` to the `fixed inset-0` backdrop and added a PIN-unlocked `Escape` keydown listener so clicking outside the drawer after approving chores closes it cleanly without dismissing during text-selection drags.
* **Recently Deleted Widgets in Trash & Recovery (`dashboard.ts`, `syncMerge.ts`, `supabase.ts`, `dashboardStore.ts`, `localMediaVault.ts`, `CorkboardTrashModal.tsx`, `App.tsx`, `NavigationDock.tsx`, `MobileCompanion.tsx`):**
  * Added `permanentlyDeleted` on `DashboardWidget`, `isPermanentlyPurgedWidget` and empty cloud tombstone config fallback preservation in `syncMerge.ts`, and sanitized soft-deleted widget preservation in `supabase.ts` (`{ __purged: true }` when permanently purged).
  * Added `deletedWidgets`, `restoreWidget`, `permanentlyDeleteWidget`, and `permanentlyDeleteWidgets` (paired with `parseVaultMediaKey` cleanup for unreferenced uploaded media in `db.vault`), surfaced in portal-rendered `CorkboardTrashModal` (**Trash & Recovery**) across both Desktop Dock and Mobile Companion.
* **Shared Household Store for Home Check-Ins & Rhythms (`phase2Widgets.ts`, `routinesEngine.ts`, `db.ts`, `useRoutinesStore.ts`, `RoutinesWidget.tsx`, `WidgetSettingsModal.tsx`, `widgetCatalog.ts`, `fileSync.ts`, `supabase.ts`, `dashboardStore.ts`):**
  * Upgraded `AmbientlyDB` to Dexie v5 with `db.routines` (`DEFAULT_ROUTINES_SNAPSHOT`) and added `useRoutinesStore` (`initRoutinesStore`, `pickMigratableRoutineWidget`, `isDefaultStarterRoutines`, `mergeRoutinesSnapshots`, `toggleCheckIn`, `addRoutineItem`, `removeRoutineItem`, `setRoutineItems`, `clearAllCompletions`), migrating active or soft-deleted custom routines automatically and syncing via JSON backups and `ROUTINES_CLOUD_ROW_ID`.
* **Documentation & Verification (`FEATURES.md`, `ARCHITECTURE.md`, `README.md`, `tests/trashAndRoutinesStore.test.ts`):**
  * Updated documentation and added unit tests covering shared routines migration/merging and widget Trash recovery (`141 / 141` passing across `36` suites).

---

## [0.7.14] - 2026-11-16

### Confirm Before Deleting Widgets & Move Widget to Canvas
* **Widget Deletion Confirmation (`dashboard.ts`, `db.ts`, `SettingsModal.tsx`, `WidgetDeleteConfirmModal.tsx`, `App.tsx`, `MobileCompanion.tsx`):**
  * Added `confirmWidgetDelete` to `AppSettings` (defaulting to `true` in `DEFAULT_SETTINGS`) with a **Confirm Before Deleting Widgets** toggle in **Settings → Display & Kiosk**.
  * Added lazy-loaded portal `WidgetDeleteConfirmModal` (`Cancel` / `Remove Widget`, guarded via `createBackdropDismissHandlers` and `Escape` key handling) wired through `handleRequestRemoveWidget` across Desktop and `MobileCompanion` (replacing legacy `window.confirm`).
* **Move Widget to Existing or `+ New Canvas…` (`autoLayout.ts`, `dashboardStore.ts`, `Corkboard.tsx`, `CorkboardContextMenu.tsx`, `WidgetSettingsModal.tsx`, `MovedWidgetToast.tsx`):**
  * Added `computeMovedWidgetPosition` (`autoLayout.ts`) and `moveWidgetToTab` / `moveWidgetToNewTab` (`dashboardStore.ts`), preserving `widget.id` (and local `db.vault` secrets), avoiding overlap on the destination canvas, creating new canvases with `'midnight_dots'` (`dimLevel: 45`, `icon: 'Pin'`) up to `MAX_CANVASES = 10`, keeping `activeTabId` on the source canvas, and guarding `markCanvasLooksChanged` promises.
  * Exposed **Move to Canvas** and **`+ Move to New Canvas…`** inline/modal selectors in `CorkboardContextMenu` and `WidgetSettingsModal` (applied atomically in `handleSave`), alongside a 6-second CSS-animated `MovedWidgetToast` banner with a **`Go to <Canvas>`** shortcut and `dismissMovedWidgetToast`.
* **Documentation & Verification (`FEATURES.md`, `ARCHITECTURE.md`, `tests/widgetDeleteAndMove.test.ts`):**
  * Documented widget delete confirmation and cross-canvas widget movement in `FEATURES.md` and `ARCHITECTURE.md`, and added unit tests in `tests/widgetDeleteAndMove.test.ts` (`133 / 133` passing across `34` suites).

---

## [0.7.13] - 2026-11-16

### Flexible Single & Multi-Day Weekly Schedules for Home Check-Ins
* **Fixed-Weekday `weekly` Cadence (`phase2Widgets.ts`, `routinesEngine.ts`, `RoutinesWidget.tsx`, `Phase2WidgetSettingsPanels.tsx`):**
  * Added a `weekly` cadence option with a compact `S M T W T F S` pill selector across both Tile Settings and the inline widget quick-add bar, supporting single-day (`Every Fri`), multi-day (`Tue & Fri`), `Weekdays (Mon–Fri)`, `Weekends (Sat & Sun)`, and `Every Day` schedules with a minimum 1-day guard (`toggleDayOfWeek`).
  * Added `WeeklyRoutineEvaluation` in `evaluateRoutineStatus` supporting 1-day-early prep (`Early`) and previous-occurrence late logging (`Logged <Day>`) without drifting future due dates or pre-stamping next week.
  * Updated catalog search keywords (`widgetCatalog.ts`), `FEATURES.md`, `README.md`, and unit tests in `tests/phase2Widgets.test.ts` (`127 / 127` passing).

---

## [0.7.12] - 2026-11-15

### Household Check-In Routines, Zero-Cloud Guest Wi-Fi QR & Family Decision Wheel (`#142`)
* **"Did Someone Already…?" Check-In & Home Rhythms (`RoutinesWidget.tsx`, `routinesEngine.ts`, `phase2Widgets.ts`):**
  * Added a non-point household habit & maintenance tracker supporting `daily`, `am_pm`, `alternating_week` (Week A vs Week B pickup parity + manual swap), and `every_n_days` cadences with one-tap `useProfileStore` avatar stamps, same-slot undo, bounded 14-entry completion logs (`MAX_ROUTINE_COMPLETIONS`), and **Sticker / No Outline Mode**.
* **Guest Wi-Fi QR & House-Sitter Card (`WifiQrWidget.tsx`, `wifiQr.ts`, `mediaOptimization.ts`, `supabase.ts`, `dashboardStore.ts`):**
  * Added client-side scannable SVG QR codes (`qrcode.react`) with ZXing field escaping (`escapeWifiQrField`, `buildWifiQrPayload`) and masked tap-to-reveal + configurable auto-rehide password bars, alongside toggleable or automatic split **House-Sitter Mode** (street address banner, up to 6 emergency contacts, house/pet/alarm notes).
  * Enforced **strict zero-cloud storage** for Wi-Fi QR credentials (`WifiLocalVaultCredentials`: `ssid`, `password`, `security`, `hiddenNetwork`) exclusively inside device-local `db.vault` (`wifi-cred:<widgetId>`), unconditionally stripped across Cloud Sync push, pull, and Realtime handlers (`sanitizeWidgetConfigForCloud`, `stripWifiCredentialsFromConfig`) and cleaned up automatically on widget removal, tab deletion, and Realtime deletes.
* **Family Decision Wheel & Quick Poll (`DecisionMakerWidget.tsx`, `decisionEngine.ts`):**
  * Added an interactive radial SVG prize wheel (`buildWheelSliceGeometry`, `computeWheelSpinTargetDeg`, `pickRandomOptionIndex`) and household avatar tap-to-vote poll (`castPollVote`, `tallyPollVotes`) with tie detection and a one-tap tie-breaker spin, optional eliminate-after-spin mode, starter presets, and 1-click imports from saved Meal Planner recipes (`useMealStore`) and household profiles.
* **Catalog, Settings, Mobile Companion, Documentation & Tests (`widgetCatalog.ts`, `widgetStickerMode.ts`, `Phase2WidgetSettingsPanels.tsx`, `WidgetSettingsModal.tsx`, `Corkboard.tsx`, `MobileCompanion.tsx`, `tests/phase2Widgets.test.ts`):**
  * Registered all three lazy-loaded widgets across `AddWidgetModal` (`20` catalog entries covering `23` `WidgetType`s), **Sticker / No Outline Mode** (`15` compatible widgets), in-modal **Tile Settings** editors, and the **Mobile Companion** tile stream, updating `FEATURES.md`, `README.md`, `ARCHITECTURE.md`, and adding comprehensive unit tests (`125 / 125` passing).

---

## [0.7.11] - 2026-11-15

### Startup Bundle Deferral, Sync Auth Debouncing, Idle/Night Optimization & Workbox Tuning
* **Defer `framer-motion` & `@supabase/supabase-js` Off Critical Startup (`vite.config.ts`, `src/index.css`, `PlexReauthBanner.tsx`, `UpdateNotificationBanner.tsx`, `SyncRefusedBanner.tsx`, `src/services/supabase.ts`):**
  * Replaced `framer-motion` banner transitions in `PlexReauthBanner`, `UpdateNotificationBanner`, and `SyncRefusedBanner` with GPU-composited CSS animations (`.ambiently-toast-enter-down` / `.ambiently-toast-enter-up`) and normalized Windows path matching in `vite.config.ts` `manualChunks` without a separate `vendor-motion` split, co-locating `framer-motion` inside lazy `PhotoFrameWidget` (`165.18 kB`).
  * Converted `@supabase/supabase-js` (`vendor-supabase`, `214.47 kB`) to on-demand dynamic `import()` via `getSupabaseAsync()` and `hasSupabaseCredentials()`, eliminating both `framer-motion` and `@supabase/supabase-js` from initial `dist/index.html` `<link rel="modulepreload">` tags.
* **Extract Lazy `Corkboard` Overlays & Narrow Store Selectors (`Corkboard.tsx`, `CorkboardNoteModal.tsx`, `CorkboardTrashModal.tsx`, `CorkboardContextMenu.tsx`, `CanvasBlueprintPicker.tsx`, `MobileCompanion.tsx`, `dashboardStore.ts`):**
  * Extracted `CorkboardNoteModal`, `CorkboardTrashModal`, `CorkboardContextMenu`, `CanvasBlueprintPicker`, and lazy-loaded `StickyNotesWidget`, `ShoppingListNoteBody`, and `materializeCanvasBlueprint` (`addTab` / `applyCanvasBlueprint`), trimming `index-*.js` from `289.84 kB` (`73.57 kB` gzip) to `248.24 kB` (`66.13 kB` gzip).
  * Scoped `Corkboard`'s `settings` selector to `photoModalSettings` only when `photoSourcesTarget` is active.
* **Debounced Cached-Session Sync, Idle/Night Guards, Weather Deduplication & PWA Precache (`dashboardStore.ts`, `App.tsx`, `GlobalTimerAlarmOverlay.tsx`, `NightMode.tsx`, `WeatherWidget.tsx`, `ClockWeatherWidget.tsx`, `QuotesWidget.tsx`, `RssWidget.tsx`, `weather.ts`, `vite.config.ts`, `tests/mediaPerf.test.ts`):**
  * Made `scheduleCloudAutoPush` debounce for `2.5s` synchronously before checking cached session state via `getCachedSessionUser()` (`sb.auth.getSession()`) instead of firing un-debounced `sb.auth.getUser()` network requests on every local edit.
  * Gated `GlobalTimerAlarmOverlay` shared clock ticks off when no timers are active or completed, migrated `NightMode` OLED clock updates to shared `useSharedClock('10s')`, and paused background polling/rotation behind `isOledNightClock` in `WeatherWidget`, `ClockWeatherWidget`, `QuotesWidget`, and `RssWidget`.
  * Deduplicated concurrent cold `fetchWeatherData` calls via `inFlightWeatherRequests`, added Workbox `ambiently-lazy-chunks-v1` runtime caching for `ChangelogModal` (shrinking eager precache from `2639.94 KiB` to `2517.35 KiB`), and updated `ARCHITECTURE.md`.

---

## [0.7.10] - 2026-11-15

### Widget/Modal Code-Splitting & Clock, Pointer, and Render Performance Optimizations
* **Widget & Heavy Modal Code-Splitting (`src/components/layout/Corkboard.tsx`, `src/components/mobile/MobileCompanion.tsx`, `src/components/widgets/KanbanWidget.tsx`, `src/components/widgets/MealPlannerWidget.tsx`, `src/components/widgets/ChoreWidget.tsx`, `src/components/widgets/CalendarWidget.tsx`):**
  * Converted 10 heavy widgets (`CalendarWidget`, `RssWidget`, `PhotoFrameWidget`, `ChoreWidget`, `MealPlannerWidget`, `KanbanWidget`, `FinanceWidget`, `TimerWidget`, `AirQualityWidget`, `SunMoonWidget`) and interactive modals (`KanbanBoardView`, `KanbanCardModal`, `KanbanBoardModal`, `KanbanArchiveDrawer`, `KanbanConfirmDialog`, `MealEntryModal`, `CookingModeModal`, `SharedSplitModal`, `ProposeRewardModal`, `ProposalsTrayModal`, `TrophyCaseModal`, `CalendarUrlGuideModal`) to `React.lazy` with `Suspense`.
  * Eliminated the `KanbanBoardView.tsx` ineffective dynamic import warning and reduced the main client entry bundle from `688.22 kB` (`159.37 kB` gzip) to `289.84 kB` (`73.58 kB` gzip).
* **Shared Clock Isolation, OLED Night Clock Suspension & Astronomy Caching (`src/utils/sharedClock.ts`, `src/utils/astronomy.ts`, `ClockWidget.tsx`, `ClockWeatherWidget.tsx`, `WorldClockWidget.tsx`, `CountdownWidget.tsx`, `SunMoonWidget.tsx`, `tests/mediaPerf.test.ts`):**
  * Isolated `'10s'` clock snapshots from 1s ticks in `createSharedClockTicker`, added an `enabled` parameter to `useSharedClock` (`noopSubscribe` when disabled), and suspended shared clock subscriptions on visual clock widgets under `isOledNightClock`.
  * Cached `Intl.DateTimeFormat` formatters by timezone in `getCalendarDateInTimeZone`, bucketed `SunMoonWidget` ephemeris calculations to 60-second intervals, and memoized `targetDateFormatted` in `CountdownWidget`.
* **Canvas Pointer Pipeline, CSS Hover Elevation & Selector Memoization (`Corkboard.tsx`, `NavigationDock.tsx`, `App.tsx`, `ARCHITECTURE.md`):**
  * Eliminated idle `getBoundingClientRect()` calls in `Corkboard` `handlePointerMove`, cached the canvas `DOMRect` on `pointerdown`, coalesced drag/resize/rotate state updates with `requestAnimationFrame`, suspended `backdrop-blur-md` during active card manipulation, and replaced `hoveredCardId` React state with CSS `--card-z` + `hover:z-[55]`.
  * Replaced bare `useDashboardStore()` destructuring in `src/App.tsx` with individual selectors and `useCallback` handlers, and wrapped `NavigationDock` in `React.memo`.

---

## [0.7.9] - 2026-11-15

### Repeating Kitchen Timer Alarm, Cross-Tab Auto-Switch & Global Dismiss Overlay
* **Urgent 4-Beep Piezo Kitchen Alarm & Singleton Repeater (`src/utils/timerEngine.ts`):**
  * Replaced the soft single-pass chime with an urgent 4-beep digital kitchen piezo alarm burst (`2093.0 Hz` C7 square + `2637.02 Hz` E7 triangle) that repeats every `1.6s` (up to a `15`-minute safety ceiling) until explicitly dismissed, snoozed (`+1m`), muted, reset, or deleted.
  * Added `dismissTimerItem`, `isTimerActivelyRinging`, `resolveCrossTabAlarmSwitch`, `syncTimerAlarmSubscriber`, and `stopAllTimerAlarms` so all views share a single deduplicated `AudioContext` that cuts off immediately when silenced.
* **Prominent `Dismiss` Controls on Timer Widget & Cooking Mode (`src/components/widgets/TimerWidget.tsx`, `src/components/meals/CookingModeModal.tsx`, `src/components/widgets/WidgetSettingsModal.tsx`):**
  * Upgraded finished timer visuals with pulsing `TIME'S UP!` / `Ringing!` states and prominent rose **Dismiss** / **Dismiss All** (`BellOff`) controls alongside `+1m` snooze and **Restart** inside `TimerWidget` and `CookingModeModal`, and updated Tile Settings chime descriptions.
* **Cross-Tab Carousel Monitoring, Auto-Switch & Global Alarm Overlay (`src/components/common/GlobalTimerAlarmOverlay.tsx`, `src/App.tsx`, `tests/phase1Widgets.test.ts`, `FEATURES.md`, `README.md`):**
  * Mounted `<GlobalTimerAlarmOverlay />` across Desktop and Mobile views to monitor timers across every visible canvas, persist expired timers on off-screen tabs, freeze auto-carousel rotation, automatically switch to the timer's tab when no modal or editor is active, and display a floating `Dismiss` / `+1m` / `Restart` overlay until silenced.

---

## [0.7.8] - 2026-11-15

### Kitchen Timer Inline & Settings Editor + Pure Kitchen Presets
* **Removed Pomodoro Mode & Updated Presets (`src/types/phase1Widgets.ts`, `src/types/dashboard.ts`, `src/utils/timerEngine.ts`, `src/utils/widgetCatalog.ts`, `src/components/mobile/MobileCompanion.tsx`, `src/components/meals/CookingModeModal.tsx`):**
  * Removed Pomodoro focus/break types, cycle buttons, settings fields, and catalog keywords so **Kitchen Timer** stays focused strictly on cooking and household countdowns.
  * Replaced Pomodoro presets with 6 pure kitchen presets (*Steep Tea 4m*, *Soft Eggs 7m*, *Pasta 9m*, *Simmer / Rice 15m*, *Oven Bake 20m*, *Roast / Proof 45m*), stripped legacy `mode`/`pomodoroPhase` fields in `resolveWidgetTimers`, and added `splitDurationHms`, `combineDurationHms`, and `updateTimerItem`.
* **Non-Overlapping Header & Inline Timer Editing (`src/components/widgets/TimerWidget.tsx`):**
  * Shifted the `Mute/Unmute` toggle and `+ Add` button onto the left side of the widget header (`pr-20` clearance) so Corkboard's floating top-right hover toolbar cannot cover `+ Add`.
  * Made the default `10:00` center ring display (plus single-timer and multi-timer rows) directly clickable to open the inline `Edit Kitchen Timer` form with timer name, `h` / `m` / `s` inputs, quick duration chips (`1m`–`1h`), kitchen presets, `-1m` / `+1m` adjustments, and `Save` / `Save & Start` (plus `Add` / `Start` when creating new timers).
* **Full Timer Editor in Tile Settings & Regression Tests (`src/components/widgets/WidgetSettingsModal.tsx`, `tests/phase1Widgets.test.ts`, `tests/widgetCatalogAndBlueprints.test.ts`, `FEATURES.md`, `README.md`, `ARCHITECTURE.md`):**
  * Replaced Pomodoro Focus/Break settings with a **Configured Timers** editor to rename, adjust `h` / `m` / `s` durations, remove, custom-add, or preset-append timers (and strip legacy `defaultFocusMin` / `defaultBreakMin` config keys on save), backed by updated unit tests and documentation.

---

## [0.7.7] - 2026-11-15

### Kitchen Multi-Timer, Air Quality/Pollen/UV & Offline Sun/Moon Widgets (Phase 1)
* **Kitchen Multi-Timer, Focus Pomodoro & Cooking Mode Step Timers (`src/types/phase1Widgets.ts`, `src/utils/timerEngine.ts`, `src/components/widgets/TimerWidget.tsx`, `src/components/meals/CookingModeModal.tsx`):**
  * Added a wall-clock-accurate multi-timer widget supporting up to 6 concurrent named timers (`endsAt` ISO timestamps synced via `useSharedClock`), quick presets (*Pasta*, *Soft Eggs*, *Oven Bake*, *Steep Tea*, *Focus Pomodoro*, *Short Break*), custom durations, `+1m` / `Pause` / `Reset` controls, Pomodoro focus/break phase cycling, and synthesized Web Audio completion chimes.
  * Integrated auto-detected `Start <duration> Timer` step chips (`extractStepDurations`) and live header active timer pills (with pause & silence/reset controls) directly inside `CookingModeModal.tsx`, syncing cleanly with the active canvas `TimerWidget`.
* **Air Quality (AQI), Pollen & UV Index Widget (`src/services/airQuality.ts`, `src/components/widgets/AirQualityWidget.tsx`):**
  * Built a zero-API-key Open-Meteo Air Quality widget showing US EPA AQI bands, Tree / Grass / Weed pollen counts (with automatic `PM2.5`, `PM10`, and `O₃` particulate fallback where regional pollen feeds are unavailable), and daytime `9a` / `12p` / `3p` / `6p` + peak UV indicators with `localStorage` offline caching (`ambiently_aqi_cache_*`) and Night Mode / hidden-tab polling suspension.
* **Offline Sun Arc, Golden Hour & Moon Phase Widget (`src/utils/astronomy.ts`, `src/components/widgets/SunMoonWidget.tsx`):**
  * Implemented 100% offline NOAA solar and lunar ephemeris calculations rendering a live SVG solar horizon arc, *Sunrise*, *Solar Noon*, *Sunset*, morning/evening *Golden Hour* windows, daily daylight delta (`+/-m s`), high-latitude polar day/night handling, and a dynamically masked SVG lunar phase disc with illumination % and lunar age.
* **Widget Catalog, Sticker Mode, Mobile Companion, Tile Settings & Tests (`src/types/dashboard.ts`, `src/utils/widgetCatalog.ts`, `src/utils/widgetStickerMode.ts`, `src/utils/autoLayout.ts`, `src/components/widgets/AddWidgetModal.tsx`, `src/components/layout/Corkboard.tsx`, `src/components/mobile/MobileCompanion.tsx`, `src/components/widgets/WidgetSettingsModal.tsx`, `tests/phase1Widgets.test.ts`, `tests/widgetCatalogAndBlueprints.test.ts`, `tests/widgetStickerMode.test.ts`, `FEATURES.md`, `README.md`, `ARCHITECTURE.md`):**
  * Registered `'timer'`, `'air_quality'`, and `'sun_moon'` across the categorized widget picker (with household location inheritance for `'air_quality'` and `'sun_moon'`), Sticker / No Outline Mode, Mobile Companion live preview cards, Tile Settings (chime & Pomodoro defaults, AQI/pollen/UV toggles, Golden Hour/moon toggles, and city geocoding), documentation, and unit tests.

---

## [0.7.6] - 2026-11-15

### Modal Text-Selection Dismiss Guard & Project Board (Kanban) Rename
* **Modal Backdrop Press-Origin & Active-Editor Focus Guard (`src/utils/modalBackdropGuard.ts`, `src/components/meals/MealEntryModal.tsx`, 24 additional overlays across `src/components/`, `tests/modalBackdropGuard.test.ts`):**
  * Prevented dismissible modals, drawers, and quick menus from closing when a user starts selecting/highlighting text inside the dialog and drags out onto the backdrop, or clicks outside while an interior `<input>`, `<textarea>`, `<select>`, or `contentEditable` field is focused (requiring an explicit blur/click-off or `Cancel`/`✕` action).
* **Inline Text Box, Reader View & Corkboard Backdrop Hardening (`src/components/widgets/TextBoxWidget.tsx`, `src/components/common/InAppWebViewerModal.tsx`, `src/components/layout/Corkboard.tsx`, `tests/choreEngineAndStore.test.ts`):**
  * Preserved inline editor focus during drag-selection in `TextBoxWidget`, enforced `user-select: text` in Reader View, isolated Corkboard sticky-note creator/trash modal backdrops, and replaced wall-clock UTC fixture timestamps in `choreEngineAndStore.test.ts` with deterministic relative offsets.
* **Widget Rename to `Project Board (Kanban)` (`src/utils/widgetCatalog.ts`, `src/components/mobile/MobileCompanion.tsx`, `src/components/widgets/WidgetSettingsModal.tsx`, `src/components/kanban/*`, `src/components/widgets/KanbanWidget.tsx`, `src/components/common/HouseholdProfileManager.tsx`, `README.md`, `FEATURES.md`, `tests/widgetCatalogAndBlueprints.test.ts`):**
  * Renamed **Project Kanban** to **Project Board (Kanban)** across the widget catalog, Mobile Companion, Tile Settings, Kanban modals/empty states, Household Profile Manager, and documentation while retaining full `'kanban'` search keyword support.

---

## [0.7.5] - 2026-11-14

### Add Widget & Create Canvas Modal Filter Stability Fix
* **Transition-Only Modal Filter & Form Resets (`src/components/widgets/AddWidgetModal.tsx`, `src/components/dock/CreateCanvasModal.tsx`, `src/App.tsx`, `src/components/mobile/MobileCompanion.tsx`):**
  * Fixed a mid-click reset bug in `AddWidgetModal` (and the identical pattern in `CreateCanvasModal`) where parent activity re-renders passed a new `onClose` closure between `pointerdown` and `click`, causing `useEffect(..., [isOpen, onClose])` to reset category/search filters back to **All Tiles** before a searched tile click (such as **Markets & Watchlist**) could add the widget. Replaced the effect reset with `prevIsOpen` open-transition tracking, moved `Escape` dismissal onto an `onCloseRef` with `[isOpen]`, and memoized close callbacks in `App` and `MobileCompanion`.
* **Widget Catalog Search Keywords & Regression Tests (`src/utils/widgetCatalog.ts`, `tests/widgetCatalogAndBlueprints.test.ts`):**
  * Added `'watch list'` keyword coverage for **Markets & Watchlist**, updated the search placeholder hint in `AddWidgetModal`, and added regression tests verifying `'watch list'` / `'markets and watch list'` filtering, `buildWidgetPayloadFromVariant`, and effect stability across both modals.

---

## [0.7.4] - 2026-11-14

### Live Markets & Watchlist Widget, Adaptive Ticker Layouts & Sticker Mode
* **Zero-API-Key `/api/finance` Edge/Server Proxy & Offline Quote Cache (`src/types/finance.ts`, `functions/api/finance.ts`, `server/index.ts`, `vite.config.ts`, `src/services/finance.ts`, `tests/financeWidget.test.ts`):**
  * Added a batched quote and sparkline proxy (`/api/finance?symbols=...&range=1d|5d|1mo`, up to 15 symbols across stocks, ETFs, US indices, and crypto) with a 60s server TTL cache, `query1`/`query2` fallback, `fetchExternal` + `refuseOtherSites` protection, symbol autocomplete (`?q=...`), and client `localStorage` offline quote fallback (`ambiently_finance_quote_cache_v1`).
* **Adaptive `FinanceWidget`, Watchlist Settings & Sticker Mode (`src/components/widgets/FinanceWidget.tsx`, `src/index.css`, `src/components/widgets/WidgetSettingsModal.tsx`, `src/utils/widgetCatalog.ts`, `src/utils/widgetStickerMode.ts`, `src/components/widgets/AddWidgetModal.tsx`, `src/components/layout/Corkboard.tsx`, `src/components/mobile/MobileCompanion.tsx`, `FEATURES.md`, `README.md`, `ARCHITECTURE.md`):**
  * Built a `ResizeObserver`-driven Markets & Watchlist widget that adapts automatically across Watchlist (`list`), 2/3-column Market Grid (`grid`), and horizontal Ticker Strip (`ticker` with continuous CSS marquee on overflow), featuring Calm Science sage/rose gain/loss pills, `1D` / `5D` / `1M` range switcher, market session badges, inline `+` quick-add/search, full Watchlist Settings (live search, 5 preset bundles, custom labels, reordering, polling cadence), Night Mode / hidden-tab polling suspension, and `transparentBg` Sticker / No Outline Mode.

---

## [0.7.3] - 2026-11-14

### Sticky Note Deletion Sync, Tombstone Precedence & Adaptive Close Controls
* **Cloud Note Metadata Sync, Monotonic Timestamps & Tombstone Precedence (`src/types/dashboard.ts`, `src/services/syncMerge.ts`, `src/store/dashboardStore.ts`, `src/services/supabase.ts`, `tests/noteSyncAndDeletion.test.ts`):**
  * Synced `isPinnedToCanvas`, `isShoppingList`, and `textColor` inside `public.notes.freeform_pos` JSONB (stripping tombstoned note payloads to `{}`), switched note/widget/tab mutations to monotonic `nextMonotonicIso` timestamps, persisted in-memory + IndexedDB deletion tombstones (`deletedNoteTimestamps`, `deletedWidgetTimestamps`, `deletedTabTimestamps`), and enforced delete/archive precedence across Realtime broadcasts, Cloud pulls (including empty `notes` responses), and `force: true` backup pushes so stale or tied remote copies cannot resurrect deleted or archived notes.
* **Adaptive Corkboard Note `✕` / Context Menu & Bidirectional Sync Controls (`src/components/layout/Corkboard.tsx`, `src/components/mobile/MobileCompanion.tsx`, `src/App.tsx`, `src/components/settings/SettingsModal.tsx`, `FEATURES.md`, `ARCHITECTURE.md`, `README.md`):**
  * Canvases without a `sticky_notes` tile now archive notes directly to Trash on `✕` (and filter unpinned notes on Mobile Companion) instead of leaving hidden `isPinnedToCanvas: false` orphans, while canvases with a Notes Tile keep `✕` unpinning and expose both **Close from Canvas** and **Delete Note** in the context menu (with Archive **Restore** re-pinning `isPinnedToCanvas: true`); flushed pending debounced pushes before Cloud pulls, reconciled unsynced local deletions after pulls/backups, and added a **Sync Now** action in Cloud Sync settings.

---

## [0.7.2] - 2026-11-14

### Categorized Widget Catalog, In-Place Mode Switching & Starter Canvas Blueprints
* **Categorized & Searchable Widget Picker (`src/utils/widgetCatalog.ts`, `src/components/widgets/AddWidgetModal.tsx`):**
  * Reorganized `AddWidgetModal` into 4 curated category pills (`Household & Planning`, `Time & Weather`, `Media & Ambient`, `Text & Feeds`) plus `All Tiles`, added live search filtering and active-canvas `On board` / `N on board` badges, stabilized dialog height (`h-[min(700px,88vh)]`) with portal pointer-event isolation, and automatically inherited existing household Weather location/units and Calendar `.ics` feeds when adding new tiles.
* **Consolidated Catalog Cards & In-Place Tile Mode Switching (`src/components/widgets/AddWidgetModal.tsx`, `src/components/widgets/WidgetSettingsModal.tsx`):**
  * Consolidated the 16 widget types into 13 catalog entries (**Clock & Time** and **Text & Quotes**) with 1-click `+ Variant` buttons in `AddWidgetModal`, plus in-place **Clock Tile Mode** (`Clock + Weather`, `Clock Only`, `World Cities`) and **Text Tile Mode** (`Heading / Text`, `Rotating Quotes`) segmented selectors inside `WidgetSettingsModal` that preserve tile position, size, and custom titles.
* **Starter Canvas Blueprints & 1-Tap Empty Canvas Quick-Start (`src/utils/canvasBlueprints.ts`, `src/store/dashboardStore.ts`, `src/components/dock/CreateCanvasModal.tsx`, `src/App.tsx`, `src/components/settings/SettingsModal.tsx`, `src/components/layout/Corkboard.tsx`, `src/components/mobile/MobileCompanion.tsx`, `tests/widgetCatalogAndBlueprints.test.ts`, `FEATURES.md`, `README.md`):**
  * Added 4 starter canvas options (`Blank Canvas`, `Family Command`, `Kitchen & Meals` pre-linked via `listNoteId` to a `🛒 Shopping List` sticky note, and `Ambient Photo Gallery` with `oled_black` + `hideNotes: true`) inside `CreateCanvasModal` and as 1-tap Empty Canvas quick-start buttons on desktop and Mobile Companion, automatically inheriting existing household Weather and Calendar feeds.

---

## [0.7.1] - 2026-11-14

### Adaptive 3-Column Kanban Tiles, Meal Entry Layout Fix & Family Calendar Meal Overlay
* **Adaptive 3-Column Kanban Tile Resizing & `To Do` Default Column (`src/types/kanban.ts`, `src/components/widgets/KanbanWidget.tsx`, `src/components/kanban/useKanbanPointerDnD.ts`, `src/components/widgets/AddWidgetModal.tsx`, `src/components/widgets/WidgetSettingsModal.tsx`, `tests/kanbanStore.test.ts`):**
  * New Project Kanban tiles open on `To Do` (`'todo'`) by default (`DEFAULT_KANBAN_COLUMN`), and resizing a Kanban tile wider (`>= Math.round(760 * displayDensity)` px via `ResizeObserver`) dynamically switches the tile in place between the compact 1-column stepper and a side-by-side 3-column swimlane layout (`To Do`, `In Progress`, `Done`) with horizontal/vertical pointer drag-and-drop and per-column inline `+ Add card`.
* **Meal Planner Date Stepper Fix, `Today` Outlook Scope & Family Calendar Meal Overlay (`src/types/meals.ts`, `src/stores/useMealStore.ts`, `src/utils/mealCalendarEvents.ts`, `src/services/feeds.ts`, `src/components/meals/MealEntryModal.tsx`, `src/components/widgets/MealPlannerWidget.tsx`, `src/components/widgets/CalendarWidget.tsx`, `src/components/layout/Corkboard.tsx`, `src/components/mobile/MobileCompanion.tsx`, `src/components/widgets/WidgetSettingsModal.tsx`, `tests/mealPlannerAndCalendar.test.ts`):**
  * Fixed the `Date` next-day `>` chevron overlapping the `Breakfast` pill in `Schedule Family Meal` (`12`-column responsive header + slot-switch state hygiene), added a `'today'` scope (`Today`, `Tomorrow`, `3-Day`, `Week`) to `MealPlannerWidget`, always surfaced populated meal slots (such as Lunch) regardless of empty-slot prompts while defaulting `+` to the next unoccupied slot, eliminated `${date}_${slot}` tombstone collisions via unique `generateMealId('meal')` IDs and `resurrectedMealIds` merge protection, and surfaced scheduled meals across all `CalendarWidget` layouts (`Agenda`, `3-Day`, `Week`, `Timeline`, `Month`) with a per-widget **Show Planned Family Meals** (`showMeals`, default `true`) toggle.

---

## [0.7.0] - 2026-11-14

### Multi-Board Project Kanban Engine & Bento Widget
* **Local-First Multi-Board Kanban Store & Supabase Realtime Sync (`src/types/kanban.ts`, `src/stores/useKanbanStore.ts`, `src/services/db.ts`, `src/services/supabase.ts`, `src/services/fileSync.ts`, `supabase/migrations/kanban_boards_and_cards.sql`, `tests/kanbanStore.test.ts`):**
  * Zero-point, zero-PIN Kanban engine backed by Dexie v4 (`kanbanBoards`, `kanbanCards`, `kanban`) and relational Postgres Realtime tables (`public.kanban_boards`, `public.kanban_cards` + `__ambiently_kanban_engine__` fallback), fractional `sortOrder` (`1000`-step reindexing), `completedAt` set/reset lifecycle, and JSON backup round-tripping.
* **Polymorphic Compact Bento Tile & 3-Column Swimlane View (`src/components/widgets/KanbanWidget.tsx`, `src/components/kanban/KanbanBoardView.tsx`, `src/components/kanban/useKanbanPointerDnD.ts`, `src/components/layout/Corkboard.tsx`, `src/components/mobile/MobileCompanion.tsx`, `src/components/widgets/AddWidgetModal.tsx`, `src/components/widgets/WidgetSettingsModal.tsx`):**
  * Independent per-widget `activeBoardId` & `activeColumnId` config (`In Progress` default), `←`/`→` column steppers with live counts, dual cross-column card movement (1-tap chevrons + 350ms Drag-to-Edge auto-switch), inline `Enter` quick-add, Calm Science palette tags, `<ProfileAvatar size="xs"/>` multi-assignees, sub-checklists (`☑ X/Y`), and fullscreen 3-column view.
* **Done Auto-Archive, Destructive Clear & Per-Board Archive Drawer (`src/components/kanban/KanbanArchiveDrawer.tsx`, `src/components/kanban/KanbanBoardModal.tsx`, `src/components/kanban/KanbanConfirmDialog.tsx`, `FEATURES.md`, `README.md`, `ARCHITECTURE.md`):**
  * Configurable per-board `autoArchiveDays` (`Off`, `1`, `3`, `7`, `14`, `30` days), 1-tap `Archive All Done`, confirmation-gated `Clear Done`, and a searchable Archive Drawer that restores cards to `To Do` or `Done` with checklists intact.

---

## [0.6.12] - 2026-11-14

### GIF MP4/WebP Caching, Search Bounce Fix & Canvas Performance Engine
* **GIF Search Modal & Canvas Bounce Fix (`src/components/widgets/MediaSearchModal.tsx`, `src/services/mediaSearch.ts`, `src/components/layout/Corkboard.tsx`):**
  * Stabilized `MediaSearchModal` at a fixed `h-[min(680px,85vh)]` dialog height, kept previous search results mounted at reduced opacity with an inline header spinner while debounced queries resolve, and added `AbortController` request cancellation across keystrokes and tab switches to prevent vertical height oscillation and stale responses.
  * Isolated React portal synthetic pointer/click/context events inside `MediaSearchModal` (`e.stopPropagation()`) and added an `isPortalEvent` DOM containment guard on `Corkboard` widget and sticky note cards so modal interactions never trigger underlying canvas press/tap animations.
* **GPU-Accelerated GIF Playback, Compositor Optimization & Device-Local Vault Uploads (`src/utils/mediaOptimization.ts`, `src/utils/localMediaVault.ts`, `src/components/widgets/ImageWidget.tsx`, `src/components/widgets/WidgetSettingsModal.tsx`, `src/services/fileSync.ts`, `src/services/supabase.ts`, `src/types/dashboard.ts`, `tests/mediaPerf.test.ts`):**
  * Upgrades opaque GIPHY GIFs (`mediaSource: 'giphy_gif'`) to hardware-decoded `<video autoPlay loop muted playsInline>` MP4 streams with automatic `.webp` → `.gif` fallback, while preserving full alpha transparency via animated `.webp` for GIPHY Stickers (`mediaSource: 'giphy_sticker'`) and legacy unspecified GIPHY URLs.
  * Removed expensive per-frame `drop-shadow-xl` CSS blur filters on animated `ImageWidget` elements and added `loading="lazy"` + `decoding="async"`.
  * Stores uploaded image/GIF files as binary `Blob` entries in IndexedDB (`db.vault` via `vault://local-media:*`, downscaling static JPEG/PNG > `1600px` to WebP `0.85` while keeping animated GIF/WebP/SVG intact), exports/restores `localMedia` in JSON backups, and strips inline `data:` URLs > 4 KB and `customPhotos` from Cloud Sync payloads (`sanitizeWidgetConfigForCloud`).
* **Bounded External Media Cache (`vite.config.ts`, `src/utils/mediaOptimization.ts`):**
  * Added a dedicated Workbox `CacheFirst` runtime cache (`ambiently-media-cache-v1`, 120 max entries, 14-day expiration) for GIPHY (`*.giphy.com`) and Wikimedia (`upload.wikimedia.org`) static media alongside background CORS `CacheStorage` Blob warming (`resolveOrWarmCachedMedia`, FIFO-capped at 100 entries) for `<video>` MP4 streams.
* **Night Mode / Hidden-Tab Suspension, Shared Wall-Clock Ticker & Memoized Canvas Subtrees (`src/utils/displayActivity.ts`, `src/utils/sharedClock.ts`, `src/components/layout/Corkboard.tsx`, `src/components/widgets/PhotoFrameWidget.tsx`, `src/components/widgets/ClockWidget.tsx`, `src/components/widgets/ClockWeatherWidget.tsx`, `src/components/widgets/WorldClockWidget.tsx`, `src/components/widgets/CountdownWidget.tsx`, `src/App.tsx`, `FEATURES.md`, `README.md`, `ARCHITECTURE.md`):**
  * Pauses `<video>` playback and all 4 `PhotoFrameWidget` rotation intervals (`polaroid`, `mosaic`, `ken_burns`, `filmstrip`) when the browser tab is hidden or Night Mode uses `oled_clock` / `blackout`, and hides the `<Corkboard>` subtree (`invisible pointer-events-none`) behind the `oled_clock` overlay.
  * Consolidated per-widget `ClockWidget`, `ClockWeatherWidget`, `WorldClockWidget`, and `CountdownWidget` timers onto a single wall-clock-aligned `useSharedClock` ticker, wrapped `Corkboard` widget subtrees in `MemoizedCanvasWidgetBody` (`React.memo`) with stable ref-backed callbacks, and scoped `willChange` GPU layer promotion to active drag/resize/rotate gestures.

---

## [0.6.11] - 2026-11-14

### Per-Tile Photo Source Isolation, Confirmed PIN Setup, Settings Lock Enforcement & Sticker Cloud Restore
* **Per-Tile Photo Source Isolation Across Backups, Cloud Sync & Plex Pairing (`src/utils/photoSourceIsolation.ts`, `src/data/curatedScenery.ts`, `src/services/photos.ts`, `src/services/supabase.ts`, `src/services/fileSync.ts`, `src/services/syncMerge.ts`, `src/store/dashboardStore.ts`, `src/components/widgets/PhotoFrameWidget.tsx`, `src/components/photos/PhotoSourcesModal.tsx`, `src/components/widgets/WidgetSettingsModal.tsx`, `src/components/common/PlexReauthBanner.tsx`, `src/App.tsx`, `tests/photoSourceIsolation.test.ts`):**
  * Photo Frame tiles configured with **This Tile Only** (`useCommonSource: false`) retain their independent source metadata (`sourceType`, `curatedCategoryId`, `plexSyncConfig`, `sourceUrl`) across JSON backups, Cloud Sync restores, and Plex re-authentication without leaking or inheriting the **Shared Board Library**.
* **Double-Entry 4-Digit PIN Confirmation & Non-Destructive Change PIN (`src/utils/pinValidation.ts`, `src/components/settings/SettingsModal.tsx`, `src/components/chores/ParentChoreDrawer.tsx`, `tests/pinValidation.test.ts`):**
  * Requires matching **Confirm PIN** entry in both **Settings → Household** and the **Parent Chore Drawer** quick-setup banner when setting or updating a Parent PIN, and keeps the existing PIN and kiosk locks intact until the new PIN is confirmed.
* **Enforced Per-Open Settings PIN Lock & Legacy Lock Auto-Repair (`src/types/dashboard.ts`, `src/services/db.ts`, `src/utils/pinValidation.ts`, `src/store/dashboardStore.ts`, `src/App.tsx`, `src/components/mobile/MobileCompanion.tsx`, `src/components/chores/ParentChoreDrawer.tsx`, `src/services/supabase.ts`, `src/services/syncMerge.ts`):**
  * Prompts for the Parent PIN on every attempt to open **Settings**, **Household Sharing**, or **Plex Pairing** (on both desktop Dock and Mobile Companion viewports) and re-locks automatically when those modals or the Parent Chore Drawer close.
  * Distinguishes explicit **Require PIN for Command Center Settings** opt-outs (`settingsPinOptOut`), strips device-local PIN/lock flags from shared Cloud Sync payloads, and heals legacy `lockSettingsAccess: false` residue on startup and restore.
* **Sticker / No Outline Cloud Sync & Authoritative Restore (`src/services/supabase.ts`, `src/services/syncMerge.ts`, `src/store/dashboardStore.ts`, `src/components/settings/SettingsModal.tsx`, `src/components/widgets/WidgetSettingsModal.tsx`, `src/components/layout/Corkboard.tsx`, `src/components/mobile/MobileCompanion.tsx`, `tests/widgetStickerMode.test.ts`):**
  * Flushes pending Cloud Sync auto-pushes before sign-out, wipe, or tab hide, saves tile style overrides before opening Photo Sources, syncs Mobile Companion tile previews with `isWidgetStickerMode`, and applies authoritative restore for `defaultWidgetStyle` and per-tile `transparentBg`/`bgStyle` via **Restore from Cloud** and fresh-browser sign-in.

---

## [0.6.10] - 2026-11-13

### Persistent Workspace Agent Rules (`AGENTS.md`) & Pre-PR Documentation Checklist
* **Single-Source-of-Truth Workspace Rule (`AGENTS.md`, `DEVELOPER_WORKFLOW.md`):**
  * Added root `AGENTS.md` with `@[DEVELOPER_WORKFLOW.md](./DEVELOPER_WORKFLOW.md)` inline rule expansion so the full developer workflow is automatically injected into agent instructions on every turn without maintaining duplicate rules across two files.
  * Expanded Section 3 (`Documentation Review`) and Section 4 (`Versioning`) of `DEVELOPER_WORKFLOW.md` with an explicit pre-PR documentation checklist (`FEATURES.md`, `README.md`, `ARCHITECTURE.md`, and `RASPBERRY_PI.md`) and explicit `package.json` / `CHANGELOG.md` / `src/data/changelog.ts` release gate coverage.

---

## [0.6.9] - 2026-11-13

### Same-Day Chore Skip (0 Pts + Same-Day Undo) & Documentation Sync
* **Same-Day Chore Skip & Undo (`src/types/chores.ts`, `src/stores/useChoreStore.ts`, `src/utils/choreEngine.ts`, `src/components/chores/ChoreDashboardView.tsx`, `src/components/widgets/ChoreWidget.tsx`, `tests/choreEngineAndStore.test.ts`):**
  * Added `'skipped'` lifecycle status and `skipChoreInstance` so same-day pending chores (such as *Homework* on days none is assigned) can be excused in 1 tap from both the compact Chore tile and Full-Screen Chore Hub with **0 points awarded** and **0 ledger entries** (no manual deduction needed).
  * Lists skipped chores transparently under **Completed Today** with a neutral **Skipped** badge, **0 pts** pill, and same-day tap-to-**Undo** (`revertChoreSameDay`) until midnight.
  * Keeps skipped chores excused across 15-second rollover ticks, prevents `rolloverUntilDone` daily/weekday skipped tasks from carrying over as overdue tomorrow, keeps skipped `Weekly — Any Day (1× / wk)` chores hidden until `weekStartsOn` of next week, and preserves skip/undo states across multi-device sync merges (`mergeChoreSnapshotsAuthoritative`).
* **Reference Documentation Sync (`FEATURES.md`, `README.md`, `ARCHITECTURE.md`):**
  * Synchronized project capability, highlight, and architecture documentation across `v0.6.4`–`v0.6.9` (frameless Sticker / No Outline mode & global Default Widget Style, blank-canvas Add Single Photo / GIF, scheduled Google Photos / Drive / Plex library rescans & 15-minute cooldowns, Proposals Tray scope filtering & kid proposal editing/withdrawal, and Same-Day Chore Skip).

---

## [0.6.8] - 2026-11-13

### Proposals Tray Pending Rewards Fix & Kid Proposal Editing
* **Consistent Pending Proposals Count, Scope Normalization & Filter Pills (`src/components/chores/ProposalsTrayModal.tsx`, `src/components/chores/ChoreDashboardView.tsx`, `src/components/widgets/ChoreWidget.tsx`):**
  * Fixed the discrepancy where the household-wide Proposals Tray badge showed pending items (`needs_pricing`) while `ProposalsTrayModal` opened filtered to an empty single-profile or stale scope.
  * Added **All Pending** and per-profile filter pills inside `ProposalsTrayModal` with automatic `'household'` fallback when a filtered scope has no pending proposals, and normalized stale `ChoreDashboardView` scopes cleanly.
* **Kid Self-Service Proposal Edit & Withdrawal (`src/stores/useChoreStore.ts`, `src/components/chores/ProposeRewardModal.tsx`, `src/components/chores/ParentChoreDrawer.tsx`, `src/types/chores.ts`, `src/utils/choreEngine.ts`, `tests/choreEngineAndStore.test.ts`):**
  * Added `updateWishlistProposal` and `withdrawWishlistProposal` to `useChoreStore`, allowing kids to update proposal details (proposer, title, product link + metadata extraction, image URL, estimated price) or remove pending proposals with 2-tap confirmation—strictly restricted to `status === 'needs_pricing'` items prior to parent pricing.
  * Preserved kid proposal edits via `WishlistReward.updatedAt` in `mergeChoreSnapshotsAuthoritative` while keeping parent pricing authoritative and recording withdrawn IDs in `deletedRewardIds`.

---

## [0.6.7] - 2026-11-13

### Automatic Daily Photo Library Rescan & Anti-Spam Manual Cooldowns
* **Scheduled Background Rescan (`src/services/photoSyncService.ts`, `src/utils/photoSyncPolicy.ts`, `src/App.tsx`, `src/components/settings/SettingsModal.tsx`):**
  * Added an **Automatic Library Rescan** cadence setting in **Settings -> Photos** (`Daily (24h)` default, `Weekly (7d)`, or `Manual Only`) persisted in IndexedDB so kiosk reloads never re-trigger premature scans.
  * Automatically pauses while Night Mode is active or the display tab is hidden, adds a 1.5–4 minute startup jitter, and commits silent diff-only updates so unchanged slideshows never flicker or reshuffle.
* **Anti-Spam `Rescan Now` & Saved Plex Scope (`src/components/widgets/WidgetSettingsModal.tsx`, `src/components/photos/PhotoSourcesModal.tsx`, `functions/api/gphotos.ts`, `functions/api/gdrive.ts`):**
  * Added 1-click **Rescan Now** controls in **Settings -> Photos** and **Tile Settings -> Photo Frame** with a persistent 15-minute cooldown (plus 30-second error retry backoff), single-flight locking, and aligned 15-minute `Cache-Control` headers on `/api/gphotos` & `/api/gdrive`.
  * Persists tokenless `PlexPhotoSyncConfig` (server, section, folder checklist, or timeline date filter) alongside photo sources so Plex rescans automatically query the exact same library scope.

---

## [0.6.6] - 2026-11-13

### Global Default Widget Style Setting (Auto, Sticker / No Outline, With Borders)
* **Default Widget Style Selector (`src/components/settings/SettingsModal.tsx`, `src/types/dashboard.ts`, `src/services/db.ts`):**
  * Added a 3-way **Default Widget Style** setting in **Settings -> Display & Kiosk** (`Auto`, `Sticker / No Outline`, `With Borders`) synced across IndexedDB, JSON backups, and Supabase Cloud.
* **Centralized Sticker Resolution & Per-Tile Overrides (`src/utils/widgetStickerMode.ts`, `src/store/dashboardStore.ts`, `src/components/widgets/AddWidgetModal.tsx`, `src/components/layout/Corkboard.tsx`, `src/components/widgets/WidgetSettingsModal.tsx`, `tests/widgetStickerMode.test.ts`):**
  * Newly created widgets from **Add Widget** and the blank-canvas **Add Single Photo / GIF** context menu inherit the global default frame style while preserving explicit per-widget `Sticker / No Outline` overrides.

---

## [0.6.5] - 2026-11-13

### Optional Sticker / No Outline Mode Across Ambient, Clock, Weather & Photo Frame Widgets
* **Sticker / No Outline Toggle for 7 Ambient & Media Widgets (`src/components/layout/Corkboard.tsx`, `src/components/widgets/WidgetSettingsModal.tsx`, `src/components/widgets/AddWidgetModal.tsx`):**
  * Added the 1-click **Sticker / No Outline (`ON` / `OFF`)** toggle (defaulting to **`OFF`**) in both the tile right-click / **Layers (`📚`)** menu and **Tile Settings -> Card Appearance & Theme** for **Ambient Clock**, **World Timezone Clock**, **Clock & Weather Combo**, **Weather Forecast**, **Milestone Countdown**, **Daily Inspiration & Quotes**, and **Ambient Photo Frame** (while preserving **`ON`** by default for **Single Image or GIF** and **Text Box**).
* **Inner Sub-Border & Backdrop Removal When Frameless (`src/components/widgets/ClockWidget.tsx`, `WorldClockWidget.tsx`, `ClockWeatherWidget.tsx`, `WeatherWidget.tsx`, `CountdownWidget.tsx`, `QuotesWidget.tsx`, `PhotoFrameWidget.tsx`):**
  * Stripped inner unit boxes (`Days / Hours / Mins / Secs` in Countdown), forecast pill outlines & dividers (Weather & Clock+Weather), multi-city row outlines (World Clock), and badge borders (Clock & Quotes) when Sticker mode is enabled, paired with subtle legibility drop-shadows on dark canvases.
  * Updated **Ambient Photo Frame** so Sticker mode removes the outer `p-4` card mat for edge-to-edge **Ken Burns / Filmstrip**, clears the dark grid background on **Mosaic**, and removes the dark vignette backdrop and overflow clipping on **Scattered Polaroids** so Polaroids float directly on the canvas.

---

## [0.6.4] - 2026-11-13

### Weekly `1x / wk (Any day)` Chore Persistence, Quick Canvas Photo/GIF Menu & Frameless Text Boxes
* **Weekly `1x / wk (Any day)` Chore Completion & Week-Start Respawn (`src/types/chores.ts`, `src/utils/choreEngine.ts`, `src/stores/useChoreStore.ts`, `src/store/dashboardStore.ts`, `src/components/widgets/ChoreWidget.tsx`, `src/components/chores/ChoreDashboardView.tsx`, `tests/choreEngineAndStore.test.ts`):**
  * Fixed `weeklyAnyDay` (`1x / wk (Any day)`) chores reappearing the next day after being completed during the current week.
  * Added `isWeeklyChoreCompletedInWeek` checking both scheduled/completed instances and active `chore_completion` entries in the append-only ledger so completed weekly chores stay hidden for the remainder of the week and only respawn on the configured `weekStartsOn` (`sunday` or `monday`) boundary.
  * Hardened `mergeChoreSnapshotsAuthoritative` and `evaluateChoreRollover` so a stale `pending` instance never overwrites a completed instance backed by an active ledger completion entry.
* **Add Single Photo / GIF in Blank-Canvas Context Menu (`src/components/layout/Corkboard.tsx`, `src/App.tsx`):**
  * Added **Add Single Photo / GIF** directly to the blank-canvas right-click context menu so right-clicking anywhere on empty canvas pins a new `Single Image or GIF` sticker widget right at the clicked spot.
* **Text Box Sticker / No Box Outline Mode (`src/components/layout/Corkboard.tsx`, `src/components/widgets/TextBoxWidget.tsx`, `src/components/widgets/WidgetSettingsModal.tsx`, `src/components/widgets/AddWidgetModal.tsx`):**
  * Added a 1-click **Sticker / No Outline (`ON` / `OFF`)** toggle to the Text Box right-click / **Layers (`📚`)** menu and a **Sticker / Transparent Mode (Remove Box Outline)** switch in **Tile Settings**.
  * Removed the outer dashed hover border and duplicate inner border on frameless/sticker widgets so Text Boxes and GIFs float cleanly on the canvas without any box outline.

---

## [0.6.3] - 2026-11-13

### True Offline Photo Cache, Token Safety & Multi-Arch GHCR Docker CI Pipeline
* **True Offline Photo Caching & Quota Fix (`src/services/photos.ts`, `vite.config.ts`, `tests/photoCache.test.ts`):**
  * Switched `cachePhotosLocally` from `mode: 'no-cors'` (opaque responses inflating browser storage quota to ~400 MB) to `{ mode: 'cors', credentials: 'omit' }` with `res.ok && res.type !== 'opaque'` validation so cached photos occupy their true ~35 MB footprint and never store error pages.
  * Skipped `plex` photo URLs in `CacheStorage` so per-device Plex tokens are never persisted in shared browser cache entries, and added synchronous in-flight deduplication (`photosBeingCached`) to prevent duplicate concurrent downloads.
  * Added a Workbox `runtimeCaching` route in `vite.config.ts` that loads HTTPS photos from the network first and automatically falls back to `ambiently-photo-cache-v1` when offline (including resized `googleusercontent.com` variant matching across all display modes).
* **GitHub Actions CI & Multi-Arch GHCR Docker Registry (`.github/workflows/ci.yml`, `.github/workflows/docker-publish.yml`, `Dockerfile`, `compose.yaml`, `scripts/pi-kiosk-setup.sh`, `README.md`, `RASPBERRY_PI.md`):**
  * Added automated PR/push CI (`ci.yml`) running `npm run lint`, `npm run build`, `npm run build:server`, and `npm test`.
  * Added `docker-publish.yml` to build and publish multi-architecture (`linux/amd64` + `linux/arm64`) images to `ghcr.io/genghis1227/ambiently` (`:latest`, `:<version>`, and semver git tags) using `$BUILDPLATFORM` native cross-compilation in `Dockerfile`.
  * Updated `compose.yaml`, `scripts/pi-kiosk-setup.sh` (pulls pre-built `arm64` image first with automatic local `--build` fallback), and Portainer/Synology/Unraid documentation.

---

## [0.6.2] - 2026-11-13

### Crisp Toolbar Arrow After Disabling Night Mode
* **Respect Disabled Night Mode During Scheduled Hours (`src/components/dock/NavigationDock.tsx`, `src/utils/confetti.ts`):**
  * Fixed `NavigationDock` and `isAmbientlyInNightMode` continuing to report Night Mode as active during scheduled nighttime hours (`22:00`–`07:00`) even after the user disabled or woke from Night Mode.
* **Manual Night Mode Disable Hold (`src/App.tsx`):**
  * Disabling Night Mode via the toolbar Moon button, Quick Hub, or Settings during the scheduled night window now records the manual dismissal so the schedule evaluator does not immediately re-enable Night Mode.
* **Toolbar Peek Arrow Contrast (`src/components/dock/NavigationDock.tsx`):**
  * Restored full `opacity-100`, crisp border, and bright `text-blue-400` chevron contrast on the hidden-toolbar peek arrow when Night Mode is off, and removed compounded `opacity-30` × `text-blue-500/30` double-dimming when Night Mode is on.

---

## [0.6.1] - 2026-11-12

### Expanded Curated Ambient Scenery Library (128 Verified High-Resolution Photos)
* **128 Curated Scenery & Fine Art Photos (`src/data/curatedScenery.ts`):**
  * Expanded the built-in curated scenery library from 55 to **128 unique, HTTP 200-verified, high-resolution (`1920px`) photos** across all 8 themed collections (16 photos each in `National Parks & Mountains`, `Coasts & Turquoise Oceans`, `Deep Woods & Autumn Forests`, `Deep Space & NASA Cosmos`, `Classic Art & Museum Gallery`, `Urban Nights & Cityscapes`, `Cozy Cabin & Warm Living`, and `Zen Minimalism & Botany`).
  * Eliminated duplicate URLs and replaced stale links so every curated photo loads reliably out of the box.

---

## [0.6.0] - 2026-11-12

### Docker Self-Hosting & Raspberry Pi Kiosk Edition (Phase 6)
* **Zero-Dependency Node Server & Multi-Arch Docker Stack (`server/index.ts`, `vite.server.config.ts`, `Dockerfile`, `compose.yaml`, `.dockerignore`):**
  * Added a standalone Node HTTP production server compiled into a single zero-dependency ESM bundle (`dist-server/index.mjs`) serving `dist/` with immutable `/assets/*` caching, in-memory `gzip` compression, `no-cache` headers on `sw.js` / `version.json` / `index.html`, SPA fallback, `GET /api/health`, and full parity across all 7 `/api/*` & `/functions/api/*` endpoints (`ical`, `rss`, `gphotos`, `gdrive`, `reader`, `web-proxy`, `metadata`).
  * Packaged as a lightweight non-root `node:22-alpine` multi-stage image supporting both `linux/amd64` (Intel/AMD PCs, Synology, Unraid, Proxmox) and `linux/arm64` (Raspberry Pi 4/5, Apple Silicon, ARM SBCs).
* **Service-Worker-Safe Runtime Cloud Sync Injection (`public/config.js`, `index.html`, `vite.config.ts`, `src/services/supabase.ts`, `.env.example`):**
  * Added dynamic `GET /config.js` (`window.__AMBIENTLY_CONFIG__`) excluded from Workbox precaching so self-hosted Docker instances can configure `SUPABASE_URL` and `SUPABASE_ANON_KEY` at container runtime without rebuilding the image, with automatic `localStorage` fallback for offline cold boots.
* **Opt-In Private Home LAN Feeds (`functions/_shared/fetchExternal.ts`):**
  * Added `AMBIENTLY_ALLOW_PRIVATE_FEEDS=true` support so home-lab deployments can subscribe to private RFC1918 LAN, Tailscale, and `.local` `.ics` calendars and RSS feeds while keeping loopback (`127.0.0.1` / `localhost`) and cloud metadata (`169.254.169.254`) strictly blocked.
* **1-Command Raspberry Pi Kiosk & All-in-One Installer (`scripts/pi-kiosk-setup.sh`, `.gitattributes`):**
  * Automated setup script for Raspberry Pi OS (Bookworm Wayland `labwc`/`wayfire` & X11) supporting **Kiosk Display Mode (`--mode kiosk`)** and **All-in-One Standalone Mode (`--mode standalone` ARM64 Docker + `/api/health` boot readiness)**, portrait/landscape screen rotation (`--rotate 0|90|180|270`), cursor auto-hiding, HDMI blanking prevention, crash bubble cleanup, and `--uninstall`.
* **Comprehensive Documentation & In-App Install Guides (`RASPBERRY_PI.md`, `README.md`, `FEATURES.md`, `ARCHITECTURE.md`, `DEVELOPER_WORKFLOW.md`, `SettingsModal.tsx`, `QuickStartModal.tsx`, `tests/server.test.ts`):**
  * Published the full **Raspberry Pi & Docker Self-Hosting Installation Guide (`RASPBERRY_PI.md`)**, updated all architecture/feature/README docs, added an in-app **Raspberry Pi Kiosk & Docker Self-Hosting** install card in Settings, and added automated server & LAN SSRF integration tests.

---

## [0.5.11] - 2026-11-12

### Blank-Canvas Right-Click Context Menu & Default Sticker/Transparent Mode for Photos & GIFs
* **Blank-Canvas Right-Click Context Menu (`src/components/layout/Corkboard.tsx`):**
  * Added a right-click context menu on empty canvas areas with **Add Sticky Note** (pins the new note directly at the right-clicked canvas position), **Add Shopping List Note**, and **Add Widget**.
* **Default Sticker / Transparent Mode for Photo & GIF Widgets (`src/components/widgets/AddWidgetModal.tsx`, `src/components/widgets/ImageWidget.tsx`, `src/components/layout/Corkboard.tsx`, `src/components/widgets/WidgetSettingsModal.tsx`):**
  * Defaulted `transparentBg` to `true` (`config.transparentBg !== false`) for Single Image / GIF widgets so photos and GIFs render in frameless **Sticker / Transparent** mode out of the box.
  * Added a 1-click **Sticker / Transparent (`ON` / `OFF`)** toggle directly inside the right-click / **Layers (`📚`)** menu for Image/GIF widgets.

---

## [0.5.10] - 2026-11-12

### Unclipped Widget Toolbar Layering & GIF Container Rotation Controls
* **Individual Widget Toolbar Always in Front (`src/components/layout/Corkboard.tsx`):**
  * Removed `overflow-hidden` from the outer `image` / GIF widget container and kept `overflow-hidden rounded-[inherit]` + `relative z-0 isolate` on the inner widget renderer wrapper so internal widget content is clipped and isolated without clipping floating controls (`-top-3.5` toolbar and `-top-7.5` rotation handle).
  * Elevated floating widget toolbars and rotation handles to `z-50` and boosted hovered cards to `zIndex: 55` on pointer hover so adjacent widgets above a card never obscure its toolbar or rotation handle.
* **GIF & Widget Container Rotation Controls (`src/components/layout/Corkboard.tsx`):**
  * Restored the top-center **Grab-to-Rotate Handle (`↻`)** on Image/GIF widgets with a continuous pointer hit-bridge so hover does not drop between the card edge and the handle.
  * Added an always-available **Rotate (`↻`)** handle inside the top-right widget toolbar (drag to rotate from any angle, or click when tilted to reset to `0°`).
  * Added quick **Tilt / Rotation** presets (`-6°`, `-3°`, `0°`, `+3°`, `+6°`) inside the **Layers (`📚`)** popover menu for both widgets and sticky notes.

---

## [0.5.9] - 2026-11-12

### Interactive Month Calendar Selector for the Family Meal Planner
* **Interactive Calendar Date Selector in Meal Entry Modal (`src/components/meals/MealEntryModal.tsx`):**
  * Replaced the plain `<input type="date">` control with a touch-friendly **Date** selector featuring `<` / `>` 1-day steppers and a visual **Month Calendar Grid** popover with `Today` / `Tomorrow` quick chips, month navigation, Sunday/Monday start alignment, and color-coded meal slot indicator dots (amber for Breakfast, emerald for Lunch, sky for Dinner).
* **Inline Calendar Date Jumper on the Meal Planner Widget (`src/components/widgets/MealPlannerWidget.tsx`):**
  * Added a **Calendar Selector** button in the widget toolbar that opens an inline month calendar popover so users can jump to any date across `Tomorrow`, `3-Day`, or `Week` views and reset back to `Today` in one tap.

---

## [0.5.8] - 2026-11-12

### Parent Chore Auto-Completion & Strict Currency Input Validation
* **Parent Completions Skip Parent Review (`src/stores/useChoreStore.ts`, `src/utils/choreEngine.ts`, `src/components/widgets/ChoreWidget.tsx`):**
  * When a chore is completed solely by parent profile(s) (`role === 'parent'`), `completeChore` now skips `awaiting_approval`, immediately marks the task `completed`, credits points in the ledger, and triggers the completion celebration.
  * Auto-settled any existing `awaiting_approval` chore instances completed solely by parent profiles during `evaluateChoreRollover`.
* **Strict Dollar & Point Input Sanitization (`src/components/chores/ProposeRewardModal.tsx`, `src/components/chores/ParentChoreDrawer.tsx`):**
  * Added `sanitizeDollarInput` to strip non-numeric characters from the `Est. Price ($ USD)` field in `ProposeRewardModal.tsx`, limit cents to 2 decimal places, and format valid amounts to `0.00` on blur.
  * Applied strict decimal/integer sanitization to the Parent Appraisal pricing inputs in `ParentChoreDrawer.tsx`.
* **Split Modal & Template Editor Polish (`src/components/chores/SharedSplitModal.tsx`, `src/components/chores/PointSplitModal.tsx`, `src/components/chores/ParentChoreDrawer.tsx`):**
  * Updated `SharedSplitModal` and `PointSplitModal` submit buttons to display `Complete Chore` instead of `Submit for Review` when parent profiles are selected.
  * Automatically disabled `requiresApproval` for chore templates assigned strictly to parent profiles.

---

## [0.5.7] - 2026-11-11

### Portal-Mounted Wishlist & Chores Modals for Reliable Text Input Across All Browsers
* **Portal-Mounted Chores Modals (`src/components/chores/ProposeRewardModal.tsx`, `src/components/chores/ProposalsTrayModal.tsx`, `src/components/chores/TrophyCaseModal.tsx`, `src/components/chores/SharedSplitModal.tsx`, `src/components/chores/PointSplitModal.tsx`):**
  * Rendered all Chores & Wishlist modals directly on `document.body` via `createPortal` and isolated `onPointerDown` events so canvas drag/pointer-capture handlers and `transform` / `backdrop-filter` stacking contexts on `Corkboard.tsx` never block typing inside modal text inputs.
* **Form Input Text Selection & Focus Fixes (`src/index.css`, `src/components/layout/Corkboard.tsx`, `src/App.tsx`, `src/components/kiosk/PinOverlay.tsx`):**
  * Added explicit `user-select: text !important; -webkit-user-select: text !important;` rules for `input`, `textarea`, `select`, and `[contenteditable="true"]` so inherited `user-select: none` never disables text entry on WebKit/Safari or touch displays.
  * Removed per-keystroke `pauseCarouselTemporarily` store mutations on `keydown`/`input` in `App.tsx` (relying on the existing `[role="dialog"]` and `document.activeElement` checks in the carousel timer).

---

## [0.5.6] - 2026-11-11

### Household Profile Strip & Inline 1-Tap Cook Picker Directly on the Meal Planner Widget
* **Household Profile Strip on the Meal Planner Widget (`src/components/widgets/MealPlannerWidget.tsx`, `src/components/meals/MealEntryModal.tsx`):**
  * Added a horizontal **Household Profile Strip** directly below the `Family Meal Planner` widget header (matching `ChoreWidget.tsx`), showing `Everyone` plus each family member's `ProfileAvatar` photo, name, and count of meals assigned to them in the current view.
  * Selecting a family member on the widget's profile strip highlights their scheduled meals, sets them as the default cook (`defaultCookProfileId`) when scheduling new meals, and allows 1-tap cook assignment when tapping `+ Cook` on any meal pill.
* **Inline 1-Tap Cook Picker on Meal Cards (`src/components/widgets/MealPlannerWidget.tsx`):**
  * Tapping `+ Cook` or an existing cook's avatar on any meal pill (`Tomorrow`, `3-Day`, or `Full Week`) now opens an inline Cook Picker row (`Cook for [Meal]: [Anyone] [👤 Member 1] [👤 Member 2] ...`) directly inside the day box on the widget so cooks can be assigned or switched without opening the full-screen modal.
* **PWA Version Manifest Sync (`public/version.json`, `index.html`):**
  * Regenerated `public/version.json` alongside `package.json` so `useUpdateChecker` immediately detects the new release.

---

## [0.5.5] - 2026-11-11

### Inline Cook Assignment on Meal Pills & Cooking Mode + Cloud Status in Quick Menu
* **1-Tap `+ Cook` & Profile Badges on Meal Pills (`src/components/widgets/MealPlannerWidget.tsx`, `src/components/meals/CookingModeModal.tsx`, `src/components/meals/MealEntryModal.tsx`):**
  * Added interactive `+ Cook` and cook avatar badges on scheduled meal pills, an inline `Cook:` selector in **Cooking Mode**, automatic slot sync in **Schedule Family Meal**, and live **Cloud Connected** status in `AmbientQuickMenu.tsx`.

---

## [0.5.4] - 2026-11-11

### Prominent Cook Avatars Alongside Scheduled Meals & Auto-Organize Toolbar Toggle
* **Prominent Cook Profile Pictures Alongside Meal Pills (`src/components/widgets/MealPlannerWidget.tsx`, `src/components/meals/MealEntryModal.tsx`, `src/components/common/ProfileAvatar.tsx`):**
  * Upgraded cook avatars on **3-Day** and **Full Week** meal pills to a crisp leading `28px` (`size="sm"`) circular photo badge (`shrink-0`) right alongside the meal slot and title, and displayed the cook's `28px` photo + name badge (plus linked recipe thumbnail) on **Tomorrow** meal cards.
  * Enabled 1-click **Schedule Meal** directly from an open recipe draft (`isEditingDraft`) so creating/importing a recipe and assigning a cook schedules both in a single step.
  * Added cook picture + name preview to the **Schedule Family Meal** modal header, `28px` avatars on **Assigned Cook** selector chips, cook avatars on recent quick-meal suggestion chips, and custom `emoji` fallback support in `ProfileAvatar`.
* **Auto-Organize Toolbar Toggle Fix (`src/components/dock/NavigationDock.tsx`):**
  * Fixed the **Auto-Organize (`Wand2`)** button on the Navigation Dock so clicking it again while open toggles the pop-out menu closed, and ensured switching canvas tabs or opening Archived Notes also dismisses the pop-out.

---

## [0.5.3] - 2026-11-11

### Auto-Carousel Pause Guard for Widget Modals, Portals & Active Form Inputs
* **Widget Modal & Active Input Carousel Lock (`src/App.tsx`):**
  * Prevented the automated canvas carousel from rotating to the next canvas whenever any widget modal, portal dialog, or inline editor (`[role="dialog"]`, `[aria-modal="true"]`, `[data-carousel-lock="true"]`) is open—or whenever an `<input>`, `<textarea>`, `<select>`, or `contentEditable` element is focused—so scheduling a meal, adding a recipe, or editing tile settings is never interrupted.
  * Added window-level capture listeners (`pointerdown`, `touchstart`, `keydown`, `input`, `wheel`) so typing, scrolling, or interacting inside `createPortal(..., document.body)` modals resets the temporary carousel pause window.
* **Complete Dialog Semantics (`src/components/widgets/WidgetSettingsModal.tsx`, `src/components/photos/PhotoSourcesModal.tsx`, `src/components/chores/ProposeRewardModal.tsx`, `src/components/chores/TrophyCaseModal.tsx`, `src/components/calendar/CalendarUrlGuideModal.tsx`, `src/components/widgets/MediaSearchModal.tsx`, `src/components/changelog/ChangelogModal.tsx`, `src/components/layout/Corkboard.tsx`, `src/components/widgets/StickyNotesWidget.tsx`):**
  * Added `role="dialog" aria-modal="true"` across all widget and corkboard modals and `data-carousel-lock="true"` on the inline Sticky Notes creator drawer.

---

## [0.5.2] - 2026-11-11

### Streamlined Navigation Dock, 8-Step Getting Started Wizard & Documentation Refresh
* **Streamlined Navigation Dock (`src/components/dock/NavigationDock.tsx`):**
  * Removed the redundant middle Family Hub (`ClipboardList`) pop-out button from the toolbar since both **Chores & Rewards** and **Family Meal Planner** live as canvas widgets (with the Chore tile's header Maximize button or *Full-Screen Hub on Canvas* setting launching the 3-column Chore & Reward Hub).
* **Expanded 8-Step Interactive Getting Started Wizard (`src/components/settings/QuickStartModal.tsx`):**
  * Added **Step 5: Meals & Grocery** covering flexible meal planner scopes (`Tomorrow`, `3-Day`, `Full Week`), dynamic quick-meal autocomplete chips, Schema.org recipe URL scraping, **Cooking Mode** with Screen Wake Lock, and the **Smart Grocery Aggregator** (*Google Keep* export + **To Sticky Note** sync).
  * Updated **Step 4: Chores & Rewards** and **Step 6: Notes & Lists** to document launching the Chore Hub from the canvas widget and using all **3 Sticky Note Formats** (`Text`, `Checklist`, and `🛒 Shopping List`).
* **Project Documentation Refresh (`README.md`, `FEATURES.md`, `ARCHITECTURE.md`):**
  * Documented the Family Meal Planner, Recipe URL Scraper, Cooking Mode, 3rd `🛒 Shopping List` sticky note format, Dexie v6 `meals` store, and Phase 1 Supabase SQL migration across all architecture and feature reference guides.

---

## [0.5.1] - 2026-11-11

### Dedicated Shopping List Sticky Note, Recent Meal Chips & 21-Day Schedule Pruning
* **Dedicated `🛒 Shopping List` Sticky Note Type (`src/components/common/ShoppingListNoteBody.tsx`, `src/components/layout/Corkboard.tsx`, `src/components/widgets/StickyNotesWidget.tsx`, `src/components/mobile/MobileCompanion.tsx`, `src/types/dashboard.ts`):**
  * Added **`🛒 Shopping List`** (`isShoppingList: true`) as a 3rd sticky note format alongside **Text Note** and **Checklist** across the Canvas Note Creator, Notes Collection Tile, and Mobile Companion.
  * Automatically groups sticky note items by store aisle (`Produce`, `Bakery`, `Meat & Seafood`, `Dairy & Eggs`, `Pantry & Dry Goods`, `Frozen`, `Beverages`, `Household & Other`) with inline `+ Add grocery item...` quick-add and 1-tap `Clear (X)` for completed items.
* **Send to Canvas Shopping List Sticky Note (`src/components/widgets/MealPlannerWidget.tsx`, `src/components/widgets/WidgetSettingsModal.tsx`):**
  * Added 1-tap **"Add X items to 🛒 Shopping List note"** and **"To Sticky Note"** actions that merge unchecked shopping items (or upcoming scheduled recipe ingredients) into your dedicated Shopping List sticky note—un-checking previously completed items needed again and preserving store aisle categories.
* **Dynamic Recent Quick-Meal & Recipe Autocomplete (`src/components/meals/MealEntryModal.tsx`):**
  * Added dynamic suggestion chips combining recently scheduled household meals, saved Recipe Book titles, and staple quick meals that filter as you type and pre-fill the last-used cook and notes.
* **Automatic 21-Day Past Scheduled Meal Pruning (`src/stores/useMealStore.ts`, `tests/stores.test.ts`):**
  * Automatically prunes `scheduledMeals` older than 21 days on store initialization, meal scheduling, and cloud merges while keeping saved `recipes` permanently.

---

## [0.5.0] - 2026-11-11

### Family Meal Planner, Smart Grocery Aggregator, Cooking Mode & Profile Studio
* **Adaptive Family Meal Planner (`src/components/widgets/MealPlannerWidget.tsx`, `src/stores/useMealStore.ts`, `src/types/meals.ts`):**
  * Added the **Family Meal Planner** Bento widget supporting **Tomorrow**, **3-Day Outlook**, and **7-Box Full Week** scopes (`sunday`/`monday` week start toggle and week navigation), color-coded `Breakfast`, `Lunch`, and `Dinner` pills, and cook `<ProfileAvatar />` badges.
* **Dual-Mode Meal Entry, Recipe Scraper & Selective Shopping Import (`src/components/meals/MealEntryModal.tsx`, `functions/api/metadata.ts`, `src/utils/ingredientAggregator.ts`):**
  * Added **Quick-Text** 1-tap meal scheduling alongside **Recipe-Linked** mode supporting the tag-filterable **Household Recipe Book**, Schema.org `Recipe` JSON-LD URL scraping via `/api/metadata`, and **TheMealDB** search fallback.
  * Wired selective `0.5x / 1x / 2x` ingredient import into the smart grocery aggregator (unit conversion, lossless mismatched-unit merging, 8-zone store auto-categorization, seeded household staples, and **Google Keep** `checklist` & `indented` export).
* **Full-Screen Counter Cooking Mode (`src/components/meals/CookingModeModal.tsx`):**
  * Added a counter-readable full-screen modal with scaled prep ingredient checkboxes, large-typography tap-to-advance instructions, and automatic **Screen Wake Lock** (`navigator.wakeLock.request('screen')`).
* **Household Profile Studio, Shared Split Steppers & Night Mode Polish (`src/components/settings/HouseholdProfilesModal.tsx`, `src/components/common/ProfileAvatar.tsx`, `src/components/common/ConfettiCelebration.tsx`, `src/components/chores/SharedSplitModal.tsx`, `src/components/widgets/ChoreWidget.tsx`, `src/components/dock/NavigationDock.tsx`):**
  * Added `HouseholdProfilesModal` with `256x256` WebP avatar cropping, whole-number `-`/`+` steppers on shared chores, calm overdue styling, and strict Night Mode suppression of confetti, audio, and dock/header notification glows.

---

## [0.4.20] - 2026-11-10

### Backup & System Settings Organization & Inline Auto-Organize Dock Pop-Out
* **Settings Tab Consolidation (`src/components/settings/SettingsModal.tsx`, `src/components/settings/QuickStartModal.tsx`):**
  * Renamed Tab 4 to **Backup & System** (`System` on compact viewports) and moved **App Version & Updates**, **Support**, and **Danger Zone: Factory Reset** beneath **Local Backup & Restore**, keeping the **Household** tab 100% focused on **Household Members & Avatars** and **Kid Protection & Kiosk Lock**.
* **Inline Auto-Organize Pop-Out (`src/components/dock/NavigationDock.tsx`):**
  * Moved the Auto-Organize mode switcher (`Bento Grid`, `Keep Sizes`, `Split`) & `Undo` horizontal panel inside the `relative` wrapper of the `Wand2` button so it pops out directly inline with the button and closes on outside click or `Escape`.
* **Opt-In Startup Walkthrough Toggle (`src/components/settings/QuickStartModal.tsx`):**
  * Made the **"Don't show automatically on startup"** checkbox unchecked by default (`isQuickStartDismissed()`).

---

## [0.4.19] - 2026-11-10

### Interactive Quick Start & How-To Walkthrough Tour
* **7-Step Interactive Quick Start & How-To Modal (`src/components/settings/QuickStartModal.tsx`):**
  * Added a lazy-loaded, step-by-step interactive walkthrough covering **1. Welcome & Household Profiles**, **2. Canvases & Auto-Organize**, **3. Family Calendar Feeds**, **4. Chores, Points & Rewards**, **5. Sticky Notes & Archive**, **6. Shared Photos & Night Mode**, and **7. Cloud Sync & Mobile Companion**.
  * Included top topic-jump pills, keyboard navigation (`ArrowLeft`, `ArrowRight`, `Escape`), pro-tips, and contextual action buttons to launch the Widget Catalog, Note Creator, Chores & Rewards Hub, or Settings directly from each slide.
* **First-Visit Welcome & 4 Re-Entry Points (`src/App.tsx`, `src/components/dock/NavigationDock.tsx`, `src/components/dock/AmbientQuickMenu.tsx`, `src/components/settings/SettingsModal.tsx`):**
  * Automatically launches on a brand-new device until dismissed (with a **"Don't show automatically on startup"** checkbox in the modal footer) while pausing background canvas auto-rotation while open.
  * Added instant access to reopen the tour anytime from the **Ambiently Logo Quick Menu**, the **Dock Quick Utilities (`?`)** pop-out, the **Settings Header** pill next to the version badge, and the **Settings Footer**.

---

## [0.4.18] - 2026-11-10

### Delete All for Archived & Expired Notes & Permanent Reward Store Deletion Fix
* **Delete All for Archived & Expired Notes (`src/components/layout/Corkboard.tsx`, `src/components/widgets/StickyNotesWidget.tsx`, `src/store/dashboardStore.ts`, `src/App.tsx`):**
  * Added a **Delete All** header button with a touch-friendly inline two-tap confirmation (`Delete All` → `Cancel` / `Confirm (N)`) to the **Archived & Expired Notes** modal and the Sticky Notes widget's `Trash` tab, backed by an atomic `permanentlyDeleteNotes` batch tombstone update (`db.notes.bulkPut`).
* **Permanent Reward & Chore Template Deletion Across Cloud Sync (`src/types/chores.ts`, `src/utils/choreEngine.ts`, `src/store/choreStore.ts`):**
  * Added `deletedRewardIds` and `deletedTemplateIds` tombstones to `ChoreEngineSnapshot` and updated `mergeChoreSnapshotsAuthoritative` so deleted rewards (such as default rewards) and templates never resurrect from older snapshots during cloud pulls or Realtime sync.
  * Updated `applyRemoteSnapshot` to load persisted IndexedDB state before merging on startup (instead of merging against the uninitialized in-memory `DEFAULT_CHORE_SNAPSHOT`) and reduced the chore persist listener delay from `1500ms` to `150ms`.

---

## [0.4.17] - 2026-11-10

### Calendar Feed HTTP 429 Resilience, Private Feed Caching & US Holidays Fallback
* **Built-In US Holidays Fallback (`functions/_shared/usHolidaysFallback.ts`, `functions/api/ical.ts`):**
  * Added deterministic generation of US federal and major cultural holidays so Google's `en.usa#holiday` public feed seamlessly serves holidays (`200 OK`) whenever shared Cloudflare egress IPs are throttled (`HTTP 429` / `403` / `5xx`) or time out.
* **Private & Public Edge Caching, `304` Revalidation & `stale-if-error` (`functions/api/ical.ts`, `functions/_shared/fetchExternal.ts`):**
  * Added SHA-256-keyed Edge + server caching (15 minutes for private `.ics` feeds, 6 hours for public feeds, 60s manual-refresh floor), conditional `ETag` (`If-None-Match`) and `Last-Modified` (`If-Modified-Since`) `304 Not Modified` revalidation, 12-hour `stale-if-error` retention, and upstream `Retry-After` cooldown enforcement while keeping `Cache-Control: private, no-store` on browser responses.
* **Shared Per-URL Client Cache & Cross-Canvas Cooldown (`src/services/feeds.ts`, `src/components/widgets/CalendarWidget.tsx`):**
  * Added hashed per-URL client caching across up to 16 feeds and 12 multi-canvas Calendar widgets so testing/adding private calendars in Settings, changing colors, or rotating across canvases never triggers duplicate fetches.
  * Added per-URL exponential backoff with jitter (`15m -> 30m -> 60m` on `429`) and a 12-hour transient warning grace window so temporary rate limits never spam `/api/ical` on 30s canvas rotations or display false broken-link banners over fresh cached events.

---

## [0.4.16] - 2026-11-10

### Parent Participation, Point Banks & Equal Point Splitting on Shared Family Tasks
* **Parent Profiles in the Chore & Point Engine (`src/store/choreStore.ts`, `src/services/db.ts`):**
  * Included active `parent` household profiles alongside `kid` profiles (`kid` profiles ordered first) in `mapHouseholdToChoreProfiles` so parents earn, bank, and split points equally from the ledger.
* **Shared Chore Solo & Point-Split Support (`src/components/chores/PointSplitModal.tsx`):**
  * Enabled Parents and Kids to claim solo or split points equally on Shared Family Tasks with subtle `Parent` badges for instant role clarity.
* **Clean Daily Sub-Groups & Whole-Family Scope (`src/components/chores/ChoreDashboardView.tsx`, `src/components/widgets/ChoreWidget.tsx`, `src/components/chores/ParentChoreDrawer.tsx`, `src/components/widgets/WidgetSettingsModal.tsx`):**
  * Updated Household filter labels to **Everyone**, added Parent Point Bank cards, omitted empty `Today's Chores` sub-cards for parents without personal daily templates, and preserved `Select All Kids` in the Parent Chore Drawer.

---

## [0.4.15] - 2026-11-10

### Full-Screen Chore & Reward Hub on Canvas Rotation & Tile Settings Polish
* **Full-Screen Chore & Reward Hub on Canvas (`src/components/widgets/WidgetSettingsModal.tsx`, `src/components/chores/ChoreDashboardView.tsx`, `src/components/layout/Corkboard.tsx`, `src/types/chores.ts`):**
  * Replaced the one-off overlay launcher button in Tile Settings with a persistent **Canvas Presentation Mode** (`Compact Bento Tile` vs `Full-Screen Hub on Canvas`) synced via `config.displayMode` and `freeformPos.isFullScreen`.
  * Added `mode="canvas"` to `ChoreDashboardView` so maximizing a Chores widget or selecting **Full-Screen Hub on Canvas** embeds the 3-column **Point Banks + Daily Chores + Reward Store** Hub directly onto that canvas in the board rotation loop.
  * Added Navigation Dock safe-area padding (`dockPaddingClass`), full Light & Dark canvas theme styling, and native touch scrolling across all three columns when embedded on a canvas.
* **Tile Settings Action Styling (`src/components/widgets/WidgetSettingsModal.tsx`):**
  * Updated the **Manage Chores & Profiles** action button to use neutral secondary styling instead of the emerald selected-state highlight.

---

## [0.4.14] - 2026-11-10

### Canvas Carousel Rotation Fix, Order Self-Healing & Realtime Sync Reliability
* **Canvas Order Self-Healing (`src/store/dashboardStore.ts`, `src/services/supabase.ts`):**
  * Guarded `order` indices with `Number.isFinite` across `initStore`, `addTab`, `syncRemoteTabChange`, and cloud sync payloads so null/undefined remote `order_index` values never corrupt new canvas ordering with `NaN`, and automatically repaired any affected local IndexedDB tabs.
* **Carousel Progression & Tap Reset Timing (`src/App.tsx`, `src/store/dashboardStore.ts`):**
  * Updated the carousel interval in `App.tsx` to advance from `activeTabIdResolved` and pause cleanly while any modal or drawer is open.
  * Adjusted `pauseCarouselTemporarily` so user taps reset the rotation countdown cleanly without stacking an extra 20-second pause on top of `defaultRotateDurationSec`.
* **Realtime WebSocket & Background Sync Reliability (`src/services/supabase.ts`, `src/stores/useProfileStore.ts`):**
  * Removed the `household_profiles` binding from the shared `dashboard-realtime` WebSocket channel (profiles already sync via `__ambiently_household_profiles__` in `public.widgets`), preventing `CHANNEL_ERROR` rejections on databases without the optional table.
  * Stopped `initProfileStore` from firing `profilePersistListener` on normal startup/pull reads so background `initStore` calls no longer trigger redundant cloud pushes.

---

## [0.4.13] - 2026-11-10

### Chore Widget Canvas Drag Fix, Schedule-Aware Overdue Cleanup & Header Polish
* **Chore Widget Canvas Dragging (`src/components/widgets/ChoreWidget.tsx`):**
  * Removed `data-no-drag="true"` from the root container of `ChoreWidget.tsx` so the tile can be dragged freely across the canvas while interactive chore rows and buttons remain clickable.
* **Schedule-Aware Pending & Overdue Auto-Dismissal (`src/utils/choreEngine.ts`, `src/components/chores/ChoreDashboardView.tsx`, `src/components/widgets/ChoreWidget.tsx`, `src/components/chores/ParentChoreDrawer.tsx`):**
  * Added `isDateMatchingTemplateCadence` validation in `evaluateChoreRollover` and UI filters so any `pending` instance whose `dateScheduled` no longer matches its template's configured day(s) of the week is immediately expired.
  * Updated the default weekly day selection for new specific-day weekly chores from `[1, 3, 5]` (Mon, Wed, Fri) to `[6]` (Saturday).
* **Removed Redundant Inner Maximize Button (`src/components/widgets/ChoreWidget.tsx`):**
  * Removed the duplicate inner `Maximize2` button from the `ChoreWidget` tile header.

---

## [0.4.12] - 2026-11-10

### Self-Hosting AGPLv3 Attribution & Comprehensive Documentation Refresh
* **Unobtrusive AGPLv3 Attribution Touchpoints (`src/components/dock/AmbientQuickMenu.tsx`, `src/components/settings/SettingsModal.tsx`, `src/components/changelog/ChangelogModal.tsx`, `README.md`):**
  * Added subtle `Powered by Ambiently • trinhism.com • Source (AGPLv3)` credit links inside the top-left Quick Hub popover and the Settings & Changelog modal footers while keeping the live ambient display canvas 100% watermark-free.
  * Documented the AGPLv3 Sections 7(b) and 13 Self-Hosting & Attribution Policy in `README.md`.
* **Comprehensive Documentation Refresh (`README.md`, `FEATURES.md`, `ARCHITECTURE.md`, `CHANGELOG.md`):**
  * Updated all system documentation to reflect the Ambiently Chore & Reward Engine, Global Household Profiles, client-side iOS 17/18 `.HEIC` decoding (`libheif-js`), In-App Reader Mode (`/api/reader`), and Horizontal Toolbar Pop-Out Panels.

---

## [0.4.11] - 2026-11-10

### Toolbar Horizontal Pop-Out Panels & Flexible Weekly (1× / Any Day) Chores
* **Compact Toolbar Horizontal Pop-Out Panels (`src/components/dock/NavigationDock.tsx`):**
  * Grouped the **Family Hub** (`Chores & Rewards` + `Meal Planner` preview), the **`+` Add Menu** (`New Sticky Note`, `Add Widget Tile`, `Create New Canvas`), and **Quick Utilities** (`Night Mode`, `Fullscreen`, `Refresh / Apply Update`, `Hide Toolbar`) into horizontal pop-out bars so all canvas buttons fit comfortably on smaller screens without clipping.
* **Weekly — Any Day (`1× / Week`) Chore Schedule (`src/types/chores.ts`, `src/utils/choreEngine.ts`, `src/components/chores/ParentChoreDrawer.tsx`, `src/components/chores/ChoreDashboardView.tsx`, `src/components/widgets/ChoreWidget.tsx`):**
  * Added a flexible `Weekly — Any Day (1× / Week)` cadence option (`weeklyAnyDay: true`) allowing weekly chores to be completed on any day from Sunday to Saturday for full points without becoming overdue mid-week, and automatically completing for the rest of the week once checked off.

---

## [0.4.10] - 2026-11-10

### iOS 18 HEIC Decoder Upgrade, Active Reward Store Management & 24h Overdue Auto-Dismiss
* **Upgraded HEIC/HEIF Decoder (`libheif-js` v1.23.5) (`src/utils/avatarCompressor.ts`, `src/types/libheif-js.d.ts`, `vite.config.ts`):**
  * Upgraded client-side HEIC/HEIF decoding to `libheif-js` v1.23.5 to decode modern iOS 17/18 HDR Gain Map (`tmap` / `MiHB`) `.heic` photos cleanly without Web Worker or CSP `script-src` restrictions.
* **Active Reward Store Goal Management (`src/components/chores/ParentChoreDrawer.tsx`):**
  * Added an **Active Reward Store Goals** section inside **Parent Settings (PIN) → Wishlist Pricing** so parents can remove (`Trash2`) or re-price live rewards in the Reward Store at any time.
* **24-Hour Overdue Grace Window & Manual Dismiss (`src/utils/choreEngine.ts`, `src/store/choreStore.ts`, `src/components/chores/ChoreDashboardView.tsx`, `src/components/widgets/ChoreWidget.tsx`):**
  * Overdue tasks remain actionable for a 24-hour grace window (`daysLate === 1`) and automatically transition to `expired` once past 24 hours (`daysLate > 1`), accompanied by a manual **Dismiss** button on overdue chore cards.

---

## [0.4.9] - 2026-11-09

### HEIC Avatar Cropper, Multi-Kid Chores, Web Preview Fix & Toolbar Hub Polish
* **Universal `.HEIC` / `.HEIF` Photo Upload & Interactive Avatar Cropper (`src/components/common/AvatarCropModal.tsx`, `src/utils/avatarCompressor.ts`, `src/components/common/HouseholdProfileManager.tsx`):**
  * Added an interactive circular avatar placement modal supporting drag-to-pan, zoom (`1×`–`3×`), and `90°` rotation before exporting a `256×256` WebP avatar.
* **Multi-Kid Chore Checkboxes, One-Click Duplicate & Weekly Day Badges (`src/components/chores/ParentChoreDrawer.tsx`):**
  * Added multi-kid assignment checkboxes (`Select All Kids`) to create individual chores for multiple kids in one save, a one-click **Duplicate (`Copy`)** action on existing templates, and scheduled day-of-week labels (`weekly • Sat`) on weekly chore badges.
* **Custom Keyboard Emoji Entry & Expanded Icon Presets (`src/components/chores/ParentChoreDrawer.tsx`, `src/components/common/HouseholdProfileManager.tsx`):**
  * Expanded preset icons to 36 chore icons and 24 profile icons, plus a custom emoji input supporting native OS emoji keyboards (`Win + .` / `Ctrl + Cmd + Space` / mobile emoji keyboard).
* **RSS Web Preview Service Worker Exclusion (`vite.config.ts`, `src/components/common/InAppWebViewerModal.tsx`):**
  * Added `navigateFallbackDenylist: [/^\/api\//, /^\/functions\//]` to Workbox PWA configuration and automatic stale Service Worker recovery so **Web Preview** loads the proxied article page instead of the dashboard shell.
* **Dedicated Middle Toolbar Hub & PIN Keyboard Fix (`src/components/dock/NavigationDock.tsx`, `src/components/kiosk/PinOverlay.tsx`, `src/App.tsx`):**
  * Isolated the Chores & Rewards Hub into a dedicated middle section of the Navigation Dock and fixed keyboard digit entry on the 4-digit PIN pad when multiple canvases are present.

---

## [0.4.8] - 2026-11-09

### RSS Reader Mode Image & SVG Fixes + Expanded 26-Feed Curated Directory
* **Reader Mode Full-Screen Image & SVG Overlay Fixes (`functions/api/reader.ts`, `src/components/common/InAppWebViewerModal.tsx`):**
  * Fixed an issue where Next.js `fill` images (`style="position:absolute;height:100%;width:100%;..."`) on shorter articles (e.g., on *The Verge*, *NASA*, and *GitHub Blog*) stretched across 100% of the Reader modal viewport and blocked scrolling.
  * Strips inline `style` attributes globally, promotes high-resolution `srcset` URLs over `data:` blur placeholders, removes unstyled inline `<svg>` icons and `<source>` tags, and cleans out author bio / follow popovers and NBC video playlist drawers.
  * Enforces `position: static !important; max-height: 520px; object-fit: contain;` on `.ambiently-reader-body img`.
* **Expanded 26-Feed Curated RSS Directory & Category Filters (`src/data/curatedFeeds.ts`, `src/components/widgets/WidgetSettingsModal.tsx`, `functions/api/rss.ts`):**
  * Expanded the built-in RSS feed directory from 8 to 26 live-verified feeds across 6 categories (`Featured`, `News`, `Tech`, `Science`, `Lifestyle`, `Sports & Finance`).
  * Added category filter pills and a quick search bar in the RSS Tile Settings modal, plus `<content>` / `<content:encoded>` snippet fallback in `/api/rss`.

---

## [0.4.7] - 2026-11-09

### Generic Household Sample Seeds & Settings Modal Navigation Polish
* **Generic Default Household Profiles (`src/services/db.ts`, `src/stores/useProfileStore.ts`, `src/store/choreStore.ts`):**
  * Replaced personal family names in default sample seeds with generic defaults (`Parent 1`, `Parent 2`, `Alex`, `Maya`).
  * Automatically migrates untouched legacy sample profiles in IndexedDB and strips untouched epoch-seeded legacy profiles during Supabase cloud pulls so sample names are never re-imported.
* **Settings Modal Tab Bar Layout Fix (`src/components/settings/SettingsModal.tsx`):**
  * Shortened the 5th tab label to `Household` and applied balanced flex sizing (`sm:flex-1 sm:px-2`) so the rightmost tab never clips against the right border of the modal.

---

## [0.4.6] - 2026-11-09

### Ambiently Chore & Reward Engine & Global Household Profiles
* **Global Household Profile & Avatar Engine (`src/stores/useProfileStore.ts`, `src/utils/avatarCompressor.ts`, `src/components/common/HouseholdProfileManager.tsx`):**
  * Promoted family profiles (`parent` and `kid` roles, calming low-arousal palette colors, and fallback icons) to a global system store shared across Chores and upcoming planners.
  * Added zero-dependency client-side avatar processing that center-crops and compresses uploaded photos to `256×256` WebP Data URLs synced via IndexedDB and Supabase Realtime.
* **Polymorphic Dual-View Chore & Reward UI (`src/components/widgets/ChoreWidget.tsx`, `src/components/chores/ChoreDashboardView.tsx`):**
  * **Compact Bento Tile (`variant="tile"`):** Household or Single-Profile scope, three collapsible accordions (`Today's Chores`, `Awaiting Parent Review`, `Completed Today`) with child sub-grouping, and a maximize button.
  * **Full-Screen Chore & Reward Hub (`variant="view"`):** 3-column dashboard accessible from the Navigation Dock with live pending-parent-action badges, profile point banks, daily/overdue/bounty chores, and the visual Reward Store.
* **Append-Only Audit Ledger, Midnight Rollover & Interactive Point Splitting (`src/store/choreStore.ts`, `src/utils/choreEngine.ts`, `src/components/chores/PointSplitModal.tsx`):**
  * Derives spendable `balance` and `lifetimePoints` from an immutable transaction ledger (`chore_completion`, `reward_redemption`, `manual_adjustment`, `reversion`).
  * Evaluates day boundaries automatically at `00:00:00` local time, locking past-day chores and applying per-chore overdue point policies (`full`, `half`, `zero`, `custom` %).
  * Supports interactive integer point splitting across kids for shared chores and Night-Mode-aware confetti celebrations.
* **Wishlist Pipeline, `/api/metadata` Scraper & Trophy Case (`functions/api/metadata.ts`, `src/components/chores/ProposeRewardModal.tsx`, `src/components/chores/TrophyCaseModal.tsx`):**
  * Extracts `og:title`, `og:image`, and `product:price:amount` from product URLs into a dedicated Proposals Tray (`needs_pricing`).
  * Archives fulfilled rewards into the child's Trophy Case with automatic annual pruning on calendar year rollover.
* **Unified 4-Digit Parent PIN Drawer & Kiosk Polish (`src/components/chores/ParentChoreDrawer.tsx`, `src/hooks/useIdleCursor.ts`, `src/components/settings/SettingsModal.tsx`):**
  * Added 5-tab parent drawer (Approvals with split rebalancing & *Approve All*, Wishlist Pricing Calculator, Redemptions, Audit Ledger & Bonus, and Chore Templates / Vacation Mode).
  * Fixed stationary mouse cursor visibility during Night Mode and simplified the Display & Kiosk settings panel.

---

## [0.4.5] - 2026-11-09

### Reader Mode & RSS Feed Full-Article Extraction Fixes
* **Full Article Preservation Against Readability Layout Pruning (`functions/api/reader.ts`):**
  * Fixed an issue where `@mozilla/readability` deleted `<article>` containers nested inside layout wrappers with `sidebar` modifier classes (such as Hugo Primer's `Layout--sidebarPosition-end` on *Tony's Tipbits*), which previously caused Reader Mode to show only the summary and copyright footer.
  * Added semantic `<article>` / `[itemprop="articleBody"]` and JSON-LD `articleBody` extraction fallbacks alongside Readability.
* **Restored Primary Reader & Web Proxy User-Agents (`functions/api/reader.ts`, `functions/api/web-proxy.ts`):**
  * Restored `Ambiently-Reader/1.0` and `Ambiently-Display/1.0` as the primary User-Agents and removed social crawler User-Agents from `web-proxy.ts` so feeds like BBC News and Today.com return full pages rather than link-preview stubs.
* **Direct Iframe Embedding & Rich Typography (`functions/_shared/fetchExternal.ts`, `src/components/common/InAppWebViewerModal.tsx`):**
  * Automatically detects when destination sites permit direct iframe embedding (no `X-Frame-Options` or `CSP frame-ancestors`) so **Web Preview** loads natively without proxy overhead, and added Reader Mode styles for Markdown tables, code blocks, and dividers.

---

## [0.4.4] - 2026-11-09

### Reader Mode & News Site Compatibility
* **Link Preview Fallback for Paywalled & Bot-Protected News Sites (`functions/api/reader.ts`, `functions/api/web-proxy.ts`):**
  * Added automated crawler fallback using whitelisted social link-preview headers (`facebookexternalhit/1.1`, `Slackbot-LinkExpanding 1.0`).
  * Resolves `403 Forbidden` anti-bot blocks on major news outlets (The New York Times, The Wall Street Journal, Bloomberg, etc.), allowing clean Reader Mode article extraction and web previews.

---

## [0.4.3] - 2026-11-09

### Kiosk In-App Web Viewing & Article Reader
* **Clean 'Reader Mode' Article Extractor (`functions/api/reader.ts`, `src/components/common/InAppWebViewerModal.tsx`):**
  * Added edge-powered article extraction powered by Mozilla Readability (`@mozilla/readability`) and DOM parsing (`linkedom`).
  * Formats clean headlines, byline/author, publication date, lead hero images, and formatted article text while stripping ads, scripts, and trackers.
  * Captures in-article link clicks to browse related articles directly inside reader mode without escaping kiosk mode.
* **Edge Web Proxy Fallback (`functions/api/web-proxy.ts`):**
  * Proxies target web pages server-side, stripping `X-Frame-Options` and `CSP frame-ancestors` headers that trigger browser iframe blocking (🚫) on sites like today.com, NYTimes, and CNN.
  * Injects `<base href="...">` for relative asset and stylesheet resolution, plus anti-frame-busting guards to protect kiosk display state.
* **Always-Pinned Chrome Controls (`src/components/common/InAppWebViewerModal.tsx`):**
  * Pinned top header bar with one-touch toggle pills (**📖 Reader View** / **🌐 Web Preview**), a reload button, and a prominent touch-friendly **✕ Close** button (with Esc shortcut) ensuring kiosk users are never locked out.

---

## [0.4.2] - 2026-11-09

### Calendar Trustworthiness & Feed Health
* **Fallback IANA Timezone Offset Resolution (`functions/api/ical.ts`):**
  * When third-party or school calendar feeds omit explicit `VTIMEZONE` blocks, standard IANA zone names are resolved via `Intl.DateTimeFormat` (`zoneFormatter`, `wallTimeInZoneToDate`).
  * Prevents events from being wrongly interpreted in server local time (UTC on Cloudflare Pages) and shifting on the display.
* **Ongoing & Multi-Day Event Retention (`functions/api/ical.ts`, `src/components/widgets/CalendarWidget.tsx`):**
  * Multi-day events and ongoing activities (vacations, conferences, week-long trips) remain visible while in progress across agenda and multi-day views until their actual end date.
* **Pasted Webpage URL Detection (`functions/api/ical.ts`):**
  * Checks for `BEGIN:VCALENDAR` in response payloads, returning a descriptive 422 HTTP response when an HTML calendar webpage URL was pasted instead of an `.ics` feed URL.
* **Live Feed Pre-Flight Testing (`src/services/feeds.ts`, `src/components/widgets/WidgetSettingsModal.tsx`):**
  * Testing newly entered calendar links verifies access and shows event count feedback before saving, with an "Add anyway" bypass if a feed is temporarily unreachable.
* **Feed Health Warning Banners (`src/services/feeds.ts`, `src/components/widgets/CalendarWidget.tsx`):**
  * Displays a non-intrusive warning banner at the top of the calendar widget if a feed fails to refresh, showing the error and how long ago it last succeeded.

---

## [0.4.1] - 2026-11-09

### Settings & Time Preferences
* **Clock Format (12h/24h) & Week Starts On (`src/utils/timePrefs.ts`, `src/components/settings/SettingsModal.tsx`):**
  * Added **Clock Format** (*Auto*, *12-hour*, *24-hour*) and **Week Starts On** (*Sunday*, *Monday*) options in Settings → Display & Kiosk.
  * Synchronized across all clock widgets, weather clock, world clock, and OLED night mode clock.
  * Synchronized across Calendar timeline hour gutter, agenda event timestamps, week grid header, and month view column alignment.
* **Per-Tile Error Boundary (`src/components/common/TileErrorBoundary.tsx`, `src/components/layout/Corkboard.tsx`):**
  * Wrapped canvas widgets in a React error boundary with auto-retry and manual retry button, preventing single-widget crashes from taking down the entire dashboard.

---

## [0.4.0] - 2026-11-08

### Kiosk Display & Window Management
* **In-App Web Viewer Window Frame (`src/components/common/InAppWebViewerModal.tsx`, `src/utils/linkHandler.ts`):**
  * When clicking external links (RSS articles, image banner URLs, guides) while in kiosk mode, Ambiently opens an in-app window frame modal instead of allowing the browser to spawn an uncloseable fullscreen window.
  * Features a touch-friendly **✕ Close** button, window title bar, domain badge, and keyboard `Escape` closing.
  * Includes a **Pop-out Window** button that opens pages with `popup=yes,width=1150,height=850` to force Edge into a floating window with native window chrome when an external window is desired.
* **Global Smart Link Interceptor (`src/App.tsx`):**
  * Automatically catches external HTTP/HTTPS link clicks anywhere across all widgets and modals without requiring widget-by-widget rewrites.
  * Bypasses internal routes, file downloads, and hash anchors.

---

## [0.3.29] - 2026-11-08

### Notes & Checklists
* **Uncheck Items on Duplicate Checklist Notes (`src/components/layout/Corkboard.tsx`, `src/components/widgets/StickyNotesWidget.tsx`):**
  * Duplicated notes now automatically reset all checklist item checkboxes to unchecked (`done: false`).
  * When choosing the "Edit" duplicate action, the Note Creator modal opens pre-populated with unchecked items.
  * Reset any markdown checkboxes (`- [x]`) in note content to unchecked (`- [ ]`).

### UI & Night Mode
* **Elevated Night Mode Overlay (`src/components/kiosk/NightMode.tsx`):**
  * Elevated the Night Mode dim overlay and OLED clock to layer `z-[70]`, covering the navigation dock and edge caret handle (`z-[65]`).
  * Tapping anywhere on the screen (including over the dock or caret) now wakes the dashboard cleanly without triggering navigation drawer peeks.
* **Muted Tap-to-Wake Badge & Edge Caret (`src/components/kiosk/NightMode.tsx`, `src/components/dock/NavigationDock.tsx`):**
  * Dimmed the "Night Mode (Tap to wake)" badge to ambient `opacity-35` with muted tones (`text-gray-500/80`, `text-blue-400/40`, `bg-black/60`).
  * Dimmed the hidden toolbar peek caret button to `opacity-30` with muted border and icon styling when Night Mode is active, preventing light bleed in dark rooms.

---

## [0.3.28] - 2026-11-08

### Security & Kiosk Lockdown
* **Full-Viewport Kiosk Blocker Curtain (`src/App.tsx`):**
  * Replaced the small top warning banner with a full-viewport modal barrier (`fixed inset-0 z-[9990] bg-black/95 backdrop-blur-2xl`) whenever fullscreen drops while Kid Lock is active.
  * Tapping anywhere outside the card or tapping the primary button immediately forces the browser back into full-screen display.
* **Parent PIN Challenge for Windowed Mode (`src/App.tsx`):**
  * Added an **"Enter Parent PIN to Unlock"** button on the blocker card. Entering the parent PIN sets `isUnlocked`, allowing parents to legitimately work in windowed mode or access settings.
  * Security automatically re-arms with `lockKiosk()` the moment the display returns to full-screen.
* **Keyboard Lock & Keydown Interception (`src/App.tsx`):**
  * Activated Chromium Keyboard Lock API on both `Escape` and `F11`.
  * Added global keydown interception for `Escape` and `F11` to challenge with the PIN overlay before the window can exit fullscreen.
* **Window Closure Prevention (`src/App.tsx`):**
  * Added a `beforeunload` listener while kiosk fullscreen lock is active to guard against accidental or unauthorized closing of the window/tab from the OS taskbar.

---

## [0.3.27] - 2026-11-08

### Security
* **Protected Phone Pairing & Plex Reauth (`src/App.tsx`, `src/components/dock/AmbientQuickMenu.tsx`):**
  * Enforced PIN challenge before opening the "Connect Phone (QR Code)" household sharing screen and Plex reauthentication dialog when PIN protection is active.
* **Email OTP PIN Reset (`src/components/kiosk/PinOverlay.tsx`):**
  * Removed the 4-second hold bypass button. Added **"Forgot PIN?"** with a secure 6-digit email OTP reset flow delivered to the authenticated account's email via `signInWithOtp`.
* **Cross-Board Data Isolation (`src/services/supabase.ts`, `src/store/dashboardStore.ts`):**
  * Tracked the board owner's ID in `ambiently_local_board`. When accepting an invite or switching accounts, the device replaces its local board rather than merging private notes into the shared board.

### Bug Fixes
* **PWA Offline Boot Caching (`vite.config.ts`):**
  * Fixed glob pattern in `vite-plugin-pwa` so compiled application scripts and stylesheets are properly precached in the service worker, eliminating offline blank screens.
* **Preserved Canvas Themes & Photo Lists in Realtime (`src/services/syncMerge.ts`, `src/services/supabase.ts`):**
  * Ensured canvas appearance changes mark settings dirty and incoming Realtime updates preserve local photo frame lists and canvas wallpapers.
* **Concurrent Settings Resolution (`src/services/supabase.ts`):**
  * Tracked `settings_updated_at` to prevent concurrent board edits from overwriting each other's settings.

### Performance & Database
* **Eliminated Redundant Full-Board Re-downloads (`src/services/supabase.ts`):**
  * Normalized stored timestamp comparisons to prevent false-positive revisions on polling.
  * Stopped unconditional board downloads on periodic token refresh events.
* **Statement-Level Touch Triggers (`supabase/migrations/20261109_touch_board_once_per_save.sql`, `supabase/schema.sql`):**
  * Converted the board `updated_at` touch trigger to fire once per statement rather than once per row, reducing database block reads by ~30%.

---

## [0.3.26] - 2026-11-08

### Security & Hardening
* **Edge SSRF Hardening (`functions/_shared/fetchExternal.ts`, `functions/api/*`):**
  * Hardened calendar (`/api/ical`), RSS (`/api/rss`), Google Photos (`/api/gphotos`), and Google Drive (`/api/gdrive`) edge functions with strict target validation.
  * Blocked private/internal IPv4 ranges, IPv6 literals, cloud metadata endpoints (`169.254.x.x`), decimal/hex IP encodings, and local network TLDs (`.local`, `.internal`, `.lan`, `localhost`).
  * Enforced per-hop URL validation on redirects (up to 5 hops) and added response download size and timeout cutoffs (5 MB for RSS, 15 MB for calendars, 10 MB for Google Photos/Drive).
  * Restricted cross-site execution (`Sec-Fetch-Site: cross-site`) and removed wildcard CORS headers.
* **Production Security Headers (`public/_headers`):**
  * Configured Content-Security-Policy (`script-src 'self'`), `Strict-Transport-Security: max-age=31536000`, `object-src 'none'`, and restricted `Permissions-Policy` across Cloudflare Pages deployments.
* **Media Embed Sandboxing (`src/components/widgets/MediaEmbedWidget.tsx`):**
  * Sandboxed embedded iframes with restricted permissions and enforced `https://` protocols for custom URLs.

### Performance & Database
* **Zero-IO Board Limit Triggers (`supabase/schema.sql`, `supabase/migrations/20261108_board_limit_every_write.sql`):**
  * Replaced disk-heavy full-tuple TOAST scans with per-column `pg_column_size` inspection via `private.row_size_expression`, allowing incremental quota enforcement without fetching large stored values off disk.
  * Restricted `strip_plex_tokens` triggers to only fire on writes to `settings` or `config` columns, preventing expensive regex searches on routine timestamp updates.
* **Vite Dev Server Parity (`vite.config.ts`):**
  * Replaced ~470 lines of mock server endpoints with an SSR module loader that runs the actual Cloudflare Pages functions directly in local development.

---

## [0.3.25] - 2026-11-08

### Added
* **User-Facing Sync Refusal Alerts (`src/components/common/SyncRefusedBanner.tsx`, `src/services/syncRefusal.ts`, `src/hooks/useSyncRefusal.ts`):**
  * Added `SyncRefusedBanner` that appears at the bottom of the screen (dock-aware and hidden during night mode) whenever the cloud refuses writes due to board size limits (`board_full`).
  * Provides an inline 1-click **"Try again"** button and informs users that changes remain safely saved locally on their device.
  * Updated `MobileCompanion` to switch its sync pill badge from `"Synced"` to `"Not syncing"` while changes are refused.

### Improved
* **Zero-Payload Cloud Tombstones & Priority Deletions (`src/services/supabase.ts`):**
  * Soft-deleted widgets and notes are now sent with empty configurations (`{}`) and empty contents (`""`), immediately releasing database quota rather than holding stored space for 30 days.
  * Reordered cloud synchronization to push deletions first before additions and edits, ensuring capacity is reclaimed on full boards first.
  * Expanded chunked upsert retry logic to fall back to single-row pushes across tabs, widgets, and notes, skipping refused items while letting all other changes sync cleanly.

---

## [0.3.24] - 2026-11-08

### Added
* **Smart Timed Note Duplication & Quick Time-Shift Pills (`src/components/layout/Corkboard.tsx`, `src/components/widgets/StickyNotesWidget.tsx`):**
  * Clicking **Duplicate Note** on a note with an expiration/reminder timestamp now defaults to incrementing the duplicated note's date by **+1 day** (`+1d` badge) while preserving its exact local time of day.
  * Added an inline **Duplicate Time Shift** pill bar (`+1d`, `+1w`, `Same`, `Edit`) directly in the note context menu whenever a note has a timestamp, allowing 1-click shifts or opening the Note Modal pre-filled with the copy (`Edit`).
  * Added a 1-click **Duplicate (`Copy`)** button to note cards inside the `StickyNotesWidget` tile.

---

## [0.3.23] - 2026-11-07

### Performance
* **89 KB Main Bundle Size Reduction (`src/data/version.ts`, `src/components/dock/AmbientQuickMenu.tsx`, `src/components/settings/SettingsModal.tsx`, `src/components/mobile/MobileCompanion.tsx`):**
  * Extracted `APP_VERSION` into a dedicated module (`src/data/version.ts`) so importing the version string no longer pulls the 80 KB release history array (`RELEASES`) into the main bundle.
  * Lazy-loaded `ChangelogModal` (`80.36 kB` chunk) and `ShareBoardModal` (`13.05 kB` chunk) on demand, reducing `index.js` from `433.52 kB` to `344.49 kB`.
* **Cached `Intl.DateTimeFormat` Instances & Idle Timer Elimination (`src/components/widgets/WorldClockWidget.tsx`, `src/components/widgets/CountdownWidget.tsx`, `src/components/dock/AmbientQuickMenu.tsx`, `src/components/kiosk/NightMode.tsx`):**
  * Cached `Intl.DateTimeFormat` formatters and validated IANA timezone strings in module-level `Map` caches, eliminating 54,000+ ICU object allocations per hour during 1-second clock ticks.
  * Added visibility-aware timer sleeping to `WorldClockWidget` and `CountdownWidget`.
  * Stopped hidden 1-second background timers in `AmbientQuickMenu` when closed and in `NightMode` when using the dim overlay style.
* **15-Minute Weather & RSS Caching Across Canvas Rotations (`src/services/weather.ts`, `src/services/feeds.ts`):**
  * Added 15-minute TTL in-memory + `localStorage` fallback caching to `fetchWeatherData` and `fetchRssFeed` so canvas carousel switches render weather and news feeds in 0ms without firing redundant network requests every 30 seconds.
* **LocalStorage Cache Pruning & Local Photo Blob Reclamation (`src/services/feeds.ts`, `src/services/photos.ts`):**
  * Automatically swept stale `ambiently_cal_cache_*`, `ambiently_weather_cache_*`, and `ambiently_rss_cache_*` keys from `localStorage`.
  * Tracked and revoked previous `blob:` ObjectURLs via `URL.revokeObjectURL()` whenever rescanning local photo directories.

---

## [0.3.22] - 2026-11-07

### Added
* **Automatic Tombstone Garbage Collection (`src/services/db.ts`, `src/services/supabase.ts`, `src/store/dashboardStore.ts`):**
  * Added `purgeOldTombstones(30)` to permanently purge soft-deleted tabs, widgets, and notes older than 30 days from local IndexedDB on startup.
  * Added non-blocking automatic deletion of 30-day-old soft-deleted rows in Supabase Cloud during sync, preventing database bloat.
* **Photo Cache Storage LRU Cap (`src/services/photos.ts`):**
  * Capped offline `CacheStorage` (`ambiently-photo-cache-v1`) to 50 items with automatic eviction of oldest requests, preventing unbounded disk cache growth.
* **Photo Focal Point Memory Cap (`src/components/widgets/PhotoFrameWidget.tsx`):**
  * Implemented bounded LRU caching for detected facial and focal point coordinates (`MAX_FOCAL_CACHE_ENTRIES = 250`), keeping memory strictly flat on 24/7 displays.

### Performance
* **Visibility-Aware Sleeping & Timer Optimization (`src/App.tsx`, `src/components/widgets/*`):**
  * Increased night mode schedule check interval from 5 seconds to 30 seconds, eliminating 83% of schedule interrupts.
  * Paused clock tick intervals in `ClockWidget` and `ClockWeatherWidget` when the display or tab is hidden, resuming immediately on screen wake. Reduced tick frequency when seconds are not displayed.
  * Paused background polling in `WeatherWidget`, `ClockWeatherWidget`, `RssWidget`, `CalendarWidget`, and `QuotesWidget` when the document is hidden.
* **Desktop Bundle Code-Splitting (`src/App.tsx`):**
  * Code-split `MobileCompanion` into an on-demand chunk, shaving ~20 KB off the initial bundle for wall displays and desktop screens.

---

## [0.3.21] - 2026-11-07

### Added
* **Two-Option Sign-Out Dialog (`src/components/settings/SettingsModal.tsx`):**
  * Added a confirmation decision dialog when signing out of Cloud Sync, providing two distinct workflows:
    * **Keep Local Board (Offline):** Disconnects cloud sync and session, preserving all current widgets, notes, and photos locally.
    * **Wipe & Clean Slate (Reset):** Signs out and purges IndexedDB databases, browser caches, and storage, returning the machine to a factory-fresh dashboard.

### Fixed
* **Pure Config Cloud Sync & Catalog Stripping (`src/services/supabase.ts`):**
  * Completely removed photo catalog arrays (`customPhotos` and `commonPhotos`) from the Supabase cloud sync payload, keeping database payloads strictly under 5 KB and executing backups in milliseconds.
  * Preserved local Dexie photo collections during cloud pulls, ensuring remote config sync never overwrites or empties locally scanned photo libraries.
* **Plex Total Photo Count Probe & Smart Section Picker (`src/services/plex.ts`, `src/components/photos/PhotoSourcesModal.tsx`):**
  * Fixed Plex pagination probe query (`Container-Size=1`) so Plex Media Server computes and returns the actual total photo count instead of returning 0.
  * Configured library dropdowns to automatically detect and pre-select photo libraries (`📷 Photo`) by default.

---

## [0.3.20] - 2026-11-07

### Fixed
* **Cloud Backup Payload Capping & Statement Timeout Prevention (`src/services/supabase.ts`):**
  * Sliced `customPhotos` on widgets and `commonPhotos` in settings to 250 items in the cloud JSON sync payload, reducing payload sizes from multi-megabyte blobs to ~50 KB and completely preventing PostgreSQL `statement_timeout` (8000ms) errors.
  * Chunked widget upserts into small batches of 5 with an automatic single-item fallback retry, ensuring individual large widgets cannot abort the entire backup transaction.
  * Chunked note upserts into batches of 25.
* **Supabase Disk IO & Memory Commitment Optimization (`supabase/migrations/20261107_optimize_disk_io.sql`):**
  * Provided an idempotent SQL migration replacing heavy 5-table sequential detoasting scans (`pg_column_size`) with an in-memory batch size validation check (`< 5 MB`), stabilizing memory commitment and preventing compute restarts.

---

## [0.3.19] - 2026-11-07

### Fixed
* **Shared Photos Settings Layout & Clean Card Separation (`src/components/settings/SettingsModal.tsx`):**
  * Fixed an issue where the "Show Date Taken by Default" toggle was nested inside the single-line flexbox container of `Current Shared Source`, causing the toggle card to be cramped and lopsided.
  * Separated into an independent, full-width card with theme-consistent blue accenting (`text-blue-400`, `bg-blue-600`).
* **Sleek Photo Date Taken Typography & Ambient Layout (`src/components/widgets/PhotoFrameWidget.tsx`):**
  * Replaced the boxy emerald monospace badge with an integrated ambient bullet separator (`(1/150) · Aug 15, 2023`) in soft `text-gray-300 font-normal`.
  * Moved clean picture mode date badge to a minimal, translucent glass pill in the bottom-right corner.
  * Cleaned up Mosaic 2x2 grid captions by placing date as a soft subtitle underneath the photo title.
  * Filtered out raw 4-digit numeric years from Plex photographer attributions (`Photo: 2024`).

---

## [0.3.18] - 2026-11-07

### Added
* **Photo Capture Date Taken Option (`src/components/widgets/PhotoFrameWidget.tsx`, `src/components/widgets/WidgetSettingsModal.tsx`, `src/components/layout/Corkboard.tsx`, `src/components/settings/SettingsModal.tsx`, `src/services/photos.ts`):**
  * Added a dedicated **Show Date Taken** toggle in Photo Frame Tile Settings, allowing users to show or hide capture dates for each photo.
  * Added a quick-toggle option directly in the canvas right-click context menu (`Date Taken: ON / OFF`) for instant one-click toggling.
  * Added `Show Date Taken by Default` in the Shared Photos settings tab to control the baseline display state across shared board frames.
  * Displayed capture dates across all photo display styles:
    * **Ken Burns**: Shown in the ambient header pill with a calendar badge, or as a corner timestamp in clean picture mode.
    * **Mosaic Grid**: Shown in each quadrant's caption overlay or as a corner timestamp.
    * **Polaroid**: Rendered handwritten on the bottom margin of polaroid prints.
    * **Filmstrip**: Displayed on the centered active photo.
  * Added `formatPhotoDate` helper to parse Plex EXIF timeline dates (`YYYY-MM-DD`), timestamps, and localized strings into human-readable date formats (e.g., `Aug 15, 2023`).
* **Photo Count Visibility in Photo Sources Hub (`src/components/photos/PhotoSourcesModal.tsx`):**
  * Added an emerald photo count badge (`📷 X photos loaded`) in the Photo Sources modal header.
  * Added a live server-side count indicator beside the Plex library dropdown (e.g. `4,521 photos on server`).
  * Added an Active Configured Library Banner to both Plex and Local tabs showing current library name and loaded photo counts.
  * Added a persistent scan completion banner with checkmark and photo count badge (`Scan Complete: Plex sync complete (X photos loaded)!`).
  * Updated streaming buttons to show total server counts: `Stream Entire Library (X Photos)`.

### Fixed
* **Full Plex Library Scan Pagination (`src/services/plex.ts`):**
  * Removed artificial 100-photo cutoff when querying `/all?type=13` on Plex Media Server sections.
  * Implemented container pagination in chunks of 250 (`X-Plex-Container-Start` and `X-Plex-Container-Size`) until all photos are retrieved, streaming batches progressively into the dashboard.

---

## [0.3.17] - 2026-11-07

### Fixed
* **Supabase Disk IO Budget & Burst Credit Preservation (`src/App.tsx`, `src/services/supabase.ts`, `supabase/schema.sql`):**
  * **Smart Realtime & Visibility Polling:** Replaced aggressive unconditional 60s full-table polling with smart revision polling that pauses when tabs are hidden, backs off to 10 minutes when Realtime WebSockets are connected, and checks lightweight `dashboards.updated_at` timestamps (1 row, 1 column, 20 bytes) before querying tables.
  * **Strict Push Deduplication:** Fixed a timestamp comparison bug (`>= remoteTime` changed to `> remoteTime`) in `pushToCloud()`. Only records that are genuinely new or newer locally are pushed to PostgreSQL, reducing write operations by 95%+.
  * **In-Memory Target Cache:** Added a 3-minute in-memory cache for `resolveActiveDashboardId` to eliminate repeated `dashboard_members` and `dashboards` queries on every sync cycle.
  * **Database Composite Indexes & Triggers:** Added `(dashboard_id, updated_at desc)` composite indexes, an automatic `touch_dashboard_updated_at` trigger across tabs/widgets/notes, and replaced expensive 5-table detoasting scans in `private.check_board_limits()` with an in-memory batch size guard.

---

## [0.3.7] - 2026-11-06

### Fixed
* **Plex Nested Subfolder & PhotoAlbum Traversal (`src/services/plex.ts`):**
  * Fixed an issue where selecting a parent folder in Plex (such as `Photos / Personal`) only loaded the loose photos directly inside that folder and skipped nested year/event subfolders (`2011`–`2024`).
  * Diagnosed that Plex Media Server returns nested folders and photo albums (`type: "photoalbum"`) inside `MediaContainer.Metadata` rather than `MediaContainer.Directory`.
  * Added `getContainerEntries()`, `isPlexDirectoryItem()`, and `getPlexDirectoryTargetKey()` so recursive breadth-first traversal (up to 15 levels deep) inspects both `Directory` and `Metadata` arrays, automatically resolves `/children` paths, and discovers all thousands of nested photos.
  * Increased batch metadata enrichment size from 25 to 50 items per request for faster scanning of large libraries.
* **Mobile Settings & Photo Sources Tab Visibility (`src/components/settings/SettingsModal.tsx`, `src/components/photos/PhotoSourcesModal.tsx`):**
  * Replaced hidden horizontal scrolling (`overflow-x-auto no-scrollbar`) on mobile viewports with a responsive `grid-cols-5` (Settings) and `grid-cols-4` (Photo Sources) icon + label layout so every settings tab (**Canvases**, **Display**, **Photos**, **Sync**, **Security**) is immediately apparent at a glance without scrolling.

---

## [0.3.6] - 2026-11-06

### Added
* **Multi-Display Local Folder Notice & Plex Guidance (`src/components/photos/PhotoSourcesModal.tsx`):**
  * Added a prominent informational notice to the Local Folder photo source settings explaining that browser-sandboxed local PC and mapped NAS folders are restricted to the local device and cannot be read across secondary synchronized displays.
  * Added 1-click tab switching to Plex Media Server to guide users towards streaming NAS photos to multiple household kiosks and companion screens.

### Fixed
* **Night Mode Command Center Floating Panel Dismissal (`src/components/dock/AmbientQuickMenu.tsx`, `src/components/dock/NavigationDock.tsx`):**
  * Fixed an orphaned UI state bug where clicking the Night Mode card in the Ambient Command Hub floating HUD collapsed the navigation toolbar but left the command center panel stranded open over the dimmed night screen.
  * Added immediate `onClose()` on Night Mode toggle and enforced automatic closure of quick menus and organize popovers whenever Night Mode activates.

---

## [0.3.5] - 2026-11-06

### Security
* **Resolved PostgreSQL RLS Infinite Recursion (`supabase/schema.sql`):**
  * Moved all cross-table authorization checks into a dedicated `private` Postgres schema with `SECURITY DEFINER` functions (`can_read_dashboard`, `owns_dashboard`, `can_edit_dashboard`, `dashboard_owner`, `is_me`) and locked empty `search_path = ''`.
  * Completely eliminated the circular policy evaluation between `dashboards` and `dashboard_members` that previously caused PostgreSQL to halt with `infinite recursion detected in policy`.
* **Explicit Invitation Consent & Hijack Prevention (`src/services/supabase.ts`, `src/components/settings/ShareBoardModal.tsx`):**
  * Added `accepted_at` timestamp column to `dashboard_members`. Adding an email to household members now creates an unaccepted invitation granting zero access to the board.
  * Prevented silent dashboard hijacking: `resolveActiveDashboardId` now ignores unaccepted invitations (`accepted_at is not null`), ensuring external users cannot pull someone else's device onto their board without explicit consent.
* **Interactive Board Invitations UI (`src/components/settings/ShareBoardModal.tsx`):**
  * Added **Board Invitations** management in the Sync & Backup settings showing inviting owners, board titles, and explicit **Accept**, **Decline**, and **Leave** buttons.
* **Multi-User Composite Primary Keys (`supabase/schema.sql`):**
  * Changed primary keys for `tabs`, `widgets`, and `notes` to composite `(dashboard_id, id)` so multiple accounts can sync default IDs without primary key collision errors.
* **SQL LIKE Wildcard Leak Fix (`src/services/supabase.ts`):**
  * Replaced `.ilike('email', ...)` with exact lower-case `.eq('email', ...)` to prevent `_` and `%` wildcard characters from unintentionally matching user emails.
* **Least Privilege Grants & Realtime Hygiene (`supabase/schema.sql`):**
  * Revoked all table permissions from `anon` and `PUBLIC`, prevented table `TRUNCATE` from authenticated users, and restricted member updates strictly to `accepted_at`.
  * Dropped `dashboards` and `dashboard_members` from the `supabase_realtime` publication since client devices only listen to `tabs`, `widgets`, and `notes`.
* **Security Verification Audit Script (`supabase/security-check.sql`):**
  * Added a comprehensive read-only SQL script that verifies 13 RLS and grant invariants and flags any un-cleared Plex tokens or open permissions.

---

## [0.3.4] - 2026-11-06

### Fixed
* **Night Mode Initialization Race Condition (`src/App.tsx`):**
  * Prevented uninitialized default settings from overwriting Dexie and syncing to Supabase when a user reloads the app during night schedule hours (between 22:00 and 07:00).
  * Added `if (!isInitialized || settings.nightScheduleEnabled === false) return;` guard to guarantee local storage settings are loaded first.
* **Atom RSS Feed Crash (`functions/api/rss.ts`):**
  * Handled typed Atom title and summary elements (e.g. `<title type="html">` or numeric nodes) parsing as objects by extracting plain text via `textOf()`, fixing HTTP 500 crashes on Atom feeds like The Verge.
* **Recurring Calendar Event Disappearance & Overrides (`functions/api/ical.ts`):**
  * Fast-forwarded repeating event calculation using `iterator.fromUnixTime()` to bypass past occurrences up to a 20,000 occurrence cap, preventing daily events older than 10 months from vanishing.
  * Correctly incorporated recurrence exceptions/rescheduled instances (`RECURRENCE-ID`) and dropped `STATUS:CANCELLED` instances.
* **Calendar Cache Resilience (`src/services/feeds.ts`):**
  * Retained previously cached events when a single calendar feed fails or times out, preventing the calendar widget from turning blank during temporary network outages.
* **Midnight Event Boundary (`src/components/widgets/CalendarWidget.tsx`):**
  * Fixed midnight-ending events (00:00:00) so they do not spill over and duplicate onto the following day.
* **Canvas Auto-Rotation & Timer Reset (`src/App.tsx`, `src/store/dashboardStore.ts`):**
  * Fixed canvas rotation timers resetting every 60 seconds on cloud refresh, applied the user-selected Rotation Interval setting, and introduced `rotateToTab()` to prevent automated switches from activating the 20-second manual interaction pause.
* **Empty Board Re-Seeding (`src/store/dashboardStore.ts`):**
  * Fixed store initialization logic so intentionally deleting all widgets or sticky notes leaves the board empty instead of restoring default demo widgets on reload.
* **Firefox & Safari Local Folder Picker (`src/services/photos.ts`):**
  * Corrected relative path depth handling so root-level images within picked directories are recognized alongside subdirectories across all browsers.

### Added
* **Automatic Night Schedule Switch (`src/components/settings/SettingsModal.tsx`, `src/types/dashboard.ts`):**
  * Added a user setting to enable or disable automatic night schedule dimming.
  * Preserved manual night mode overrides triggered outside schedule hours until tapped.

---

## [0.3.3] - 2026-11-06

### Security
* **Zero-Trust Security Architecture & Complete Removal of Public QR/Invite Codes (`supabase/schema.sql`, `src/services/supabase.ts`, `src/components/settings/ShareBoardModal.tsx`):**
  * **Removed Unauthenticated Invite Codes & Session Token QR Links:** Completely eliminated public 6-character `invite_code` sharing (`?join=CODE`) and raw session token QR URLs (`#access_token=...`) so no anonymous visitor or stolen link can ever read or modify a dashboard.
  * **Zero-Trust Authenticated RLS Policies (`supabase/schema.sql`):** Replaced `invite_code is not null` public policies with strict `to authenticated` PostgreSQL Row-Level Security policies. Access to `dashboards`, `tabs`, `widgets`, and `notes` now requires a cryptographically verified Supabase JWT matching either the board owner (`auth.uid() = user_id`) or an explicitly authorized household email (`lower(dashboard_members.email) = lower(auth.jwt()->>'email')`).
  * **Verified Household Email Accesslist (`ShareBoardModal.tsx`):** Replaced the QR/join code modal with an authenticated Household Email Accesslist where owners can authorize or revoke specific family emails (e.g., spouse/partner) who sign in via Email OTP verification.
  * **Local Kiosk PIN Isolation:** Stripped `pinHash` before pushing settings to Supabase Cloud (`pushToCloud`) so device kiosk PIN hashes remain strictly local.
  * **Serverless Proxy SSRF & Private Cache Hardening (`functions/api/ical.ts`, `rss.ts`, `gphotos.ts`, `gdrive.ts`):** Changed `/api/ical` response headers from `Cache-Control: public` to `Cache-Control: private, no-store` so private calendars are never cached on public CDN edge nodes, and added strict HTTPS protocol and SSRF private-IP/host validation across all 4 Cloudflare Pages Functions.

---

## [0.3.2] - 2026-11-06

### Added
* **Local Folder Subdirectory Multi-Select & Year Presets (`src/services/photos.ts`, `src/components/photos/PhotoSourcesModal.tsx`):**
  * **Interactive Subfolder Multi-Selection:** When picking a parent folder containing decades of archived photos (e.g. `media\personal\2011`, `media\personal\2012` ... `media\personal\2020`), Ambiently now immediately detects all subdirectories and opens an interactive subfolder selection checklist.
  * **1-Click "Last 5 Years" & "Last 3 Years" Presets:** Automatically detects year-formatted folders (e.g. `2020`–`2024`) and selects the 5 or 3 most recent years with a single click, allowing users with 20+ years of photos to effortlessly isolate recent years.
  * **Search & Subdirectory Filtering:** Added instant search filtering to quickly locate specific years or events within large photo collections.
  * **Selective Folder Scanning:** Scans only the checked subdirectories (`scanSelectedSubfolders`), creating clean labeled folder entries in the selection list and avoiding unwanted historical archives.

### Security
* **Strict Realtime Isolation & Private Calendar Protection (`src/App.tsx`, `src/services/supabase.ts`, `src/components/settings/ShareBoardModal.tsx`):**
  * **Eliminated Unauthenticated Realtime Broadcast Leak:** Prevented unauthenticated visitors on the root domain (`https://dashboard.trinhism.com/`) from subscribing to global Supabase Realtime `postgres_changes` events. Previously, `subscribeToRealtimeBoard('default', ...)` subscribed to unfiltered `widgets`, `notes`, and `tabs` changes on boot, allowing live dashboard pushes to leak across open anonymous sessions.
  * **Dashboard-Scoped Realtime Filters:** Enforced explicit `filter: dashboard_id=eq.${boardId}` and payload `dashboard_id` verification on all Realtime channels, and disabled Realtime completely unless the user is authenticated or has explicitly joined a board via invite code.
  * **Owner-Only Private Calendar Feeds:** Added `sanitizeWidgetForGuest` to strip private Google/Apple/Outlook `.ics` calendar feed URLs whenever syncing widgets to unauthenticated guest devices joined via code.
  * **Clipboard Session Token Guard & Invite Code Reset:** Prevented the Share Board modal from copying raw Supabase `access_token` / `refresh_token` hashes to the clipboard, and added a 1-click **Reset Code** button (`rotateInviteCode`) to revoke old invite codes immediately.

### Fixed
* **Plex High-Resolution & Direct Play Photo Streaming (`src/services/plex.ts`, `src/services/photos.ts`):**
  * **Eliminated Blurry Plex Photos:** Diagnosed the root cause of blurry Plex photos—Plex folder listings omit the `Media[0].Part[0].key` in directory responses, causing image URLs to fall back to Plex's tiny pre-rendered thumbnails (`item.thumb`, ~256x256), which were then upscaled (`upscale=1`) to 1080p, resulting in heavily pixelated and blurry images.
  * **Direct Play Full Camera Resolution:** For all standard web image formats (JPEG, PNG, WebP), `PhotoItem.url` now directly streams the original uncompressed image file via `${cleanUri}${partKey}?X-Plex-Token=...`. Photos display with 100% native camera sensor fidelity with zero compression artifacts and zero CPU transcoding load on the Plex server.
  * **4K Transcoding & Upscaling Guard:** Upgraded transcode bounds from 1080p to full 4K UHD (`3840x2160`), enabled near-lossless JPEG quality (`quality=95`), and disabled upscaling (`upscale=0`) so images are never artificially stretched beyond their native pixels.
  * **Batch Metadata Enrichment (`enrichPlexPhotoItemsWithParts`):** When traversing folders or section listings where Plex omits `Media` parts, Ambiently now automatically batch-resolves full item metadata (`/library/metadata/{ids}?includeDetails=1&checkFiles=1`) to ensure every photo is paired with its original media part key.
  * **RAW & HEIC Seamless Fallback:** For non-browser-native formats (e.g. iPhone HEIC/HEIF, DSLR RAW .CR2, .NEF, .ARW, .DNG), transcode converts them to pristine 4K JPEGs with direct stream as fallback.
  * **Transcoder URL Optimization (`src/services/photos.ts`):** `getOptimizedPhotoUrl` now dynamically tunes Plex `/photo/:/transcode` requests when loading tiny modal/picker previews (`<= 600px`), saving bandwidth while preserving full 4K resolution on smart-display widgets.

---

## [0.3.1] - 2026-11-06

### Fixed
* **Plex Recursive Photo Discovery & Deep Folder Traversal (`src/services/plex.ts`):**
  * Fixed Plex photo loading when parent directories are selected (e.g., `Photos > Personal > 2018 > pictures.jpg`). Previously, parent directories returned only child directory cards (`Old`, `Wallace Falls`, etc.) rather than the pictures inside them.
  * Implemented breadth-first recursive directory traversal (`getPlexPhotosFromSection`) that automatically explores child folders and sub-subfolders (up to 12 levels deep) to gather all leaf photo items.
  * Removed arbitrary photo limits: Plex photo scanning now supports **unlimited** photos (`maxPhotos = Infinity`) with live progress reporting, allowing users with 10,000+ photo libraries to load every picture.
  * Enhanced `getPlexSectionFolders` to discover immediate subdirectories (`depth: 1`) so users can optionally select specific subfolders (e.g. `Personal ❯ 2018`) directly from the dropdown.
* **Plex Image Transcode URL Resolution & Fallback (`src/services/plex.ts`, `src/components/widgets/PhotoFrameWidget.tsx`):**
  * Fixed Plex `/photo/:/transcode` target URLs: previously used `item.key` (`/library/metadata/{ratingKey}` which is an API endpoint), causing HTTP 400/500 transcode errors and triggering continuous photo cycling in `PhotoFrameWidget`.
  * Now properly resolves `item.Media[0].Part[0].key || item.thumb` as the transcode image resource.
  * Added `fallbackUrl` support pointing directly to the raw Part key on Plex Media Server (`${cleanUri}${partKey}?X-Plex-Token=...`).
  * Updated `PhotoFrameWidget` (Ken Burns, Mosaic, Polaroid, Filmstrip) to automatically fallback to `photo.fallbackUrl` on error before advancing, and added a guard to prevent runaway cycling if a remote server is unreachable.
* **Photo Sources Modal & Display (`src/components/photos/PhotoSourcesModal.tsx`):**
  * Added indented subfolder rendering in the folder dropdown (`↳ 📁 2018`) and updated source labels to reflect the full path (e.g. `Plex (Server - Photos / Personal / 2018)`).

---

## [0.3.0] - 2026-11-06

### Added
* **One-Tap Mobile Companion QR Pairing (`src/services/supabase.ts`, `src/components/settings/ShareBoardModal.tsx`):**
  * Added session token pairing to the QR code when logged in on desktop: encodes a secure auth transfer fragment (`#access_token=...&refresh_token=...`) so phone cameras instantly log in with zero typing required on mobile.
  * Prunes initial seeded starter template notes (*"Welcome to Ambiently"*, *"Weekly Essentials"*) and default placeholder widgets on first login so the phone cleanly mirrors the user's actual cloud dashboard.
* **Multi-Tier Household Roles: Admin vs Family/Kids Mode (`src/components/settings/ShareBoardModal.tsx`):**
  * Added dedicated pairing tabs in the Mobile Connect modal:
    * **Pair My Phone / Spouse (Admin)**: Full admin companion controls for managing boards, calendar feeds, Plex tokens, and cloud backups.
    * **Kids & Family (Safe Member Mode)**: Zero account or email required! Kids scan or enter a 6-character code on their phone or tablet to check off chores and add notes without admin access.
* **Two-Way Live Sync for Unauthenticated Family Members (`src/store/dashboardStore.ts`, `src/services/supabase.ts`):**
  * Allowed unauthenticated devices joined via invite code to push note updates (`pushNotesToJoinedBoard`), enabling kids to toggle checklist chores and add notes from their phones with instant live updates on the wall display.
  * Added wake-up re-sync for joined family members on mobile screen unlock.
* **Interactive Mobile Connection & Inline Cloud Activation (`src/components/mobile/MobileCompanion.tsx`, `src/components/settings/ShareBoardModal.tsx`):**
  * Replaced the dead-end unauthenticated QR box with an informative feature card explaining why Cloud Sync enables mobile control, including an embedded 1-step sign-in form directly in the modal.
  * Added an unconnected phone banner and interactive "Enter 6-Digit Join Code" modal in Mobile Companion, plus a live Household Member badge with 1-click disconnect.

---

## [0.2.9] - 2026-11-06

### Added
* **Multiple Plex Photo Library Discovery & Flexible Classification (`src/services/plex.ts`):**
  * Removed strict `d.type === 'photo'` filter from `getPlexPhotoLibraries`, expanding discovery to support all photo and personal media library types (`photo`, `photos`, `picture`, `pictures`, `image`, `photoalbum`, and `homevideo` / Personal Media / Other Videos).
  * Added `isLikelyPhotoLibrary` helper that inspects section types, scanner names (`Plex Photo Scanner`), agents, and title keywords.
  * Enhanced library response to include all available server library sections with categorized `optgroup` sections ("Photo & Personal Media Libraries" and "Other Server Libraries"), ensuring users with multiple photo collections or home video libraries can select from all of them.
* **Plex Subfolder & Album Drill-Down (`src/services/plex.ts`, `src/components/photos/PhotoSourcesModal.tsx`):**
  * Added `getPlexSectionFolders` to discover folders (`/library/sections/{id}/folder`) and albums (`/library/sections/{id}/all?type=14`) within any selected library section.
  * Added optional "Folder / Album" dropdown selector in the Plex tab, enabling users whose photos are organized into subfolders/albums within a single section (e.g. Vacation, Family, Holidays) to stream either a specific subfolder or the entire library.
  * Updated `getPlexPhotosFromSection` to support `folderOrAlbumKey`, with flattened `type=13` photo retrieval and fallback handling.
  * Added live scan indicator and a 1-click library refresh button to re-scan libraries on the connected server instantly.
* **Contextual Photo Source Display & Stale URL Prevention (`src/components/widgets/WidgetSettingsModal.tsx`, `src/store/dashboardStore.ts`):**
  * Resolved confusing UI where a previously configured Google Drive URL persisted and rendered underneath the Plex badge in the Widget Settings Modal and the "Make Shared" promotion card.
  * Implemented type-aware source rendering: displays `📺 Plex Media Server: [Library Name]` (amber) for Plex, `📁 Local Storage: [Folder Name]` (emerald) for Local, and reserves `🔗 [URL]` strictly for Web / Google Drive sources.
  * Automatically purges stale web URLs from `commonPhotoSourceUrl` and tile `sourceUrl` whenever switching to Plex, Local, or Curated sources.
* **Per-Widget vs Shared Board Library Scoping (`src/components/photos/PhotoSourcesModal.tsx`, `src/components/layout/Corkboard.tsx`, `src/components/mobile/MobileCompanion.tsx`):**
  * Updated the Photo Sources Modal footer toggle so users can explicitly choose between "Apply to all photo frames (Shared Board Library)" and "Apply to this widget only (Tile-Specific Album)".
  * Allows multiple photo widgets on the same or different boards to independently stream from distinct Plex libraries, albums, or local folders without overwriting other frames.

---

## [0.2.8] - 2026-11-06

### Improved
* **Standard 4-Character TV PIN Pairing (`src/services/plex.ts`):**
  * Removed `strong=true` parameter when requesting PINs from `https://plex.tv/api/v2/pins`, ensuring Plex generates a genuine 4-character TV link code (`[P][X][X][J]`) matching `plex.tv/link`.
  * Eliminated 25-character hash overflow that previously pushed the QR code and PIN container across card boundaries.
* **One-Tap QR Code Auto-Link (`src/components/photos/PhotoSourcesModal.tsx`, `src/services/plex.ts`):**
  * Upgraded QR code generator to encode `https://plex.tv/link?pin=CODE`, enabling phone cameras to scan and automatically pre-fill the PIN on Plex's pairing page without manual typing.
* **Refined Character Tile Layout & Actions (`src/components/photos/PhotoSourcesModal.tsx`):**
  * Rendered the PIN as four distinct, illuminated square monospace character tiles.
  * Added 1-click "Copy" button with checkmark feedback.
  * Added direct "Open plex.tv/link" action button and "New Code" refresh trigger with graceful waiting indicator.

---

## [0.2.7] - 2026-11-06

### Fixed
* **Multi-Device Last-Write-Wins (LWW) Timestamp Protection (`src/store/dashboardStore.ts`):**
  * Added timestamp comparisons on incoming Supabase Realtime WebSocket events (`syncRemoteWidgetChange`, `syncRemoteTabChange`, `syncRemoteNoteChange`).
  * If a remote event has an `updated_at` older than the local record in memory/Dexie, the stale event is ignored. This guarantees that moving a widget on Screen A is never stomped or reverted by delayed broadcasts from Screen B.
* **Non-Stomping Cloud Push (`src/services/supabase.ts`):**
  * In `pushToCloud`, remote timestamps (`updated_at`) are queried before performing upserts.
  * Only records that are newly created locally or have a timestamp newer than or equal to the remote record are included in the upsert batch, preventing an idle or lagging device from overwriting fresher edits in Supabase Cloud.
* **Timestamp-Aware Dexie Pull (`src/services/supabase.ts`):**
  * Replaced blind destructive `db.*.clear()` in `pullFromCloud` with non-destructive, timestamp-aware record merging.
  * Local modifications made prior to a background poll or wake sync are preserved.
  * Seeded default templates with epoch timestamps (`1970-01-01T00:00:00.000Z`) that do not exist in the cloud are safely cleaned up so second displays cleanly adopt the remote board without retaining unreferenced default widgets.
* **Active Canvas Preservation During Background Sync (`src/store/dashboardStore.ts`):**
  * Updated `initStore` to preserve the user's currently active canvas (`activeTabId`) if it remains valid, preventing background sync polls, auth updates, or display wakeups from resetting the user back to the home canvas.

---

## [0.2.6] - 2026-11-06

### Fixed
* **Supabase Table RLS Write Permissions for Widgets & Tabs (`supabase/schema.sql`):**
  * Fixed Row Level Security (RLS) policies on `public.tabs` and `public.widgets` which were previously defined as `FOR SELECT` only, blocking all client `INSERT`, `UPDATE`, and `UPSERT` operations with PostgreSQL 42501 RLS violations.
  * Added `FOR ALL USING (...) WITH CHECK (...)` policies to both `tabs` and `widgets` allowing authenticated users and dashboard editors to write, update, and persist new widgets (including Quotes, Countdowns, Calendars, and Custom Canvases).
* **Decoupled Foreign Key Constraint on Widgets (`supabase/schema.sql`):**
  * Removed strict `widgets_tab_id_fkey` constraint on `public.widgets.tab_id` to prevent foreign key rejections when synchronizing decoupled tabs and widgets across machines.
* **Strict Error Handling in Cloud Push & Pull (`src/services/supabase.ts`):**
  * Added explicit error checking on every Supabase upsert and query call, throwing on error instead of silently returning `{ success: true }`, ensuring any database or network issues are clearly surfaced to the user.
* **Full Mirror Cloud Restore (`src/services/supabase.ts`):**
  * Enhanced `pullFromCloud` to cleanly replace local Dexie store with cloud widgets and tabs upon restore, guaranteeing second machines accurately reflect the latest remote board without retaining unreferenced default widgets.

---

## [0.2.5] - 2026-11-06

### Added
* **Continuous Night Schedule Window Evaluation (`src/utils/nightMode.ts`, `src/App.tsx`):**
  * Replaced exact-minute check with continuous `isTimeInNightWindow()` evaluation, correctly handling schedules that cross midnight (e.g. `22:00` -> `07:00`).
  * Booting, reloading, or interacting with the kiosk at 23:30 or 03:00 reliably recognizes that it is within the active night schedule.
* **2-Minute Inactivity Wake Re-Engage (`src/App.tsx`):**
  * Waking the display during night mode temporarily disengages the overlay and begins an inactivity timer (defaulting to 2 minutes).
  * Active screen interactions (touches, clicks, keypresses) continuously reset and extend the 2-minute timer while in use.
  * Once idle for 2 minutes, if the current time is still within the night window, Night Mode seamlessly re-engages without requiring manual toggling.
  * At morning wake time (`07:00`), Night Mode automatically disengages for the day.
* **Configurable Wake Timeout Options in Settings (`src/components/settings/SettingsModal.tsx`, `src/types/dashboard.ts`):**
  * Added selectable wake timeout under **Settings → Kiosk & Ambient Display**: `1 min`, `2 mins (Default)`, `5 mins`, `10 mins`, or `Until Morning`.
* **Real-Time Cross-Device Auto-Sync (`src/services/supabase.ts`, `src/store/dashboardStore.ts`, `src/App.tsx`):**
  * Added 1.2-second debounced background auto-push to Supabase Cloud on any tile, note, canvas, or setting mutation.
  * Extended Supabase Realtime WebSocket subscription to listen for postgres changes on `widgets`, `tabs`, and `notes`, broadcasting changes to other devices in real time (< 1.5s).
  * Added initial cloud pull on startup, on-wake (`visibilitychange`) sync, and 60-second fallback polling for always-on wall displays.
* **12 New Canvas Icons (`src/data/canvasIcons.ts`, `src/components/dock/NavigationDock.tsx`, `src/components/dock/CreateCanvasModal.tsx`):**
  * Added `Utensils` (Kitchen), `ChefHat` (Cooking), `Briefcase` (Work), `GraduationCap` (School), `Dumbbell` (Fitness), `ShoppingCart` (Shopping), `Compass` (Travel), `Baby` (Family), `Gamepad2` (Gaming), `CloudSun` (Weather), `Lightbulb` (Ideas), and `Bell` (Alerts).

---

## [0.2.4] - 2026-11-06

### Added
* **Multi-Day Calendar Layout Choice — Timeline Grid vs. Chronological Cards (`src/components/widgets/CalendarWidget.tsx`):**
  * Added user-selectable layout toggle for 3-day and week calendar views: choose between a 24-Hour Timeline Grid (with hour lines, time gutter, and red current-time marker) or Chronological Cards (cards stacked in order of time).
  * Added 1-click `[ Cards | Timeline ]` toggle button directly in the calendar widget header and persistent preference in widget settings.
* **Mosaic Photo Widget with Ken Burns Zoom & Focus Interactivity (`src/components/widgets/PhotoWidget.tsx`):**
  * Added optional Ken Burns cinematic zoom and slow pan for Mosaic collage photo frames.
  * Added interactive click-to-focus on quadrants with smooth transition indicators.
* **Realtime App Version Update Detection & 1-Click Refresh Banner (`src/services/updateChecker.ts`, `src/components/common/UpdateNotificationBanner.tsx`):**
  * Built automatic version polling against `/version.json` and Service Worker status every 5 minutes and on screen wake.
  * Floating notification banner alerts users when a new version is published with a 1-click "Refresh Now" action.
  * Added dedicated refresh button in the navigation dock and settings system tab with notification badge when updates are ready.
* **Expanded OTP Verification (`src/services/supabase.ts`, `src/components/settings/SettingsModal.tsx`):**
  * Expanded OTP verification input to support 6 to 10 digit Supabase authentication codes alongside magic links.
* **Canvas Theme & Wallpaper Cloud Sync (`src/services/supabase.ts`, `src/store/dashboardStore.ts`):**
  * Preserved per-canvas themes, custom wallpaper URLs, and dim levels across Supabase Cloud sync.
* **PIN Lock Cleanup (`src/services/fileSync.ts`, `src/store/dashboardStore.ts`):**
  * Purged lingering PIN lock states during backup export, restore, and PIN disable.

---

## [0.2.3] - 2026-11-05

### Added
* **Card-based Day Columns for Calendar 3-Day & Week Views (`src/components/widgets/CalendarWidget.tsx`):**
  * Redesigned the 3-day and week view modes into clean, card-based day columns matching the readability and design language of Agenda and Month views.
  * Eliminated the cramped 24-hour vertical timeline grid, replacing it with chronologically stacked event cards (All-Day banners + timed events with start/end times, bold titles, locations, and calendar badges).
  * 3-Day View features full-width card columns with rich date headers, "Today" badge, event count pills, and detailed agenda cards.
  * Week View features a 7-column card layout with weekday headers, date pills, compact event cards, and horizontal scroll preservation on narrow viewports (`min-w-[560px]`).
  * Day column headers and event cards link directly to the interactive `selectedDayDetail` popup with full event details.
* **Light Mode & Daylight Theme Support in Calendar Modal (`src/components/widgets/CalendarWidget.tsx`):**
  * Added complete `isLight` theming across day column cards, borders, headers, and the `selectedDayDetail` agenda popup.

---

## [0.2.2] - 2026-11-05

### Added
* **Rich JSON-LD `@graph` Structured Data (`index.html`):**
  * Upgraded structured data to a multi-entity `@graph` combining `WebApplication` (with `featureList`, `softwareVersion`, `codeRepository`, `screenshot`, and `alternateName`) and `FAQPage` targeting long-tail smart display search queries.
* **Semantic Crawler & Screen-Reader Heading Hierarchy (`index.html`, `src/App.tsx`):**
  * Added an accessible `sr-only` `<header><h1>` in `App.tsx` so desktop and tablet views expose a primary `<h1>` heading to crawlers and screen readers.
  * Expanded `<noscript>` fallback in `index.html` with structured `<h1>`/`<h2>` feature breakdowns covering Multi-Canvas Corkboard, Unified iCal Calendars, Photo Frames, Local-First Persistence, and Kiosk Protection.
* **Core Web Vitals Code-Splitting (`vite.config.ts`, `src/App.tsx`):**
  * Converted heavy secondary modals (`SettingsModal`, `LocalBackupModal`, `AddWidgetModal`, `CreateCanvasModal`) to `React.lazy()` dynamic imports wrapped in `<Suspense>`.
  * Configured Rollup/Rolldown `manualChunks` to split `ical.js`, `@supabase`, `framer-motion`, `lucide-react`, and `dexie` into dedicated vendor bundles, eliminating Vite's >500 kB chunk warning and improving initial LCP/INP.
* **PWA Precache & Brand Asset Compression (`scripts/generate-icons.js`, `vite.config.ts`):**
  * Added `sharp` PNG palette compression (`compressionLevel: 9, palette: true`) across generated icons and Open Graph banners, cutting image weights by ~65%.
  * Removed duplicate `icon-192.png` and `icon-512.png` files and excluded `og-banner.png` and `/assets/*` from Workbox precaching.
  * Automated build-time synchronization of `sitemap.xml` `<lastmod>` and `index.html` `softwareVersion`.
* **Image Attributes & Crawl Hygiene (`public/robots.txt`, `SupportPanel.tsx`, `SettingsModal.tsx`, `ChangelogModal.tsx`, `MobileCompanion.tsx`):**
  * Added `Disallow: /*?join=` to `robots.txt` to prevent duplicate query-string indexing.
  * Added explicit `width`, `height`, and `loading="lazy"` attributes to UI and modal `<img>` elements.

---

## [0.2.1] - 2026-11-05

### Added
* **Persistent PC Auto-Sync Across Sessions (`fileSync.ts`, `LocalBackupModal.tsx`, `SettingsModal.tsx`, `App.tsx`):**
  * Stored `FileSystemFileHandle` inside IndexedDB so Ambiently automatically remembers your bound `ambiently-data.json` file across browser reloads without requiring folder browsing.
  * Added silent permission checks on startup via `queryPermission()`.
  * Added 1-click **Reconnect Auto-Sync** action when browser security policies require user re-authorization after reload.
  * Added real-time reactive `useFileSync()` hook with color-coded status badges (`Connected`, `Paused (Reloaded)`, `Unsupported`, `Optional`).
  * Added manual **Sync Now** button to force immediate snapshot writes to disk on demand.
  * Added clean **Disconnect** / **Unlink** buttons to release the file handle cleanly without altering the file on disk.
* **Queued Safe Writes & Debounced Snapshots (`fileSync.ts`, `dashboardStore.ts`):**
  * Implemented an in-memory queue for concurrent write requests, preventing `DOMException` file stream collisions when multiple widgets or notes are updated rapidly.
  * Debounced reactive store backup calls (400ms) to eliminate disk thrashing during rapid user interactions while guaranteeing the latest snapshot is always written.
* **Newsstand Canvas Icon (`canvasIcons.ts`, `NavigationDock.tsx`):**
  * Added a dedicated `Newspaper` / `Newsstand` icon option for news, briefing, and media canvas boards in canvas creation and settings modals.
* **SEO & Social Share Metadata (`index.html`, `public/robots.txt`, `public/sitemap.xml`, `vite.config.ts`):**
  * Added comprehensive Open Graph (`og:*`) and Twitter (`twitter:*`) cards pointing to 1200×630 `og-banner.png` for rich previews on Slack, Discord, and Twitter/X.
  * Added Schema.org `WebApplication` structured data (JSON-LD) and a semantic `<noscript>` crawler fallback.
  * Added static `robots.txt` and `sitemap.xml` files.
  * Dropped restrictive `maximum-scale=1.0` and `user-scalable=no` viewport flags to improve mobile accessibility (WCAG 1.4.4).
* **Comprehensive Documentation (`README.md`, `FEATURES.md`):**
  * Added dedicated **Local File PC Auto-Sync & Backup Architecture** guide detailing the 3-tier persistence model, offline guarantees, session persistence, and Dropbox/Google Drive/Synology sync folder synergy.

---

## [0.2.0] - 2026-11-05

### Added
* **Dual-Tier Light Theming & Daylight Canvases (`canvasThemes.ts`, `Corkboard.tsx`, `MobileCompanion.tsx`, `App.tsx`):**
  * Added 3 daylight canvas themes: **Daylight Dots** (`paper_dots`, crisp off-white stationery with soft slate dot matrix), **Warm Linen** (`warm_linen`, natural cream parchment with warm fiber grain), and **Studio White** (`minimal_light`, modern minimal light gray studio backdrop).
  * Automatically sets the root viewport background to light mode when a daylight canvas is active to eliminate dark border and transition flashes.
* **Per-Widget Theme Customization (`Corkboard.tsx`, `WidgetSettingsModal.tsx`, `types/dashboard.ts`):**
  * Added `themeMode?: 'auto' | 'light' | 'dark'` to widget configurations.
  * In `auto` mode, widgets dynamically inherit the board theme (light canvas -> light card, dark canvas -> dark card).
  * In `light` or `dark` mode, widgets override the canvas (e.g. crisp paper cards on photo or dark canvases, or dark cards on daylight boards).
  * Added **Card Appearance** 3-button selector directly into the right-click tile context menu and Tile Settings modal.
* **Widget Light Palette Refinements:**
  * Adapted Clock, Weather, Clock-Weather, World Clock, Calendar, Quotes, RSS, Countdown, TextBox, and Sticky Notes widgets with high-contrast slate typography, light card containers, and daylight forecast/calendar accents.
* **World Timezone Clock Grab-and-Sort Sorter (`WorldClockWidget.tsx`, `WidgetSettingsModal.tsx`, `Corkboard.tsx`, `MobileCompanion.tsx`):**
  * Added interactive drag-and-drop grab handles to reorder active timezone cities directly on the multi-city clock widget.
  * Added grab handles, drag-and-drop reordering, and precision move up/down controls (`▲`/`▼`) in Tile Settings.
  * Added 1-click Quick Sort presets: sort by GMT time offset (West to East), alphabetical (A-Z), and reverse order.
* **Mobile Companion Light Mode (`MobileCompanion.tsx`):**
  * Fully synchronized light styling for widget cards and inner renderers in the mobile companion stream.

---

## [0.1.24] - 2026-11-05

### Added
* **Adaptive RSS Typography & Multi-Column Layout (`RssWidget.tsx`, `WidgetSettingsModal.tsx`, `Corkboard.tsx`, `MobileCompanion.tsx`):**
  * Implemented responsive `ResizeObserver` container measurement that adaptively scales article typography across 4 sizing tiers (`sm`, `base`, `lg`, `xl`) to ensure high readability from small tiles to large wall displays and fullscreen kiosk mode.
  * Added responsive multi-column magazine grid: wide tiles (>= 580px) automatically flow into 2 columns, and fullscreen/widescreen displays (>= 1050px) flow into 3 columns.
  * Added article timestamps (`2h ago`, `Yesterday`, or formatted date).
  * Added a **Text Size & Readability** selector in Tile Settings (`Adaptive`, `Compact`, `Normal`, `Large`, `Jumbo`).
* **Dynamic README Release Badge (`README.md`):**
  * Switched static release badge to Shields.io's dynamic GitHub package.json badge integration so the README badge updates automatically on every release without manual intervention (#38).

---

## [0.1.23] - 2026-11-05

### Added
* **Sticky Note Toolbar Plus Badge (`NavigationDock.tsx`):**
  * Added a prominent amber badge with a `+` icon (`Plus` stroke `3`) to the **New Sticky Note** button in the navigation toolbar.
  * Harmonized micro-interactions (`group-hover:scale-105`) and styling to mirror the adjacent Add Widget Tile button.

---

## [0.1.22] - 2026-11-05

### Added
* **Granular Kid Protection & Kiosk Security Controls (`SettingsModal.tsx`, `Corkboard.tsx`, `NavigationDock.tsx`, `App.tsx`, `dashboardStore.ts`, `types/dashboard.ts`):**
  * Added independent "Lock Canvas Layout & Content" toggle (`lockCanvasEditing`) in both Security & System and Display & Navigation settings. Freezes widget tiles and sticky notes in place, disabling tile dragging, rotating, resizing, deleting, adding widgets/canvases, or auto-organizing. Interactive widgets and chore checklist checkboxes remain usable. Can be toggled independently with or without a PIN.
  * Added independent "Lock Fullscreen Kiosk Mode" toggle (`lockFullscreenKiosk`) that traps the Escape key, integrates the Chromium Keyboard Lock API (`navigator.keyboard.lock(['Escape'])`), blocks context menus, and auto-returns to fullscreen on touch/tap. Exiting fullscreen requires the parent PIN.
  * Added independent "Require PIN for Command Center Settings" toggle (`lockSettingsAccess`) to guard settings access.
  * Added visual lock indicators in the navigation dock and canvas empty state when canvas editing is locked.
* **Single Image & GIF Widget (`ImageWidget.tsx`, `MediaSearchModal.tsx`, `mediaSearch.ts`, `AddWidgetModal.tsx`, `WidgetSettingsModal.tsx`, `Corkboard.tsx`, `MobileCompanion.tsx`):**
  * Added dedicated Image & GIF tile widget with integrated GIPHY GIF & animated sticker search, Wikimedia Commons public domain image search, custom image URLs, and direct file upload.
  * Supports frameless transparent sticker mode, object-fit scaling (`contain`, `cover`, `fill`), optional captions, and click-through external hyperlinks.
* **Ambient Mouse Cursor Auto-Hide (`useIdleCursor.ts`, `index.css`, `SettingsModal.tsx`):**
  * Automatically hides the idle mouse cursor after 3 seconds of inactivity (customizable from 1 to 15s in settings), accelerated to 1.2s in Night Mode (`dim` and `oled_clock`), instantly restoring cursor visibility on mouse movement.

---

## [0.1.21] - 2026-11-04

### Fixed
* **Short & Concurrent Calendar Event Display (`CalendarWidget.tsx`):**
  * Eliminated vertical text squishing and clipping for 30-minute and short timed events in 3-Day and Week views.
  * Implemented adaptive inline single-row layout (`[Time] [Title]`) with vertical centering (`justify-center`) for events under 46px.
  * Increased grid `HOUR_HEIGHT` to `60px` (28px height per 30-minute event) to provide generous breathing room.
  * Prevented event locations from crowding and truncating the event title in 1-hour events (locations are rendered inline only when `height >= 75px`).
  * Added rich hover tooltips (`title` attribute) with complete summary, time range, and location across all timed event blocks.

---

## [0.1.13] - 2026-11-03

### Added
* **Shared Common Photo Library (`dashboardStore.ts`, `db.ts`, `types/dashboard.ts`, `SettingsModal.tsx`, `WidgetSettingsModal.tsx`, `Corkboard.tsx`, `MobileCompanion.tsx`):**
  * Added board-wide shared photo library allowing multiple photo widgets across boards to display from a single centralized photo album (Google Photos, Plex, Local Folders, or Curated Scenery).
  * Added segmented "Photo Library Scope" selector in Tile Settings (`Shared Board Library` vs `This Tile Only`), giving users granular control over whether a widget uses the shared album or an independent collection.
  * Added dedicated "Common Photo Library" configuration card in Board Settings for direct management of the board-wide photo album.
  * Added option in Photo Sources Modal to set any configured album as the common library for all photo frames with 1 click.
* **Toolbar Auto-Hide on Click-Off & Dynamic Pinning Eye State (`NavigationDock.tsx`, `AmbientQuickMenu.tsx`, `SettingsModal.tsx`):**
  * When the toolbar is hidden, clicking the edge handle peeks the dock open; clicking anywhere outside the dock or pressing Escape automatically re-hides it back to the edge.
  * Added dynamic eye icon indicator: shows crossed-out eye (`EyeOff`) when in auto-hide mode and open eye (`Eye`) when pinned. Clicking the crossed-out eye un-crosses it and pins the toolbar permanently open so it stops auto-hiding.
* **Google Photos Link Persistence & Restore in Sources Modal (`PhotoSourcesModal.tsx`, `Corkboard.tsx`, `MobileCompanion.tsx`):**
  * Fully pre-populates configured album URLs in the Google Photos & Web input textarea upon reopening sources modal.
  * Added currently active album banner displaying the saved link with a 1-click "Restore Link" action to prevent confusion when revisiting sources.

---

## [0.1.12] - 2026-11-03

### Fixed
* **Mobile Companion Viewport Layout & Tab Compression (`MobileCompanion.tsx`, `index.css`, `index.html`):**
  * Added `shrink-0`, `min-h-[44px]`, and `py-1.5` to the mobile tab switcher bar, preventing Flexbox from squashing the tab buttons and slicing off tab labels (`Family Board`, `Photos`).
  * Enforced `shrink-0` across the top mobile bar, filter selectors, note quick-add bar, and main stream container so headers and controls maintain their designed dimensions when scrolling long content streams.
  * Added cross-browser `.no-scrollbar` utility classes in `src/index.css` to hide horizontal scrollbars from eating up vertical space on mobile browsers.
  * Added `pt-[max(1rem,env(safe-area-inset-top))]` in `MobileCompanion.tsx` and `viewport-fit=cover` in `index.html` to prevent clipping under device notches, cutouts, and mobile browser URL bars.

---

## [0.1.11] - 2026-11-03

### Added
* **Hideable Navigation Toolbar (`NavigationDock.tsx`, `App.tsx`, `AmbientQuickMenu.tsx`, `SettingsModal.tsx`):**
  * Added off-screen sliding animation to hide the navigation toolbar for immersive full-screen smart-display and kiosk setups.
  * Added an unobtrusive edge restore handle with a directional chevron anchored at the dock's edge position for 1-click reveal.
  * Added keyboard shortcut `\` (backslash) and quick toggles in the dock utilities, Quick HUD menu, and Settings modal.
  * Automatically removed dock canvas padding when hidden, allowing widgets and notes to utilize 100% of the display edge-to-edge.
* **Snap-to-Grid Bento Alignment (`Corkboard.tsx`, `SettingsModal.tsx`, `AmbientQuickMenu.tsx`, `store/dashboardStore.ts`):**
  * Implemented a real-time 24×16 grid snapping engine (`1/24` X step, `1/16` Y step) for dragging and resizing widgets and sticky notes.
  * Added an ambient blue alignment grid overlay with an active status badge that appears dynamically during pointer drag and resize actions.
* **Clean Picture Mode (`WidgetSettingsModal.tsx`, `PhotoFrameWidget.tsx`, `Corkboard.tsx`, `MobileCompanion.tsx`):**
  * Added a `showCaptions` toggle option in Tile Settings allowing users to remove album titles, numbering, and captions across Ken Burns, Mosaic, Polaroids, and Filmstrip modes.
* **Clock & Weather Center Alignment (`ClockWeatherWidget.tsx`, `WidgetSettingsModal.tsx`):**
  * Center-justified clock and date display by default with a user-configurable text alignment selector (`left`, `center`, `right`) in Tile Settings.
* **Sticky Note Toolbar Icon (`NavigationDock.tsx`):**
  * Replaced the ambiguous pin icon on the navigation dock with a dedicated sticky note icon for immediate recognition.

### Fixed
* **Night Mode Navigation Dock Dimming (`NightMode.tsx`):**
  * Elevated the night mode dim overlay to `z-[9999]` above the fixed navigation dock to ensure the dock dims evenly and prevents OLED light bleed in dark environments.
* **Google Photos Broken Images & 429 Recovery (`index.html`, `services/photos.ts`, `PhotoFrameWidget.tsx`):**
  * Added `<meta name="referrer" content="no-referrer" />` and explicit `referrerPolicy="no-referrer"` to resolve HTTP 403 Forbidden hotlink blocks from `lh3.googleusercontent.com`.
  * Implemented dynamic resolution scaling (`=w600` for polaroids, `=w800` for mosaic/filmstrip) to prevent HTTP 429 rate limits.
  * Added auto-healing fallback error handlers that retry failed image URLs with alternative sizing tokens.
* **Google Photos Link Persistence in Sources Modal (`PhotoSourcesModal.tsx`, `PhotoFrameWidget.tsx`, `Corkboard.tsx`):**
  * Persisted configured Google Photos and Google Drive shared URLs in widget configuration, automatically populating the textarea and displaying an active album badge when reopening the sources dialog.
* **Filmstrip Center Image Enlargement (`PhotoFrameWidget.tsx`):**
  * Enlarged the active center image to 1.42x scale with increased offset stride (`70%`) and enhanced drop shadow for a more dramatic spotlight effect.

---

## [0.1.10] - 2026-11-02

### Added
* **Default Random Photo Playback (`PhotoFrameWidget.tsx`, `WidgetSettingsModal.tsx`):**
  * Configured random shuffle as default across Ken Burns, Mosaic, Filmstrip, and Polaroids to ensure ambient smart-displays always show fresh, non-repetitive photos.
  * Added a dedicated **Photo Playback Order** setting in Tile Settings (`🔀 Random Shuffle (Default)` vs `➡️ Sequential Order`).
* **Continuous Photo Rotation & Carousel Persistence (`PhotoFrameWidget.tsx`, `Corkboard.tsx`, `MobileCompanion.tsx`):**
  * Implemented persistent runtime state caching keyed by widget instance and photo collection signature.
  * Preserved photo indices across canvas switches, preventing frames from restarting at photo #1 every time the board carousel scrolls into view.
* **Infinite Centered Filmstrip Reel (`PhotoFrameWidget.tsx`):**
  * Overhauled filmstrip presentation into an always-centered hero stage with scale elevation (`scale: 1.15`), drop shadow, and bottom caption bar.
  * Added smooth physics-based decelerate transitions (`ease: [0.25, 1, 0.5, 1]`) that shrink the current photo and slide it left while gliding the incoming photo into the center.
  * Added perforated film rails, edge vignettes, hover navigation chevrons, and infinite modulo loop streaming.

### Fixed
* **Auto-Rotating Mosaic Collage (`PhotoFrameWidget.tsx`):**
  * Fixed static 4-photo limitation by introducing an active quadrant rotation queue that continually cross-fades fresh photos into the collage at the configured interval.
* **Polaroid Polish (`PhotoFrameWidget.tsx`):**
  * Removed faux washi tape decals from Scattered Polaroids for authentic white photo paper prints with natural drop shadows.
* **Photo Sources Hub Cleanup (`PhotoSourcesModal.tsx`):**
  * Removed redundant presentation style, density, and speed controls from the media picker, establishing Tile Settings as the single source of truth.
* **Canvas Resolution & Display Density (`App.tsx`, `SettingsModal.tsx`, `ARCHITECTURE.md`):**
  * Removed artificial CSS canvas scaling (`displayDensity`) in favor of crisp native 1:1 proportional rendering without edge clipping or distortion.
* **Modal UX & Dismissal (`SettingsModal.tsx`, `WidgetSettingsModal.tsx`, `PhotoSourcesModal.tsx`, `AddWidgetModal.tsx`, `CreateCanvasModal.tsx`):**
  * Added click-outside backdrop dismissal and `Escape` key close across all system dialogs.
  * Pinned the settings modal header with title and close button (`✕`) so users never have to scroll up to close.

---

## [0.1.9] - 2026-11-02

### Added
* **5,000 Photo NAS & Local Folder Capacity (`PhotoSourcesModal.tsx`, `services/photos.ts`):**
  * Increased default local folder and network share scan limit to 5,000 photos with 8-level recursive directory traversal.
  * Added live real-time scanning feedback reporting photo counts and the active subdirectory being read.
  * Added a scan capacity selector (`1k`, `2.5k`, `5k`, `10k`) in the photo sources modal.
  * Enhanced multi-folder support allowing consecutive folder additions without overwriting existing selections, plus an inline `[ + Add Another Folder ]` action bar.

### Fixed
* **Mobile Companion Viewport Touch Scrolling (`MobileCompanion.tsx`, `index.css`):**
  * Resolved mobile touch scrolling inability by anchoring the companion container to `fixed inset-0 w-full h-[100dvh]` with explicit `overflow-y: auto`, `touch-action: pan-y`, and `-webkit-overflow-scrolling: touch`.
  * Added an end-of-stream breathing room spacer (`h-20`) so bottom cards and notes clear mobile browser bars and navigation handles.

---

## [0.1.8] - 2026-11-02

### Added
* **Google Drive Shared Folder Ingestion (`functions/api/gdrive.ts`, `vite.config.ts`, `services/photos.ts`, `PhotoSourcesModal.tsx`):**
  * Added automated parser and serverless endpoint (`/api/gdrive`) to extract all images from public Google Drive folders into high-resolution streamable photos (`=w1920-h1080`).
  * Added detection for Google Drive folder URLs (`drive.google.com/drive/folders/...`) in the Photo Sources modal.
  * Added clean filtering to skip video and document formats for photo frame playback.

### Fixed
* **Cloudflare Pages API Function Routing (`services/photos.ts`, `services/feeds.ts`, `vite.config.ts`):**
  * Corrected client API requests from `/functions/api/...` to `/api/...`, matching Cloudflare Pages' native function mounting path and resolving `Unexpected token '<', "<!doctype "... is not valid JSON` errors on production.
  * Added `Content-Type: application/json` verification before parsing response bodies to prevent syntax errors on unexpected HTML fallbacks.
* **Sanitized Example Placeholders (`PhotoSourcesModal.tsx`):**
  * Replaced live links in the photo sources modal textarea placeholder with sanitized generic examples.

---

## [0.1.7] - 2026-11-02

### Added
* **Google Photos Deep Pagination (`functions/api/gphotos.ts`, `vite.config.ts`, `services/photos.ts`, `PhotoSourcesModal.tsx`):**
  * Automated `snAcKc` batchexecute RPC pagination to ingest full Google Photos shared albums of 7,000+ photos (benchmarked and verified with 7,579 photos).
  * Maintained lightweight photo descriptors (~200 bytes per item) and on-demand lazy image loading for smooth performance on smart displays and mobile devices.
  * Added live album progress badges and total count transparency in the photo sources hub.
* **Centralized Photo Frame Configuration (`PhotoFrameWidget.tsx`, `WidgetSettingsModal.tsx`, `MobileCompanion.tsx`):**
  * Relocated slideshow presentation styles (Ken Burns, Mosaic Collage, Scattered Polaroids, Filmstrip) and photo library sources entirely into Tile Configuration (`WidgetSettingsModal` / `PhotoSourcesModal`).
  * Removed all in-canvas overlay buttons to eliminate hover action collisions and provide a completely clean ambient smart-display aesthetic.
  * Enabled full photo library management parity inside the Mobile Companion tile settings workflow.
* **Multi-Folder Selection & Local NAS Photo Support (`PhotoSourcesModal.tsx`, `services/photos.ts`):**
  * Added multi-folder selection with `[ ➕ Add Another Folder ]`, folder item cards with remove actions, and `[ Apply Selected Folders ]`.
  * Enabled recursive subfolder scanning (up to 5 levels deep) and file-extension fallback (`IMAGE_EXT_REGEX`) to support network shares and NAS drives.
* **Configurable Quote Update Intervals (`WidgetSettingsModal.tsx`, `QuotesWidget.tsx`):**
  * Added quote update interval selector (`30s`, `1m`, `5m`, `15m`, `30m`, `1h`, `4h`, `Daily`, `Manual`) with smooth cross-fade rotation transitions and interval badge indicators.

### Fixed
* **Sticky Note Canvas Visibility & Placement (`Corkboard.tsx`, `App.tsx`):**
  * Resolved invisible pinned notes by auto-unhiding notes, elevating `zIndex`, detecting widget collisions, auto-positioning into open canvas spaces, and adding a 2.5s visual pop-out ring.

---

## [0.1.6] - 2026-11-02

### Added
* **Mobile Companion Vertical Tile Stream (`MobileCompanion.tsx`, `App.tsx`, `types/dashboard.ts`):**
  * Replaced the notes-only mobile companion view with a full single-column vertical tile stream of the active canvas.
  * Every widget tile (Clock & Weather, Countdown, Photos, RSS Headlines, Quotes, Text Boxes, Media Embeds, and Notes) displays a clean mobile-responsive card with live preview.
  * **Persistent View Option**: 3-way segmented filter pills (`All Tiles` | `Widgets` | `Notes & Tasks`) automatically persisted in `localStorage`.
  * **Independent Mobile Reordering (`▲ / ▼`)**: Added move buttons on each widget card modifying an isolated `mobileOrder` property with zero impact on the non-mobile desktop/kiosk layout.
  * **Mobile Tile Customizer & Creation**: 1-tap `⚙️` button opens `WidgetSettingsModal` on mobile to adjust weather cities, milestone dates, photo densities, font styling, or RSS feeds. Added an `+ Add Tile` button to add widgets from your phone.
* **Close Individual Sticky Notes & Pop Out from Tile (`Corkboard.tsx`, `StickyNotesWidget.tsx`, `types/dashboard.ts`):**
  * Added an `X` button in the header of every floating sticky note on the corkboard canvas.
  * Clicking `X` removes that specific note from the corkboard without deleting it. It remains safely saved, checkable, and active in the Notes Tile widget (`isPinnedToCanvas: false`).
  * In the Notes Tile widget list, added a `📌 Pin to Board` / `📌 On Canvas` status toggle button to pop notes back onto the corkboard with one tap.

### Fixed
* **Command Hub Click Registration (`NavigationDock.tsx`, `AmbientQuickMenu.tsx`, Modals):**
  * Elevated the Navigation Dock and Command Hub menu to `z-50`, placing them strictly above the `z-40` transparent click-outside backdrop so all 4 kiosk controls and shortcuts immediately respond to clicks and touches.
  * Added `max-w-[calc(100vw-5rem)]` and `pointer-events-auto` for narrow mobile screens.
  * Re-layered fullscreen modals to `z-[70]`–`z-[100]`.

---

## [0.1.5] - 2026-11-02

### Added
* **Selectable Default Home Board (`types/dashboard.ts`, `store/dashboardStore.ts`, `services/db.ts`):**
  * Added `isHome?: boolean` to `DashboardTab`, allowing users to explicitly designate any canvas as the default Home Board without having to shift it to position #1.
  * Added `setHomeTab(tabId)` action to `dashboardStore` that persists to Dexie DB and updates local backups.
  * Updated app initialization to prioritize explicitly designated Home Boards when loading dashboards.
  * Added deletion fallback to reassign home status gracefully if the current Home Board is deleted.
* **Canvases & Boards Manager Polish (`SettingsModal.tsx`):**
  * Added prominent purple `[🏠 Home Board]` badge next to the canvas name for instant identification.
  * Added 1-click `Home` icon button (`🏠`) in the canvas action controls row for rapid 1-tap assignment.
  * Added **"Default Home Board"** toggle switch inside the inline canvas editor.
* **Ambient Command Hub & Navigation Dock Indicators (`AmbientQuickMenu.tsx`, `NavigationDock.tsx`, `App.tsx`):**
  * Ambient Command Hub popover now dynamically displays the actual name of your configured Home Board on the Home button and navigates directly to it.
  * Navigation Dock shows a subtle purple glowing indicator dot on inactive Home Board icons and appends `(Home Board)` to the tooltip.
* **Mobile Companion Tab Indicator (`MobileCompanion.tsx`):**
  * Mobile companion tab switcher pills display a subtle Home icon (`🏠`) beside the Home Board.

---

## [0.1.4] - 2026-11-02

### Added
* **Text Box & Canvas Heading Widget (`TextBoxWidget.tsx`, `AddWidgetModal.tsx`, `WidgetSettingsModal.tsx`, `Corkboard.tsx`, `types/dashboard.ts`):**
  * New dedicated `textbox` widget type designed for clean text, messages, announcements, and titles floating directly on the screen without looking like a sticky note or standard tile box.
  * **Background Modes:** Clean / Transparent (no card box, no border, text floating directly over wallpaper), Frosted Glass, and Solid Dark card styles.
  * **Typography & Styling:** 9 font sizes (`XS` to `5XL` hero display headings), 5 font weights, Left/Center/Right alignment, 4 font families (Clean Sans, Editorial Serif, Modern Mono, Cursive Script), letter spacing, text transform (UPPERCASE, Capitalize).
  * **Text Color & High-Contrast Shadow:** 9 curated pastel & vibrant colors plus custom hex color picker, with high-contrast drop shadow toggle for readability over wallpapers.
  * **Markdown & Editing:** Supports markdown formatting (`# Header 1`, `## Header 2`, `**Bold**`, `*Italic*`, `__Underline__`, `- Bullet points`), double-click inline editing on the canvas with `Esc` / `Ctrl+Enter`, and full visual customizer with WYSIWYG preview in tile settings.
* **1-Tap Switch to Mobile Companion (`AmbientQuickMenu.tsx`, `NavigationDock.tsx`, `App.tsx`):**
  * Added a dedicated **"Switch to Mobile Companion"** button inside the Ambiently Command Hub menu on mobile viewports.
  * Enables instant 1-tap switching back to Mobile Companion mode from Kiosk view without having to reload the browser.

### Fixed
* **Mobile Sticky Note Hold-and-Drag Movement (`Corkboard.tsx`):**
  * Fixed checklist item row element trapping touch pointer events by refactoring checklist items to `<div>` rows and isolating `<button>` to the checkbox toggle icon.
  * Applied `touchAction: 'none'`, `WebkitUserSelect: 'none'`, and `userSelect: 'none'` across sticky note card containers, eliminating scroll-gesture cancellation (`pointercancel`) on mobile browsers.
  * Added window-level touch pointer listeners with `{ passive: false }` and non-blocking 60 FPS local drag state, committing once on release (`pointerup`).
* **Mobile Sticky Note Editing (`Corkboard.tsx`, `MobileCompanion.tsx`, `App.tsx`):**
  * Updated note action bar to `opacity-90 md:opacity-0 md:group-hover:opacity-100`, making Edit pencil, Trash, 0° Straighten, and Pastel Color Swatches always visible on mobile touchscreens while preserving sleek desktop hover behavior.
  * Added a direct Edit pencil icon in the note header for 1-tap editing on mobile.
  * Added touch double-tap gesture detection (`< 350ms`) to open the note editor on touchscreens.
  * Added note deletion and individual checklist item removal when editing in Mobile Companion mode.
* **Blurry Screen on Dock Menu Open (`AmbientQuickMenu.tsx`):**
  * Removed `bg-black/20 backdrop-blur-[1px]` from the click-outside dismisser in `AmbientQuickMenu.tsx`. The background canvas remains 100% crisp and sharp when opening the menu on mobile.

---

## [0.1.3] - 2026-11-02

### Added
* **Configurable Polaroid Photo Density & Full-Screen Collage (`PhotoFrameWidget.tsx`, `WidgetSettingsModal.tsx`, `PhotoSourcesModal.tsx`):**
  * Added user-configurable photo counts: `6 (Light)`, `12 (Desk)`, `18 (Dense)`, `24 (Wall Collage)`, and `32 (Fill Complete Screen)`, plus a continuous `4`–`36` photo slider.
  * When set to Fill Screen, polaroids generously overlap across 100% of the canvas surface for a rich tabletop or memory wall appearance.
  * 1-tap quick pill controls on the widget header to adjust count (`Count: 6 | 12 | 18 | 24 | Fill`) and size mode on the fly.
* **Varied & Random Polaroid Sizing (`PhotoFrameWidget.tsx`):**
  * Added **Random / Mixed Sizes** mode, scattering an authentic assortment of **Hero Large Prints** (`280px–310px`), **Classic Medium Polaroids** (`200px–230px`), and **Compact Snapshots** (`135px–165px`).
  * Supports **Uniform Medium**, **Compact Snapshots**, and **Large Hero Prints** presets in settings.
  * Faster dynamic photo swapping on dense collages to keep high-count boards continuously refreshed.

### Fixed
* **Trapped Release Notes & Share Modals (`ChangelogModal.tsx`, `ShareBoardModal.tsx`, `AmbientQuickMenu.tsx`):**
  * Wrapped `ChangelogModal`, `ShareBoardModal`, and the quick menu click-outside backdrop in `createPortal(..., document.body)` with `z-[100]`.
  * Eliminates the CSS transform clipping bug where modals opened from the dock were trapped within the 48px-wide dock column.
  * Added click-outside backdrop dismissal and `Escape` key listeners to seamlessly close modals.

---

## [0.1.2] - 2026-11-02

### Added
* **Ambient Quick Command & Kiosk HUD Popover (`AmbientQuickMenu.tsx`, `NavigationDock.tsx`):**
  * Turned the Ambiently brand logo in the Navigation Dock into an interactive trigger opening a floating kiosk HUD popover.
  * Instant 1-tap toggles for **Night Mode**, **Fullscreen Kiosk**, **Tab Carousel (Auto-Rotate)**, and **Return to Home Board**.
  * Shows live system status (`🟢 Local-First Engine`), clock, and release version badge linking directly to the Changelog modal.
  * Direct shortcuts for **Connect Phone (Family QR Code)** and **Settings & Boards Manager**.
* **Scattered Polaroids Multi-Photo Gallery (`PhotoFrameWidget.tsx`):**
  * Redesigned the Polaroid display style into an organic 6-photo scattered collage with natural tilts (`-7°` to `+8°`), drop shadows, and vintage washi tape decals.
  * Live random photo updates: continuously swaps in fresh, non-repeating photos from connected libraries (curated presets, Plex, local folders) with smooth spring drop animations.
  * Interactive controls: hover to zoom in (`scale: 1.12`) and inspect at `0°`, or tap any individual Polaroid to immediately shuffle its photo.

### Fixed
* **Uncropped Sticky Note Rotate Handle (`Corkboard.tsx`):**
  * Lifted the `overflow-hidden` restriction on sticky note card containers so the top-center rotate grab handle sits cleanly above the top border without being cut in half.
  * Aligned the handle to `-top-3` with a crisp `w-6 h-6` circular pill matching widget tiles.
* **Sticky Notes Tile Header Action Collision (`StickyNotesWidget.tsx`):**
  * Relocated the **`+ New Note`** button to the left alongside the **`Notes (x)`** / **`Trash (x)`** tab cluster, preventing the top-right widget hover toolbar from covering it.
  * Added clearance padding (`pr-28`) to **Calendar** and **RSS** tile headers to safeguard view toggle and refresh buttons from hover overlay collisions.

### Removed
* **Dock Auto-Backup Icon (`NavigationDock.tsx`):** Removed the redundant `FolderSync` auto-backup icon from the navigation dock toolbar (backup and auto-sync remain accessible in Settings under Backup & Sync).

---

## [0.1.1] - 2026-11-02

### Added
* **Unified Navigation Dock Action Cluster (`NavigationDock.tsx`):**
  * Relocated **Pin New Sticky Note** (`Pin`), **Add Widget Tile** (`LayoutGrid`), **Auto-Organize / Auto-Tile** (`Wand2`), and **Trash / Archive Drawer** (`Archive` with badge) into the Navigation Dock to eliminate top-right button overlaps on full-bleed canvases.
* **1-Click Auto-Organize & Auto-Tile Engine (`autoLayout.ts`, `dashboardStore.ts`, `Corkboard.tsx`):**
  * **Smart Bento Grid:** Packs widgets into balanced golden-ratio columns (`60% / 40%`, `2×2`, or `3-column` grids) and aligns sticky notes cleanly below or beside.
  * **Keep Current Sizes (Pack Only):** Uses a 2D shelf-packing algorithm to resolve overlaps while preserving custom user-resized tile dimensions, plus a 1-click `0°` rotation straightening option.
  * **Widgets Left | Sticky Notes Right:** Splits the board into a `68%` structured widget zone on the left and a `30%` 2-column sticky note rail on the right.
  * Includes **1-Click Undo (`Undo2`)** snapshot restoration, smooth `300ms` CSS layout transitions, and smart non-overlapping placement (`findOpenCanvasSpot`) when spawning new widgets or notes.
* **Per-Canvas Background Themes, 4K/5K Picture Upload & Dim Slider (`canvasThemes.ts`, `imageUpload.ts`, `CreateCanvasModal.tsx`, `SettingsModal.tsx`):**
  * 5 procedural surface themes (`Midnight Dots`, `Warm Cork`, `Pure OLED Black`, `Ambient Aurora`, `Glass Blueprint`).
  * Custom picture background uploader with adaptive 1080p / 4K / 5K Ultra HD client-side WebP/JPEG compression (`3840×2160` / `5120×2880`) and 4 curated 4K presets.
  * **Background Dim Level Slider (`0%` – `90%`)** per canvas with live preview to keep white widget typography legible over bright photos.
* **Per-Canvas Sticky Note Isolation & Visibility Controls (`App.tsx`, `Corkboard.tsx`, `SettingsModal.tsx`, `MobileCompanion.tsx`):**
  * Fixed note filtering so each canvas displays only its own notes (`tabId === activeTabId`) or global notes (`tabId === 'all'`).
  * Added a **Canvas Board Selector** (including `📌 Pin to All Canvases`) inside the Note Creator/Editor modal and a per-canvas **Show / Hide Sticky Notes (`Eye` / `EyeOff`)** toggle in Settings.
* **Sticky Note Resizing, Rotation, Inline Editing & Color Swatches (`Corkboard.tsx`, `MobileCompanion.tsx`):**
  * Expanded sticky note resizing from compact `8% × 8%` mini post-its up to `100% × 100%` full-canvas posters.
  * Added **Typography Size Pills (`S`, `M`, `L`, `XL`)**, a smooth **360° Grab-and-Rotate Handle (`↻`)** with `0°` magnetic snap, **Inline Note Editing** (`✏️` button or double-click), and **1-Click Inline Pastel Color Swatches** directly on the note hover bar and Mobile Companion cards.
* **World Timezone Clock & Universal Display Seconds Toggle (`WorldClockWidget.tsx`, `ClockWidget.tsx`, `ClockWeatherWidget.tsx`, `WidgetSettingsModal.tsx`):**
  * New **World Timezone Clock (`world_clock`)** widget with Open-Meteo city geocoding lookup supporting **Single-City Hero Clock** (digital, minimalist, or analog dial) and **Multi-City World Timezone List** modes with live day/night indicators and relative day badges (`Today`, `+1d`, `-1d`).
  * Added **Display Seconds (`showSeconds`)** toggle and optional city timezone override across all Clock and Clock+Weather tiles.
* **Ambient Stream & Web Embed Tile (`MediaEmbedWidget.tsx`) & Custom Family Affirmations (`QuotesWidget.tsx`):**
  * Added **Ambient Stream & Web Embed (`media_embed`)** widget with 1-click presets (`Lofi Girl`, `Synthwave Radio`, `NASA ISS Live Earth`, `Monterey Bay Jellyfish Cam`, `Tokyo Night Walk`) and custom YouTube / HTTPS iframe support with persisted mute toggle.
  * Upgraded **Daily Quotes & Affirmations (`QuotesWidget.tsx`)** to support custom family affirmations, house rules, and Wi-Fi reminders alongside curated philosophical quotes.

### Removed
* Removed the floating top-right Corkboard action buttons (`Corkboard.tsx`) in favor of the unified Navigation Dock action cluster.
* Removed the decorative red pushpin dots (`bg-red-600`) from the top of Corkboard tiles and sticky notes for a cleaner modern aesthetic.

---

## [0.1.0] - 2026-11-02

### Added
* **Multi-Source iCal / Webcal Feed Manager (`WidgetSettingsModal.tsx`):**
  * Added connected feed manager in Calendar Tile Settings to merge, toggle, color-tag, and remove multiple public or secret Google, Apple iCloud, and Outlook `.ics` / `webcal://` URLs.
  * Default View selector (`Agenda Schedule` vs `Monthly Grid`).
* **1-Click City Geocoding Lookup (`WidgetSettingsModal.tsx`):**
  * Integrated Open-Meteo Geocoding API to auto-resolve latitude, longitude, and formatted city/state/country names directly from city text input.
* **Expanded Clock Face Engine (`ClockWidget.tsx`, `ClockWeatherWidget.tsx`):**
  * Added **Analog Dial** (with SVG hands, tick marks, and live seconds ticker), **Minimalist** typographic face, and **Digital** styles.
  * Clock face selectors available for both standalone Clock and Clock+Weather combo tiles.
* **Note Expiration Engine & Recoverable Trash Drawer (`Corkboard.tsx`):**
  * Freeform sticky notes on Corkboard canvases now support expiration (`Permanent`, `Expire 24h`, `Expire 3d`, `Custom Date/Time`).
  * Visual warning ring for notes expiring within 12 hours.
  * Corkboard header **Trash / Archive Recovery Drawer** with 1-click note restore and permanent wipe options.
  * Added **Sticky Notes & Reminders** tile support directly on Corkboard canvases.
* **Interactive Canvas Layering & Rotation Controls (`Corkboard.tsx`):**
  * Automatic bring-to-front (`zIndex`) layering whenever a widget or note is touched or dragged.
  * Tile tilt (`↺`, `0°`, `↻`) controls on card hover.
* **Night Mode & Kiosk Hardware Controls (`SettingsModal.tsx`, `App.tsx`):**
  * Configurable auto-start and morning wake schedule (`22:00`–`07:00`) with automatic 60-second schedule timer.
  * Night Mode visual style selector: **OLED Pixel-Shift Clock** (with burn-in prevention movement) vs **Dim Screen Overlay** with darkness slider.
  * Screen Wake Lock API 24/7 toggle.
  * Canvas interaction pauses tab carousel auto-rotation for 20 seconds.
* **Per-Widget Photo Sources Persistence (`PhotoFrameWidget.tsx`, `Corkboard.tsx`):**
  * Photo sources modal connected to individual widget configuration in IndexedDB so Plex, local folders, Google Drive, and presets persist seamlessly.
* **Family QR Code Invite Modal Button (`SettingsModal.tsx`):**
  * Added **Family QR Invite** button to launch the mobile companion QR onboarding modal.

---

## [0.0.12] - 2026-11-01

### Added
* **Pure Dynamic Canvas Platform:**
  * Sunmsetted BentoGrid (`BentoGrid.tsx`) and hardcoded Photos tabs in favor of a 100% unified Corkboard canvas architecture.
  * Every board is a flexible canvas capable of hosting freeform widgets, sticky notes, or full-screen photo streamers.
* **Canvas Creator & Icon Picker (`CreateCanvasModal.tsx`):**
  * Added `+` button to the Navigation Dock and Settings to create unlimited custom canvases.
  * 16 custom icon choices: Pin, Photos, Home, Calendar, Coffee, Heart, Star, Music, Sun, Tasks, Sparkles, Smile, Display, Folder, Clock, and Grid.
* **1-Click Tab Reordering (`SettingsModal.tsx`):**
  * Added Move Up (`▲`) and Move Down (`▼`) controls to reorder tabs in the dock and auto-rotate carousel.
  * Inline canvas renaming and icon customization.
* **Interactive Tile Resizing (`Corkboard.tsx`):**
  * Bottom-right corner drag handles on all widgets and sticky notes with live fluid canvas scaling.
* **Dedicated Tile Settings Modal (`WidgetSettingsModal.tsx`):**
  * ⚙️ Edit button on all tile headers to configure titles, countdown dates, photo slideshow transition styles, speeds, and weather/clock settings.

---

## [0.0.11] - 2026-11-01

### Added
* **Dashboard Views & Tabs Manager (`SettingsModal.tsx`):**
  * Added a dedicated "Dashboard Views & Tabs" selector in Settings to toggle visible tabs in the Navigation Dock and ambient carousel.
  * Overview (Bento Grid) is now an optional tab that users can enable on demand, keeping the dashboard unified around Corkboard.
  * Built-in safeguards prevent users from disabling all views.
* **1-Click Fullscreen / Canvas Fill on Corkboard (`Corkboard.tsx`):**
  * Added a Maximize / Restore button to all widget tiles on Corkboard.
  * Allows expanding the Photo Frame (or any widget) to 100% borderless display, turning Corkboard into an edge-to-edge photo streamer.
* **Interactive Bento Grid Touch Dragging & Swapping (`BentoGrid.tsx`):**
  * Added pointer drag handles with live blue drop-preview box.
  * Automatic collision detection swaps grid tile coordinates when dragging one tile over another.
  * Added a 1-click quick-swap button on each tile header for fast adjacent reordering on tablets.

### Changed
* **Corkboard as Primary View:** Default fresh installations start on Family Board (Corkboard) as the primary ambient display.
* **Support & Donate Panel Relocation:** Moved Support & Donate to the bottom of the Settings modal above the Danger Zone.
* **User-Friendly Cloud Sync Terminology:** Replaced technical "Supabase" and "Magic Link" terminology with "Cloud Sync & Multi-Device Backup".

---

## [0.0.10] - 2026-11-01

### Fixed
* **Mobile & Tablet Touch Dragging:**
  * Added `touch-action: none` and `-webkit-touch-callout: none` to prevent mobile browsers (iOS Safari, Android Chrome) from intercepting touch gestures as scrolling or zooming.
  * Corrected local container coordinate offsets `(e.clientX - rect.left)` and `(e.clientY - rect.top)` for precise 1:1 finger tracking.
  * Bound pointer capture to card containers (`e.currentTarget`) to eliminate sub-element text selection glitches.
  * Disabled CSS transitions during active dragging for fluid 60fps/120fps movement without input latency.

---

## [0.0.9] - 2026-11-01

### Added
* **Plex Media Server OAuth & Streaming:**
  * Automated Plex PIN generation (`plex.tv/api/v2/pins`), pairing status polling, and secure token vault storage (`db.vault`).
  * Kiosk-friendly 4-character code and QR code pointing to `plex.tv/link` for fast mobile authorization.
  * Discovers servers and filters secure `plex.direct` HTTPS endpoints to avoid browser mixed-content restrictions.
  * Photo library enumeration and high-resolution photo transcode streaming into the slideshow.
* **Universal 1-Click JSON Backup & Restore Hub:**
  * Added 1-click **Download Backup (`.json`)** working across all desktop and mobile browsers.
  * Added 1-click **Upload & Restore (`.json`)** to restore all customized tabs, widgets, notes, and layouts into local IndexedDB (`AmbientlyDB`).
* **Danger Zone Factory Reset:**
  * Added two-step confirmation Factory Reset button in Settings Modal to wipe local databases, photo caches, and credentials.
* **Dedicated Standalone Weather Widget (`WeatherWidget.tsx`):**
  * Decoupled weather from the clock tile into a dedicated card with current temperature, condition icon, humidity, wind, high/low, and a 5-day daily forecast strip powered by Open-Meteo.
* **Dedicated Standalone Clock Widget (`ClockWidget.tsx`):**
  * Clean, focused ambient clock display with date and live seconds.
* **Visual Widget Catalog & Manager (`AddWidgetModal.tsx`):**
  * Added `+` button in the dock and `+ Add Tile` button on the Family Board to add any widget.
  * Added widget removal controls (`🗑️`) on tile hover.
* **Photo Sources Hub Modal (`PhotoSourcesModal.tsx`):**
  * Replaced the hidden folder icon with a prominent **Sources** button on the photo frame header supporting Plex, Local Folders, Google Drive links, and Curated presets.
* **Family Board Note Creator & Touch-Friendly Deletion:**
  * Added floating `+ Pin New Note` creator modal and made note deletion buttons permanently visible for touch and kiosk displays.

### Fixed
* **Redundant Photo Tile Time Overlay:** Stripped digital clock overlay from the ambient photo frame so it no longer duplicates the main Clock & Weather widget beside it.

---

## [0.0.8] - 2026-11-01

### Added
* **Multi-User Dashboard Sharing:** Shareable QR codes and 6-character join codes (e.g. `?join=CODE`) allowing family members to instantly connect to a shared dashboard on their phones.
* **Live Realtime WebSocket Sync:** Powered by Supabase Realtime, updating sticky notes and checklist toggles on wall displays in < 300ms without reloading.
* **Database Schema Migrations:** Added `dashboard_members` and idempotent column migrations in `supabase/schema.sql`.

---

## [0.0.7] - 2026-11-01

### Added
* **Tab Carousel Settings:** Exposed toggle switch and rotation duration pills (15s, 30s, 45s, 60s, 120s) in Settings Modal.
* **Support & Donate Panel:** Embedded accordion in Settings with Venmo, PayPal, and Zelle QR codes.

### Fixed
* **Display Density Zoom Trap:** Isolated CSS zoom transform to the board canvas, keeping Navigation Dock and Modals fixed at 100% viewport resolution.

---

## [0.0.6] - 2026-11-01

### Added
* **Interactive Changelog Modal (`ChangelogModal`):**
  * Subtle version pills (`v0.0.6`) placed in the Settings Modal and Mobile Companion headers.
  * Clicking the pill opens a modal with release history cards and a direct link to `CHANGELOG.md` on GitHub.
* **Documentation Suite:**
  * Created `CHANGELOG.md` following the Keep a Changelog standard.
  * Created `FEATURES.md` covering all 10 core feature pillars.
  * Created `ARCHITECTURE.md` documenting the local-first engine, edge proxy functions, and Supabase RLS sync.
  * Enriched `README.md` with official banners and setup instructions.

---

## [0.0.5] - 2026-11-01

### Added
* **Mobile Companion Remote:** Responsive viewport detector (`< 768px`) that automatically loads a touch-optimized mobile remote on smartphones.
  * Rapid sticky-note and checklist adder syncing in real-time to wall kiosk.
  * Remote tab switcher controlling what view is rendered on the wall display.
  * Interactive task checklist feed with tap-to-complete checkboxes.
  * One-tap "Kiosk" preview button to view the full desktop board on mobile.
* **Supabase Multi-Tenant Cloud Sync:**
  * Passwordless Magic Link email authentication.
  * Bidirectional synchronization (`pushToCloud` and `pullFromCloud`) bridging browser `IndexedDB` with Supabase Postgres.
  * Created `supabase/schema.sql` defining `dashboards`, `tabs`, `widgets`, and `notes` tables, with Row-Level Security (RLS) policies and Realtime publications.
* **Cloud Sync UI:** Account sign-in, session status, manual push/pull sync triggers inside Settings Modal.

---

## [0.0.4] - 2026-11-01

### Added
* **Multi-Source Photo Frame (`PhotoFrameWidget`):**
  * **Ken Burns Style:** Ambient pan-and-zoom transitions with Framer Motion crossfades and a subtle corner clock & date overlay.
  * **Mosaic Style:** 4-quadrant photo collage grid with active selection indicators and captions.
  * **Polaroid Stack Style:** Angled white paper polaroid frame with handwritten labels and photo credit.
  * **Filmstrip Style:** Horizontally scrolling carousel for rapid browsing.
* **Local Folder Support:** File System Access API directory handle (`showDirectoryPicker`) to loop through local PC or mapped NAS photos.
* **Curated Photography:** High-resolution ambient landscape fallback via Unsplash.
* **Offline Photo Resiliency:** Integrated Cache Storage API (`cachePhotosLocally`) keeping the last 30 photos available even when internet connectivity drops.

---

## [0.0.3] - 2026-11-01

### Added
* **Cloudflare Pages Serverless Edge Functions (`/functions/api/*`):**
  * `/functions/api/ical.ts`: Normalizes `webcal://` and `https://` URLs, expands recurring `RRULE` events, and returns sanitized JSON for a 60-day window.
  * `/functions/api/rss.ts`: Proxies and converts XML RSS 2.0 and Atom feeds via `fast-xml-parser` into clean JSON headlines with a 10-minute edge cache.
* **Multi-Calendar Widget (`CalendarWidget`):**
  * Unified chronological timeline merging multiple Google, Apple, and Outlook calendars.
  * Per-calendar color coding.
  * Dual views: **Agenda List View** with weekday tags and **Monthly Grid Matrix** with event dot indicators.
* **RSS Feed Reader Widget (`RssWidget`):** Card list layout showing headlines, summaries, and outbound links.

---

## [0.0.2] - 2026-11-01

### Added
* **Open-Meteo Weather Tile (`ClockWeatherWidget`):**
  * Zero-key geocoding and weather conditions with temperature, feels-like, highs, lows, and condition icons.
  * 3-day micro forecast strip with auto-refresh every 15 minutes.
* **Live Clock Tile:** Minimalist digital clock with live seconds counter, AM/PM tag, and an SVG analog clock face.
* **Interactive Sticky Notes Board (`StickyNotesWidget`):**
  * Rich text notes and checklists with clickable interactive checkmarks.
  * 6-color ambient pastel color palette (Amber, Emerald, Sky, Pink, Purple, Orange).
  * Expiration engine: Permanent, 24h, 3 days, or custom date/time expiration.
  * Approaching-expiration visual warning ring (within 12 hours).
  * Recoverable Trash and Archive drawer with 1-click restore.
* **Event Countdown Tile (`CountdownWidget`):** Real-time days, hours, minutes, and seconds countdown to target dates.
* **Rotating Daily Quotes Tile (`QuotesWidget`):** Curated inspirational thoughts of the day.

---

## [0.0.1] - 2026-11-01

### Added
* **Brand Assets Integration:** Placed master raw assets in `assets/brand/`.
* **Automated PWA Icon Generation Pipeline (`scripts/generate-icons.js`):**
  * Uses Sharp to build favicons, apple-touch-icon, standard PWA splash icons, OpenGraph cards, and 80% safe zone maskable Android icons on every build.
* **PWA & OpenGraph Configuration:** Updated `index.html` meta tags and `vite.config.ts` Workbox precache manifest.

---

## [0.0.0] - 2026-10-31

### Added
* Initial project architecture and repository initialization under **GNU AGPLv3**.
* Zero-millisecond local-first data engine via **Dexie.js (IndexedDB)** and **Zustand**.
* Chromium File System Access API bridge auto-saving to local `ambiently-data.json`.
* Dual-mode layout engine:
  * Snapped 12×8 zero-scrollbar **Bento Grid**.
  * Freeform draggable and rotatable **Corkboard**.
* Configurable **Navigation Dock** (Left, Top, Right, Bottom) with automated tab carousel.
* Kiosk hardware integration: Fullscreen API and Screen Wake Lock API.
* Scheduled Night Mode with low-glow, pixel-shifting OLED clock to prevent screen burn-in.
* Kid-Proof 4-digit PIN lock with a 4-second hold parent challenge.
* Display Density zoom scaler (75%, 100%, 125%, 150%) supporting 1080p, 1440p, and 4K displays.
