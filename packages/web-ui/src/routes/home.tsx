/* ============================================================
   Home — the memory hub at /memory (redesign §4.2):
   ?view=recents (default) · ?view=favorites · ?view=owners (&owner=…).
   Left: FolderTree navigation (MemoryLayout); right: the active view.
   Breadcrumb lives in the AppShell topbar — the hub does not re-create it.
   ============================================================ */

import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { Plus } from 'lucide-react';
import { Button, cn } from '../ui';
import { MemoryLayout } from '../components/memory/MemoryLayout';
import { RecentDocsTable } from '../components/memory/RecentDocsTable';
import { FavoritesView } from '../components/memory/FavoritesView';
import { OwnersView } from '../components/memory/OwnersView';
import { NewDocumentDialog } from '../components/memory/NewDocumentDialog';
import styles from '../components/memory/MemoryHub.module.css';

type HubView = 'recents' | 'favorites' | 'owners';

const VIEW_TABS: { view: HubView; label: string; to: string }[] = [
  { view: 'recents', label: 'Recents', to: '/memory' },
  { view: 'favorites', label: 'Favorites', to: '/memory?view=favorites' },
  { view: 'owners', label: 'By owner', to: '/memory?view=owners' },
];

export function Home() {
  const loc = useLocation();
  const rawView = new URLSearchParams(loc.search).get('view');
  const view: HubView = rawView === 'owners' || rawView === 'favorites' ? rawView : 'recents';
  const [newDocOpen, setNewDocOpen] = useState(false);

  // ⌘K "New document" action deep-links here with ?new=1 — open the dialog.
  useEffect(() => {
    if (new URLSearchParams(loc.search).get('new') === '1') setNewDocOpen(true);
  }, [loc.search]);

  return (
    <MemoryLayout>
      <header className={styles.head}>
        <nav className={styles.tabs} aria-label="Memory views">
          {VIEW_TABS.map((tab) => (
            <Link
              key={tab.view}
              to={tab.to}
              className={cn(styles.tab, view === tab.view && styles.tabActive)}
              aria-current={view === tab.view ? 'page' : undefined}
            >
              {tab.label}
            </Link>
          ))}
        </nav>
        <Button onClick={() => setNewDocOpen(true)}>
          <Plus size={14} aria-hidden="true" /> New document
        </Button>
      </header>
      {view === 'recents' ? <RecentDocsTable onNewDocument={() => setNewDocOpen(true)} /> : null}
      {view === 'favorites' ? <FavoritesView /> : null}
      {view === 'owners' ? <OwnersView /> : null}
      <NewDocumentDialog open={newDocOpen} onOpenChange={setNewDocOpen} />
    </MemoryLayout>
  );
}
