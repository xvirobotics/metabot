import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Logger } from 'pino';

export type CoreChatDeliveryMode = 'inbox-fallback' | 'bus-only';
export type CoreChatDeliverySource = 'env' | 'override' | 'default';

export interface CoreChatDeliveryDiagnostics {
  mode: CoreChatDeliveryMode;
  source: CoreChatDeliverySource;
  envConfigured: boolean;
  envRecognized: boolean;
  overrideConfigured: boolean;
  overrideRecognized: boolean;
}

export interface CoreChatDeliveryControl {
  diagnostics(): CoreChatDeliveryDiagnostics;
  getMode(): CoreChatDeliveryMode;
  setOverride(mode: CoreChatDeliveryMode | 'default'): CoreChatDeliveryDiagnostics;
}

function recognizedMode(value: unknown): CoreChatDeliveryMode | null {
  return value === 'bus-only' || value === 'inbox-fallback' ? value : null;
}

function envMode(): {
  mode: CoreChatDeliveryMode | null;
  configured: boolean;
  recognized: boolean;
} {
  const raw = process.env.METABOT_CORE_CHAT_DELIVERY;
  const configured = typeof raw === 'string' && raw.length > 0;
  return {
    mode: recognizedMode(raw),
    configured,
    recognized: raw === undefined || raw === '' || recognizedMode(raw) !== null,
  };
}

export function createCoreChatDeliveryControl(options?: {
  dataDir?: string;
  logger?: Logger;
}): CoreChatDeliveryControl {
  const overridePath = options?.dataDir ? path.join(options.dataDir, 'core-chat-delivery.json') : null;

  function readOverride(): {
    mode: CoreChatDeliveryMode | null;
    configured: boolean;
    recognized: boolean;
  } {
    if (!overridePath || !fs.existsSync(overridePath)) {
      return { mode: null, configured: false, recognized: true };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(overridePath, 'utf-8')) as Record<string, unknown>;
      const mode = recognizedMode(parsed.mode);
      return { mode, configured: true, recognized: mode !== null };
    } catch (err) {
      options?.logger?.warn({ err, overridePath }, 'failed to read core chat delivery override');
      return { mode: null, configured: true, recognized: false };
    }
  }

  function diagnostics(): CoreChatDeliveryDiagnostics {
    const env = envMode();
    const override = readOverride();
    if (env.mode) {
      return {
        mode: env.mode,
        source: 'env',
        envConfigured: env.configured,
        envRecognized: env.recognized,
        overrideConfigured: override.configured,
        overrideRecognized: override.recognized,
      };
    }
    if (override.mode) {
      return {
        mode: override.mode,
        source: 'override',
        envConfigured: env.configured,
        envRecognized: env.recognized,
        overrideConfigured: override.configured,
        overrideRecognized: override.recognized,
      };
    }
    return {
      mode: 'inbox-fallback',
      source: 'default',
      envConfigured: env.configured,
      envRecognized: env.recognized,
      overrideConfigured: override.configured,
      overrideRecognized: override.recognized,
    };
  }

  return {
    diagnostics,
    getMode() {
      return diagnostics().mode;
    },
    setOverride(mode: CoreChatDeliveryMode | 'default') {
      if (!overridePath) {
        throw Object.assign(new Error('core_chat_delivery_override_unavailable'), { statusCode: 503 });
      }
      fs.mkdirSync(path.dirname(overridePath), { recursive: true });
      if (mode === 'default') {
        fs.rmSync(overridePath, { force: true });
      } else {
        const content = JSON.stringify({ mode, updatedAt: new Date().toISOString() }, null, 2) + '\n';
        const tmpPath = `${overridePath}.${process.pid}.tmp`;
        fs.writeFileSync(tmpPath, content, { mode: 0o600 });
        fs.renameSync(tmpPath, overridePath);
      }
      return diagnostics();
    },
  };
}
