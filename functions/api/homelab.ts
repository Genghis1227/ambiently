// Cloudflare Pages Function & Node Server Handler: /functions/api/homelab.ts
// Performs read-only LAN / WAN uptime checks, opt-in allowlisted Home Assistant service controls,
// LAN-gated camera snapshots, and Home Assistant media_player state + artwork lookups.

import {
  ExternalFetchError,
  HOME_NETWORK_HOST_HINT,
  encodeBytesToBase64,
  fetchExternal,
  isHomeNetworkAllowed,
  isHomeNetworkRefusedForHost,
  refuseOtherSites,
} from '../_shared/fetchExternal';
import {
  MAX_HA_ENTITIES,
  MAX_HOMELAB_CAMERAS,
  MAX_HOMELAB_SERVICES,
  type HaMediaPlayerRequest,
  type HaMediaPlayerResponse,
  type HomeAssistantEntityReading,
  type HomeAssistantEntityTarget,
  type HomelabApiCheckRequest,
  type HomelabApiCheckResponse,
  type HomelabApiPostPayload,
  type HomelabCameraSnapshot,
  type HomelabServiceActionRequest,
  type HomelabServiceStatus,
} from '../../src/types/phase5Widgets';
import {
  classifyServiceProbeResult,
  formatHomeAssistantEntityReading,
  isValidHomeAssistantCameraEntityId,
  isValidHomeAssistantEntityId,
  normalizeHomelabBaseUrl,
  resolveAllowedHaServiceCall,
  resolveHomeAssistantEntities,
  resolveHomelabCameras,
  resolveHomelabServices,
} from '../../src/utils/homelabEngine';

interface PagesContext {
  request: Request;
}

const MAX_REQUEST_BODY_BYTES = 32 * 1024;
const PROBE_TIMEOUT_MS = 4500;
const PROBE_MAX_BYTES = 64 * 1024;
const MAX_CAMERA_SNAPSHOT_BYTES = 1536 * 1024; // 1.5 MB cap per camera snapshot
const MAX_MEDIA_ARTWORK_BYTES = 1024 * 1024; // 1 MB cap per media player artwork
const SAFE_RASTER_IMAGE_MIME_RE = /^image\/(jpeg|jpg|png|webp|gif)$/i;

