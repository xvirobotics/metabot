// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { extractToc } from '../src/components/memory/DocToc';
import { MarkdownBody } from '../src/components/memory/MarkdownBody';

afterEach(cleanup);

describe('extractToc', () => {
  it('collects H2/H3 headings with stable slugs, skipping H1/H4', () => {
    const items = extractToc(['# Title', '', '## Alpha', '', '### Beta One', '', '#### Too Deep', '', '## Gamma'].join('\n'));
    expect(items).toEqual([
      { level: 2, text: 'Alpha', slug: 'alpha' },
      { level: 3, text: 'Beta One', slug: 'beta-one' },
      { level: 2, text: 'Gamma', slug: 'gamma' },
    ]);
  });

  it('ignores headings inside fenced code blocks', () => {
    const md = ['## Real', '', '```md', '## not a heading', '### also not', '```', '', '## After'].join('\n');
    expect(extractToc(md).map((i) => i.slug)).toEqual(['real', 'after']);
  });

  it('dedupes repeated headings with numeric suffixes', () => {
    const items = extractToc('## Alpha\n\n## Alpha\n\n## Alpha');
    expect(items.map((i) => i.slug)).toEqual(['alpha', 'alpha-1', 'alpha-2']);
  });

  it('strips inline markdown marks and link syntax from text', () => {
    const items = extractToc('## **Bold** and `code`\n\n## [Guide](https://example.com) here');
    expect(items.map((i) => i.text)).toEqual(['Bold and code', 'Guide here']);
    expect(items.map((i) => i.slug)).toEqual(['bold-and-code', 'guide-here']);
  });

  it('keeps CJK characters in slugs', () => {
    const items = extractToc('## 部署 手册');
    expect(items[0]).toEqual({ level: 2, text: '部署 手册', slug: '部署-手册' });
  });

  it('falls back to a positional slug for headings with no slug-able text', () => {
    const items = extractToc('## 🚀');
    expect(items[0].slug).toMatch(/^section-/);
  });
});

describe('MarkdownBody heading anchors', () => {
  it('stamps TOC slugs as ids on rendered H2/H3 in document order', () => {
    const source = ['# Doc', '', '## Alpha', '', 'text', '', '### Beta', '', '## Alpha'].join('\n');
    const toc = extractToc(source);
    const { container } = render(<MarkdownBody source={source} toc={toc} />);

    const headings = container.querySelectorAll('h2, h3');
    expect(headings).toHaveLength(3);
    expect(Array.from(headings).map((h) => h.id)).toEqual(toc.map((t) => t.slug));
  });
});
