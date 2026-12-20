import type { PmProjectSummary } from '../../../lib/pm-api';

export interface PersonProfile {
  key: string;
  name: string;
  email: string | null;
  initials: string;
  colorBg: string;
  colorText: string;
  colorRing: string;
}

interface AliasEntry {
  key: string;
  name: string;
  email: string | null;
  aliases: string[];
}

const KNOWN_PEOPLE: AliasEntry[] = [];

// 蓝色系明亮头像色板
const PALETTE = [
  { bg: 'bg-[#1D9BF0]', text: 'text-white', ring: 'ring-black/10' },
  { bg: 'bg-[#3B82F6]', text: 'text-white', ring: 'ring-black/10' },
  { bg: 'bg-[#6366F1]', text: 'text-white', ring: 'ring-black/10' },
  { bg: 'bg-[#0EA5E9]', text: 'text-white', ring: 'ring-black/10' },
  { bg: 'bg-[#2563EB]', text: 'text-white', ring: 'ring-black/10' },
  { bg: 'bg-[#7856FF]', text: 'text-white', ring: 'ring-black/10' },
  { bg: 'bg-[#0284C7]', text: 'text-white', ring: 'ring-black/10' },
  { bg: 'bg-[#4F46E5]', text: 'text-white', ring: 'ring-black/10' },
];

const ALIAS_MAP = new Map<string, AliasEntry>();
for (const entry of KNOWN_PEOPLE) {
  ALIAS_MAP.set(entry.key, entry);
  ALIAS_MAP.set(entry.name.toLowerCase(), entry);
  if (entry.email) ALIAS_MAP.set(entry.email.toLowerCase(), entry);
  for (const a of entry.aliases) ALIAS_MAP.set(a.toLowerCase(), entry);
}

function hashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

function makeInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  if (/[\u4e00-\u9fa5]/.test(trimmed)) {
    return trimmed.length <= 2 ? trimmed : trimmed.slice(-2);
  }
  const parts = trimmed.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return trimmed.slice(0, 2).toUpperCase();
}

export function resolvePerson(raw: string | null | undefined): PersonProfile | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  const local = lower.includes('@') ? lower.split('@')[0] : lower;
  const hit = ALIAS_MAP.get(lower) ?? ALIAS_MAP.get(local);

  const key = hit ? hit.key : local;
  const name = hit ? hit.name : trimmed.includes('@') ? trimmed.split('@')[0] : trimmed;
  const email = hit ? hit.email : trimmed.includes('@') ? trimmed : null;
  const color = PALETTE[hashStr(key) % PALETTE.length];

  return {
    key,
    name,
    email,
    initials: makeInitials(name),
    colorBg: color.bg,
    colorText: color.text,
    colorRing: color.ring,
  };
}

export function projectPeople(project: PmProjectSummary): PersonProfile[] {
  const rawList = project.owners.length > 0 ? project.owners : project.leaderEmail ? [project.leaderEmail] : [];
  const seen = new Set<string>();
  const out: PersonProfile[] = [];
  for (const raw of rawList) {
    const p = resolvePerson(raw);
    if (!p || seen.has(p.key)) continue;
    seen.add(p.key);
    out.push(p);
  }
  return out;
}

export interface MemberRosterItem {
  person: PersonProfile;
  projects: PmProjectSummary[];
  coreCount: number;
  openBlockers: number;
  hasRisk: boolean;
}

export function buildMemberRoster(projects: PmProjectSummary[]): MemberRosterItem[] {
  const map = new Map<string, MemberRosterItem>();
  for (const proj of projects) {
    const people = projectPeople(proj);
    for (const person of people) {
      let item = map.get(person.key);
      if (!item) {
        item = { person, projects: [], coreCount: 0, openBlockers: 0, hasRisk: false };
        map.set(person.key, item);
      }
      if (!item.projects.some((existing) => existing.slug === proj.slug)) {
        item.projects.push(proj);
        item.coreCount += 1;
        item.openBlockers += proj.openBlockersCount;
        if (proj.health.grade === 'risk' || proj.health.grade === 'critical' || proj.openBlockersCount > 0) {
          item.hasRisk = true;
        }
      }
    }
  }
  return [...map.values()].sort(
    (a, b) => b.coreCount - a.coreCount || a.person.name.localeCompare(b.person.name, 'zh-CN'),
  );
}
