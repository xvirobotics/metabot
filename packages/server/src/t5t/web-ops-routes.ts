import type { Credential } from '../auth/credentials.js';
import {
  isValidationError,
  parseCliBottleneck,
  parseCliEvaluator,
  parseCliGoal,
  parseCliPush,
  parseCliWip,
} from './contracts.js';
import { requireOwner } from './owner-auth.js';
import {
  t5tBottleneckCore,
  t5tCollaboratorsCore,
  t5tEvaluatorCore,
  t5tGoalCore,
  t5tPushEntryCore,
  t5tReopenCore,
  t5tWipCore,
  type RouteResult,
} from './t5t-routes.js';
import type { T5tStore } from './t5t-store.js';
import type { WipStatus } from './types.js';

/**
 * Web (browser SSO) write surface for T5T — M4 web redesign, contract §D in
 * docs/metabot-core/internal/web-redesign-api-contract.md.
 *
 * Every handler is web-identity ONLY (`requireWeb`; Bearer callers use the
 * `/api/t5t/cli/*` siblings) and delegates to the SAME shared cores as the
 * CLI handlers in t5t-routes.ts, so owner-auth semantics, validation, and
 * store mutations can never drift between surfaces. Identity stamps
 * (author/leaderEmail) come from `cred.botName` — the X-Forwarded-Email —
 * never from the request body.
 */

function err(status: number, error: string): RouteResult {
  return { status, body: { error } };
}

function requireWeb(cred: Credential): RouteResult | null {
  if (cred.authSource !== 'web') return err(403, 'web_identity_required');
  return null;
}

/**
 * POST /api/t5t/web/push — `{project, item, date?}` append a daily entry.
 * `items: string[]` is also accepted for CLI parity; auto-creates the project
 * with the caller as leader when the slug does not exist yet.
 */
export function postWebPush(store: T5tStore, body: Record<string, unknown>, cred: Credential): RouteResult {
  const web = requireWeb(cred);
  if (web) return web;
  const items = Array.isArray(body.items)
    ? body.items
    : typeof body.item === 'string'
      ? [body.item]
      : [];
  const parsed = parseCliPush({
    project: body.project,
    items,
    date: body.date,
    retracts: body.retracts,
  });
  if (isValidationError(parsed)) return err(parsed.status, parsed.error);
  return t5tPushEntryCore(store, parsed, cred);
}

/** POST /api/t5t/projects/:slug/goal — `{text}` set the project goal (owner). */
export function postWebGoal(
  store: T5tStore,
  slug: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const web = requireWeb(cred);
  if (web) return web;
  const parsed = parseCliGoal({ project: slug, text: body.text });
  if (isValidationError(parsed)) return err(parsed.status, parsed.error);
  return t5tGoalCore(store, parsed, cred);
}

/**
 * POST /api/t5t/projects/:slug/bottleneck — `{text}` set the current
 * bottleneck (owner); `{clear: true}` clears it.
 */
export function postWebBottleneck(
  store: T5tStore,
  slug: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const web = requireWeb(cred);
  if (web) return web;
  const parsed = parseCliBottleneck({ project: slug, text: body.text, clear: body.clear });
  if (isValidationError(parsed)) return err(parsed.status, parsed.error);
  return t5tBottleneckCore(store, parsed, cred);
}

/**
 * POST /api/t5t/projects/:slug/wip — `{evaluatorId, title}` create a WIP
 * item (owner). `title` maps to the store's `description`; `description` is
 * also accepted for CLI parity. Optional `status` (`queued` default).
 */
export function postWebWip(
  store: T5tStore,
  slug: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const web = requireWeb(cred);
  if (web) return web;
  const parsed = parseCliWip({
    project: slug,
    evaluatorId: body.evaluatorId,
    description: typeof body.title === 'string' ? body.title : body.description,
    status: body.status,
  });
  if (isValidationError(parsed)) return err(parsed.status, parsed.error);
  return t5tWipCore(store, parsed, cred);
}

const WIP_TRANSITION_STATUSES: readonly WipStatus[] = ['queued', 'doing', 'done'];

/**
 * POST /api/t5t/projects/:slug/wip/:wipId — `{status, text?}` transition a
 * WIP item (owner). status is required; `text` overrides the description
 * (default: keep the previous one). Column (evaluatorId) never moves — the
 * store locks transitions to the original evaluator.
 */
export function postWebWipTransition(
  store: T5tStore,
  slug: string,
  wipId: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const web = requireWeb(cred);
  if (web) return web;
  if (typeof body.status !== 'string' || !body.status.trim()) return err(400, 'status_required');
  const status = body.status.trim() as WipStatus;
  if (!WIP_TRANSITION_STATUSES.includes(status)) return err(400, 'invalid_wip_status');
  const project = store.getProject(slug);
  if (!project) return err(404, 'project_not_found');
  const ownerFailure = requireOwner(project, cred);
  if (ownerFailure) return err(ownerFailure.status, ownerFailure.error);
  const prev = store.getWipById(wipId);
  if (!prev || prev.project !== slug) return err(404, 'wip_not_found');
  const description = typeof body.text === 'string' && body.text.trim() ? body.text.trim() : prev.description;
  try {
    return {
      status: 200,
      body: store.appendWipItem(
        { project: slug, evaluatorId: prev.evaluatorId, description, status, wipId },
        cred,
      ),
    };
  } catch (e) {
    const sc = (e as { statusCode?: number }).statusCode;
    if (typeof sc === 'number') return err(sc, (e as Error).message || 'error');
    throw e;
  }
}

/** POST /api/t5t/projects/:slug/reopen — `{}` reopen a killed project (owner). */
export function postWebReopen(store: T5tStore, slug: string, cred: Credential): RouteResult {
  const web = requireWeb(cred);
  if (web) return web;
  const decoded = (slug || '').trim();
  if (!decoded) return err(400, 'slug_required');
  return t5tReopenCore(store, decoded, cred);
}

/**
 * POST /api/t5t/projects/:slug/evaluators — `{evaluatorId, description?,
 * met?}` create/replace an evaluator (owner).
 */
export function postWebEvaluators(
  store: T5tStore,
  slug: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const web = requireWeb(cred);
  if (web) return web;
  const parsed = parseCliEvaluator({
    project: slug,
    evaluatorId: body.evaluatorId,
    description: body.description,
    met: body.met,
  });
  if (isValidationError(parsed)) return err(parsed.status, parsed.error);
  return t5tEvaluatorCore(store, parsed, cred);
}

/**
 * POST /api/t5t/projects/:slug/collaborators — `{action: 'add'|'remove',
 * agent}` manage the collaborator ACL (project manager only).
 */
export function postWebCollaborators(
  store: T5tStore,
  slug: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const web = requireWeb(cred);
  if (web) return web;
  const action = typeof body.action === 'string' ? body.action.trim().toLowerCase() : '';
  const agent = typeof body.agent === 'string' ? body.agent.trim().toLowerCase() : '';
  if (action !== 'add' && action !== 'remove') return err(400, 'invalid_collaborator_action');
  if (!agent) return err(400, 'agent_required');
  return t5tCollaboratorsCore(store, { project: slug, action, agent }, cred);
}
