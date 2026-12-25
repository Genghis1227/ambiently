/**
 * Media Search Service
 *
 * Provides instant search and trending media for GIPHY (GIFs & transparent stickers)
 * and Wikimedia Commons (free public domain images).
 */

export interface MediaSearchResult {
  id: string;
  title: string;
  url: string; // Full resolution URL (WebP for GIPHY animations/stickers)
  previewUrl: string; // Thumbnail / optimized preview
  mp4Url?: string; // Hardware-decoded MP4 video stream for opaque GIPHY GIFs
  width?: number;
  height?: number;
  source: 'giphy_gif' | 'giphy_sticker' | 'wikimedia';
}

export interface MediaSearchPage {
  items: MediaSearchResult[];
  hasMore: boolean;
  nextOffset: number;
  error?: string;
}

const GIPHY_API_KEY = 'Gc7131jiJuvI7IdN0HZ1D7nh0ow5BU6g';
export const GIPHY_MAX_OFFSET = 4999;
export const WIKIMEDIA_MAX_LIMIT = 50;
const MAX_WIKIMEDIA_CONTINUATIONS = 3;

const UNSUPPORTED_WIKIMEDIA_EXTENSIONS = new Set([
  'svg',
  'tif',
  'tiff',
  'pdf',
  'ogg',
  'webm',
  'ogv',
]);

/**
 * Appends incoming search results while preserving order and preventing duplicate keys
 * when live trending/search feeds shift between pages.
 */
export function mergeUniqueMediaResults(
  existing: MediaSearchResult[],
  incoming: MediaSearchResult[]
): MediaSearchResult[] {
  if (incoming.length === 0) return existing;
  const seen = new Set(existing.map((item) => `${item.source}:${item.id}`));
  const merged = [...existing];
  for (const item of incoming) {
    const key = `${item.source}:${item.id}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(item);
    }
  }
  return merged;
}

/**
 * Search GIPHY for a page of animated GIFs or transparent stickers with offset pagination.
 */
export async function searchGiphyPage(
  query = '',
  type: 'gifs' | 'stickers' = 'gifs',
  limit = 24,
  offset = 0,
  signal?: AbortSignal
): Promise<MediaSearchPage> {
  const trimmed = query.trim();
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const safeOffset = Math.max(0, Math.floor(offset));

  if (safeOffset > GIPHY_MAX_OFFSET) {
    return { items: [], hasMore: false, nextOffset: safeOffset };
  }

  const endpoint = trimmed
    ? `https://api.giphy.com/v1/${type}/search?api_key=${GIPHY_API_KEY}&q=${encodeURIComponent(
        trimmed
      )}&limit=${safeLimit}&offset=${safeOffset}&rating=g`
    : `https://api.giphy.com/v1/${type}/trending?api_key=${GIPHY_API_KEY}&limit=${safeLimit}&offset=${safeOffset}&rating=g`;

  try {
    const res = await fetch(endpoint, { signal });
    if (!res.ok) {
      console.warn(`GIPHY API responded with status ${res.status}`);
      return {
        items: [],
        hasMore: false,
        nextOffset: safeOffset,
        error: `GIPHY responded with status ${res.status}`,
      };
    }
    const json = await res.json();
    if (!json?.data || !Array.isArray(json.data)) {
      return { items: [], hasMore: false, nextOffset: safeOffset };
    }

    const items: MediaSearchResult[] = json.data
      .map((item: any): MediaSearchResult | null => {
        const url =
          item?.images?.original?.webp ||
          item?.images?.original?.url ||
          item?.images?.downsized?.url ||
          item?.images?.fixed_height?.url;
        const previewUrl =
          item?.images?.fixed_height?.webp ||
          item?.images?.fixed_height_small?.webp ||
          item?.images?.fixed_height?.url ||
          item?.images?.fixed_height_small?.url ||
          item?.images?.original?.url;
        if (!item?.id || !url || !previewUrl) return null;

        return {
          id: String(item.id),
          title: item.title || `${type === 'stickers' ? 'Sticker' : 'GIF'} ${item.id}`,
          url,
          previewUrl,
          mp4Url:
            type === 'gifs'
              ? item.images?.original?.mp4 || item.images?.fixed_height?.mp4 || undefined
              : undefined,
          width: parseInt(item.images?.original?.width || '0', 10),
          height: parseInt(item.images?.original?.height || '0', 10),
          source: type === 'stickers' ? 'giphy_sticker' : 'giphy_gif',
        };
      })
      .filter((item: MediaSearchResult | null): item is MediaSearchResult => item !== null);

    const pagination = json?.pagination;
    const responseOffset =
      typeof pagination?.offset === 'number' && Number.isFinite(pagination.offset)
        ? pagination.offset
        : safeOffset;
    const responseCount =
      typeof pagination?.count === 'number' && Number.isFinite(pagination.count)
        ? pagination.count
        : json.data.length;
    const nextOffset = responseOffset + responseCount;
    const totalCount =
      typeof pagination?.total_count === 'number' && Number.isFinite(pagination.total_count)
        ? pagination.total_count
        : null;
    const hasMore =
      responseCount > 0 &&
      nextOffset <= GIPHY_MAX_OFFSET &&
      (totalCount !== null ? nextOffset < totalCount : responseCount >= safeLimit);

    return { items, hasMore, nextOffset };
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      return { items: [], hasMore: false, nextOffset: safeOffset };
    }
    console.error('Failed to fetch from GIPHY:', err);
    return {
      items: [],
      hasMore: false,
      nextOffset: safeOffset,
      error: 'Failed to fetch from GIPHY',
    };
  }
}

