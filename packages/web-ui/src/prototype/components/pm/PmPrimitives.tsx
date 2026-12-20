import { useEffect, useState } from 'react';
import { Check, Copy, Database, ExternalLink, FileText, GitBranch, Pencil, X } from 'lucide-react';
import { Link } from 'react-router';
import type { ProjectStatus } from '../../../lib/api';
import {
  pmApi,
  type BlockerSeverity,
  type HealthBreakdown,
  type HealthGrade,
  type PmMilestoneSummary,
  type PmProjectSummary,
  type ProjectKpi,
} from '../../../lib/pm-api';
import { memoryDocumentUrl } from '../../../lib/memory-link';
import { cn } from '@/lib/utils';

export const PM_STATUS_META: Record<ProjectStatus, { label: string; dot: string; badgeClass: string }> = {
  green: { label: '推进中', dot: 'bg-ok', badgeClass: 'border-transparent bg-[var(--ok-soft)] text-ok' },
  yellow: { label: '有风险', dot: 'bg-warn', badgeClass: 'border-transparent bg-[var(--warn-soft)] text-warn' },
  red: { label: '受阻', dot: 'bg-danger', badgeClass: 'border-transparent bg-[var(--danger-soft)] text-danger' },
  unknown: { label: '待评估', dot: 'bg-[var(--unknown)]', badgeClass: 'border-transparent bg-[var(--unknown-soft)] text-3' },
  killed: { label: '已终止', dot: 'bg-[var(--terminated)]', badgeClass: 'border-transparent bg-[var(--terminated-soft)] text-3' },
  archived: { label: '已归档', dot: 'bg-[var(--terminated)]', badgeClass: 'border-transparent bg-[var(--terminated-soft)] text-3' },
};

export const HEALTH_GRADE_META: Record<HealthGrade, { label: string; color: string; bg: string; bar: string }> = {
  healthy: { label: '健康', color: 'text-ok', bg: 'bg-[var(--ok-soft)] border-transparent', bar: 'bg-ok' },
  watch: { label: '关注', color: 'text-[var(--watch)]', bg: 'bg-[var(--watch-soft)] border-transparent', bar: 'bg-[var(--watch)]' },
  risk: { label: '风险', color: 'text-[var(--risk)]', bg: 'bg-[var(--risk-soft)] border-transparent', bar: 'bg-[var(--risk)]' },
  critical: { label: '高危', color: 'text-danger', bg: 'bg-[var(--danger-soft)] border-transparent', bar: 'bg-danger' },
};

export const SEVERITY_META: Record<BlockerSeverity, { label: string; cls: string }> = {
  p0: { label: 'P0 致命', cls: 'border-transparent bg-[var(--danger-soft)] text-danger' },
  p1: { label: 'P1 重要', cls: 'border-transparent bg-[var(--warn-soft)] text-warn' },
  p2: { label: 'P2 一般', cls: 'border-[var(--border-subtle)] bg-[var(--bg-2)] text-2' },
};

export function PmStatusPill({ status, className }: { status: ProjectStatus; className?: string }) {
  const m = PM_STATUS_META[status] ?? PM_STATUS_META.unknown;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-1.5 py-0.5 text-[11px] font-medium leading-none',
        m.badgeClass,
        className,
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', m.dot)} />
      {m.label}
    </span>
  );
}

export function HealthScoreBadge({ health, compact = false }: { health: HealthBreakdown; compact?: boolean }) {
  const m = HEALTH_GRADE_META[health.grade];
  return (
    <span
      title={health.reasons.length ? health.reasons.join(' · ') : `健康分 ${health.score}/100`}
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 font-display text-[11px] font-semibold tabular-nums leading-none',
        m.bg,
        m.color,
      )}
    >
      <span>{health.score}</span>
      <span className="opacity-75">分</span>
      {!compact && <span className="opacity-85">· {m.label}</span>}
    </span>
  );
}

