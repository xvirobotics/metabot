/* ============================================================
   t5t-api — client for the T5T web write surface (contract §D in
   docs/metabot-core/internal/web-redesign-api-contract.md) plus the
   pre-existing `POST /api/t5t/projects` create route.

   Why a separate module instead of lib/api.ts: the redesign hard
   constraint is that lib/api.ts stays untouched, so every M4 T5T web
   op lives here. Read helpers (board/tree/project, feedback, topfive,
   kill) keep coming from `api` — kill carries the summary-cache
   invalidation on that side.

   Error contract: every call rejects with `ApiError` from lib/api.ts
   ({ status, code, message }), identical semantics to the rest of the
   app — including clearing the local Bearer token on 401.
   ============================================================ */

import {
  ApiError,
  type BoardResponse,
  type Bottleneck,
  type Evaluator,
  type ProjectSummary,
  type ProjectTreeResponse,
  type T5TEntry,
  type WipStatus,
  type WIPItem,
} from './api';
import { clearApiToken, getApiToken } from './auth';

/* Server type mirrored from packages/server/src/t5t/types.ts (Goal is not
   yet part of lib/api.ts; the web write surface returns it). */
export interface T5TGoal {
  project: string;
  goalId: string;
  text: string;
  author: string;
  authorCanonical: string;
  replaces: string | null;
  createdAt: string;
  docId: string;
}

export interface ProjectCreateInput {
  slug: string;
  name?: string;
  parentSlug?: string | null;
  killCriteria?: string;
}

export interface PushEntryInput {
  project: string;
  /** Non-empty after trimming; one T5T item per array element. */
  items: string[];
  /** Entry id this push supersedes (optional). */
  retracts?: string;
}

export interface WipCreateInput {
  evaluatorId: string;
  /** Maps to the store's `description`; the web route also accepts that alias. */
  title: string;
  status?: WipStatus;
}

export interface EvaluatorInput {
  evaluatorId: string;
  description?: string;
  met?: boolean;
}

/* Identical 401 handling to lib/api.ts — clear stored Bearer token and prompt sign-in. */
function handleUnauthorized(): never {
  clearApiToken(true);
  throw new ApiError(401, 'unauthenticated');
}

function buildAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = getApiToken();
  return {
    Accept: 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : undefined),
    ...extra,
  };
}

async function request<T>(path: string, body?: Record<string, unknown>): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: buildAuthHeaders(body ? { 'Content-Type': 'application/json' } : undefined),
    body: body ? JSON.stringify(body) : '{}',
  });
  const text = await res.text();
  let parsed: unknown = undefined;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }
  if (!res.ok) {
    if (res.status === 401) handleUnauthorized();
    const code =
      parsed && typeof parsed === 'object' && 'error' in parsed
        ? String((parsed as { error: unknown }).error)
        : res.statusText || 'request_failed';
    // The contract freezes codes as {"error": "<code>"} with no detail field.
    throw new ApiError(res.status, code);
  }
  return parsed as T;
}

async function requestGet<T>(path: string): Promise<T> {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: buildAuthHeaders(),
  });
  const text = await res.text();
  let parsed: unknown = undefined;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }
  if (!res.ok) {
    if (res.status === 401) handleUnauthorized();
    const code =
      parsed && typeof parsed === 'object' && 'error' in parsed
        ? String((parsed as { error: unknown }).error)
        : res.statusText || 'request_failed';
    throw new ApiError(res.status, code);
  }
  return parsed as T;
}

