// @vitest-environment jsdom

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BrandLogo } from '../src/prototype/components/shared';

describe('BrandLogo', () => {
  it('exposes the official wordmark to assistive technology', () => {
    render(<BrandLogo />);

    const logo = screen.getByRole('img', { name: 'XVI Robotics' });
    expect(logo.style.maskImage).toContain('/xvi-wordmark.png');
  });

  it('uses the compact company mark without announcing decorative artwork', () => {
    const { container } = render(<BrandLogo variant="mark" decorative />);

    const logo = container.firstElementChild as HTMLElement;
    expect(logo.getAttribute('aria-hidden')).toBe('true');
    expect(logo.style.maskImage).toContain('/xvi-mark.png');
  });
});