function formatCompactPath(raw: string): string {
  const clean = raw.replace(/^https?:\/\//, '');
  if (clean.length <= 36) return clean;
  const parts = clean.split('/').filter(Boolean);
  if (parts.length <= 2) return clean;
  const prefix = raw.startsWith('s3://') ? 's3://…' : `${parts[0].split('.')[0]}…`;
  const tail = parts.slice(-2).join('/');
  return `${prefix}/${tail}`;
}

/**
 * 3 Core Project Paths (GitLab / Data / Doc)
 */
export function CorePathsBlock({
  gitlabUrl,
  dataPath,
  docPath,
  compact = false,
}: {
  gitlabUrl: string | null | undefined;
  dataPath: string | null | undefined;
  docPath: string | null | undefined;
  compact?: boolean;
}) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copy = (key: string, val: string) => {
    void navigator.clipboard?.writeText(val);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1400);
  };

  const rows = [
    { key: 'gitlab', label: 'GitLab', value: gitlabUrl, icon: GitBranch, isUrl: Boolean(gitlabUrl?.startsWith('http')) },
    { key: 'data', label: 'Data', value: dataPath, icon: Database, isUrl: Boolean(dataPath?.startsWith('http')) },
    {
      key: 'doc',
      label: 'Doc',
      value: docPath,
      icon: FileText,
      isUrl: Boolean(docPath?.startsWith('http')),
      isMemory: Boolean(docPath?.startsWith('/')),
    },
  ];

  return (
    <div className={cn('grid gap-1.5', compact ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-3')}>
      {rows.map(({ key, label, value, icon: Icon, isUrl, isMemory }) => (
        <div
          key={key}
          className={cn(
            'group/path flex items-center gap-2 rounded-lg border px-2.5 py-2 transition-colors',
            value
              ? 'border-[var(--border-subtle)] bg-[var(--bg-1)] hover:border-[var(--border-strong)]'
              : 'border-dashed border-[var(--border-subtle)] bg-[var(--bg-1)]/50',
          )}
        >
          <span
            className={cn(
              'h-1.5 w-1.5 shrink-0 rounded-full',
              value ? 'bg-ok' : 'bg-[var(--bg-3)]',
            )}
          />
          <Icon size={12} className={value ? 'shrink-0 text-2' : 'shrink-0 text-3 opacity-60'} />
          <span className="w-[58px] shrink-0 text-[11px] font-semibold text-3">{label}</span>
          {value ? (() => {
            const display = formatCompactPath(value);
            return isUrl ? (
              <a
                href={value}
                target="_blank"
                rel="noreferrer"
                title={value}
                className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-1 transition-colors hover:underline"
              >
                {display}
              </a>
            ) : isMemory ? (
              <Link
                to={memoryDocumentUrl(value)}
                title={value}
                className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-1 transition-colors hover:underline"
              >
                {display}
              </Link>
            ) : (
              <span title={value} className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-1">
                {display}
              </span>
            );
          })() : (
            <span className="min-w-0 flex-1 text-[11px] text-3/70">未登记</span>
          )}
          {value && (
            <div className="flex shrink-0 items-center gap-1.5">
              {isUrl && (
                <a
                  href={value}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`打开 ${label}`}
                  title={`打开 ${label}`}
                  className="text-3 transition-colors hover:text-1"
                >
                  <ExternalLink size={11} />
                </a>
              )}
              {isMemory && (
                <Link
                  to={memoryDocumentUrl(value)}
                  aria-label={`打开知识库文档`}
                  title="在知识库中打开"
                  className="text-3 transition-colors hover:text-1"
                >
                  <ExternalLink size={11} />
                </Link>
              )}
              <button
                type="button"
                onClick={() => copy(key, value)}
                aria-label={`复制 ${label}`}
                className="text-3 transition-colors hover:text-1"
              >
                {copiedKey === key ? <Check size={11} className="text-ok" /> : <Copy size={11} />}
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function KpiProgressBar({ kpi, onEdit }: { kpi: ProjectKpi; onEdit?: () => void }) {
  const pct = kpi.attainmentPct ?? 0;
  const barColor = pct >= 80 ? 'bg-ok' : 'bg-[var(--accent-2)]';
  const dirLabel = kpi.direction === 'lower_is_better' ? '↓ 越低越好' : '↑ 越高越好';
  const baselineHint =
    kpi.baselineVal !== null && kpi.baselineVal !== undefined
      ? `基线 ${kpi.baselineVal}${kpi.unit ? ` ${kpi.unit}` : ''} · ${dirLabel}`
      : dirLabel;
  return (
    <div
      onClick={onEdit}
      className={cn(
        'xvi-panel group p-3.5',
        onEdit && 'xvi-panel-interactive cursor-pointer',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[13px] font-medium text-1">{kpi.name}</span>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="font-mono text-[11.5px] tabular-nums text-2">
            {kpi.currentVal ?? '—'} / {kpi.targetVal ?? '—'} {kpi.unit}
          </span>
          {onEdit && (
            <Pencil
              size={11}
              className="text-3 opacity-45 transition-opacity group-hover:opacity-100"
              aria-hidden
            />
          )}
        </div>
      </div>
      <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-3)]">
        <div
          className={cn('h-full rounded-full transition-all', barColor)}
          style={{ width: `${Math.max(4, pct)}%` }}
        />
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11.5px] text-3">
        <span className="truncate" title={kpi.note || baselineHint}>
          {baselineHint}
          {kpi.note ? ` · ${kpi.note}` : ''}
        </span>
        <span className="shrink-0 text-[11.5px] font-semibold tabular-nums text-1">
          {kpi.attainmentPct !== null ? `${kpi.attainmentPct}%` : '—'}
        </span>
      </div>
    </div>
  );
}

export function formatRelativeZh(iso: string | null | undefined): string {
  if (!iso) return '刚刚登记';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '刚刚登记';
  const diffMin = Math.floor((Date.now() - ts) / 60_000);
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} 小时前`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay} 天前`;
  return new Date(ts).toLocaleDateString('zh-CN');
}

export function SimpleModal({
  open,
  title,
  subtitle,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elev)] shadow-[var(--elev-shadow)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative flex items-start justify-between border-b border-[var(--border-subtle)] px-5 py-4">
          <div>
            <h2 className="text-[16px] font-semibold text-1">{title}</h2>
            {subtitle && <p className="mt-1 text-[12px] text-3">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="flex h-7 w-7 items-center justify-center rounded-md text-3 transition-colors hover:bg-[var(--bg-2)] hover:text-1"
          >
            <X size={15} />
          </button>
        </div>
        <div className="max-h-[80vh] overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

const DEFAULT_WORKSTREAMS = [
  { slug: 'data', name: 'Data · 数据' },
  { slug: 'vlm', name: 'VLM · 多模态模型' },
  { slug: 'wbc', name: 'WBC · 运控' },
  { slug: 'hardware', name: 'Hardware · 硬件' },
  { slug: 'infra', name: 'Infra · 基础设施' },
  { slug: 'benchmark', name: 'Benchmark · 评测与真机' },
];

export function CreateProjectModal({
  open,
  onClose,
  milestones,
  defaultMilestoneSlug,
  defaultWorkstreamSlug,
  existingProjects = [],
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  milestones: PmMilestoneSummary[];
  defaultMilestoneSlug?: string;
  defaultWorkstreamSlug?: string;
  existingProjects?: PmProjectSummary[];
  onCreated: (slug: string) => void;
}) {
  const [slug, setSlug] = useState('');
  const [name, setName] = useState('');
  const [workstreamSlug, setWorkstreamSlug] = useState(defaultWorkstreamSlug || 'vlm');

  useEffect(() => {
    if (open && defaultWorkstreamSlug) {
      setWorkstreamSlug(defaultWorkstreamSlug);
    }
  }, [defaultWorkstreamSlug, open]);
  const [parentSlug, setParentSlug] = useState('');
  const [ownersText, setOwnersText] = useState('');
  const [gitlabUrl, setGitlabUrl] = useState('');
  const [dataPath, setDataPath] = useState('');
  const [docPath, setDocPath] = useState('');
  const [description, setDescription] = useState('');
  const [latestProgress, setLatestProgress] = useState('');
  const [status, setStatus] = useState<ProjectStatus>('green');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSlug = slug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-');
    if (!cleanSlug) {
      setError('请填写英文/数字项目标识（slug）');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const owners = ownersText
        .split(/[,，/\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      await pmApi.registerProject({
        slug: cleanSlug,
        name: name.trim() || cleanSlug,
        status,
        milestoneSlug: defaultMilestoneSlug || milestones[0]?.slug || 'milestone-1',
        workstreamSlug: workstreamSlug || null,
        parentSlug: parentSlug || null,
        gitlabUrl: gitlabUrl.trim() || null,
        dataPath: dataPath.trim() || null,
        docPath: docPath.trim() || null,
        description: description.trim() || null,
        latestProgress: latestProgress.trim() || null,
        owners: owners.length ? owners : undefined,
      });
      setSlug('');
      setName('');
      setGitlabUrl('');
      setDataPath('');
      setDocPath('');
      setDescription('');
      setLatestProgress('');
      setOwnersText('');
      setParentSlug('');
      onCreated(cleanSlug);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SimpleModal
      open={open}
      title="注册项目"
      subtitle="注册项目三大核心路径（GitLab / 数据 / 文档）、基本介绍与最新进展"
      onClose={onClose}
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[12px] font-medium text-2">项目标识 (slug) *</label>
            <input
              required
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="如 vlm-core"
              className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 font-mono text-[12.5px] text-1 outline-none focus:border-[var(--border-strong)]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-2">项目名称 *</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="如 自研 VLM 基础模型"
              className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 text-[13px] text-1 outline-none focus:border-[var(--border-strong)]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-[12px] font-medium text-2">所属主线</label>
            <select
              value={workstreamSlug}
              onChange={(e) => setWorkstreamSlug(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2.5 text-[12.5px] text-1 outline-none focus:border-[var(--border-strong)]"
            >
              {DEFAULT_WORKSTREAMS.map((w) => (
                <option key={w.slug} value={w.slug}>
                  {w.name}
                </option>
              ))}
              <option value="">其他专项</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-2">父项目（可选）</label>
            <select
              value={parentSlug}
              onChange={(e) => setParentSlug(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2.5 text-[12.5px] text-1 outline-none focus:border-[var(--border-strong)]"
            >
              <option value="">顶层核心项目</option>
              {existingProjects.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.name} ({p.slug})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-2">状态</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as ProjectStatus)}
              className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2.5 text-[12.5px] text-1 outline-none focus:border-[var(--border-strong)]"
            >
              <option value="green">推进中</option>
              <option value="yellow">有风险</option>
              <option value="red">受阻</option>
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[12px] font-medium text-2">负责人（逗号分隔，默认当前登录人）</label>
          <input
            value={ownersText}
            onChange={(e) => setOwnersText(e.target.value)}
            placeholder="如 alice, bob 或邮箱"
            className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 text-[12.5px] text-1 outline-none focus:border-[var(--border-strong)]"
          />
        </div>

        {/* 3 Core Paths */}
        <div className="space-y-2.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-1)] p-3.5">
          <div className="vis-label">三大核心路径</div>
          <div>
            <label className="mb-1 flex items-center gap-1.5 text-[12px] text-2">
              <GitBranch size={12} className="text-3" /> GitLab 代码路径
            </label>
            <input
              value={gitlabUrl}
              onChange={(e) => setGitlabUrl(e.target.value)}
              placeholder="https://github.com/owner/repo"
              className="h-8 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2.5 font-mono text-[11.5px] text-1 outline-none focus:border-[var(--border-strong)]"
            />
          </div>
          <div>
            <label className="mb-1 flex items-center gap-1.5 text-[12px] text-2">
              <Database size={12} className="text-3" /> 项目数据路径
            </label>
            <input
              value={dataPath}
              onChange={(e) => setDataPath(e.target.value)}
              placeholder="/vepfs/data/... 或 tos://... / DataOS 路径"
              className="h-8 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2.5 font-mono text-[11.5px] text-1 outline-none focus:border-[var(--border-strong)]"
            />
          </div>
          <div>
            <label className="mb-1 flex items-center gap-1.5 text-[12px] text-2">
              <FileText size={12} className="text-3" /> 项目文件 / 文档路径
            </label>
            <input
              value={docPath}
              onChange={(e) => setDocPath(e.target.value)}
              placeholder="/users/xxx/report 或飞书 Wiki 链接"
              className="h-8 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2.5 font-mono text-[11.5px] text-1 outline-none focus:border-[var(--border-strong)]"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[12px] font-medium text-2">基本项目介绍</label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="一句话说明项目目标、负责模块和核心交付物…"
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 py-2 text-[12.5px] text-1 outline-none focus:border-[var(--border-strong)]"
          />
        </div>

        <div>
          <label className="mb-1 block text-[12px] font-medium text-2">最新进展</label>
          <textarea
            rows={2}
            value={latestProgress}
            onChange={(e) => setLatestProgress(e.target.value)}
            placeholder="当前做到哪一步、关键评测结果、下一步计划…"
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 py-2 text-[12.5px] text-1 outline-none focus:border-[var(--border-strong)]"
          />
        </div>

        {error && <p className="text-[12px] text-danger">{error}</p>}

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="xvi-btn-ghost h-8 px-3 text-[12.5px]">
            取消
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="xvi-btn-primary h-8 px-4 text-[12.5px] disabled:opacity-45"
          >
            {submitting ? '注册中…' : '确认注册'}
          </button>
        </div>
      </form>
    </SimpleModal>
  );
}

export function QuickPushModal({
  open,
  projectSlug,
  projectName,
  onClose,
  onPushed,
}: {
  open: boolean;
  projectSlug: string;
  projectName: string;
  onClose: () => void;
  onPushed: () => void;
}) {
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const items = text
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (items.length === 0) return;
    setSubmitting(true);
    setError('');
    try {
      await pmApi.pushProgress(projectSlug, items);
      setText('');
      onPushed();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SimpleModal
      open={open}
      title={`更新最新进展 · ${projectName}`}
      subtitle={`同步更新 ${projectSlug} 最新进展并写入时间线（每行一条）`}
      onClose={onClose}
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
        <textarea
          autoFocus
          rows={5}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={'例如：\n完成 G1+Inspire eval64 基线评测，腕部误差降至 1.4cm\n下一步：真机闭环联调'}
          className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 py-2 text-[13px] leading-relaxed text-1 outline-none focus:border-[var(--border-strong)]"
        />
        {error && <p className="text-[12px] text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="xvi-btn-ghost h-8 px-3 text-[12.5px]">
            取消
          </button>
          <button
            type="submit"
            disabled={submitting || !text.trim()}
            className="xvi-btn-primary h-8 px-4 text-[12.5px] disabled:opacity-45"
          >
            {submitting ? '提交中…' : '更新进展'}
          </button>
        </div>
      </form>
    </SimpleModal>
  );
}
