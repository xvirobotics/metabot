import { Link, useLocation } from 'react-router';
import { Star } from 'lucide-react';
import { FolderTree, type TreeFocusRequest } from './FolderTree';
import { cn } from '../ui';
import styles from './MemorySidebar.module.css';

export function MemorySidebar({
  activePath,
  focusRequest,
}: {
  activePath?: string;
  focusRequest?: TreeFocusRequest | null;
}) {
  const loc = useLocation();
  const view = new URLSearchParams(loc.search).get('view');
  const onHub = loc.pathname === '/memory' || loc.pathname === '/';
  const favoritesActive = onHub && view === 'favorites';

  return (
    <div className={styles.root}>
      <nav className={styles.quick} aria-label="Memory shortcuts">
        <Link
          to="/memory?view=favorites"
          className={cn(styles.quickLink, favoritesActive && styles.quickLinkActive)}
          aria-current={favoritesActive ? 'page' : undefined}
        >
          <Star size={13} aria-hidden="true" className={styles.quickIcon} />
          <span>Favorites</span>
        </Link>
      </nav>
      <FolderTree activePath={activePath} focusRequest={focusRequest} />
    </div>
  );
}