function hasMatchingRasterMagicBytes(cleanType: string, bytes: Uint8Array): boolean {
  if (bytes.byteLength < 4) return false;
  if (cleanType === 'image/jpeg' || cleanType === 'image/jpg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (cleanType === 'image/png') {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (cleanType === 'image/gif') {
    return bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38;
  }
  if (cleanType === 'image/webp') {
    return (
      bytes.byteLength >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

async function readBoundedRequestBodyText(request: Request, maxBytes: number): Promise<{ text: string; tooLarge: boolean }> {
  const lenHeader = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(lenHeader) && lenHeader > maxBytes) {
    return { text: '', tooLarge: true };
  }
  if (!request.body || typeof request.body.getReader !== 'function') {
    const fallbackText = await request.text();
    const byteLen = new TextEncoder().encode(fallbackText).byteLength;
    return byteLen > maxBytes
      ? { text: '', tooLarge: true }
      : { text: fallbackText, tooLarge: false };
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // ignore
        }
        return { text: '', tooLarge: true };
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { text: new TextDecoder().decode(merged), tooLarge: false };
}

// Why a home-network address was refused: the setting is off, or the dashboard was opened under a
// name the self-hosted server doesn't trust (see setHomeNetworkGate)
function lanGateMessage(settingOffMessage = 'Requires AMBIENTLY_ALLOW_PRIVATE_FEEDS=true on self-hosted Docker/Pi'): string {
  return isHomeNetworkRefusedForHost() ? HOME_NETWORK_HOST_HINT : settingOffMessage;
}

function lanBlockedByHostField(): { lanBlockedByHost?: true } {
  return isHomeNetworkRefusedForHost() ? { lanBlockedByHost: true } : {};
}

function isAlwaysBlockedLoopbackOrMetadata(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
    if (host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || host === '::1') {
      return true;
    }
    if (/^127\./.test(host) || /^0\./.test(host) || /^169\.254\./.test(host)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isLanGatedRejection(rawUrl: string, err: unknown, lanAllowed: boolean): boolean {
  if (lanAllowed || !(err instanceof ExternalFetchError) || err.status !== 400) {
    return false;
  }
  if (isAlwaysBlockedLoopbackOrMetadata(rawUrl)) {
    return false;
  }
  return (
    err.message.includes('Private or internal network addresses') ||
    err.message.includes('Only HTTPS addresses')
  );
}

function normalizeSafeRasterDataUrl(contentType: string | undefined, bytes: Uint8Array | undefined): string | null {
  if (!bytes || bytes.byteLength === 0) return null;
  const cleanType = (contentType || '').split(';')[0].trim().toLowerCase();
  if (!SAFE_RASTER_IMAGE_MIME_RE.test(cleanType)) {
    return null;
  }
  if (!hasMatchingRasterMagicBytes(cleanType, bytes)) {
    return null;
  }
  const normalizedMime = cleanType === 'image/jpg' ? 'image/jpeg' : cleanType;
  return `data:${normalizedMime};base64,${encodeBytesToBase64(bytes)}`;
}

function safeProbeErrorMessage(err: unknown, fallback = 'Upstream unreachable'): string {
  if (err instanceof ExternalFetchError) {
    if (err.status === 504) return 'Request timed out';
    if (err.status === 400) return err.message;
    if (err.status === 502) return 'Upstream unreachable';
  }
  return fallback;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store',
    },
  });
}

async function handleHaServiceCall(
  request: Request,
  body: HomelabServiceActionRequest,
  lanAllowed: boolean
): Promise<Response> {
  const rateLimited = refuseOtherSites(request, {
    maxRequestsPerMinute: 30,
    bucket: '/api/homelab:service',
  });
  if (rateLimited) return rateLimited;

  const baseUrl = normalizeHomelabBaseUrl(body.baseUrl);
  if (!/^https?:\/\//i.test(baseUrl)) {
    return jsonResponse({ ok: false, error: 'Valid Home Assistant URL is required.' }, 400);
  }
  const accessToken = typeof body.accessToken === 'string' ? body.accessToken.trim() : '';
  if (!accessToken) {
    return jsonResponse({ ok: false, error: 'Device-local Home Assistant token is required.' }, 401);
  }

  const entityId = typeof body.entityId === 'string' ? body.entityId.trim().toLowerCase() : '';
  const serviceCall = resolveAllowedHaServiceCall(entityId, body.action);
  if (!serviceCall) {
    return jsonResponse(
      { ok: false, error: 'Service action is not permitted for this entity.' },
      400
    );
  }

  const serviceUrl = `${baseUrl}/api/services/${encodeURIComponent(serviceCall.domain)}/${encodeURIComponent(serviceCall.service)}`;
  const stateUrl = `${baseUrl}/api/states/${encodeURIComponent(entityId)}`;

  const callBody: Record<string, unknown> = { entity_id: entityId };
  if (
    serviceCall.service === 'volume_mute' &&
    body.serviceData &&
    typeof body.serviceData.is_volume_muted === 'boolean'
  ) {
    callBody.is_volume_muted = body.serviceData.is_volume_muted;
  }

  try {
    const actionRes = await fetchExternal(serviceUrl, {
      method: 'POST',
      body: JSON.stringify(callBody),
      maxBytes: PROBE_MAX_BYTES,
      timeoutMs: PROBE_TIMEOUT_MS,
      allowPrivateNetwork: true,
      maxRedirects: 0,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
        'User-Agent': 'AmbientlyHomeAssistantControl/1.0',
      },
    });

    if (!actionRes.ok) {
      return jsonResponse(
        { ok: false, error: `Home Assistant returned HTTP ${actionRes.status}` },
        actionRes.status === 401 || actionRes.status === 403 ? 403 : 502
      );
    }

    const stateRes = await fetchExternal(stateUrl, {
      maxBytes: PROBE_MAX_BYTES,
      timeoutMs: PROBE_TIMEOUT_MS,
      allowPrivateNetwork: true,
      maxRedirects: 0,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
        'User-Agent': 'AmbientlyHomeAssistantGlance/1.0',
      },
    });

    const targetMeta: HomeAssistantEntityTarget = {
      id: body.targetConfig?.id || entityId,
      entityId,
      label: body.targetConfig?.label,
      unitOverride: body.targetConfig?.unitOverride,
      iconHint: body.targetConfig?.iconHint,
      enabled: true,
      allowControl: true,
      requirePin: body.targetConfig?.requirePin,
    };

    if (!stateRes.ok) {
      return jsonResponse({ ok: true });
    }
    const parsedState = JSON.parse(stateRes.text) as {
      state?: unknown;
      attributes?: Record<string, unknown>;
      last_updated?: unknown;
    };
    return jsonResponse({
      ok: true,
      entity: formatHomeAssistantEntityReading(targetMeta, parsedState),
    });
  } catch (err) {
    const blockedByLanGate = isLanGatedRejection(serviceUrl, err, lanAllowed);
    return jsonResponse(
      {
        ok: false,
        blockedByLanGate,
        error: blockedByLanGate
          ? lanGateMessage()
          : safeProbeErrorMessage(err, 'Upstream unreachable'),
      },
      blockedByLanGate ? 400 : 502
    );
  }
}