/**
 * Search GIPHY for animated GIFs or transparent stickers
 */
export async function searchGiphy(
  query = '',
  type: 'gifs' | 'stickers' = 'gifs',
  limit = 24,
  signal?: AbortSignal
): Promise<MediaSearchResult[]> {
  const page = await searchGiphyPage(query, type, limit, 0, signal);
  return page.items;
}

/**
 * Search Wikimedia Commons for a page of free public domain raster images with gsroffset pagination.
 */
export async function searchWikimediaImagesPage(
  query: string,
  limit = 24,
  offset = 0,
  signal?: AbortSignal
): Promise<MediaSearchPage> {
  const trimmed = query.trim() || 'scenery wallpaper';
  const safeLimit = Math.max(1, Math.min(WIKIMEDIA_MAX_LIMIT, Math.floor(limit)));
  let currentOffset = Math.max(0, Math.floor(offset));
  const results: MediaSearchResult[] = [];
  const seenIds = new Set<string>();
  let hasMore = false;

  try {
    for (let attempt = 0; attempt < MAX_WIKIMEDIA_CONTINUATIONS; attempt++) {
      if (signal?.aborted) {
        return { items: [], hasMore: false, nextOffset: currentOffset };
      }

      const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
        trimmed
      )}&gsrnamespace=6&gsrlimit=${safeLimit}&gsroffset=${currentOffset}&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=800&format=json&origin=*`;

      const res = await fetch(url, { signal });
      if (!res.ok) {
        console.warn(`Wikimedia Commons responded with status ${res.status}`);
        return {
          items: results,
          hasMore: false,
          nextOffset: currentOffset,
          error: `Wikimedia Commons responded with status ${res.status}`,
        };
      }

      const json = await res.json();
      const pages = json?.query?.pages;
      if (pages && typeof pages === 'object') {
        const sortedPages = Object.entries(pages)
          .map(([key, page]: [string, any]) => ({ key, page }))
          .sort(
            (a, b) =>
              (typeof a.page?.index === 'number' ? a.page.index : Number.MAX_SAFE_INTEGER) -
              (typeof b.page?.index === 'number' ? b.page.index : Number.MAX_SAFE_INTEGER)
          );

        for (const { key, page } of sortedPages) {
          const info = page?.imageinfo?.[0];
          if (!info || !info.thumburl) continue;

          // Strip out SVG/TIFF/document/video files that may not render as standard photos in <img>
          const cleanUrlPath = String(info.url || '').split(/[?#]/)[0];
          const extension = cleanUrlPath.split('.').pop()?.toLowerCase() || '';
          if (UNSUPPORTED_WIKIMEDIA_EXTENSIONS.has(extension)) {
            continue;
          }

          const id = String(page.pageid || key);
          if (seenIds.has(id)) continue;
          seenIds.add(id);

          results.push({
            id,
            title: (page.title || '').replace(/^File:/, '').replace(/\.[^/.]+$/, ''),
            url: info.thumburl || info.url,
            previewUrl: info.thumburl || info.url,
            width: info.width,
            height: info.height,
            source: 'wikimedia',
          });
        }
      }

      const rawContinue = json?.continue?.gsroffset;
      const continueOffset =
        typeof rawContinue === 'number' && Number.isFinite(rawContinue) && rawContinue > currentOffset
          ? rawContinue
          : null;

      if (continueOffset !== null) {
        currentOffset = continueOffset;
        hasMore = true;
      } else {
        hasMore = false;
        break;
      }

      // Stop as soon as this batch yielded usable raster images; only auto-advance if an
      // entire Wikimedia batch consisted of filtered non-raster files (e.g., SVGs or PDFs).
      if (results.length > 0) {
        break;
      }
    }

    return { items: results, hasMore, nextOffset: currentOffset };
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      return { items: [], hasMore: false, nextOffset: currentOffset };
    }
    console.error('Failed to fetch from Wikimedia Commons:', err);
    return {
      items: results,
      hasMore: false,
      nextOffset: currentOffset,
      error: 'Failed to fetch from Wikimedia Commons',
    };
  }
}

/**
 * Search Wikimedia Commons for free public domain images
 */
export async function searchWikimediaImages(
  query: string,
  limit = 24,
  signal?: AbortSignal
): Promise<MediaSearchResult[]> {
  const page = await searchWikimediaImagesPage(query, limit, 0, signal);
  return page.items;
}
