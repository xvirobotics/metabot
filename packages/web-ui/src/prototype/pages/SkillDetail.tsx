import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { Variants } from 'framer-motion';
import { ArrowLeft, ArrowRight, Check, ChevronDown, Copy } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { cn } from '@/lib/utils';
import { relTime } from '@/data/mock';
import type { Skill } from '@/data/mock';
import { useRealData } from '@/data/real-data';
import { api } from '../../lib/api';
import { Avatar, Badge, EmptyState, useToast } from '@/components/shared';
import SkillIcon from '@/components/skills/SkillIcon';
import { VIS_META } from '@/components/skills/skill-meta';
import { MarkdownBody, useSkillSections } from '@/components/skills/SkillMarkdown';
import type { MdSection } from '@/components/skills/SkillMarkdown';
import SkillCard from '@/components/skills/SkillCard';

/**
 * Skill 详情 `/skills/:name` — 技能说明书（skill-detail.md）
 * 返回条 + 标题区 / 安装命令卡（打字机）/ SKILL.md 全文（分节 stagger + 锚点目录）/
 * 右侧元数据面板（sticky，窄屏折叠到顶部）/ 相关技能
 */

const EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

const SECTION_LIST_V: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.025, delayChildren: 0.1 } },
};
const SECTION_V: Variants = {
  hidden: { opacity: 0, y: 16 },
  show: { opacity: 1, y: 0, transition: { duration: 0.3, ease: EASE } },
};
const FIELD_LIST_V: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.02, delayChildren: 0.12 } },
};
const FIELD_V: Variants = {
  hidden: { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0, transition: { duration: 0.25, ease: EASE } },
};
const RELATED_LIST_V: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.02 } },
};
const RELATED_V: Variants = {
  hidden: { opacity: 0, y: 24 },
  show: { opacity: 1, y: 0, transition: { duration: 0.3, ease: EASE } },
};

// ---------------------------------------------------------------------------
// 小组件
// ---------------------------------------------------------------------------

/** INSTALLS 数字 count-up（600ms，delay 可配） */
function useCountUp(target: number, duration = 600, delay = 0): number {
  const [value, setValue] = useState(0);
  const raf = useRef(0);
  useEffect(() => {
    let start: number | null = null;
    const timer = window.setTimeout(() => {
      const tick = (t: number) => {
        if (start === null) start = t;
        const p = Math.min((t - start) / duration, 1);
        const eased = 1 - Math.pow(1 - p, 3);
        setValue(Math.round(target * eased));
        if (p < 1) raf.current = requestAnimationFrame(tick);
      };
      raf.current = requestAnimationFrame(tick);
    }, delay);
    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(raf.current);
    };
  }, [target, duration, delay]);
  return value;
}

function MetaField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <motion.div variants={FIELD_V} className="flex items-center justify-between gap-3 py-2">
      <span className="text-[12px] font-medium text-3">{label}</span>
      <span className="flex min-w-0 items-center gap-2 text-right font-mono text-[13px] text-1">{children}</span>
    </motion.div>
  );
}

/** 元数据面板主体（sticky 侧栏与窄屏折叠面板复用） */
function MetadataBody({ skill }: { skill: Skill }) {
  const meta = VIS_META[skill.visibility];
  const installs = useCountUp(skill.installs, 600, 500);
  return (
    <motion.div variants={FIELD_LIST_V} initial="hidden" animate="show" className="mt-2">
      <MetaField label="VERSION">
        <span className="text-accent">v{skill.version}</span>
      </MetaField>
      <MetaField label="VISIBILITY">
        <Badge variant={meta.badge}>{meta.label}</Badge>
      </MetaField>
      <MetaField label="AUTHOR">
        <Avatar id={skill.author} size={20} />
        <span className="truncate">{skill.author}</span>
      </MetaField>
      <MetaField label="OWNER BOT">
        <Avatar id={skill.ownerBot} type="agent" size={20} />
        <span className="text-violet">{skill.ownerBot}</span>
      </MetaField>
      <MetaField label="UPDATED">{relTime(skill.updatedAt)}</MetaField>
      <MetaField label="INSTALLS">
        <span className="text-accent">{installs}</span>
      </MetaField>

      <motion.div variants={FIELD_V} className="py-2">
        <span className="text-[12px] font-medium text-3">TAGS</span>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {skill.tags.map((t) => (
            <Link
              key={t}
              to={`/search?q=tag:${t}`}
              className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-3)] px-1.5 py-0.5 font-mono text-[11px] leading-none text-2 transition-colors hover:border-accent hover:text-1"
            >
              {t}
            </Link>
          ))}
        </div>
      </motion.div>

      <motion.div variants={FIELD_V} className="mt-2 border-t border-[var(--border-subtle)] pt-3">
        <Link
          to={`/agents?owner=${skill.author}`}
          className="group flex items-center justify-between py-1.5 font-mono text-[12px] text-2 transition-colors hover:text-1"
        >
          查看归属 Bot
          <ArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" />
        </Link>
        <Link
          to={`/memory/agents/${skill.ownerBot}/`}
          className="group flex items-center justify-between py-1.5 font-mono text-[12px] text-2 transition-colors hover:text-1"
        >
          相关 Memory 文档
          <ArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" />
        </Link>
      </motion.div>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Section 2 — 安装命令卡（打字机效果）
