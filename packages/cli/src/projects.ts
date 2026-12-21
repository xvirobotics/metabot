/**
 * `metabot projects` — clean project registry CLI replacing `t5t` for everyday workflows.
 *
 * Core model: 3 core paths (GitLab / Data / Doc) + description + latest progress.
 *
 *   metabot projects register <slug> --name "..." --gitlab <url> --data <path> --doc <path> --desc "..." [--progress "..."] [--workstream data|vlm|wbc|hardware|infra|benchmark] [--parent <slug>] [--owner a,b]
 *   metabot projects update <slug> [--name ...] [--gitlab ...] [--data ...] [--doc ...] [--desc ...] [--status green|yellow|red] [--parent <slug>] [--workstream <ws>] [--owner a,b]
 *   metabot projects push <slug> "<progress>" ["<progress2>" ...]
 *   metabot projects list [--owner <name>] [--all] [--json]
 *   metabot projects tree [--all] [--json]
 *   metabot projects show <slug> [--json]
 *   metabot projects archive <slug> [--reason "..."]
 */

import { loadConfig, parseArgs, print, request, type Config } from '@xvirobotics/cli-core';

export interface ProjectsClient {
  cfg: Config;
  get<T = unknown>(path: string): Promise<T>;
  post<T = unknown>(path: string, body: unknown): Promise<T>;
  patch<T = unknown>(path: string, body: unknown): Promise<T>;
}

export function loadProjectsClient(env: NodeJS.ProcessEnv = process.env): ProjectsClient {
  const cfg = loadConfig(env);
  return {
    cfg,
    get: <T = unknown>(path: string) => request<T>(cfg, { method: 'GET', path }),
    post: <T = unknown>(path: string, body: unknown) => request<T>(cfg, { method: 'POST', path, body }),
    patch: <T = unknown>(path: string, body: unknown) => request<T>(cfg, { method: 'PATCH', path, body }),
  };
}

interface ProjectRecord {
  slug: string;
  name: string;
  status: string;
  owners: string[];
  leaderEmail: string | null;
  parentSlug: string | null;
  milestoneSlug: string | null;
  workstreamName: string | null;
  gitlabUrl: string | null;
  dataPath: string | null;
  docPath: string | null;
  description: string | null;
  latestProgress: string | null;
  lastPush: string | null;
  openBlockersCount?: number;
}

interface ProjectDetailPayload {
  project: ProjectRecord;
  entries: Array<{ date: string; authorCanonical?: string; author?: string; items: string[]; createdAt: string }>;
  entriesTotal: number;
}

function usage(): string {
  return `metabot projects — register and track projects (GitLab / Data / Doc + intro + latest progress)

Subcommands:
  register <slug> [options]        Register a project with its 3 core paths and intro
    --name "<display name>"        Human-readable project name (defaults to slug)
    --gitlab "<url>"               GitLab repository / branch URL
    --data "<path-or-url>"         Dataset / asset path (e.g. /data/..., s3://...)
    --doc "<path-or-url>"          Primary doc path (MetaMemory /users/... or Feishu URL)
    --desc "<text>"                Project introduction & goal
    --progress "<text>"            Initial latest progress note
    --workstream <ws>              Workstream slug: data | vlm | wbc | hardware | infra | benchmark
    --parent <slug>                Optional parent project slug
    --owner "<a,b>"                Owner name(s) or email(s), comma-separated
    --status green|yellow|red      Initial status (default: green)

  update <slug> [options]          Update any project metadata or core path
    --name / --gitlab / --data / --doc / --desc / --progress / --status / --parent / --workstream / --owner

  push <slug> "<text>" [...]       Record latest progress update (updates latestProgress + timeline)
  list [--owner <name>] [--all]    List active projects (use --all to include archived)
  tree [--all]                     Print project hierarchy grouped by workstream/parent
  show <slug>                      Inspect one project (3 core paths, intro, recent progress)
  archive <slug> [--reason "..."]  Archive a project (history is preserved)

Global flags:
  --json                           Output raw JSON

Examples:
  metabot projects register vlm-core \\
    --name "自研 VLM" \\
    --gitlab "https://github.com/example/my-project" \\
    --data "/data/vlm-v2" \\
    --doc "/users/me/my-project/readme" \\
    --desc "人形机器人多模态基础模型" \\
    --progress "完成 ckpt-600 离线推理基线" \\
    --workstream vlm --owner "alice,bob"

  metabot projects push vlm-core "闭环评测集跑通 50 条轨迹，下一步优化推理延迟"
`;
}

