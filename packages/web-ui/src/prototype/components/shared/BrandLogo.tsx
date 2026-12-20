import { cn } from '@/lib/utils';

interface BrandLogoProps {
  variant?: 'mark' | 'wordmark';
  className?: string;
  decorative?: boolean;
}

/**
 * Official XVI Robotics brand artwork supplied by the company.
 *
 * The source artwork is exposed as an alpha mask so one exact asset works in
 * both themes without filters, duplicate files, or a font approximation.
 */
export default function BrandLogo({
  variant = 'wordmark',
  className,
  decorative = false,
}: BrandLogoProps) {
  const source = variant === 'mark' ? '/xvi-mark.png' : '/xvi-wordmark.png';

  return (
    <span
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : 'XVI Robotics'}
      aria-hidden={decorative || undefined}
      className={cn('inline-block shrink-0 bg-current', className)}
      style={{
        WebkitMaskImage: `url(${source})`,
        maskImage: `url(${source})`,
        WebkitMaskPosition: 'center',
        maskPosition: 'center',
        WebkitMaskRepeat: 'no-repeat',
        maskRepeat: 'no-repeat',
        WebkitMaskSize: 'contain',
        maskSize: 'contain',
      }}
    />
  );
}
