/* ============================================================
   /search — unified search (redesign §4.3).
   Thin route: reads ?q=, owns the section hook, delegates
   rendering to components/search/SearchView. The query input at
   the top of the page stays; ⌘K (B4 shell) is the other entry.
   ============================================================ */

import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { SearchView } from '../components/search/SearchView';
import {
  useSearchSections,
  type SearchLoaders,
} from '../components/search/search-sections';
import styles from './search.module.css';

export function Search({ loaders }: { loaders?: SearchLoaders }) {
  const loc = useLocation();
  const nav = useNavigate();
  const q = new URLSearchParams(loc.search).get('q') || '';
  const { sections, retry, loadMoreMemory, loadMoreMemoryState } = useSearchSections(q, loaders);

  const onSearch = useCallback(
    (next: string) => nav(`/search?q=${encodeURIComponent(next)}`),
    [nav],
  );

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <p className={styles.eyebrow}>
          Unified search
        </p>
        <h1 className={styles.title}>{q ? `“${q}”` : 'Search'}</h1>
      </header>
      <SearchView
        q={q}
        sections={sections}
        onRetry={retry}
        onSearch={onSearch}
        loadMoreMemoryState={loadMoreMemoryState}
        onLoadMoreMemory={loadMoreMemory}
      />
    </div>
  );
}
