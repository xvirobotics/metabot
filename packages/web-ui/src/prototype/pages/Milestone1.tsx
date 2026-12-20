import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Link } from 'react-router';
import { Badge } from '@/components/shared';
import {
  MILESTONE1_CHARTER_URL,
  MILESTONE1_GOALS,
  MILESTONE1_INVENTORY_PATH,
  MILESTONE1_WORKSTREAMS,
  type Milestone1Project,
} from '@/data/milestone1';
import { api, type DocumentFull } from '../../lib/api';
import { memoryDocumentUrl } from '../../lib/memory-link';

type DocumentMetadata = Omit<DocumentFull, 'content'> & { content?: string };

interface MetadataState {
  metadata?: DocumentMetadata;
  error?: string;
}

const PROJECTS = MILESTONE1_WORKSTREAMS.flatMap((workstream) => workstream.projects);

function formatUpdatedAt(value: string | undefined): string {
  if (!value) return '更新时间未提供';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '更新时间未提供';
  return date.toLocaleString('zh-CN', { hour12: false });
}

function ProjectCard({ config, state }: { config: Milestone1Project; state?: MetadataState }) {
  const metadata = state?.metadata;
  const sourceUrl = memoryDocumentUrl(config.sourcePath);

  return (
    <article
      aria-label={config.name}
      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-1)] p-4 transition-colors hover:border-[var(--border-strong)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-semibold leading-snug text-1">{config.name}</h3>
            {config.optional ? <Badge variant="neutral">Optional</Badge> : null}
          </div>
          <div className="mt-1 text-[12px] text-2">
            <span className="text-3">负责人 · </span>
            {config.owners.join(' / ')}
          </div>
        </div>
        <span className="shrink-0 font-mono text-[11px] text-3">资料日期 · {config.inventoryDate || '未提供'}</span>
      </div>

      <div className="mt-4 space-y-3">
        <div>
          <span className="text-[12px] font-medium text-3">当前状态</span>
          <p className="mt-1 line-clamp-2 break-words text-[12px] leading-relaxed text-1">
            {config.status || '盘点未标注状态'}
          </p>
        </div>
        <div>
          <span className="text-[12px] font-medium text-3">已有进展</span>
          <p className="mt-1 line-clamp-3 break-words text-[12px] leading-relaxed text-2">
            {config.summary || '盘点暂无进展摘要'}
          </p>
        </div>
        <div>
          <span className="text-[12px] font-medium text-3">下一步</span>
          <p className="mt-1 line-clamp-3 break-words text-[12px] leading-relaxed text-2">
            {config.next || '盘点暂无下一步'}
          </p>
        </div>
      </div>

      <div className="mt-4 border-t border-[var(--border-subtle)] pt-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span className="text-[12px] font-medium text-3">最新资料</span>
          {metadata ? <span className="font-mono text-[11px] text-3">{formatUpdatedAt(metadata.updated_at)}</span> : null}
        </div>
        {state?.error ? (
          <p className="mt-2 break-words text-[11px] leading-relaxed text-warn" role="status">
            实时资料信息读取失败：{state.error}。盘点内容与原文链接仍可用。
          </p>
        ) : !metadata ? (
          <p className="mt-2 text-[11px] text-3">正在读取最新资料…</p>
        ) : null}
        <Link
          to={sourceUrl}
          aria-label={`打开 ${config.name} 的主要 MetaMemory 资料`}
          className="mt-2 block truncate text-[12px] text-accent hover:underline"
        >
          {metadata?.title || '打开主要 MetaMemory 资料'}
        </Link>
      </div>
    </article>
  );
}

export default function Milestone1() {
  const [metadataByProject, setMetadataByProject] = useState<Record<string, MetadataState>>({});

  useEffect(() => {
    let active = true;
    for (const project of PROJECTS) {
      void api.getDocumentMeta(project.sourcePath).then(
        (metadata) => {
          if (active) {
            setMetadataByProject((current) => ({ ...current, [project.key]: { metadata } }));
          }
        },
        (error: unknown) => {
          if (!active) return;
          const message = error instanceof Error ? error.message : String(error);
          setMetadataByProject((current) => ({ ...current, [project.key]: { error: message } }));
        },
      );
    }
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="mx-auto max-w-[1280px] px-4 pb-16 pt-6 sm:px-6 sm:pt-8">
      <header>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[12px] font-medium text-[var(--accent-ink)]">Milestone-1 · 2027 H1</div>
            <h1 className="mt-2 font-display text-[30px] font-semibold tracking-tight text-1">项目总览</h1>
            <p className="mt-2 max-w-[720px] text-[13px] leading-relaxed text-2">
              完成 Data、Model、System0、Infra 与 Benchmark 五条主线的关键能力交付。
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Link
              to={memoryDocumentUrl(MILESTONE1_INVENTORY_PATH)}
              className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] px-3 py-2 font-mono text-[11px] text-2 transition-colors hover:border-accent hover:text-1"
            >
              工作盘点
            </Link>
            <a
              href={MILESTONE1_CHARTER_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-2 font-mono text-[11px] text-2 transition-colors hover:border-accent hover:text-1"
            >
              飞书原文
              <ExternalLink size={12} />
            </a>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap gap-2" aria-label="关键目标">
          {MILESTONE1_GOALS.map((goal) => (
            <span
              key={goal}
              className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-1)] px-2.5 py-1 font-mono text-[11px] text-2"
            >
              {goal}
            </span>
          ))}
        </div>
      </header>

      <main className="mt-8 space-y-8">
        {MILESTONE1_WORKSTREAMS.map((workstream) => (
          <section key={workstream.id} aria-labelledby={`milestone-${workstream.id}`}>
            <div className="mb-3 flex items-baseline gap-2">
              <h2 id={`milestone-${workstream.id}`} className="font-display text-[18px] font-semibold text-1">
                {workstream.name}
              </h2>
              <span className="font-mono text-[11px] text-3">{workstream.projects.length} 个项目</span>
            </div>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2" data-project-grid={workstream.id}>
              {workstream.projects.map((project) => (
                <ProjectCard key={project.key} config={project} state={metadataByProject[project.key]} />
              ))}
            </div>
          </section>
        ))}
      </main>
    </div>
  );
}
