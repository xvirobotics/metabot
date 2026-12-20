# Multi-Bot Mode

Run multiple Feishu/Lark, Telegram, Slack, and WeChat bots in one MetaBot Bridge.
Each bot has its own channel credentials, engine, workspace, sessions, and
per-group reply settings.

## Setup

Set `BOTS_CONFIG=./bots.json` in `.env`:

```json
{
  "feishuBots": [
    {
      "name": "codex-dev",
      "engine": "codex",
      "feishuAppId": "cli_xxx",
      "feishuAppSecret": "...",
      "defaultWorkingDirectory": "/home/me/project-a",
      "codex": {
        "reasoningEffort": "high"
      }
    },
    {
      "name": "kimi-reviewer",
      "engine": "kimi",
      "feishuAppId": "cli_yyy",
      "feishuAppSecret": "...",
      "defaultWorkingDirectory": "/home/me/project-b",
      "kimi": {
        "thinking": true
      }
    }
  ],
  "telegramBots": [
    {
      "name": "personal-codex",
      "engine": "codex",
      "telegramBotToken": "123456:ABC...",
      "defaultWorkingDirectory": "/home/me/personal"
    }
  ],
  "slackBots": [
    {
      "name": "slack-codex",
      "engine": "codex",
      "slackBotToken": "xoxb-...",
      "slackSigningSecret": "...",
      "defaultWorkingDirectory": "/home/me/slack-workspace"
    }
  ]
}
```

## Shared Bot Fields

| Field                       | Required | Default                  | Description                                                 |
| --------------------------- | -------- | ------------------------ | ----------------------------------------------------------- |
| `name`                      | Yes      | —                        | Stable bot identifier                                       |
| `defaultWorkingDirectory`   | Yes      | —                        | Workspace available to the agent                            |
| `engine`                    | No       | `"codex"`                | `"codex"` or `"kimi"`            |
| `model`                     | No       | Engine default           | Session model override                                      |
| `visible`                   | No       | `true`                   | Register the bot for Agent Bus discovery                    |
| `memoryPublic`              | No       | sticky/default policy    | Pin the bot's default memory visibility when explicitly set |
| `maxTurns` / `maxBudgetUsd` | No       | unlimited                | Execution limits                                 |
| `outputsBaseDir`            | No       | temporary user directory | Files automatically returned to chat                        |

Channel-specific credentials:

| Channel     | Fields                                                                                      |
| ----------- | ------------------------------------------------------------------------------------------- |
| Feishu/Lark | `feishuAppId`, `feishuAppSecret`, optional `groupNoMention`                                 |
| Telegram    | `telegramBotToken`                                                                          |
| WeChat      | optional `wechatBotToken`; omit it for QR login                                             |
| Slack       | `slackBotToken`, `slackSigningSecret`, optional `slackBotUserId`, optional `groupNoMention` |

## Codex Options

```json
{
  "engine": "codex",
  "codex": {
    "model": "gpt-5.6-sol",
    "profile": "personal",
    "reasoningEffort": "high",
    "approvalPolicy": "never",
    "sandbox": "workspace-write"
  }
}
```

Common fields are `model`, `profile`, `apiKey`, `baseUrl`, `reasoningEffort`,
`approvalPolicy`, `sandbox`, `executable`, `extraArgs`, and `env`. Normal
subscription use only needs `codex login`.

The default transport runs `codex exec --json` and resumes with `codex exec resume`.
Set `codex.transport` to `"app-server"` and restart MetaBot to opt in to native
mid-turn steering. This uses the installed Codex CLI's stdio app-server and
preserves the configured model, profile, environment, sandbox and approval policy.

While a Codex task is running, send `/append <instructions>` (alias
`/steer <instructions>`) to add text to the active turn. In a Feishu group using
mention mode, address the command to the bot. The command acknowledges Codex's
acceptance; application happens at an execution boundary and cannot undo work
already performed. Ordinary messages still queue for the next turn. Idle,
starting, completed, or rejected turns report a notice rather than starting a
new task or silently queueing the steering text.