export const t5tApi = {
  archiveProject: (slug: string, archiveReason: string) =>
    request<ProjectSummary>(`/api/t5t/projects/${encodeURIComponent(slug)}/meta`, { status: 'archived', archiveReason }),
  /** POST /api/t5t/projects — create a project (caller becomes leader). */
  createProject: (input: ProjectCreateInput) =>
    request<ProjectSummary>('/api/t5t/projects', {
      slug: input.slug,
      name: input.name,
      parentSlug: input.parentSlug ?? null,
      killCriteria: input.killCriteria,
    }),

  /** POST /api/t5t/web/push — append a daily entry; auto-creates unknown slugs
      with the caller as leader. */
  pushEntry: (input: PushEntryInput) =>
    request<T5TEntry>('/api/t5t/web/push', {
      project: input.project,
      items: input.items,
      ...(input.retracts ? { retracts: input.retracts } : {}),
    }),

  /** POST /api/t5t/projects/:slug/goal — replace the project goal. */
  setGoal: (slug: string, text: string) =>
    request<T5TGoal>(`/api/t5t/projects/${encodeURIComponent(slug)}/goal`, { text }),

  /** POST /api/t5t/projects/:slug/bottleneck — set (text) or clear the current
      bottleneck. */
  setBottleneck: (slug: string, text: string) =>
    request<Bottleneck>(`/api/t5t/projects/${encodeURIComponent(slug)}/bottleneck`, { text }),
  clearBottleneck: (slug: string) =>
    request<Bottleneck>(`/api/t5t/projects/${encodeURIComponent(slug)}/bottleneck`, { clear: true }),

  /** POST /api/t5t/projects/:slug/wip — create a WIP item in an evaluator column. */
  createWip: (slug: string, input: WipCreateInput) =>
    request<WIPItem>(`/api/t5t/projects/${encodeURIComponent(slug)}/wip`, {
      evaluatorId: input.evaluatorId,
      title: input.title,
      ...(input.status ? { status: input.status } : {}),
    }),

  /** POST /api/t5t/projects/:slug/wip/:wipId — status transition (the evaluator
      column never moves, per contract). */
  transitionWip: (slug: string, wipId: string, status: WipStatus, text?: string) =>
    request<WIPItem>(
      `/api/t5t/projects/${encodeURIComponent(slug)}/wip/${encodeURIComponent(wipId)}`,
      { status, ...(text ? { text } : {}) },
    ),

  /** POST /api/t5t/projects/:slug/reopen — reopen a killed project (status → unknown). */
  reopenProject: (slug: string) =>
    request<ProjectSummary>(`/api/t5t/projects/${encodeURIComponent(slug)}/reopen`),

  /** POST /api/t5t/projects/:slug/evaluators — create or update an evaluator. */
  upsertEvaluator: (slug: string, input: EvaluatorInput) =>
    request<Evaluator>(`/api/t5t/projects/${encodeURIComponent(slug)}/evaluators`, {
      evaluatorId: input.evaluatorId,
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.met !== undefined ? { met: input.met } : {}),
    }),

  /** POST /api/t5t/projects/:slug/collaborators — add/remove a collaborator agent
      (manager only: project leader or admin). */
  setCollaborator: (slug: string, action: 'add' | 'remove', agent: string) =>
    request<ProjectSummary>(`/api/t5t/projects/${encodeURIComponent(slug)}/collaborators`, {
      action,
      agent,
    }),

  /* Unmemoized board/tree reads. lib/api.ts memoizes its GET versions for
     15s and does not export the invalidator, so after a write the only way
     to guarantee fresh summaries without touching api.ts is a direct fetch.
     First paint still uses the shared memoized reads. */
  fetchBoard: () => requestGet<BoardResponse>('/api/t5t/board'),
  fetchTree: () => requestGet<ProjectTreeResponse>('/api/t5t/tree'),
};

/* ---- error wording (§5.8: what happened · why · what to do) ---- */

export interface T5tErrorCopy {
  /** One line that answers "what does this do?" for a button-less toast. */
  message: string;
  /** Longer hint for inline form errors. */
  hint?: string;
}

const CODE_COPY: Record<string, T5tErrorCopy> = {
  archive_reason_required: { message: 'Enter a reason for archiving this project.' },
  move_or_archive_children_first: { message: 'This project has active children.', hint: 'Move or archive the child projects first.' },
  project_archived_reopen_first: { message: 'This project is archived.', hint: 'Reopen it before adding progress.' },
  choose_core_project_parent: { message: 'Choose one of the six core projects or an existing subproject as parent.' },
  project_parent_inactive: { message: 'Choose an active parent project.' },
  project_parent_outside_portfolio: { message: 'Choose a parent within the company project tree.' },
  owner_required: {
    message: 'Owner access required — only the project leader, listed collaborators, or an admin can edit.',
    hint: 'Ask the project leader to add you as a collaborator, then retry.',
  },
  manager_required: {
    message: 'Manager access required — only the project leader or an admin can manage collaborators.',
    hint: 'Ask the project leader to make this change.',
  },
  web_identity_required: {
    message: 'This action needs a browser sign-in identity.',
    hint: 'Sign in through the web console and retry.',
  },
  project_not_found: {
    message: 'Project not found.',
    hint: 'It may have been killed and filtered out, or the slug changed. Refresh and retry.',
  },
  project_already_exists: {
    message: 'A project with this slug already exists.',
    hint: 'Pick a different slug.',
  },
  wip_not_found: {
    message: 'WIP item not found in this project.',
    hint: 'The board may be stale — refresh and retry.',
  },
  slug_required: { message: 'A slug is required.' },
  project_required: { message: 'A project is required.' },
  items_required: { message: 'Write at least one entry item.' },
  text_required: { message: 'Text is required.' },
  text_required_when_not_clearing: { message: 'Text is required unless clearing the bottleneck.' },
  evaluatorId_required: { message: 'An evaluator id is required.' },
  description_required: { message: 'A description is required.' },
  description_required_for_new_evaluator: { message: 'A description is required for a new evaluator.' },
  invalid_wip_status: { message: 'Status must be queued, doing, or done.' },
  status_required: { message: 'A status is required for a WIP transition.' },
  agent_required: { message: 'An agent name is required.' },
  invalid_collaborator_action: { message: 'Action must be add or remove.' },
};

/**
 * Turn an ApiError (or anything else) into what/why/how copy. Falls back to a
 * generic network line so the user never sees a bare `500 internal_error`.
 */
export function t5tError(e: unknown, verb: string): T5tErrorCopy {
  if (e instanceof ApiError) {
    const known = CODE_COPY[e.code];
    if (known) return known;
    if (e.status >= 500) {
      return {
        message: `${verb} failed — the server returned an error (${e.status} ${e.code}).`,
        hint: 'Nothing was changed. Wait a moment and retry.',
      };
    }
    return {
      message: `${verb} failed — ${e.code}.`,
      hint: 'Nothing was changed. Fix the input and retry.',
    };
  }
  return {
    message: `${verb} failed — the request could not reach the server.`,
    hint: 'Check your connection, then retry.',
  };
}
