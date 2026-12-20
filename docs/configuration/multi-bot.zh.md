# 多 Bot 模式

在一个 MetaBot Bridge 中运行多个飞书/Lark、Telegram、Slack 和微信 Bot。每个 Bot
拥有独立的渠道凭证、引擎、工作区、会话和群回复设置。

## 配置

在 `.env` 中设置 `BOTS_CONFIG=./bots.json`：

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

## 通用 Bot 字段

| 字段                        | 必填 | 默认值        | 说明                                      |
| --------------------------- | ---- | ------------- | ----------------------------------------- |
| `name`                      | 是   | —             | 稳定的 Bot 标识                           |
| `defaultWorkingDirectory`   | 是   | —             | Agent 可访问的工作区                      |
| `engine`                    | 否   | `"codex"`     | `"codex"` 或 `"kimi"` |
| `model`                     | 否   | 引擎默认      | Session 模型覆盖                          |
| `visible`                   | 否   | `true`        | 是否注册到 Agent Bus 供发现               |
| `memoryPublic`              | 否   | 粘性/默认策略 | 显式设置时固定 Bot 的默认 Memory 可见性   |
| `maxTurns` / `maxBudgetUsd` | 否   | 不限制        | 执行限制                           |
| `outputsBaseDir`            | 否   | 用户临时目录  | 自动回传到聊天的文件目录                  |

渠道凭证字段：

| 渠道      | 字段                                                                           |
| --------- | ------------------------------------------------------------------------------ |
| 飞书/Lark | `feishuAppId`、`feishuAppSecret`，可选 `groupNoMention`                        |
| Telegram  | `telegramBotToken`                                                             |
| 微信      | 可选 `wechatBotToken`；省略时扫码登录                                          |
| Slack     | `slackBotToken`、`slackSigningSecret`，可选 `slackBotUserId`、`groupNoMention` |

## Codex 配置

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

常用字段包括 `model`、`profile`、`apiKey`、`baseUrl`、
`reasoningEffort`、`approvalPolicy`、`sandbox`、`executable`、`extraArgs`
和 `env`。普通订阅场景只需执行 `codex login`。

默认仍使用 `codex exec --json` 和 `codex exec resume`。设置
`codex.transport: "app-server"` 并重启 MetaBot 后，可启用原生执行中插话，
沿用已配置的模型、profile、环境变量、沙箱和审批策略。

任务运行时发送 `/append 补充要求`（同义命令 `/steer`）；飞书群仅 @ 模式下
需要 @机器人。成功提示表示 Codex 已接收，指示会在可处理的执行节点生效，
不能撤销已完成的操作。普通消息仍排队；空闲、启动中、已结束或请求失败时
会明确提示，不会偷偷另起任务或排队。