This opt-in transport handles text responses, command events, token usage and
blocking user questions. Interactive command/file approval requests are declined;
other unsupported server requests return an explicit error. It does not grant
permissions beyond the configured policy. Use a Codex CLI with
[app-server turn/steer support](https://developers.openai.com/codex/app-server/);
native integration was verified with CLI `0.163.0-alpha.11.1`.

### Manual compaction

Send `/compact` while a Codex conversation is idle to compact its history without
resetting the session. The bridge temporarily starts the installed CLI's
app-server, resumes the existing thread, and calls `thread/compact/start`.
Normal turns continue to use `codex exec`; no transport configuration change is
required. The bridge waits for a completed compaction item and successful turn,
rather than treating the initial RPC acknowledgement as success.

Ordinary messages sent during compaction are queued and run after compaction
finishes; they do not cancel it. `/stop` cancels compaction and clears the queue,
while `/reset` additionally clears the session as usual. A second `/compact`
while busy is rejected. Failed or timed-out compaction never automatically
resets the existing session. Compaction is limited to five minutes.

Use a Codex CLI supporting
[app-server thread/compact/start](https://developers.openai.com/codex/app-server/).
An existing session is required; attachments and additional arguments are not accepted.

## Gemini Antigravity Options {#antigravity-options}

```json
{
  "engine": "antigravity",
  "antigravity": {
    "model": "gemini-4-neon-high",
    "effort": "high",
    "mode": "auto",
    "sandbox": true
  }
}
```

| Field                                    | Default          | Description                                                        |
| ---------------------------------------- | ---------------- | ------------------------------------------------------------------ |
| `antigravity.model`                      | `agy` default    | Model slug (e.g. `gemini-4-neon-high`, `gemini-4-carbon-high`)     |
| `antigravity.effort`                     | `agy` default    | Reasoning effort: `low`, `medium`, `high`, `xhigh`, or `max`       |
| `antigravity.mode`                       | `agy` default    | Execution mode: `accept-edits`, `auto`, or `plan`                  |
| `antigravity.agent`                      | `agy` default    | Custom agent name (`agy agents`)                                   |
| `antigravity.sandbox`                    | `false`          | Enable terminal sandbox containment                                |
| `antigravity.dangerouslySkipPermissions` | `false`          | Pass `--dangerously-skip-permissions` (trusted environments only)  |
| `antigravity.executable`                 | `agy` from `PATH`| Path to the `agy` CLI executable                                   |
| `antigravity.printTimeout`               | `0s`             | Optional timeout for headless print mode (e.g. `15m`)              |
| `antigravity.contextWindow`              | `512000`         | Display/context override                                           |

Authenticate once before running: `agy login`.

## Kimi Code Options {#kimi-code-options}

```json
{
  "engine": "kimi",
  "kimi": {
    "model": "kimi-code/k3",
    "thinking": true,
    "permissionMode": "auto",
    "serverUrl": "http://127.0.0.1:58627"
  }
}
```

| Field                 | Default                  | Description                                                               |
| --------------------- | ------------------------ | ------------------------------------------------------------------------- |
| `kimi.model`          | Kimi Code config default | Model ID or configured short alias                                        |
| `kimi.thinking`       | Kimi Code config default | Thinking override                                                         |
| `kimi.permissionMode` | `auto`                   | Tool permission policy; `yolo` requires explicit trusted-workspace opt-in |
| `kimi.executable`     | `kimi` from `PATH`       | Kimi Code executable                                                      |
| `kimi.serverUrl`      | `http://127.0.0.1:58627` | Existing loopback Server origin; otherwise started on demand              |
| `kimi.contextWindow`  | current Kimi default     | Display/context override                                                  |

Kimi requires latest Kimi Code (0.27+ `/api/v1` local Server API):

```bash
npm install -g @moonshot-ai/kimi-code@latest
kimi login
```

MetaBot uses the official local Server API shared with Kimi's web frontend.
It provides durable Sessions, live snapshots, questions, cancellation, usage,
tools, subagents, and goals. Feishu mid-turn steering is not exposed in this
release. The legacy Python `kimi-cli --wire --work-dir` protocol is not used.

`permissionMode` defaults to `auto`. `yolo` is available only as an explicit
opt-in for a workspace you trust; the personal edition never enables it by default.


## Runtime Behavior

- Each bot owns an independent channel connection and workspace.
- Sessions are isolated per bot and `chatId`.
- A chat can switch engine/model with `/model`; this does not rename the bot.
- Feishu reply modes persist per bot and group.
- Agent Teams and the Agent Bus can coordinate bots running different engines.
- Environment variables provide defaults; explicit `bots.json` fields win.

When `BOTS_CONFIG` is set, single-bot channel environment variables are ignored.

## Single-Bot Mode

Without `BOTS_CONFIG`, configure one bot through environment variables:

```bash
METABOT_ENGINE=codex
FEISHU_APP_ID=cli_xxx
FEISHU_APP_SECRET=...
METABOT_DEFAULT_WORKING_DIRECTORY=/home/me/project
```

For Slack single-bot mode:

```bash
METABOT_ENGINE=codex
SLACK_BOT_TOKEN=xoxb-...
SLACK_SIGNING_SECRET=...
METABOT_DEFAULT_WORKING_DIRECTORY=/home/me/project
```

`METABOT_DEFAULT_WORKING_DIRECTORY` supplies the
workspace for every engine.

See [Environment Variables](environment-variables.md) for the full list.


