import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  GIPHY_MAX_OFFSET,
  mergeUniqueMediaResults,
  searchGiphyPage,
  searchWikimediaImagesPage,
  type MediaSearchResult,
} from '../src/services/mediaSearch';

describe('mediaSearch pagination & deduplication', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('paginates GIPHY searches with offset and respects pagination.total_count', async () => {
    const requestedUrls: string[] = [];

    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requestedUrls.push(url);
      const parsed = new URL(url);
      const offset = Number(parsed.searchParams.get('offset') || '0');

      if (offset === 0) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'gif-1',
                title: 'First GIF',
                images: {
                  original: { webp: 'https://media.giphy.com/media/1/giphy.webp', mp4: 'https://media.giphy.com/media/1/giphy.mp4', width: '480', height: '270' },
                  fixed_height: { webp: 'https://media.giphy.com/media/1/200.webp' },
                },
              },
              {
                id: 'gif-2',
                title: 'Second GIF',
                images: {
                  original: { webp: 'https://media.giphy.com/media/2/giphy.webp', width: '480', height: '270' },
                  fixed_height: { webp: 'https://media.giphy.com/media/2/200.webp' },
                },
              },
            ],
            pagination: { total_count: 3, count: 2, offset: 0 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({
          data: [
            {
              id: 'gif-3',
              title: 'Third GIF',
              images: {
                original: { webp: 'https://media.giphy.com/media/3/giphy.webp', width: '480', height: '270' },
                fixed_height: { webp: 'https://media.giphy.com/media/3/200.webp' },
              },
            },
          ],
          pagination: { total_count: 3, count: 1, offset: 2 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const page1 = await searchGiphyPage('celebration', 'gifs', 2, 0);
    assert.equal(page1.items.length, 2);
    assert.equal(page1.hasMore, true);
    assert.equal(page1.nextOffset, 2);
    assert.equal(page1.items[0].mp4Url, 'https://media.giphy.com/media/1/giphy.mp4');

    const page2 = await searchGiphyPage('celebration', 'gifs', 2, page1.nextOffset);
    assert.equal(page2.items.length, 1);
    assert.equal(page2.items[0].id, 'gif-3');
    assert.equal(page2.hasMore, false);
    assert.equal(page2.nextOffset, 3);

    assert.equal(requestedUrls.length, 2);
    assert.match(requestedUrls[0], /\/v1\/gifs\/search\?.*offset=0.*rating=g/);
    assert.match(requestedUrls[1], /\/v1\/gifs\/search\?.*offset=2.*rating=g/);
  });

  it('caps GIPHY pagination at GIPHY_MAX_OFFSET and surfaces HTTP errors for retry', async () => {
    const capped = await searchGiphyPage('cats', 'stickers', 24, GIPHY_MAX_OFFSET + 1);
    assert.equal(capped.items.length, 0);
    assert.equal(capped.hasMore, false);

    globalThis.fetch = (async () => new Response('Rate limited', { status: 429 })) as typeof fetch;
    const failed = await searchGiphyPage('cats', 'stickers', 24, 24);
    assert.equal(failed.items.length, 0);
    assert.equal(failed.hasMore, false);
    assert.equal(failed.nextOffset, 24);
    assert.ok(failed.error?.includes('429'));
  });

  it('paginates Wikimedia Commons with gsroffset, preserves relevance order, and skips non-raster-only batches', async () => {
    const requestedOffsets: string[] = [];

    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const parsed = new URL(url);
      const offset = parsed.searchParams.get('gsroffset') || '0';
      requestedOffsets.push(offset);

      // Page at offset 0 contains only filtered SVG/PDF files but has a continuation cursor
      if (offset === '0') {
        return new Response(
          JSON.stringify({
            continue: { gsroffset: 24 },
            query: {
              pages: {
                '101': {
                  pageid: 101,
                  index: 1,
                  title: 'File:VectorLogo.svg',
                  imageinfo: [
                    {
                      url: 'https://upload.wikimedia.org/wikipedia/commons/a/a1/VectorLogo.svg',
                      thumburl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/VectorLogo.svg/800px-VectorLogo.svg.png',
                      width: 800,
                      height: 600,
                    },
                  ],
                },
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      // Auto-continued page at offset 24 yields valid raster images out of pageid order
      if (offset === '24') {
        return new Response(
          JSON.stringify({
            continue: { gsroffset: 48 },
            query: {
              pages: {
                '999': {
                  pageid: 999,
                  index: 2,
                  title: 'File:Second_Mountain.jpg',
                  imageinfo: [
                    {
                      url: 'https://upload.wikimedia.org/wikipedia/commons/b/b2/Second_Mountain.jpg',
                      thumburl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/b/b2/Second_Mountain.jpg/800px-Second_Mountain.jpg',
                      width: 1600,
                      height: 900,
                    },
                  ],
                },
                '200': {
                  pageid: 200,
                  index: 1,
                  title: 'File:First_Mountain.png',
                  imageinfo: [
                    {
                      url: 'https://upload.wikimedia.org/wikipedia/commons/c/c3/First_Mountain.png',
                      thumburl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/c/c3/First_Mountain.png/800px-First_Mountain.png',
                      width: 1200,
                      height: 800,
                    },
                  ],
                },
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      // Final page at offset 48 has no `continue`
      return new Response(
        JSON.stringify({
          query: {
            pages: {
              '305': {
                pageid: 305,
                index: 1,
                title: 'File:Third_Mountain.webp',
                imageinfo: [
                  {
                    url: 'https://upload.wikimedia.org/wikipedia/commons/d/d4/Third_Mountain.webp',
                    thumburl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/d/d4/Third_Mountain.webp/800px-Third_Mountain.webp',
                    width: 1000,
                    height: 750,
                  },
                ],
              },
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const page1 = await searchWikimediaImagesPage('mountains', 24, 0);
    assert.deepEqual(requestedOffsets, ['0', '24']);
    assert.deepEqual(
      page1.items.map((item) => item.id),
      ['200', '999']
    );
    assert.equal(page1.items[0].title, 'First_Mountain');
    assert.equal(page1.hasMore, true);
    assert.equal(page1.nextOffset, 48);

    const page2 = await searchWikimediaImagesPage('mountains', 24, page1.nextOffset);
    assert.deepEqual(requestedOffsets, ['0', '24', '48']);
    assert.deepEqual(
      page2.items.map((item) => item.id),
      ['305']
    );
    assert.equal(page2.hasMore, false);
  });

  it('deduplicates overlapping pages by source and id while preserving order', () => {
    const existing: MediaSearchResult[] = [
      { id: 'a1', title: 'A1', url: 'https://example.com/a1.webp', previewUrl: 'https://example.com/a1.webp', source: 'giphy_gif' },
      { id: 'a2', title: 'A2', url: 'https://example.com/a2.webp', previewUrl: 'https://example.com/a2.webp', source: 'giphy_gif' },
    ];
    const incoming: MediaSearchResult[] = [
      { id: 'a2', title: 'A2 Duplicate', url: 'https://example.com/a2.webp', previewUrl: 'https://example.com/a2.webp', source: 'giphy_gif' },
      { id: 'a3', title: 'A3', url: 'https://example.com/a3.webp', previewUrl: 'https://example.com/a3.webp', source: 'giphy_gif' },
      { id: 'a2', title: 'A2 Sticker', url: 'https://example.com/a2s.webp', previewUrl: 'https://example.com/a2s.webp', source: 'giphy_sticker' },
    ];

    const merged = mergeUniqueMediaResults(existing, incoming);
    assert.deepEqual(
      merged.map((item) => `${item.source}:${item.id}`),
      ['giphy_gif:a1', 'giphy_gif:a2', 'giphy_gif:a3', 'giphy_sticker:a2']
    );
  });
});