function need(label: string, val: string | undefined): string {
  if (!val || !val.trim()) {
    throw new Error(`metabot projects: missing ${label}. Run 'metabot projects --help' for usage.`);
  }
  return val.trim();
}

function splitOwners(raw: unknown): string[] | undefined {
  if (typeof raw !== 'string') return undefined;
  const list = raw
    .split(/[,，/]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length ? list : undefined;
}

function formatProjectSummaryLine(p: ProjectRecord): string {
  const owners = (p.owners?.length ? p.owners : p.leaderEmail ? [p.leaderEmail] : ['未分配']).join('/');
  const paths = [p.gitlabUrl ? 'GitLab✓' : 'GitLab·', p.dataPath ? 'Data✓' : 'Data·', p.docPath ? 'Doc✓' : 'Doc·'].join(' ');
  const ws = p.workstreamName ? `[${p.workstreamName}] ` : '';
  const prog = p.latestProgress ? ` — ${p.latestProgress.slice(0, 72)}` : '';
  return `  ${p.slug}  ${ws}${p.name}  (${p.status})  @${owners}  [${paths}]${prog}`;
}

function formatProjectDetail(d: ProjectDetailPayload): string {
  const p = d.project;
  const lines = [
    `${p.name} (${p.slug})  [${p.status}]`,
    `  Owners:    ${(p.owners?.length ? p.owners : [p.leaderEmail || '未分配']).join(', ')}`,
    ...(p.workstreamName ? [`  Stream:    ${p.workstreamName}`] : []),
    ...(p.parentSlug ? [`  Parent:    ${p.parentSlug}`] : []),
    `  GitLab:    ${p.gitlabUrl || '—'}`,
    `  Data:      ${p.dataPath || '—'}`,
    `  Doc:       ${p.docPath || '—'}`,
    `  Intro:     ${p.description || '—'}`,
    `  Progress:  ${p.latestProgress || '—'}`,
  ];
  if (d.entries?.length) {
    lines.push('', `Recent Progress (${d.entries.length}/${d.entriesTotal}):`);
    for (const e of d.entries.slice(0, 10)) {
      const who = e.authorCanonical || e.author || '';
      lines.push(`  [${e.date}] ${who}: ${e.items.join(' ; ')}`);
    }
  }
  return lines.join('\n') + '\n';
}

export async function run(argv: string[], client?: ProjectsClient): Promise<void> {
  const sub = argv[0];
  const rest = argv.slice(1);

  if (!sub || sub === 'help' || sub === '--help' || sub === '-h') {
    process.stdout.write(usage());
    return;
  }

  client ??= loadProjectsClient();

  const { positional, flags } = parseArgs(rest);
  const asJson = Boolean(flags.json || flags.format === 'json');

  switch (sub) {
    case 'register':
    case 'create':
    case 'add': {
      const slug = need('project slug', positional[0]);
      const body: Record<string, unknown> = {
        slug,
        ...(typeof flags.name === 'string' ? { name: flags.name } : {}),
        ...(typeof flags.gitlab === 'string' ? { gitlabUrl: flags.gitlab } : {}),
        ...(typeof flags.data === 'string' ? { dataPath: flags.data } : {}),
        ...(typeof flags.doc === 'string' ? { docPath: flags.doc } : {}),
        ...(typeof flags.desc === 'string'
          ? { description: flags.desc }
          : typeof flags.description === 'string'
            ? { description: flags.description }
            : {}),
        ...(typeof flags.progress === 'string' ? { latestProgress: flags.progress } : {}),
        ...(typeof flags.workstream === 'string' ? { workstreamSlug: flags.workstream } : {}),
        ...(typeof flags.parent === 'string' ? { parentSlug: flags.parent } : {}),
        ...(typeof flags.milestone === 'string' ? { milestoneSlug: flags.milestone } : {}),
        ...(typeof flags.status === 'string' ? { status: flags.status } : {}),
      };
      const owners = splitOwners(flags.owner ?? flags.owners);
      if (owners) body.owners = owners;
      const resp = await client.post<ProjectRecord>('/api/projects/register', body);
      if (asJson) print(resp);
      else process.stdout.write(`Registered project:\n${formatProjectSummaryLine(resp)}\n`);
      return;
    }

    case 'update':
    case 'edit':
    case 'meta': {
      const slug = need('project slug', positional[0]);
      const body: Record<string, unknown> = {};
      if (typeof flags.name === 'string') body.name = flags.name;
      if (typeof flags.gitlab === 'string') body.gitlabUrl = flags.gitlab;
      if (typeof flags.data === 'string') body.dataPath = flags.data;
      if (typeof flags.doc === 'string') body.docPath = flags.doc;
      if (typeof flags.desc === 'string') body.description = flags.desc;
      if (typeof flags.description === 'string') body.description = flags.description;
      if (typeof flags.progress === 'string') body.latestProgress = flags.progress;
      if (typeof flags.workstream === 'string') body.workstreamSlug = flags.workstream;
      if (typeof flags.parent === 'string') body.parentSlug = flags.parent === 'none' ? null : flags.parent;
      if (typeof flags.milestone === 'string') body.milestoneSlug = flags.milestone === 'none' ? null : flags.milestone;
      if (typeof flags.status === 'string') body.status = flags.status;
      const owners = splitOwners(flags.owner ?? flags.owners);
      if (owners) body.owners = owners;
      const resp = await client.patch<ProjectRecord>(`/api/projects/${encodeURIComponent(slug)}`, body);
      if (asJson) print(resp);
      else process.stdout.write(`Updated project:\n${formatProjectSummaryLine(resp)}\n`);
      return;
    }

    case 'push':
    case 'progress': {
      const slug = need('project slug', positional[0]);
      const items = positional.slice(1).filter((s) => s.trim().length > 0);
      if (items.length === 0) {
        throw new Error(`metabot projects push: provide at least one progress update string.`);
      }
      const resp = await client.post<{ project: ProjectRecord }>(`/api/projects/${encodeURIComponent(slug)}/progress`, {
        items,
      });
      if (asJson) print(resp);
      else process.stdout.write(`Pushed progress to ${slug}: ${items.join(' ; ')}\n`);
      return;
    }

    case 'list':
    case 'ls': {
      const params = new URLSearchParams();
      if (flags.all) params.set('all', '1');
      if (typeof flags.owner === 'string' && flags.owner.trim()) params.set('owner', flags.owner.trim());
      const qs = params.toString() ? `?${params.toString()}` : '';
      const resp = await client.get<{ projects: ProjectRecord[] }>(`/api/projects${qs}`);
      if (asJson) {
        print(resp);
        return;
      }
      if (resp.projects.length === 0) {
        process.stdout.write('No active projects registered yet. Run `metabot projects register <slug> ...` to add one.\n');
        return;
      }
      process.stdout.write(`Projects (${resp.projects.length}):\n`);
      for (const p of resp.projects) {
        process.stdout.write(`${formatProjectSummaryLine(p)}\n`);
      }
      return;
    }

    case 'tree': {
      const qs = flags.all ? '?all=1' : '';
      const resp = await client.get<{ projects: ProjectRecord[] }>(`/api/projects${qs}`);
      if (asJson) {
        print(resp);
        return;
      }
      if (resp.projects.length === 0) {
        process.stdout.write('Project tree is empty. Register projects with `metabot projects register <slug> ...`.\n');
        return;
      }
      const groups = new Map<string, ProjectRecord[]>();
      for (const p of resp.projects) {
        const g = p.workstreamName || 'Unassigned';
        groups.set(g, [...(groups.get(g) ?? []), p]);
      }
      for (const [group, list] of groups) {
        process.stdout.write(`\n[${group}] (${list.length})\n`);
        for (const p of list) {
          process.stdout.write(`${formatProjectSummaryLine(p)}\n`);
        }
      }
      return;
    }

    case 'show':
    case 'get': {
      const slug = need('project slug', positional[0]);
      const resp = await client.get<ProjectDetailPayload>(`/api/projects/${encodeURIComponent(slug)}`);
      if (asJson) print(resp);
      else process.stdout.write(formatProjectDetail(resp));
      return;
    }

    case 'archive': {
      const slug = need('project slug', positional[0]);
      const reason = typeof flags.reason === 'string' ? flags.reason : 'archived via CLI';
      const resp = await client.post<ProjectRecord>(`/api/projects/${encodeURIComponent(slug)}/archive`, { reason });
      if (asJson) print(resp);
      else process.stdout.write(`Archived project ${resp.slug} (${reason})\n`);
      return;
    }

    default: {
      process.stderr.write(`metabot projects: unknown subcommand '${sub}'. Run 'metabot projects --help' for usage.\n`);
      process.exit(2);
    }
  }
}