// ---------------------------------------------------------------------------

function InstallCard({ skill }: { skill: Skill }) {
  const toast = useToast();
  const cmd = `metabot skills install ${skill.name}`;
  const [typed, setTyped] = useState('');
  const [copied, setCopied] = useState(false);

  // 打字机：卡片进场后（delay 250ms）逐字 24ms，仅首次进入播放一次
  useEffect(() => {
    let i = 0;
    let interval = 0;
    const startTimer = window.setTimeout(() => {
      interval = window.setInterval(() => {
        i += 1;
        setTyped(cmd.slice(0, i));
        if (i >= cmd.length) window.clearInterval(interval);
      }, 24);
    }, 250);
    return () => {
      window.clearTimeout(startTimer);
      window.clearInterval(interval);
    };
  }, [cmd]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(cmd);
    } catch {
      /* clipboard 不可用时静默 */
    }
    setCopied(true);
    toast('命令已复制');
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: EASE, delay: 0.25 }}
      className="mt-6"
    >
      <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-1)]">
        <div className="flex h-9 items-center border-b border-[var(--border-subtle)] px-4 text-[11.5px] font-medium text-3">
          安装命令
        </div>
        <div className="flex items-center gap-3 px-4 py-4">
          <span className="min-w-0 flex-1 truncate font-mono text-[14px]" style={{ cursor: 'text' }}>
            <span className="mr-2 text-3">$</span>
            <span className="text-1">{typed}</span>
            {typed.length < cmd.length && (
              <span className="animate-caret-blink text-1">▍</span>
            )}
          </span>
          <button
            onClick={copy}
            aria-label="复制安装命令"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] text-3 transition-colors hover:border-[var(--border-strong)] hover:text-1"
          >
            {copied ? <Check size={13} className="text-ok" /> : <Copy size={13} />}
          </button>
        </div>
      </div>
      <p className="mt-2 font-mono text-[12px] text-3">
        页面不执行安装 · 需要 CLI 接入令牌 →{' '}
        <Link to="/cli" className="text-accent hover:underline">
          /cli
        </Link>
      </p>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Section 3 — SKILL.md 渲染 + 锚点目录
// ---------------------------------------------------------------------------

