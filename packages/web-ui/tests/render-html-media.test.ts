import { describe, expect, it } from 'vitest';
import {
  deferSignedMemoryImage,
  deferSignedMemoryVideo,
  hasMemoryAssetReferences,
  isSignedMemoryAssetSource,
  MEMORY_MEDIA_LAZY_SCRIPT,
} from '../src/lib/render-html';

class FakeElement {
  readonly attributes = new Map<string, string>();

  constructor(attributes: Record<string, string> = {}) {
    for (const [name, value] of Object.entries(attributes)) this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }
}

class FakeVideo extends FakeElement {
  constructor(
    attributes: Record<string, string> = {},
    private readonly sources: FakeElement[] = [],
  ) {
    super(attributes);
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }

  querySelectorAll(): Iterable<FakeElement> {
    return this.sources;
  }
}

describe('signed memory media lazy loading', () => {
  it('recognizes stored and virtual inline assets only when signed', () => {
    expect(isSignedMemoryAssetSource('/api/memory/assets/demo.mp4?asset_token=signed')).toBe(true);
    expect(isSignedMemoryAssetSource('/api/memory/inline-assets/doc/source-0?asset_token=signed')).toBe(true);
    expect(isSignedMemoryAssetSource('/api/memory/inline-assets/doc/source-0')).toBe(false);
    expect(isSignedMemoryAssetSource('/api/other/assets/demo.mp4?asset_token=signed')).toBe(false);
  });

  it('detects when a sandbox document needs memory asset preparation', () => {
    expect(hasMemoryAssetReferences('<video src="/api/memory/inline-assets/doc/0?asset_token=x">')).toBe(true);
    expect(hasMemoryAssetReferences('<img src="/api/memory/assets/image-id/file.jpg?asset_token=x">')).toBe(true);
    expect(hasMemoryAssetReferences('<script>const rows = [];</script>')).toBe(false);
  });

  it('defers a signed virtual asset through the existing lazy mechanism', () => {
    const src = '/api/memory/inline-assets/doc/source-0?asset_token=signed';
    const video = new FakeVideo({ src });

    expect(deferSignedMemoryVideo(video)).toBe(true);
    expect(video.getAttribute('src')).toBeNull();
    expect(video.getAttribute('data-metabot-src')).toBe(src);
    expect(video.getAttribute('data-metabot-lazy-media')).toBe('true');
    expect(video.getAttribute('preload')).toBe('none');
  });

  it('marks signed inline images for native lazy decoding', () => {
    const image = new FakeElement({ src: '/api/memory/inline-assets/doc/image-0?asset_token=signed' });

    expect(deferSignedMemoryImage(image)).toBe(true);
    expect(image.getAttribute('loading')).toBe('lazy');
    expect(image.getAttribute('decoding')).toBe('async');
    expect(image.getAttribute('fetchpriority')).toBe('low');
  });

  it('defers a signed poster until its video is near the viewport', () => {
    const poster = '/api/memory/inline-assets/doc/poster-0?asset_token=signed';
    const video = new FakeVideo({ poster });

    expect(deferSignedMemoryVideo(video)).toBe(true);
    expect(video.getAttribute('poster')).toBeNull();
    expect(video.getAttribute('data-metabot-poster')).toBe(poster);
  });

  it('prewarms nearby video metadata and switches to eager buffering on interaction', () => {
    expect(MEMORY_MEDIA_LAZY_SCRIPT).toContain("restoreMedia(media, 'metadata')");
    expect(MEMORY_MEDIA_LAZY_SCRIPT).toContain("restoreMedia(media, 'auto')");
    expect(MEMORY_MEDIA_LAZY_SCRIPT).toContain("media.setAttribute('preload', 'auto')");
    expect(MEMORY_MEDIA_LAZY_SCRIPT).toContain("addEventListener('pointerenter', restoreNow");
    expect(MEMORY_MEDIA_LAZY_SCRIPT).toContain("data-metabot-playback-warmed");
  });

  it('does not defer autoplay virtual assets', () => {
    const src = '/api/memory/inline-assets/doc/source-0?asset_token=signed';
    const video = new FakeVideo({ src, autoplay: '' });

    expect(deferSignedMemoryVideo(video)).toBe(false);
    expect(video.getAttribute('src')).toBe(src);
    expect(video.getAttribute('data-metabot-src')).toBeNull();
  });
});
