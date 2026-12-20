import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Globe, Search } from 'lucide-react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { cn } from '@/lib/utils';
import { cappedStagger } from '@/lib/motion';
import type { MemoryDoc, UserBucket } from '@/data/mock';
import { docsInDir } from '@/data/memory';
import { useRealData } from '@/data/real-data';
import { Avatar, EmptyState, FolderTree, StatChip, useToast } from '@/components/shared';
import DocCard from '@/components/memory/DocCard';

/**
 * 按用户浏览 `/users` — users.md
 * 状态 A：总览网格（Shared/Public 通栏卡 + 用户卡网格 + 实时过滤）
 * 状态 B：钻取视图（返回条 + 用户档案横幅 + 树/文档双栏 + Bot 子空间横条）
 * 钻取目标由 `?u=<name>`（或通配路由 /users/<name>）驱动，浏览器回退可回总览。
 */

const EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

// ---------------------------------------------------------------------------
// 状态 A — Section 2：Shared / Public 通栏卡
// ---------------------------------------------------------------------------

function SharedCard({ onOpen, docs, tags }: { onOpen: () => void; docs: number; tags: string[] }) {
  return (
    <motion.button
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: 0.2, ease: EASE }}
      whileHover={{ y: -2 }}
      onClick={onOpen}
      className="group glass relative w-full overflow-hidden rounded-xl p-5 text-left transition-colors duration-200 hover:border-accent-2"
    >
      <div className="flex items-center gap-4">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-accent-soft text-accent-2">
          <Globe size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[16px] font-semibold text-1">Shared / Public</div>
          <div className="mt-0.5 font-mono text-[12px] text-3">
            shared/ · {docs} 篇文档
          </div>
        </div>
        <span className="hidden gap-1.5 sm:flex">
          {tags.map((t) => (
            <span
              key={t}
              className="rounded-full border border-[var(--border-subtle)] px-2 py-0.5 font-mono text-[11px] leading-none text-3"
            >
              {t}
            </span>
          ))}
        </span>
        <ArrowRight
          size={16}
          className="shrink-0 text-3 transition-all duration-200 group-hover:translate-x-0.5 group-hover:text-1-2"
        />
      </div>
      {/* 卡底 2px 青绿渐变线（共享 = 青绿） */}
      <span
        className="absolute bottom-0 left-0 h-0.5 w-full"
        style={{ background: 'linear-gradient(90deg, rgba(45,212,191,0.6), rgba(45,212,191,0.08))' }}
      />
    </motion.button>
  );
}

// ---------------------------------------------------------------------------
// 状态 A — Section 3：用户卡
// ---------------------------------------------------------------------------

function UserCard({ bucket, index, onOpen }: { bucket: UserBucket; index: number; onOpen: () => void }) {
  return (
    <motion.button
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, delay: 0.12 + cappedStagger(index), ease: EASE }}
      whileHover={{ y: -2 }}
      onClick={onOpen}
      className="group glass flex min-h-[148px] flex-col justify-between rounded-xl p-4 text-left transition-colors duration-200 hover:border-accent"
    >
      <div className="flex items-center gap-3">
        <Avatar id={bucket.email} size={40} />
        <div className="min-w-0">
          <div className="truncate text-[16px] font-semibold text-1">{bucket.name}</div>
          <div className="truncate font-mono text-[12px] text-2">{bucket.email}</div>
        </div>
        <ArrowRight
          size={14}
          className="ml-auto shrink-0 text-3 opacity-0 transition-all duration-200 group-hover:translate-x-0.5 group-hover:text-1 group-hover:opacity-100"
        />
      </div>

      <div className="mt-3 flex items-center gap-2 font-mono text-[12px] text-2">
        <span>{bucket.docs} docs</span>
        <span className="text-3">·</span>
        <span className="flex items-center gap-1.5">
          {bucket.recent7d > 0 && (
            <span className="relative inline-flex h-1.5 w-1.5">
              <span className="absolute inset-0 animate-pulse-ring rounded-full bg-accent" />
              <span className="relative h-1.5 w-1.5 rounded-full bg-accent" />
            </span>
          )}
          {bucket.recent7d} 最近 7 天
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {bucket.topDirs.map((d) => (
          <span
            key={d}
            className="rounded border border-[var(--border-subtle)] bg-[var(--bg-2)] px-1.5 py-0.5 font-mono text-[11px] leading-none text-3"
          >
            {d}
          </span>
        ))}
      </div>

      {bucket.bots.length > 0 && (
        <div className="mt-2.5 flex items-center gap-2 border-t border-[var(--border-subtle)] pt-2">
          <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-violet">agents:</span>
          <span className="flex flex-wrap items-center gap-1.5">
            {bucket.bots.map((b) => (
              <span key={b} className="flex items-center gap-1 font-mono text-[11px] text-2">
                <Avatar id={b} type="agent" size={14} />
                {b}
              </span>
            ))}
          </span>
        </div>
      )}
    </motion.button>
  );
}