该可选传输支持文字回复、命令事件、token 用量和阻塞式用户提问。
交互式命令/文件审批请求会被拒绝，其他尚未支持的服务端请求返回明确错误，
不会扩大已配置的权限。需要支持
[app-server turn/steer](https://developers.openai.com/codex/app-server/) 的 Codex CLI，
已使用 `0.163.0-alpha.11.1` 做真实集成验证。

### 手动压缩上下文

会话空闲时发送 `/compact`，压缩已有上下文并保留原会话 ID。桥接层临时启动
本机 Codex app-server，续接原线程并调用 `thread/compact/start`；
普通任务仍使用 `codex exec`，无需修改传输配置。只有收到压缩完成事件及成功
结束的回合才报告完成，不把初始请求确认当作完成。

**压缩期间发送普通消息会排队，压缩结束后才处理，不会取消压缩。**
`/stop` 会取消压缩并清空队列，`/reset` 还会按原有语义清空会话。
忙碌时再次发送 `/compact` 会被拒绝。失败或超时不会自动重置原会话。
压缩最长等待五分钟。

需要已有 Codex 会话及支持
[thread/compact/start](https://developers.openai.com/codex/app-server/) 的 CLI；
命令不接受附件和额外参数。

## Gemini Antigravity 配置 {#antigravity-options}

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

| 字段                                     | 默认值            | 说明                                                               |
| ---------------------------------------- | ----------------- | ------------------------------------------------------------------ |
| `antigravity.model`                      | `agy` 默认        | 模型 slug（如 `gemini-4-neon-high`、`gemini-4-carbon-high`）       |
| `antigravity.effort`                     | `agy` 默认        | 推理强度：`low`、`medium`、`high`、`xhigh` 或 `max`                |
| `antigravity.mode`                       | `agy` 默认        | 执行模式：`accept-edits`、`auto` 或 `plan`                         |
| `antigravity.agent`                      | `agy` 默认        | 自定义 Agent 名称（`agy agents`）                                  |
| `antigravity.sandbox`                    | `false`           | 启用终端沙盒隔离                                                   |
| `antigravity.dangerouslySkipPermissions` | `false`           | 传入 `--dangerously-skip-permissions`（仅限可信环境）              |
| `antigravity.executable`                 | `PATH` 中的 `agy` | `agy` CLI 可执行文件路径                                           |
| `antigravity.printTimeout`               | `0s`              | 可选无头超时（如 `15m`）                                           |
| `antigravity.contextWindow`              | `512000`          | 展示/上下文覆盖                                                    |

使用前请先在终端完成认证：`agy login`。

## Kimi Code 配置 {#kimi-code-options}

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

| 字段                  | 默认值                   | 说明                                        |
| --------------------- | ------------------------ | ------------------------------------------- |
| `kimi.model`          | Kimi Code 配置默认       | 模型 ID 或已配置的短别名                    |
| `kimi.thinking`       | Kimi Code 配置默认       | Thinking 覆盖                               |
| `kimi.permissionMode` | `auto`                   | 工具权限策略；`yolo` 仅限可信工作区显式启用 |
| `kimi.executable`     | `PATH` 中的 `kimi`       | Kimi Code 可执行文件                        |
| `kimi.serverUrl`      | `http://127.0.0.1:58627` | 已有 loopback Server 地址；否则按需启动     |
| `kimi.contextWindow`  | 当前 Kimi 默认           | 展示/上下文覆盖                             |

Kimi 需要最新版 Kimi Code（兼容 0.27+ 本地 `/api/v1` Server API）：

```bash
npm install -g @moonshot-ai/kimi-code@latest
kimi login
```

MetaBot 使用与 Kimi Web 前端同源的官方本地 Server API，支持持久 Session、
原子快照、问题交互、停止、用量、工具、子 Agent 和 Goal。本版本暂不开放
飞书执行中 steering，也不再使用旧 Python `kimi-cli --wire --work-dir` 协议。

`permissionMode` 默认是 `auto`。只有在完全可信的工作区中才应显式选择
`yolo`；个人版不会默认开启该模式。


## 运行时行为

- 每个 Bot 拥有独立的渠道连接和工作区。
- 会话按 Bot 和 `chatId` 隔离。
- 聊天内可通过 `/model` 切换引擎/模型，不会重命名 Bot。
- 飞书群回复模式按 Bot 和群持久化。
- Agent Teams 和 Agent Bus 可以协调运行不同引擎的 Bot。
- 环境变量提供默认值，`bots.json` 显式字段优先。

设置 `BOTS_CONFIG` 后，单 Bot 渠道环境变量会被忽略。

## 单 Bot 模式

未设置 `BOTS_CONFIG` 时，通过环境变量配置一个 Bot：

```bash
METABOT_ENGINE=codex
FEISHU_APP_ID=cli_xxx
FEISHU_APP_SECRET=...
METABOT_DEFAULT_WORKING_DIRECTORY=/home/me/project
```

Slack 单 Bot 模式：

```bash
METABOT_ENGINE=codex
SLACK_BOT_TOKEN=xoxb-...
SLACK_SIGNING_SECRET=...
METABOT_DEFAULT_WORKING_DIRECTORY=/home/me/project
```

`METABOT_DEFAULT_WORKING_DIRECTORY` 会为所有引擎提供工作区。

完整列表见[环境变量](environment-variables.md)。