function SkillDoc({ sections }: { sections: MdSection[] }) {
  const [active, setActive] = useState(sections[0]?.id ?? '');
  const sectionKey = sections.map((s) => s.id).join(',');

  // 滚动反向高亮当前小节
  useEffect(() => {
    const onScroll = () => {
      let current = sections[0]?.id ?? '';
      for (const s of sections) {
        const el = document.getElementById(s.id);
        if (el && el.getBoundingClientRect().top <= 120) current = s.id;
      }
      setActive(current);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionKey]);

  const jump = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="flex gap-8">
      {/* 正文阅读列（限 760px） */}
      <motion.div
        variants={SECTION_LIST_V}
        initial="hidden"
        animate="show"
        className="min-w-0 max-w-[760px] flex-1"
      >
        {sections.map((sec) => (
          <motion.section
            key={sec.id}
            id={sec.id}
            variants={SECTION_V}
            className="mb-8 scroll-mt-24"
          >
            {sec.title !== '概述' && (
              <h2 className="mb-4 border-l-2 border-accent pl-3 font-display text-[18px] font-semibold tracking-[-0.01em] text-1">
                {sec.title}
              </h2>
            )}
            <MarkdownBody body={sec.body} />
          </motion.section>
        ))}
      </motion.div>

      {/* 本页目录（仅 ≥1200px） */}
      <aside className="hidden w-[140px] shrink-0 xl:block">
        <div className="sticky top-20">
          <div className="hud-label mb-3">// ON THIS PAGE</div>
          <nav className="flex flex-col">
            {sections.map((s) => (
              <button
                key={s.id}
                onClick={() => jump(s.id)}
                className={cn(
                  'relative py-1.5 pl-3 text-left font-mono text-[12px] transition-colors',
                  active === s.id ? 'text-accent' : 'text-3 hover:text-2',
                )}
              >
                {active === s.id && (
                  <motion.span
                    layoutId="skill-toc-bar"
                    transition={{ duration: 0.2 }}
                    className="absolute left-0 top-0 h-full w-0.5 bg-accent"
                  />
                )}
                {s.title}
              </button>
            ))}
          </nav>
        </div>
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

function SkillDetailView({ skill, markdown, skills }: { skill: Skill; markdown: string; skills: Skill[] }) {
  const meta = VIS_META[skill.visibility];
  const sections = useSkillSections(markdown);
  const [metaOpen, setMetaOpen] = useState(false);

  // 相关技能：同归属 Bot / 标签重叠优先，取前 3
  const related = useMemo(() => {
    const score = (s: Skill) =>
      s.tags.filter((t) => skill.tags.includes(t)).length * 2 + (s.ownerBot === skill.ownerBot ? 1 : 0);
    return skills.filter((s) => s.name !== skill.name)
      .map((s) => ({ s, score: score(s) }))
      .sort((a, b) => b.score - a.score || a.s.name.localeCompare(b.s.name))
      .slice(0, 3)
      .map((x) => x.s);
  }, [skill, skills]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-5 sm:px-6 sm:py-6">
      {/* Section 1 — 返回条 + 标题区 */}
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }}>
        <Link
          to="/skills"
          className="inline-flex items-center gap-1.5 font-mono text-[12px] text-3 transition-colors hover:text-1"
        >
          <ArrowLeft size={13} /> 技能库
        </Link>
      </motion.div>

      <div className="mt-5 flex items-start gap-4">
        <motion.div
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ type: 'spring', stiffness: 300, damping: 24, duration: 0.35 }}
        >
          <SkillIcon name={skill.name} visibility={skill.visibility} size={56} />
        </motion.div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <motion.h1
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, ease: EASE, delay: 0.1 }}
              className="font-mono text-[28px] font-semibold leading-none tracking-[-0.02em] text-1"
            >
              {skill.name}
            </motion.h1>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.3, delay: 0.2 }}
              className="flex items-center gap-2"
            >
              <Badge variant={meta.badge}>{meta.label}</Badge>
              <span className="rounded-md border border-[var(--border-subtle)] px-1.5 py-0.5 font-mono text-[11px] leading-none text-2">
                v{skill.version}
              </span>
            </motion.div>
          </div>
          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: EASE, delay: 0.16 }}
            className="mt-2.5 text-[14px] text-2"
          >
            {skill.description}
          </motion.p>
        </div>
      </div>

      {/* Section 2 — 安装命令卡 */}
      <InstallCard skill={skill} />

      {/* 窄屏：元数据折叠面板 */}
      <div className="mt-8 lg:hidden">
        <div className="glass rounded-xl">
          <button
            onClick={() => setMetaOpen((o) => !o)}
            className="flex w-full items-center justify-between px-4 py-3"
            aria-expanded={metaOpen}
          >
            <span className="hud-label">// METADATA</span>
            <ChevronDown
              size={15}
              className={cn('text-3 transition-transform duration-200', metaOpen && 'rotate-180')}
            />
          </button>
          <AnimatePresence initial={false}>
            {metaOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.25, ease: EASE }}
                className="overflow-hidden"
              >
                <div className="px-4 pb-4">
                  <MetadataBody skill={skill} />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Section 3 + 4 — 左正文 / 右元数据 */}
      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[1fr_280px]">
        <SkillDoc sections={sections} />

        <motion.aside
          initial={{ opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.35, ease: EASE, delay: 0.3 }}
          className="hidden lg:block"
        >
          <div className="sticky top-20">
            <div className="glass rounded-xl p-4">
              <span className="hud-label">// METADATA</span>
              <MetadataBody skill={skill} />
            </div>
          </div>
        </motion.aside>
      </div>

      {/* Section 5 — 相关技能 */}
      <motion.div
        variants={RELATED_LIST_V}
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, margin: '-80px' }}
        className="mb-10 mt-12"
      >
        <div className="hud-label mb-4">// RELATED</div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {related.map((s) => (
            <SkillCard key={s.name} skill={s} compact variants={RELATED_V} />
          ))}
        </div>
      </motion.div>
    </div>
  );
}

export default function SkillDetail() {
  const { name } = useParams<{ name: string }>();
  const navigate = useNavigate();
  const { loading, skills } = useRealData();
  const skill = skills.find((s) => s.name === name);
  const [markdown, setMarkdown] = useState('');
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    if (!name) return;
    let active = true;
    setMarkdown('');
    setLoadError('');
    api.getSkill(name).then(
      (record) => active && setMarkdown(record.skillMd),
      (error: unknown) => active && setLoadError(error instanceof Error ? error.message : String(error)),
    );
    return () => {
      active = false;
    };
  }, [name]);

  if (loading || (skill && !markdown && !loadError)) {
    return <div className="mx-auto max-w-[1280px] px-4 py-16 sm:px-6 font-mono text-[12px] text-3">正在加载真实 Skill 记录…</div>;
  }

  if (!skill) {
    return (
      <div className="mx-auto max-w-[1280px] px-4 py-5 sm:px-6 sm:py-6">
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-2)]">
          <EmptyState
            title="技能不存在"
            description={`注册表中找不到 ${name ?? ''} — 可能已被移除或更名。`}
            action={{ label: '返回技能库', onClick: () => navigate('/skills') }}
          />
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-[1280px] px-4 py-5 sm:px-6 sm:py-6">
        <EmptyState title="技能内容加载失败" description={loadError} action={{ label: '返回技能库', onClick: () => navigate('/skills') }} />
      </div>
    );
  }

  return <SkillDetailView key={skill.name} skill={skill} markdown={markdown} skills={skills} />;
}