// ---------------------------------------------------------------------------
// 状态 B — 钻取视图
// ---------------------------------------------------------------------------

function DrillView({ name }: { name: string }) {
  const navigate = useNavigate();
  const toast = useToast();
  const { agents, documents, memoryTree, toggleStar: persistStar } = useRealData();
  const usersRoot = memoryTree.find((node) => node.path === '/users');
  const agentsRoot = memoryTree.find((node) => node.path === '/agents');
  const buckets = useMemo<UserBucket[]>(
    () =>
      (usersRoot?.children ?? []).map((node) => {
        const email = node.name;
        const prefix = `${node.path}/`;
        return {
          name: email.split('@')[0],
          email,
          docs: node.count,
          recent7d: documents.filter(
            (doc) => doc.path.startsWith(prefix) && Date.now() - new Date(doc.updatedAt).getTime() <= 7 * 86_400_000,
          ).length,
          topDirs: (node.children ?? []).slice(0, 3).map((child) => `${child.name}/`),
          bots: agents.filter((agent) => agent.owner === email).map((agent) => agent.name),
        };
      }),
    [agents, documents, usersRoot],
  );
  const bucket = buckets.find((b) => b.name === name || b.email === name);
  const isShared = name === 'shared';

  const userNode = usersRoot?.children?.find((node) => node.name === bucket?.email);
  const tree = isShared
    ? memoryTree.filter((node) => node.path !== '/users' && node.path !== '/agents')
    : userNode?.children?.length
      ? userNode.children
      : userNode
        ? [userNode]
        : [];
  const botTrees = (agentsRoot?.children ?? []).filter((node) => bucket?.bots.includes(node.name));
  const [dir, setDir] = useState<string>(tree[0]?.path ?? '/shared/design');
  const starredIds = useMemo(() => new Set(documents.filter((doc) => doc.starred).map((doc) => doc.id)), [documents]);

  const docs = useMemo(() => docsInDir(documents, dir), [dir, documents]);

  const toggleStar = async (doc: MemoryDoc) => {
    try {
      await persistStar(doc);
      toast(doc.starred ? '已取消收藏' : '已收藏');
    } catch {
      toast('收藏更新失败，请重试');
    }
  };

  if (!bucket && !isShared) {
    return (
      <EmptyState
        title={`没有名为 ${name} 的空间`}
        description="返回总览，选择一个存在的用户 / Bot / 共享空间"
        action={{ label: '← 全部用户', onClick: () => navigate('/users') }}
        className="py-24"
      />
    );
  }

  const title = isShared ? 'Shared / Public' : bucket!.name;
  const email = isShared ? 'shared/ · 全员可见' : bucket!.email;
  const sharedDocs = documents.filter((doc) => !doc.path.startsWith('/users/') && !doc.path.startsWith('/agents/'));
  const docTotal = isShared ? sharedDocs.length : bucket!.docs;
  const recent = isShared
    ? sharedDocs.filter((doc) => Date.now() - new Date(doc.updatedAt).getTime() <= 7 * 86_400_000).length
    : bucket!.recent7d;
  const botCount = isShared ? 0 : bucket!.bots.length;
  const bots = isShared ? [] : bucket!.bots;

  return (
    <div>
      {/* 返回条 */}
      <motion.button
        initial={{ opacity: 0, x: -8 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.25 }}
        onClick={() => navigate('/users')}
        className="flex items-center gap-1.5 font-mono text-[12px] text-3 transition-colors hover:text-1"
      >
        <ArrowLeft size={13} /> 全部用户
      </motion.button>

      {/* 用户档案横幅 */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: EASE }}
        className="glass mt-4 flex flex-wrap items-center gap-x-10 gap-y-5 rounded-xl px-6 py-5"
      >
        <div className="flex min-w-[220px] items-center gap-4">
          {isShared ? (
            <span className="flex h-14 w-14 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-accent-soft text-accent-2">
              <Globe size={24} />
            </span>
          ) : (
            <Avatar id={email} size={56} />
          )}
          <div>
            <h1 className="font-display text-[24px] font-semibold tracking-[-0.02em] text-1">{title}</h1>
            <div className="mt-0.5 font-mono text-[12px] text-2">{email}</div>
          </div>
        </div>
        <div className="flex items-start gap-9">
          <StatChip label="文档总数" value={docTotal} color="text-accent" delay={0} />
          <StatChip label="本周更新" value={recent} pulse={recent > 0} delay={100} />
          <StatChip label="Bot 子空间" value={botCount} color="text-violet" delay={200} />
        </div>
      </motion.div>

      {/* 双栏钻取区 */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
        {/* 左：空间树 */}
        <motion.aside
          initial={{ opacity: 0, x: -16 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.3, ease: EASE }}
          className="glass h-fit rounded-xl p-3 lg:sticky lg:top-20"
        >
          <span className="eyebrow">{isShared ? 'SHARED SPACE' : `${name.toUpperCase()} 的空间`}</span>
          <FolderTree
            nodes={tree}
            selectedPath={dir}
            onSelect={(n) => setDir(n.path)}
            className="mt-2"
          />
          {botTrees.length > 0 && (
            <div className="mt-3 border-t border-[var(--border-subtle)] pt-2.5">
              <span className="eyebrow">
                BOT 子空间
              </span>
              <FolderTree
                nodes={botTrees}
                selectedPath={dir}
                onSelect={(n) => setDir(n.path)}
                className="mt-2"
              />
            </div>
          )}
        </motion.aside>

        {/* 右：当前目录文档列表 */}
        <div className="min-w-0">
          <div className="flex items-baseline gap-3">
            <span className="font-mono text-[12px] text-3">{dir}/</span>
            <span className="font-mono text-[11px] text-3">{docs.length} 篇</span>
          </div>
          <motion.div
            key={dir}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, ease: EASE }}
            className="glass mt-3 overflow-hidden rounded-xl"
          >
            {docs.length === 0 ? (
              <EmptyState title="此目录暂无文档" description="在左侧树里换一个目录看看" />
            ) : (
              <motion.div
                initial="closed"
                animate="open"
                variants={{ open: { transition: { staggerChildren: 0.006 } } }}
              >
                {docs.map((d) => (
                  <motion.div
                    key={d.id}
                    variants={{ closed: { opacity: 0, y: 12 }, open: { opacity: 1, y: 0 } }}
                    transition={{ duration: 0.3, ease: EASE }}
                  >
                    <DocCard
                      doc={d}
                      starred={starredIds.has(d.id)}
                      onSelect={(doc) => navigate(`/memory${doc.path}`)}
                      onToggleStar={toggleStar}
                    />
                  </motion.div>
                ))}
              </motion.div>
            )}
          </motion.div>
        </div>
      </div>

      {/* Bot 子空间横条 */}
      {bots.length > 0 && (
        <div className="mt-8">
          <span className="hud-label">// BOT SUBSPACES</span>
          <div className="mt-3 flex gap-3 overflow-x-auto pb-2">
            {bots.map((b, i) => {
              const count = botTrees.find((t) => t.name === b)?.count ?? 0;
              const botRoot = botTrees.find((t) => t.name === b)?.path ?? `/agents/${b}`;
              return (
                <motion.button
                  key={b}
                  initial={{ opacity: 0, x: 24 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.25, delay: 0.08 + cappedStagger(i), ease: EASE }}
                  onClick={() => setDir(botRoot)}
                  className={cn(
                    'glass flex w-[220px] shrink-0 items-center gap-3 rounded-xl p-3.5 text-left transition-colors duration-200 hover:border-violet',
                    dir.startsWith(botRoot) && 'border-violet',
                  )}
                >
                  <Avatar id={b} type="agent" size={32} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold text-1">{b}</span>
                    <span className="mt-0.5 block font-mono text-[11px] text-3">{count} docs</span>
                  </span>
                  <ArrowRight size={14} className="shrink-0 text-3" />
                </motion.button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function Users() {
  const params = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const { agents, documents, memoryTree } = useRealData();
  const usersRoot = memoryTree.find((node) => node.path === '/users');
  const userBuckets = useMemo<UserBucket[]>(
    () =>
      (usersRoot?.children ?? []).map((node) => {
        const prefix = `${node.path}/`;
        return {
          name: node.name.split('@')[0],
          email: node.name,
          docs: node.count,
          recent7d: documents.filter(
            (doc) => doc.path.startsWith(prefix) && Date.now() - new Date(doc.updatedAt).getTime() <= 7 * 86_400_000,
          ).length,
          topDirs: (node.children ?? []).slice(0, 3).map((child) => `${child.name}/`),
          bots: agents.filter((agent) => agent.owner === node.name).map((agent) => agent.name),
        };
      }),
    [agents, documents, usersRoot],
  );
  const sharedDocs = documents.filter((doc) => !doc.path.startsWith('/users/') && !doc.path.startsWith('/agents/'));
  const sharedTags = [...new Set(sharedDocs.flatMap((doc) => doc.tags))].slice(0, 3);
  // 兼容通配路由 /users/<name> 与查询参数 /users?u=<name>
  const name = params['*'] || searchParams.get('u') || undefined;

  const openSpace = (n: string) => setSearchParams({ u: n });

  if (name) {
    return (
      <div className="mx-auto max-w-[1280px] px-4 py-10 sm:px-6">
        <DrillView key={name} name={name} />
      </div>
    );
  }

  const q = query.trim().toLowerCase();
  const filteredBuckets = userBuckets.filter(
    (b) =>
      !q ||
      b.name.toLowerCase().includes(q) ||
      b.email.toLowerCase().includes(q) ||
      b.bots.some((bot) => bot.toLowerCase().includes(q)),
  );
  const showShared =
    !q || 'shared'.includes(q) || 'public'.includes(q) || sharedTags.some((t) => t.includes(q));

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-5 pb-12 sm:px-6 sm:py-6">
      {/* Section 1 — 页头（级联进场） */}
      <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
        <div>
          <motion.span
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: 0 }}
            className="hud-label block"
          >
            // NAMESPACES
          </motion.span>
          <motion.h1
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: 0.08, ease: EASE }}
            className="mt-2 font-display text-[30px] font-semibold tracking-[-0.02em] text-1"
          >
            按用户浏览
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: 0.16, ease: EASE }}
            className="mt-1.5 text-[13px] text-2"
          >
            Memory 按属主重新分桶 · 选择一个空间逐层钻取
          </motion.p>
        </div>
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.22, ease: EASE }}
          className="ml-auto flex h-9 w-[240px] items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] px-3 transition-colors focus-within:border-accent"
        >
          <Search size={13} className="shrink-0 text-3" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="过滤用户 / Bot…"
            className="w-full bg-transparent text-[12px] text-1 outline-none placeholder:text-3"
            style={{ caretColor: 'var(--accent)' }}
          />
        </motion.div>
      </div>

      {/* Section 2 — Shared / Public 通栏卡 */}
      {showShared && (
        <div className="mt-6">
          <SharedCard onOpen={() => openSpace('shared')} docs={sharedDocs.length} tags={sharedTags} />
        </div>
      )}

      {/* Section 3 — 用户卡网格 */}
      {filteredBuckets.length === 0 && !showShared ? (
        <EmptyState
          title="没有匹配的空间"
          description="换个关键词试试，或清空过滤条件"
          className="py-24"
        />
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredBuckets.map((b, i) => (
            <UserCard key={b.name} bucket={b} index={i} onOpen={() => openSpace(b.name)} />
          ))}
        </div>
      )}
    </div>
  );
}
