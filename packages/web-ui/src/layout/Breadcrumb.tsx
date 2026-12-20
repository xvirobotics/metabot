import { Fragment } from 'react';
import { Link } from 'react-router';
import { ChevronRight } from 'lucide-react';
import styles from './Breadcrumb.module.css';

/* ============================================================
   Breadcrumb — pure route → crumbs mapping (structure is information:
   the trail IS the path, §2.2.2). Root pages show one crumb only.
   ============================================================ */

export interface Crumb {
  label: string;
  /** Intermediate crumbs link; the final crumb is current-page text. */
  to?: string;
}

const ROOT_LABELS: Record<string, string> = {
  '/': 'Overview',
  '/memory': 'Memory',
  '/chat': 'Chat',
  '/t5t': 'T5T',
  '/milestone-1': 'Milestone-1',
  '/skills': 'Skills',
  '/agents': 'Agents',
  '/settings': 'Settings',
  '/cli': 'CLI',
  '/search': 'Search',
  '/users': 'Users',
};

function decodeSegment(seg: string): string {
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

export function crumbsFor(pathname: string): Crumb[] {
  if (ROOT_LABELS[pathname]) return [{ label: ROOT_LABELS[pathname] }];

  if (pathname.startsWith('/memory/')) {
    const crumbs: Crumb[] = [{ label: 'Memory', to: '/memory' }];
    const segs = pathname.replace(/^\/memory\//, '').split('/').filter(Boolean);
    segs.forEach((seg, i) => {
      const rest = segs.slice(0, i + 1).join('/');
      crumbs.push({ label: decodeSegment(seg), to: i === segs.length - 1 ? undefined : `/memory/${rest}` });
    });
    return crumbs;
  }

  if (pathname.startsWith('/skills/')) {
    return [
      { label: 'Skills', to: '/skills' },
      { label: decodeSegment(pathname.replace(/^\/skills\//, '')) },
    ];
  }

  if (pathname.startsWith('/t5t/')) {
    return [
      { label: 'T5T', to: '/t5t' },
      { label: decodeSegment(pathname.replace(/^\/t5t\//, '')) },
    ];
  }

  // Unknown depth — show the raw trail rather than nothing.
  return pathname
    .split('/')
    .filter(Boolean)
    .map((seg) => ({ label: decodeSegment(seg) }));
}

export function Breadcrumb({ pathname }: { pathname: string }) {
  const crumbs = crumbsFor(pathname);
  return (
    <nav className={styles.crumbs} aria-label="Breadcrumb">
      {crumbs.map((crumb, i) => (
        <Fragment key={i}>
          {i > 0 ? <ChevronRight className={styles.sep} size={12} aria-hidden /> : null}
          {crumb.to ? (
            <Link className={styles.link} to={crumb.to}>
              {crumb.label}
            </Link>
          ) : (
            <span className={styles.current} aria-current={i === crumbs.length - 1 ? 'page' : undefined}>
              {crumb.label}
            </span>
          )}
        </Fragment>
      ))}
    </nav>
  );
}
