import type { Engine } from '@/data/mock';

/** 共享常量（与组件文件分离，满足 react-refresh 约束） */

export const STATUS_LABEL: Record<string, string> = {
  ok: '正常',
  warn: '预警',
  danger: '严重',
  terminated: '已终止',
  unknown: '未知',
};

export const VIS_LABEL: Record<string, string> = {
  private: '私有',
  published: '已发布',
  shared: '共享',
  public: '公开',
};

export const ENGINE_LABELS: Record<Engine, string> = {
  'codex-cli': 'Codex CLI',
  'kimi-code': 'Kimi Code',
  antigravity: 'Gemini Antigravity',
};

export const ENGINE_DOT: Record<Engine, string> = {
  'codex-cli': '#34D399',
  'kimi-code': '#818CF8',
  antigravity: '#38BDF8',
};
