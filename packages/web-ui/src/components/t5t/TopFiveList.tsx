import { Check, ListTodo, Plus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, ApiError, type TopFiveItem } from '../../lib/api';
import { t5tError } from '../../lib/t5t-api';
import { Badge, Button, EmptyState, IconButton, useToast } from '../../ui';
import styles from './TopFiveList.module.css';

interface TopFiveListProps {
  items: TopFiveItem[];
  project: string;
  canWrite: boolean;
  onChanged: () => void;
}

/** The project's TODO list. Add / check / uncheck / remove are
    optimistic — the row changes first, the server call follows, and a
    failure rolls back with an explanatory toast (§2.2.3). */
export function TopFiveList({ items, project, canWrite, onChanged }: TopFiveListProps) {
  const { toast } = useToast();
  const [text, setText] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  // Optimistic overlay: null = render props verbatim.
  const [optimistic, setOptimistic] = useState<TopFiveItem[] | null>(null);
  useEffect(() => {
    setOptimistic(null);
  }, [items]);

  const shown = optimistic ?? items;
  const open = shown.filter((i) => i.status === 'open');
  const done = shown.filter((i) => i.status === 'done');
  const shownOpen = open;

  const fail = (e: unknown, verb: string) => {
    setOptimistic(null); // roll back
    if (e instanceof ApiError && e.status === 401) return;
    toast({ title: t5tError(e, verb).message, variant: 'error' });
  };

  const add = async () => {
    const trimmed = text.trim();
    if (!trimmed || busyId) return;
    setBusyId('__add');
    const temp: TopFiveItem = {
      project,
      itemId: `pending-${Date.now()}`,
      text: trimmed,
      status: 'open',
      author: 'you',
      authorCanonical: '',
      replaces: null,
      createdAt: new Date().toISOString(),
      docId: '',
    };
    setOptimistic([temp, ...shown]);
    setText('');
    try {
      await api.postT5tTopFive({ project, text: trimmed });
      setOptimistic(null);
      onChanged();
      toast({ title: 'TODO added', variant: 'success' });
    } catch (e) {
      fail(e, 'Add TODO');
    } finally {
      setBusyId(null);
    }
  };

  const toggle = async (item: TopFiveItem) => {
    if (busyId) return;
    setBusyId(item.itemId);
    const next = item.status === 'done' ? 'open' : 'done';
    setOptimistic(shown.map((i) => (i.itemId === item.itemId ? { ...i, status: next } : i)));
    try {
      await api.postT5tTopFive({ project, itemId: item.itemId, status: next });
      setOptimistic(null);
      onChanged();
    } catch (e) {
      fail(e, 'Update TODO');
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (item: TopFiveItem) => {
    if (busyId) return;
    setBusyId(item.itemId);
    setOptimistic(shown.filter((i) => i.itemId !== item.itemId));
    try {
      await api.postT5tTopFive({ project, itemId: item.itemId, status: 'removed' });
      setOptimistic(null);
      onChanged();
      toast({ title: 'TODO removed' });
    } catch (e) {
      fail(e, 'Remove TODO');
    } finally {
      setBusyId(null);
    }
  };

  const row = (item: TopFiveItem) => (
    <li key={item.itemId} className={styles.row} data-done={item.status === 'done' ? '' : undefined}>
      {canWrite ? (
        <IconButton
          aria-label={item.status === 'done' ? `Reopen "${item.text}"` : `Mark "${item.text}" done`}
          aria-pressed={item.status === 'done'}
          size="sm"
          disabled={busyId !== null}
          onClick={() => void toggle(item)}
          className={styles.check}
          data-done={item.status === 'done' ? '' : undefined}
        >
          <Check size={14} aria-hidden />
        </IconButton>
      ) : (
        <span className={styles.checkStatic} data-done={item.status === 'done' ? '' : undefined}>
          <Check size={14} aria-hidden />
        </span>
      )}
      <span className={styles.text}>{item.text}</span>
      <span className={styles.who}>{item.author}</span>
      {canWrite ? (
        <IconButton
          aria-label={`Remove "${item.text}" from TODO`}
          size="sm"
          disabled={busyId !== null}
          onClick={() => void remove(item)}
        >
          <X size={14} aria-hidden />
        </IconButton>
      ) : null}
    </li>
  );

  return (
    <section className={styles.panel} aria-label="TODO list">
      <div className={styles.head}>
        <span className="ds-eyebrow">TODO</span>
        <Badge tone="default">
          {open.length} open · {done.length} done
        </Badge>
      </div>

      {shown.length === 0 ? (
        <EmptyState
          icon={<ListTodo size={20} aria-hidden />}
          title="No TODO items"
          description={canWrite ? 'Track the project work here.' : 'The project owner has not set any TODO items yet.'}
        />
      ) : (
        <ul className={styles.list}>
          {shownOpen.map(row)}
          {done.map(row)}
        </ul>
      )}

      {canWrite ? (
        <div className={styles.addRow}>
          <input
            type="text"
            className={styles.addInput}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void add();
              }
            }}
            placeholder="Add a TODO… (Enter)"
            spellCheck={false}
            aria-label="New TODO"
            disabled={busyId !== null}
          />
          <Button variant="secondary" size="sm" onClick={() => void add()} disabled={!text.trim() || busyId !== null}>
            <Plus size={14} aria-hidden /> Add
          </Button>
        </div>
      ) : null}
    </section>
  );
}
