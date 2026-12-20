import type { MemoryDoc } from './mock';

export function fileName(path: string): string {
  return path.split('/').pop() ?? path;
}

export function parentDir(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx <= 0 ? '/' : path.slice(0, idx);
}

export function docsInDir(docs: MemoryDoc[], dir: string): MemoryDoc[] {
  const prefix = dir === '/' ? '/' : `${dir}/`;
  return docs.filter((doc) => doc.path.startsWith(prefix));
}

export function contentTypeLabel(doc: MemoryDoc): string {
  return doc.contentType === 'md' ? 'text/markdown' : 'text/html';
}

export type Namespace = 'personal' | 'bots' | 'shared';

export const NS_LABEL: Record<Namespace, string> = {
  personal: '成员',
  bots: 'Agents',
  shared: '共享',
};

export function namespaceOfPath(path: string): Namespace {
  if (path.startsWith('/agents')) return 'bots';
  if (path.startsWith('/users')) return 'personal';
  return 'shared';
}

export interface DocCollaborator {
  id: string;
  type: 'user' | 'agent';
  role: '可编辑' | '只读' | 'Agent';
}

export interface DocMedia {
  kind: 'image' | 'audio' | 'video';
  title: string;
  src: string;
  duration?: string;
}
