import * as zlib from 'node:zlib';
import type { SkillStore } from './skill-store.js';
import type { Credential } from '../auth/credentials.js';
import {
  canPublishSkill, canUnpublishSkill, canOverwriteSkill, filterSkillsForCred, isVisibleToCred,
} from './publish-acl.js';

export interface RouteResult {
  status: number;
  body: unknown;
}

function err(status: number, error: string): RouteResult {
  return { status, body: { error } };
}

export function listSkills(store: SkillStore, cred: Credential, opts: { slim?: boolean } = {}): RouteResult {
  // Don't pre-filter at the SQL layer — `filterSkillsForCred` needs private
  // rows owned by `cred.ownerName` to come through. The post-filter handles
  // both visibility-list AND owner-bypass in one place.
  const skills = filterSkillsForCred(store.list(), cred);
  if (!opts.slim) return { status: 200, body: { skills } };
  // Agent-facing slim payload: enough to pick a skill, ~1/3 the bytes of the
  // full metadata row set. The web SPA keeps using the unparametrized full
  // list; only callers that pass ?fields=slim get this shape.
  const slim = skills.map((s) => ({
    id: s.id,
    name: s.name,
    description: s.description,
    version: s.version,
    visibility: s.visibility,
    tags: s.tags,
    updatedAt: s.updatedAt,
  }));
  return { status: 200, body: { skills: slim, scope: 'slim', total: slim.length } };
}

export function searchSkills(store: SkillStore, query: URLSearchParams, cred: Credential): RouteResult {
  const q = query.get('q') || '';
  const skills = filterSkillsForCred(store.search(q), cred);
  return { status: 200, body: { skills } };
}

export function getSkill(store: SkillStore, name: string, cred: Credential): RouteResult {
  const record = store.get(name);
  if (!record) return err(404, 'skill_not_found');
  if (!isVisibleToCred(record, cred)) return err(404, 'skill_not_found');
  store.recordUsage(name);
  return { status: 200, body: store.get(name) || record };
}

export function publishSkill(
  store: SkillStore,
  name: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  if (!canPublishSkill(cred)) return err(403, 'publish_skill_forbidden');

  const skillMd = body.skillMd as string | undefined;
  if (!skillMd) return err(400, 'skillMd_required');

  const existing = store.get(name);
  if (existing && !canOverwriteSkill(existing, cred)) {
    return err(403, 'skill_owned_by_other');
  }

  // Tristate: field absent = preserve existing, null = explicit clear,
  // string = new base64-encoded pack. Without this, CLI publishes that omit
  // --from would silently wipe the stored references.
  let referencesTar: Buffer | null | undefined;
  if (!('referencesTar' in body)) {
    referencesTar = undefined;
  } else if (body.referencesTar === null) {
    referencesTar = null;
  } else if (typeof body.referencesTar === 'string') {
    referencesTar = Buffer.from(body.referencesTar, 'base64');
  } else {
    return err(400, 'referencesTar_invalid_type');
  }

  const record = store.publish({
    name,
    skillMd,
    referencesTar,
    author: cred.botName,
    ownerBotName: cred.botName,
    ownerCredentialId: cred.id,
    ownerName: cred.ownerName || undefined,
    visibility: (body.visibility as 'private' | 'published' | 'shared') || 'published',
  });

  return { status: 201, body: { name: record.name, version: record.version, published: true } };
}

export function getSkillReferences(store: SkillStore, name: string, cred: Credential): RouteResult {
  const record = store.get(name);
  if (!record) return err(404, 'skill_not_found');
  if (!isVisibleToCred(record, cred)) return err(404, 'skill_not_found');
  if (!record.hasReferences) return err(404, 'no_references');
  const content = store.getContent(name);
  if (!content?.referencesTar) return err(404, 'no_references');
  let parsed: { files?: unknown };
  try {
    parsed = JSON.parse(zlib.gunzipSync(content.referencesTar).toString('utf8')) as {
      files?: unknown;
    };
  } catch {
    return err(500, 'references_corrupt');
  }
  if (!Array.isArray(parsed.files)) return err(500, 'references_corrupt');
  return { status: 200, body: { name, version: record.version, files: parsed.files } };
}

export function deleteSkill(store: SkillStore, name: string, cred: Credential): RouteResult {
  if (!canUnpublishSkill(cred)) return err(403, 'unpublish_skill_forbidden');
  const removed = store.remove(name);
  if (!removed) return err(404, 'skill_not_found');
  return { status: 200, body: { name, removed: true } };
}
