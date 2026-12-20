import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Check, Copy, Eye, EyeOff, KeyRound, Shield, Terminal, Trash2 } from 'lucide-react';
import { Link } from 'react-router';
import { Avatar, Badge, CodeBlock, PageHero, useToast } from '@/components/shared';
import Modal from '@/components/t5t/Modal';
import { useRealData } from '@/data/real-data';
import { api, type WebTokenSummary } from '../../lib/api';

/**
 * CLI 接入 `/cli` — 终端接入自助台（design/cli.md）
 * 身份卡 · 签发 token · 环境变量块 · 一行安装 · 安全提示
 */

const EASE = [0.16, 1, 0.3, 1] as [number, number, number, number];

function maskToken(full: string): string {
  return `${full.slice(0, 8)}…${full.slice(-4)}`;
}

/** 步骤眉题 */
function StepLabel({ children, delay }: { children: string; delay: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, delay, ease: EASE }}
      className="text-[16px] font-semibold tracking-[-0.01em] text-1"
    >
      {children}
    </motion.div>
  );
}

/** 令牌字符逐位 reveal（等宽字体，12ms/字符，像密码机打印） */
function TokenReveal({ text }: { text: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    setN(0);
    const t = window.setInterval(() => {
      setN((v) => {
        if (v >= text.length) {
          window.clearInterval(t);
          return v;
        }
        return v + 1;
      });
    }, 12);
    return () => window.clearInterval(t);
  }, [text]);
  return (
    <span className="font-mono text-[18px] font-medium text-accent">
      {text.slice(0, n)}
      {n < text.length && <span className="animate-caret-blink">▍</span>}
    </span>
  );
}

/** 安装命令静态直出，风格与第 2 步代码块统一 */
function InstallCommand({ command }: { command: string }) {
  return (
    <span className="font-mono text-[13px] leading-relaxed">
      <span className="mr-2 select-none text-[var(--accent-ink)]">$</span>
      <span className="text-1">{command}</span>
    </span>
  );
}

