const KNOWN_DISPLAY_NAMES: Record<string, string> = {};

/** Normalize email/handle into a consistent human-readable display name. */
export function formatDisplayName(raw: string | null | undefined, fallback = '未分配'): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const lower = trimmed.toLowerCase();
  if (KNOWN_DISPLAY_NAMES[lower]) return KNOWN_DISPLAY_NAMES[lower];
  if (trimmed.includes('@')) {
    const local = trimmed.split('@')[0];
    if (KNOWN_DISPLAY_NAMES[local.toLowerCase()]) return KNOWN_DISPLAY_NAMES[local.toLowerCase()];
    return local;
  }
  return trimmed;
}

const BARE_IP_RE = /^\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?$/;

/** Replace leaked raw private IP addresses in agent descriptions with a clean, role-aware label. */
export function formatAgentDesc(desc: string | null | undefined, owner?: string | null, agentName?: string): string {
  const trimmed = (desc ?? '').trim();
  if (!trimmed || BARE_IP_RE.test(trimmed)) {
    const n = (agentName ?? '').toLowerCase();
    if (/infra|k8s|cluster|gpu|node/.test(n)) return '基础设施与算力运维 Agent';
    if (/ml-platform|train|eval|model/.test(n)) return '训练与模型平台 Agent';
    if (/ops|monitor|alert|deploy/.test(n)) return '研发运维与发布 Agent';
    if (/oss|data|storage|sync/.test(n)) return '数据与存储同步 Agent';
    if (/code|dev|ci|git/.test(n)) return '代码协作与构建 Agent';
    const ownerName = owner ? formatDisplayName(owner, '') : '';
    return ownerName ? `${ownerName} 的自动化 Agent` : '已注册自动化 Agent';
  }
  return trimmed;
}
