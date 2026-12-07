// Shared bounded JSON request body reader for secret-URL POST API routes (/api/ical, /api/gphotos, /api/gdrive)

export const MAX_SECRET_FEED_POST_BODY_BYTES = 8 * 1024; // 8 KB cap

function jsonError(error: string, status: number): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'private, no-store',
    },
  });
}

export async function readBoundedJsonBody(
  request: Request,
  maxBytes: number = MAX_SECRET_FEED_POST_BODY_BYTES
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; response: Response }> {
  const lenHeader = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(lenHeader) && lenHeader > maxBytes) {
    return { ok: false, response: jsonError('Request payload too large.', 413) };
  }

  let rawText = '';
  if (!request.body || typeof request.body.getReader !== 'function') {
    rawText = await request.text();
    if (new TextEncoder().encode(rawText).byteLength > maxBytes) {
      return { ok: false, response: jsonError('Request payload too large.', 413) };
    }
  } else {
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
          return { ok: false, response: jsonError('Request payload too large.', 413) };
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
    rawText = new TextDecoder().decode(merged);
  }

  if (!rawText.trim()) {
    return { ok: false, response: jsonError('Missing JSON request body.', 400) };
  }

  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, response: jsonError('Request body must be a JSON object.', 400) };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, response: jsonError('Invalid JSON request body.', 400) };
  }
}