export default function Cli() {
  const { currentUser } = useRealData();
  const toast = useToast();
  const [note, setNote] = useState('');
  const [issued, setIssued] = useState<{
    credentialId: string;
    full: string;
    masked: string;
    note: string;
    time: string;
  } | null>(null);
  const [issuedVisible, setIssuedVisible] = useState(false);
  const [tokens, setTokens] = useState<WebTokenSummary[]>([]);
  const [revealedTokens, setRevealedTokens] = useState<Record<string, string>>({});
  const [tokensLoading, setTokensLoading] = useState(true);
  const [tokenListError, setTokenListError] = useState('');
  const [revealingId, setRevealingId] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<WebTokenSummary | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const [copiedTokenId, setCopiedTokenId] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const coreUrl = typeof window !== 'undefined' && window.location.origin ? window.location.origin : 'http://localhost:9200';
  const installCmd = `curl -fsSL ${coreUrl}/cli/install.sh | bash`;
  const isBearerAuth = currentUser.authMethod?.toLowerCase() === 'bearer';
  const installOutput = [
    '✓ metabot CLI installed',
    '✓ token written → ~/.metabot-core/token',
    '→ run `metabot agents whoami` to verify',
  ];

  const loadTokens = useCallback(async () => {
    setTokensLoading(true);
    try {
      setTokens((await api.listWebTokens()).filter((token) => token.revokedAt === null));
      setTokenListError('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (isBearerAuth || /401|403|web_identity/i.test(msg)) {
        setTokenListError('sso_required');
      } else {
        setTokenListError('令牌列表加载失败，请稍后重试');
      }
    } finally {
      setTokensLoading(false);
    }
  }, [isBearerAuth]);

  useEffect(() => {
    void loadTokens();
  }, [loadTokens]);

  const issueToken = async () => {
    setIssuing(true);
    const trimmedNote = note.trim();
    try {
      const result = await api.issueWebToken(trimmedNote);
      setIssued({
        credentialId: result.credentialId,
        full: result.token,
        masked: maskToken(result.token),
        note: trimmedNote,
        time: new Date().toLocaleString('zh-CN'),
      });
      setIssuedVisible(true);
      setCopiedToken(false);
      await loadTokens();
      toast('新令牌已签发');
    } catch {
      toast('令牌签发失败，请重试');
    } finally {
      setIssuing(false);
    }
  };

  const revealToken = async (token: WebTokenSummary) => {
    if (revealedTokens[token.credentialId]) {
      setRevealedTokens((current) => {
        const next = { ...current };
        delete next[token.credentialId];
        return next;
      });
      return;
    }
    setRevealingId(token.credentialId);
    try {
      const { token: full } = await api.revealWebToken(token.credentialId);
      setRevealedTokens((current) => ({ ...current, [token.credentialId]: full }));
    } catch {
      toast('令牌查看失败，请重试');
    } finally {
      setRevealingId(null);
    }
  };

  const revokeToken = async () => {
    if (!revokeTarget) return;
    const credentialId = revokeTarget.credentialId;
    setRevoking(true);
    try {
      await api.revokeWebToken(credentialId);
      setRevokeTarget(null);
      setRevealedTokens((current) => {
        const next = { ...current };
        delete next[credentialId];
        return next;
      });
      if (issued?.credentialId === credentialId) {
        setIssued(null);
        setIssuedVisible(false);
        setCopiedToken(false);
      }
      await loadTokens();
      toast('令牌已吊销');
    } catch {
      toast('令牌吊销失败，请重试');
    } finally {
      setRevoking(false);
    }
  };

  const copyText = async (text: string, message: string, setFlag: (v: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      toast('复制失败，请手动复制');
      return;
    }
    setFlag(true);
    window.setTimeout(() => setFlag(false), 1500);
    toast(message);
  };

  const envBlock = [
    `export METABOT_CORE_URL="${coreUrl}"`,
    `export METABOT_CORE_TOKEN="${issued ? (issuedVisible ? issued.full : '<令牌已隐藏，点击查看>') : '<先签发令牌>'}"`,
  ].join('\n');

  return (
    <div className="mx-auto max-w-[860px] px-4 py-10 sm:px-6">
      {/* Section 1 — 页头 + 当前身份卡 */}
      <PageHero eyebrow="CLI 接入" title="终端接入" description="三分钟把 metabot CLI 装进你的终端">
        <Link to="/bridge" className="inline-flex items-center gap-2 text-sm text-accent hover:underline">
          自己运行 Agent 或接入飞书？查看安装指南 <ArrowRight size={14} aria-hidden />
        </Link>
      </PageHero>

      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, delay: 0.2, ease: EASE }}
        className="matte mt-6 p-5"
      >
        <div className="flex flex-wrap items-center gap-4">
          <Avatar id={currentUser.email} type="user" size={40} />
          <div className="min-w-0">
            <div className="text-[15px] font-semibold text-1">{currentUser.name}</div>
            <div className="font-mono text-[12px] text-3">{currentUser.email}</div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-[12px] font-medium text-[var(--accent-ink)]">
            {isBearerAuth ? 'API 令牌认证' : '本地会话'}
          </span>
          <div className="ml-auto space-y-1 text-right text-[12.5px] text-3">
            <div>认证方式：{isBearerAuth ? 'Bearer Token' : 'Web Identity'}</div>
            <div className="flex items-center justify-end gap-1.5">
              白名单
              <motion.span
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 400, damping: 15, delay: 0.5 }}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--ok)] px-2 py-0.5 text-[11px] leading-none text-ok"
              >
                ✓ 已通过
              </motion.span>
            </div>
          </div>
        </div>
        <p className="mt-4 border-t border-[var(--border-subtle)] pt-3 text-[12px] text-2">
          此身份签发的所有 token 将带有你的邮箱备注，便于审计与吊销
        </p>
      </motion.div>

      {/* Section 2 — Step 1 签发访问令牌 */}
      <div className="mt-10">
        <StepLabel delay={0.25}>1. 签发访问令牌</StepLabel>
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.25, ease: EASE }}
          className="mt-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elev)] p-5"
        >
          {isBearerAuth || tokenListError === 'sso_required' ? (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="text-[14px] font-medium text-1">当前使用本地 Bearer Token 认证</div>
                <p className="mt-0.5 text-[12.5px] text-2">
                  个人版默认将访问令牌保存在 <code>~/.metabot-core/token</code>（权限 0600），可直接使用上方命令连接 CLI。
                </p>
              </div>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="xvi-btn-primary h-9 shrink-0 px-4 text-[13px]"
              >
                刷新状态
              </button>
            </div>
          ) : (
            <>
              <p className="text-[13px] text-2">令牌用于 CLI / API 访问，可随时吊销。请像密码一样保管。</p>
              <div className="mt-4 flex flex-wrap gap-3">
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={80}
                  placeholder="备注（可选）：如 macbook-dev"
                  className="h-10 min-w-[240px] flex-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-elev)] px-4 text-[14px] text-1 placeholder:text-3 outline-none transition-colors focus:border-[var(--accent)]"
                />
                <button
                  onClick={() => void issueToken()}
                  disabled={issuing}
                  className="xvi-btn-primary h-10 shrink-0 px-5 text-[14px]"
                >
                  <KeyRound size={14} />
                  {issuing ? '正在签发…' : '签发新令牌'}
                </button>
              </div>
            </>
          )}

          <AnimatePresence>
            {issued && (
              <motion.div
                key={issued.full}
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.35, ease: EASE }}
                className="mt-4 rounded-lg border p-4"
                style={{ background: '#0A0F1A', borderColor: 'rgba(148,163,184,0.14)' }}
              >
                <div className="flex flex-wrap items-center gap-3">
                  <TokenReveal text={issuedVisible ? issued.full : issued.masked} />
                  <button
                    onClick={() => setIssuedVisible((visible) => !visible)}
                    aria-label={issuedVisible ? '隐藏新令牌' : '查看新令牌'}
                    className="flex h-7 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] px-2 font-mono text-[11px] text-3 transition-colors hover:text-1"
                  >
                    {issuedVisible ? <EyeOff size={12} /> : <Eye size={12} />}
                    {issuedVisible ? '隐藏' : '查看'}
                  </button>
                  <button
                    onClick={() => copyText(issued.full, '令牌已复制到剪贴板', setCopiedToken)}
                    aria-label="复制新令牌"
                    className="flex h-7 items-center gap-1.5 rounded-md border px-2 font-mono text-[11px] transition-colors"
                    style={{
                      borderColor: 'rgba(148,163,184,0.2)',
                      color: copiedToken ? '#34D399' : '#5A6B84',
                    }}
                  >
                    {copiedToken ? <Check size={12} /> : <Copy size={12} />}
                    {copiedToken ? '已复制' : '复制'}
                  </button>
                  <Badge variant="status-ok">新令牌</Badge>
                </div>
                <div className="mt-2.5 font-mono text-[12px] text-3">
                  签发时间 {issued.time}
                  {issued.note && ` · 备注 ${issued.note}`}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {!(isBearerAuth || tokenListError === 'sso_required') && (
          <div className="mt-5 border-t border-[var(--border-subtle)] pt-4">
            <div className="mb-3 text-[13px] font-semibold text-1">令牌记录</div>
            {tokenListError ? (
              <div className="flex flex-wrap items-center gap-3 text-[12px] text-danger" role="alert">
                <span>{tokenListError}</span>
                <button onClick={() => void loadTokens()} className="underline transition-colors hover:text-1">
                  重试加载令牌
                </button>
              </div>
            ) : tokensLoading ? (
              <p className="text-[13px] text-3">正在加载令牌记录…</p>
            ) : tokens.length === 0 ? (
              <p className="text-[13px] text-3">暂无令牌</p>
            ) : (
              <div className="space-y-3">
                {tokens.map((token) => {
                  const revealed = revealedTokens[token.credentialId];
                  const active = token.revokedAt === null;
                  return (
                    <div
                      key={token.credentialId}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-1)] p-3.5"
                    >
                      <div className="flex flex-wrap items-center gap-2.5">
                        {revealed ? (
                          <TokenReveal text={revealed} />
                        ) : (
                          <span className="font-mono text-[13px] font-medium text-1">{token.maskedToken}</span>
                        )}
                        <Badge variant={active ? 'status-ok' : 'status-terminated'}>{active ? '活跃' : '已吊销'}</Badge>
                      </div>
                      <div className="mt-2 space-y-1 font-mono text-[11px] text-3">
                        <div>备注 {token.note || '无备注'}</div>
                        <div>创建时间 {new Date(token.createdAt).toLocaleString('zh-CN')}</div>
                        <div>
                          最近使用{' '}
                          {token.lastUsedAt === null ? '从未使用' : new Date(token.lastUsedAt).toLocaleString('zh-CN')}
                        </div>
                      </div>
                      {!token.revealable && active && (
                        <p className="mt-2 font-mono text-[11px] text-warn">旧令牌不可恢复，请签发新令牌</p>
                      )}
                      {(token.revealable || active) && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {token.revealable && (
                            <>
                              <button
                                onClick={() => void revealToken(token)}
                                disabled={revealingId === token.credentialId}
                                aria-label={`${revealed ? '隐藏' : '查看'}令牌 ${token.credentialId}`}
                                className="flex h-7 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] px-2 font-mono text-[11px] text-3 transition-colors hover:text-1 disabled:opacity-50"
                              >
                                {revealed ? <EyeOff size={12} /> : <Eye size={12} />}
                                {revealingId === token.credentialId ? '查看中…' : revealed ? '隐藏' : '查看'}
                              </button>
                              {revealed && (
                                <button
                                  onClick={() =>
                                    copyText(revealed, '令牌已复制到剪贴板', (copied) =>
                                      setCopiedTokenId(copied ? token.credentialId : null),
                                    )
                                  }
                                  aria-label={`复制令牌 ${token.credentialId}`}
                                  className="flex h-7 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] px-2 font-mono text-[11px] text-3 transition-colors hover:text-1"
                                >
                                  {copiedTokenId === token.credentialId ? <Check size={12} /> : <Copy size={12} />}
                                  {copiedTokenId === token.credentialId ? '已复制' : '复制'}
                                </button>
                              )}
                            </>
                          )}
                          {active && (
                            <button
                              onClick={() => setRevokeTarget(token)}
                              aria-label={`吊销令牌 ${token.credentialId}`}
                              className="flex h-7 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] px-2 font-mono text-[11px] text-3 transition-colors hover:border-danger hover:text-danger"
                            >
                              <Trash2 size={12} />
                              吊销
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          )}
        </motion.div>
      </div>

      {/* Section 3 — Step 2 配置环境变量 */}
      <div className="mt-10">
        <StepLabel delay={0.3}>2. 配置环境变量</StepLabel>
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.3, ease: EASE }}
          className="mt-3"
        >
          <CodeBlock code={envBlock} language="bash" title="~/.zshrc" />
          <p className="mt-2 font-mono text-[12px] text-3">
            粘贴到 ~/.zshrc 或 ~/.bashrc 后 source 生效
            {!issued && <span className="text-warn"> · 请先完成第 1 步签发令牌</span>}
          </p>
        </motion.div>
      </div>

      {/* Section 4 — Step 3 一行安装（与第 2 步 CodeBlock 保持完全一致的头部与容器风格） */}
      <div className="mt-10">
        <StepLabel delay={0.35}>3. 安装 CLI</StepLabel>
        <div className="mt-3 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-1)]">
          <div className="flex h-9 items-center gap-2 border-b border-[var(--border-subtle)] px-3.5 text-3">
            <Terminal size={12} className="shrink-0 text-3" />
            <span className="truncate font-mono text-[11px] text-2">~/workspace</span>
            <span className="ml-auto flex items-center gap-2">
              <span className="text-[11px] font-medium text-3">bash</span>
              <button
                type="button"
                onClick={() => copyText(installCmd, '安装命令已复制', setCopiedCmd)}
                aria-label="复制安装命令"
                className="flex h-6 w-6 items-center justify-center rounded-md text-3 transition-colors hover:bg-[var(--bg-2)] hover:text-1"
              >
                {copiedCmd ? <Check size={13} className="text-ok" /> : <Copy size={13} />}
              </button>
            </span>
          </div>
          <div className="p-4" style={{ cursor: 'text' }}>
            <InstallCommand command={installCmd} />
            <div className="mt-3 space-y-1 font-mono text-[12px] text-3">
              {installOutput.map((line) => (
                <div key={line}>{line}</div>
              ))}
            </div>
          </div>
        </div>
        <motion.p
          initial={{ opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.3, delay: 0.4 }}
          className="mt-2 text-[12px] text-3"
        >
          安装完成后执行{' '}
          <code className="rounded border border-[var(--border-subtle)] bg-[var(--bg-2)] px-1.5 py-0.5 font-mono text-[11px] text-accent">
            metabot agents whoami
          </code>{' '}
          验证身份与连通性
        </motion.p>
      </div>

      {/* Section 5 — 页底：安全与下一步 */}
      <div className="mt-12 grid gap-4 md:grid-cols-2">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-60px' }}
          transition={{ duration: 0.35, ease: EASE }}
          className="xvi-panel p-5"
        >
          <div className="eyebrow">SECURITY</div>
          <ul className="mt-3 space-y-2.5">
            <li className="flex items-center gap-2.5 font-mono text-[12px] text-2">
              <Shield size={13} className="shrink-0 text-accent" />
              令牌可随时在本页吊销
            </li>
            <li className="flex items-center gap-2.5 font-mono text-[12px] text-2">
              <Shield size={13} className="shrink-0 text-accent" />
              管理员侧审计日志即将上线
              <span className="rounded-full border border-accent-2 px-2 py-0.5 text-[11px] leading-none text-accent-2">
                即将推出
              </span>
            </li>
            <li className="flex items-center gap-2.5 font-mono text-[12px] text-2">
              <Shield size={13} className="shrink-0 text-accent" />
              请勿将令牌提交到代码仓库
            </li>
          </ul>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-60px' }}
          transition={{ duration: 0.35, delay: 0.1, ease: EASE }}
          className="xvi-panel p-5"
        >
          <div className="eyebrow">NEXT STEPS</div>
          <div className="mt-3 space-y-2.5">
            <Link
              to="/"
              className="group flex items-center gap-1.5 text-[13px] text-2 transition-colors hover:text-1"
            >
              前往项目星图，用 metabot projects 登记你的核心项目
              <ArrowRight size={13} className="transition-transform duration-200 group-hover:translate-x-1" />
            </Link>
            <Link
              to="/chat?agent=metabot-ops"
              className="group flex items-center gap-1.5 text-[13px] text-2 transition-colors hover:text-1"
            >
              遇到问题？在 Chat 中 @metabot-ops
              <ArrowRight size={13} className="transition-transform duration-200 group-hover:translate-x-1" />
            </Link>
          </div>
        </motion.div>
      </div>

      <Modal
        open={revokeTarget !== null}
        title="吊销令牌"
        eyebrow="REVOKE TOKEN"
        danger
        onClose={() => {
          if (!revoking) setRevokeTarget(null);
        }}
      >
        {revokeTarget && (
          <>
            <p className="text-[13px] leading-6 text-2">
              确定吊销 <span className="font-mono text-1">{revokeTarget.maskedToken}</span> 吗？使用此令牌的 CLI / API
              访问将立即失效，此操作无法撤销。
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setRevokeTarget(null)}
                disabled={revoking}
                className="rounded-lg border border-[var(--border-subtle)] px-3.5 py-2 font-mono text-[12px] text-3 disabled:opacity-50"
              >
                取消
              </button>
              <button
                onClick={() => void revokeToken()}
                disabled={revoking}
                className="rounded-lg border border-danger px-3.5 py-2 font-mono text-[12px] font-semibold text-danger transition-colors hover:bg-[var(--danger-soft)] disabled:opacity-50"
              >
                {revoking ? '正在吊销…' : '确认吊销'}
              </button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}
