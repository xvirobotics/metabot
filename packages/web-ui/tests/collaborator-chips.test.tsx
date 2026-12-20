import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CollaboratorChips } from '../src/components/CollaboratorChips';

describe('CollaboratorChips', () => {
  it('renders unique avatar chips with the full @name in aria + tooltip trigger', () => {
    const html = renderToStaticMarkup(
      <CollaboratorChips collaborators={['runtime-engineer', 'reviewer-codex', 'runtime-engineer', '  ']} />,
    );

    expect(html).toContain('aria-label="shared agents"');
    expect(html).toContain('aria-label="@runtime-engineer"');
    expect(html).toContain('aria-label="@reviewer-codex"');
    expect(html).toContain('>R<'); // uppercase initial of both agents
    expect(html.match(/@runtime-engineer/g)).toHaveLength(1);
  });

  it('renders nothing for an empty collaborator list', () => {
    expect(renderToStaticMarkup(<CollaboratorChips collaborators={[]} />)).toBe('');
  });

  it('supports the T5T project label', () => {
    const html = renderToStaticMarkup(<CollaboratorChips collaborators={['cli-engineer']} label="共享 agents" />);
    expect(html).toContain('aria-label="共享 agents"');
    expect(html).toContain('aria-label="@cli-engineer"');
  });
});