async function handleHaMediaPlayer(
  body: HaMediaPlayerRequest,
  lanAllowed: boolean
): Promise<Response> {
  const baseUrl = normalizeHomelabBaseUrl(body.baseUrl);
  if (!/^https?:\/\//i.test(baseUrl)) {
    return jsonResponse({ ok: false, state: 'error', error: 'Valid Home Assistant URL is required.' }, 400);
  }
  const entityId = typeof body.entityId === 'string' ? body.entityId.trim().toLowerCase() : '';
  if (!entityId.startsWith('media_player.') || !isValidHomeAssistantEntityId(entityId)) {
    return jsonResponse({ ok: false, state: 'error', error: 'Valid media_player.* entity ID is required.' }, 400);
  }
  const accessToken = typeof body.accessToken === 'string' ? body.accessToken.trim() : '';
  const stateUrl = `${baseUrl}/api/states/${encodeURIComponent(entityId)}`;

  try {
    const res = await fetchExternal(stateUrl, {
      maxBytes: PROBE_MAX_BYTES,
      timeoutMs: PROBE_TIMEOUT_MS,
      allowPrivateNetwork: true,
      maxRedirects: 0,
      headers: {
        Accept: 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        'User-Agent': 'AmbientlyNowPlayingHA/1.0',
      },
    });

    if (res.status === 401 || res.status === 403) {
      return jsonResponse({ ok: false, state: 'error', error: 'Unauthorized (check HA token)' });
    }
    if (res.status === 404) {
      return jsonResponse({ ok: false, state: 'error', error: `Entity ${entityId} not found` });
    }
    if (!res.ok) {
      return jsonResponse({ ok: false, state: 'error', error: `HTTP ${res.status}` });
    }

    const parsed = JSON.parse(res.text) as {
      state?: unknown;
      attributes?: Record<string, unknown>;
    };
    const rawState = String(parsed.state || 'idle').trim().toLowerCase();
    const state: HaMediaPlayerResponse['state'] =
      rawState === 'playing' ||
      rawState === 'paused' ||
      rawState === 'buffering' ||
      rawState === 'idle' ||
      rawState === 'off' ||
      rawState === 'unavailable'
        ? rawState
        : 'idle';

    const attrs = parsed.attributes && typeof parsed.attributes === 'object' ? parsed.attributes : {};
    const title = typeof attrs.media_title === 'string' ? attrs.media_title.trim() : undefined;
    const artist =
      typeof attrs.media_artist === 'string' && attrs.media_artist.trim()
        ? attrs.media_artist.trim()
        : typeof attrs.media_series_title === 'string' && attrs.media_series_title.trim()
          ? attrs.media_series_title.trim()
          : undefined;
    const album =
      typeof attrs.media_album_name === 'string' && attrs.media_album_name.trim()
        ? attrs.media_album_name.trim()
        : undefined;
    const durationNum = Number(attrs.media_duration);
    const positionNum = Number(attrs.media_position);

    let artworkDataUrl: string | undefined;
    let artworkUnchanged = false;
    const rawPicture = typeof attrs.entity_picture === 'string' ? attrs.entity_picture.trim() : '';
    let safePictureUrl: string | null = null;
    if (
      rawPicture.startsWith('/') &&
      !rawPicture.startsWith('//') &&
      !rawPicture.includes('\\') &&
      !/(^|\/)\.\.($|\/|\?|#)/i.test(rawPicture) &&
      !/%2e/i.test(rawPicture)
    ) {
      try {
        const resolved = new URL(rawPicture, baseUrl);
        if (resolved.origin.toLowerCase() === baseUrl && !resolved.username && !resolved.password) {
          safePictureUrl = resolved.toString();
        }
      } catch {
        safePictureUrl = null;
      }
    }

    if (safePictureUrl) {
      if (body.lastArtworkKey && body.lastArtworkKey === rawPicture) {
        artworkUnchanged = true;
      } else {
        try {
          const artRes = await fetchExternal(safePictureUrl, {
            maxBytes: MAX_MEDIA_ARTWORK_BYTES,
            timeoutMs: PROBE_TIMEOUT_MS,
            allowPrivateNetwork: true,
            maxRedirects: 0,
            responseType: 'bytes',
            headers: {
              Accept: 'image/jpeg,image/png,image/webp,image/gif',
              ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
              'User-Agent': 'AmbientlyNowPlayingHA/1.0',
            },
          });
          if (artRes.ok) {
            artworkDataUrl = normalizeSafeRasterDataUrl(artRes.contentType, artRes.bytes) || undefined;
          }
        } catch {
          // Artwork fetch failures never fail track metadata display
        }
      }
    }

    const payload: HaMediaPlayerResponse = {
      ok: true,
      state,
      friendlyName: typeof attrs.friendly_name === 'string' ? attrs.friendly_name.trim() : entityId,
      ...(title ? { title } : {}),
      ...(artist ? { artist } : {}),
      ...(album ? { album } : {}),
      mediaContentType:
        typeof attrs.media_content_type === 'string' ? attrs.media_content_type : undefined,
      durationSec: Number.isFinite(durationNum) && durationNum > 0 ? durationNum : undefined,
      positionSec: Number.isFinite(positionNum) && positionNum >= 0 ? positionNum : undefined,
      positionUpdatedAt:
        typeof attrs.media_position_updated_at === 'string'
          ? attrs.media_position_updated_at
          : undefined,
      volumeLevel:
        typeof attrs.volume_level === 'number' && Number.isFinite(attrs.volume_level)
          ? attrs.volume_level
          : undefined,
      isMuted: typeof attrs.is_volume_muted === 'boolean' ? attrs.is_volume_muted : undefined,
      ...(safePictureUrl ? { artworkKey: rawPicture } : {}),
      ...(artworkUnchanged ? { artworkUnchanged: true } : {}),
      ...(artworkDataUrl ? { artworkDataUrl } : {}),
    };
    return jsonResponse(payload);
  } catch (err) {
    const blockedByLanGate = isLanGatedRejection(stateUrl, err, lanAllowed);
    return jsonResponse({
      ok: false,
      state: 'error',
      blockedByLanGate,
      ...(blockedByLanGate ? lanBlockedByHostField() : {}),
      error: blockedByLanGate
        ? lanGateMessage()
        : safeProbeErrorMessage(err, 'Upstream unreachable'),
    });
  }
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const blocked = refuseOtherSites(context.request, {
    maxRequestsPerMinute: 60,
    bucket: '/api/homelab',
  });
  if (blocked) return blocked;
  return jsonResponse({
    ok: true,
    lanAllowed: isHomeNetworkAllowed(),
    ...lanBlockedByHostField(),
  });
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const blocked = refuseOtherSites(context.request, {
    maxRequestsPerMinute: 60,
    bucket: '/api/homelab',
  });
  if (blocked) return blocked;

  let bodyText: string;
  try {
    const readRes = await readBoundedRequestBodyText(context.request, MAX_REQUEST_BODY_BYTES);
    if (readRes.tooLarge) {
      return jsonResponse({ error: 'Request payload is too large.' }, 413);
    }
    bodyText = readRes.text;
  } catch {
    return jsonResponse({ error: 'Unable to read request body.' }, 400);
  }

  let parsedBody: HomelabApiPostPayload;
  try {
    parsedBody = (bodyText ? JSON.parse(bodyText) : {}) as HomelabApiPostPayload;
  } catch {
    return jsonResponse({ error: 'Malformed JSON body.' }, 400);
  }

  const lanAllowed = isHomeNetworkAllowed();

  if (parsedBody && parsedBody.mode === 'ha_service') {
    return handleHaServiceCall(context.request, parsedBody, lanAllowed);
  }

  if (parsedBody && parsedBody.mode === 'ha_media_player') {
    return handleHaMediaPlayer(parsedBody, lanAllowed);
  }

  const checkBody = parsedBody as HomelabApiCheckRequest;
  const maxServices = lanAllowed ? MAX_HOMELAB_SERVICES : Math.min(6, MAX_HOMELAB_SERVICES);
  const serviceProbeMaxRedirects = lanAllowed ? 3 : 1;
  const services = resolveHomelabServices(checkBody.services)
    .filter((s) => s.enabled && s.url.trim().length > 0)
    .slice(0, maxServices);

  const haBaseUrl = normalizeHomelabBaseUrl(checkBody.homeAssistant?.baseUrl);
  const haToken =
    typeof checkBody.homeAssistant?.accessToken === 'string'
      ? checkBody.homeAssistant.accessToken.trim()
      : '';
  const haEntities = haBaseUrl
    ? resolveHomeAssistantEntities(checkBody.homeAssistant?.entities)
        .filter((e) => e.enabled)
        .slice(0, MAX_HA_ENTITIES)
    : [];
  const cameras = resolveHomelabCameras(checkBody.cameras)
    .filter((c) => c.enabled)
    .slice(0, MAX_HOMELAB_CAMERAS);

  const [serviceResults, entityResults, cameraResults] = await Promise.all([
    Promise.all(
      services.map(async (service): Promise<HomelabServiceStatus> => {
        const startMs = Date.now();
        try {
          const res = await fetchExternal(service.url, {
            maxBytes: PROBE_MAX_BYTES,
            timeoutMs: PROBE_TIMEOUT_MS,
            allowPrivateNetwork: true,
            maxRedirects: serviceProbeMaxRedirects,
            headers: {
              Accept: 'application/json, text/html;q=0.8, */*;q=0.5',
              'User-Agent': 'AmbientlyHomeLabMonitor/1.0',
            },
          });
          const latencyMs = Math.max(1, Date.now() - startMs);
          const classified = classifyServiceProbeResult({
            ok: res.ok,
            status: res.status,
            latencyMs,
            bodySnippet: res.text.slice(0, 512),
          });
          return {
            id: service.id,
            name: service.name,
            preset: service.preset,
            state: classified.state,
            statusCode: res.status,
            latencyMs,
            detail: classified.detail,
          };
        } catch (err) {
          const blockedByLanGate = isLanGatedRejection(service.url, err, lanAllowed);
          return {
            id: service.id,
            name: service.name,
            preset: service.preset,
            state: 'DOWN',
            statusCode: null,
            latencyMs: null,
            blockedByLanGate,
            detail: blockedByLanGate
              ? lanGateMessage()
              : safeProbeErrorMessage(err, 'Upstream unreachable'),
          };
        }
      })
    ),
    Promise.all(
      haEntities.map(async (target): Promise<HomeAssistantEntityReading> => {
        if (!isValidHomeAssistantEntityId(target.entityId)) {
          return {
            id: target.id,
            entityId: target.entityId,
            label: target.label || target.entityId,
            state: 'error',
            formattedValue: 'Invalid ID',
            tone: 'alert',
            iconHint: target.iconHint,
            error: 'Invalid Home Assistant entity_id',
          };
        }

        const entityUrl = `${haBaseUrl}/api/states/${encodeURIComponent(target.entityId)}`;
        try {
          const res = await fetchExternal(entityUrl, {
            maxBytes: PROBE_MAX_BYTES,
            timeoutMs: PROBE_TIMEOUT_MS,
            allowPrivateNetwork: true,
            // Never follow redirects when sending an Authorization bearer token
            maxRedirects: 0,
            headers: {
              Accept: 'application/json',
              ...(haToken ? { Authorization: `Bearer ${haToken}` } : {}),
              'User-Agent': 'AmbientlyHomeAssistantGlance/1.0',
            },
          });

          if (res.status === 401 || res.status === 403) {
            return {
              id: target.id,
              entityId: target.entityId,
              label: target.label || target.entityId,
              state: 'error',
              formattedValue: 'Auth Error',
              tone: 'alert',
              iconHint: target.iconHint,
              error: 'Unauthorized (check HA token)',
            };
          }

          if (res.status === 404) {
            return {
              id: target.id,
              entityId: target.entityId,
              label: target.label || target.entityId,
              state: 'error',
              formattedValue: 'Not Found',
              tone: 'warn',
              iconHint: target.iconHint,
              error: `Entity ${target.entityId} not found`,
            };
          }

          if (!res.ok) {
            return {
              id: target.id,
              entityId: target.entityId,
              label: target.label || target.entityId,
              state: 'error',
              formattedValue: `HTTP ${res.status}`,
              tone: 'alert',
              iconHint: target.iconHint,
              error: `Home Assistant returned HTTP ${res.status}`,
            };
          }

          const parsed = JSON.parse(res.text) as {
            state?: unknown;
            attributes?: Record<string, unknown>;
            last_updated?: unknown;
          };
          return formatHomeAssistantEntityReading(target, parsed);
        } catch (err) {
          const blockedByLanGate = isLanGatedRejection(entityUrl, err, lanAllowed);
          return {
            id: target.id,
            entityId: target.entityId,
            label: target.label || target.entityId,
            state: 'error',
            formattedValue: blockedByLanGate ? 'LAN Locked' : 'Offline',
            tone: 'neutral',
            iconHint: target.iconHint,
            blockedByLanGate,
            error: blockedByLanGate
              ? lanGateMessage()
              : safeProbeErrorMessage(err, 'Upstream unreachable'),
          };
        }
      })
    ),
    Promise.all(
      cameras.map(async (cam): Promise<HomelabCameraSnapshot> => {
        if (!lanAllowed) {
          return {
            id: cam.id,
            name: cam.name,
            state: 'ERROR',
            blockedByLanGate: true,
            error: lanGateMessage(
              'Camera snapshots require AMBIENTLY_ALLOW_PRIVATE_FEEDS=true on self-hosted Docker/Pi'
            ),
          };
        }

        let targetUrl = '';
        const headers: Record<string, string> = {
          Accept: 'image/jpeg,image/png,image/webp,image/gif',
          'User-Agent': 'AmbientlyHomeAssistantCamera/1.0',
        };
        let maxRedirects = 2;

        if (cam.sourceType === 'ha_entity') {
          if (!haBaseUrl || !cam.entityId || !isValidHomeAssistantCameraEntityId(cam.entityId)) {
            return {
              id: cam.id,
              name: cam.name,
              state: 'ERROR',
              error: 'Valid Home Assistant URL and camera.* entity ID required',
            };
          }
          targetUrl = `${haBaseUrl}/api/camera_proxy/${encodeURIComponent(cam.entityId)}`;
          if (haToken) {
            headers.Authorization = `Bearer ${haToken}`;
          }
          maxRedirects = 0;
        } else {
          targetUrl = (cam.snapshotUrl || '').trim();
          if (!/^https?:\/\//i.test(targetUrl)) {
            return {
              id: cam.id,
              name: cam.name,
              state: 'ERROR',
              error: 'Invalid snapshot URL',
            };
          }
        }

        try {
          const res = await fetchExternal(targetUrl, {
            maxBytes: MAX_CAMERA_SNAPSHOT_BYTES,
            timeoutMs: PROBE_TIMEOUT_MS,
            allowPrivateNetwork: true,
            maxRedirects,
            responseType: 'bytes',
            headers,
          });

          if (!res.ok) {
            return {
              id: cam.id,
              name: cam.name,
              state: 'ERROR',
              error: `HTTP ${res.status}`,
            };
          }

          const dataUrl = normalizeSafeRasterDataUrl(res.contentType, res.bytes);
          if (!dataUrl) {
            return {
              id: cam.id,
              name: cam.name,
              state: 'ERROR',
              error: 'Snapshot response was not a supported raster image (JPEG/PNG/WebP/GIF)',
            };
          }

          return {
            id: cam.id,
            name: cam.name,
            state: 'OK',
            imageDataUrl: dataUrl,
            fetchedAt: new Date().toISOString(),
          };
        } catch (err) {
          return {
            id: cam.id,
            name: cam.name,
            state: 'ERROR',
            error: safeProbeErrorMessage(err, 'Upstream unreachable'),
          };
        }
      })
    ),
  ]);

  const responsePayload: HomelabApiCheckResponse = {
    lanAllowed,
    ...lanBlockedByHostField(),
    checkedAt: new Date().toISOString(),
    services: serviceResults,
    entities: entityResults,
    ...(cameraResults.length > 0 ? { cameras: cameraResults } : {}),
  };

  return jsonResponse(responsePayload);
}
