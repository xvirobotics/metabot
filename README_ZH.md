<div align="center">

# 🤖 MetaBot

### 从飞书/Lark、Telegram、Slack、微信或 Web 使用 Codex、Kimi Code 与 Gemini Antigravity

_可自托管的个人 AI Agent 工作空间与 Core Console（Chat、PM、Memory、Skills、Teams），原生支持 Codex CLI（GPT-6.3 Astra）、最新版 Kimi Code 与 Gemini Antigravity——100% 无 Claude，采用 MITNC-1.0 协议。_

<p>
  <a href="https://github.com/openai/codex"><img src="https://img.shields.io/badge/Engine-Codex_CLI-412991?style=for-the-badge&logo=openai&logoColor=white" alt="Codex CLI"></a>
  <a href="https://www.kimi.com/code"><img src="https://img.shields.io/badge/Engine-Kimi_Code-1A73E8?style=for-the-badge" alt="Kimi Code"></a>
  <a href="https://antigravity.google"><img src="https://img.shields.io/badge/Engine-Gemini_Antigravity-0EA5E9?style=for-the-badge" alt="Gemini Antigravity"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MITNC--1.0-red.svg?style=for-the-badge" alt="MITNC-1.0 License"></a>
  <img src="https://img.shields.io/badge/Node.js-%3E%3D22.19-339933?style=for-the-badge&logo=node.js&logoColor=white" alt="Node.js 22.19 或更高版本">
</p>

[English](README.md) · **中文** · [文档站](https://metabot.xvirobotics.com/zh/)

</div>

<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="resources/web-ui-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="resources/web-ui.png">
  <img src="resources/web-ui.png" alt="MetaBot Core Console 3.1.9 Chat" />
</picture>
<br>
<sub>Core Console 3.1.9 · Chat · Codex (GPT-6.3 Astra) / Kimi Code / Gemini Antigravity · 浅色 / 深色双主题</sub>
</div>

<br>

<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="resources/web-ui-pm-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="resources/web-ui-pm.png">
  <img src="resources/web-ui-pm.png" alt="MetaBot Core Console 3.1.9 项目星图" />
</picture>
<br>
<sub>Core Console 3.1.9 · PM 项目星图 · 里程碑 · 工作流 · 健康分 · <code>metabot projects</code></sub>
</div>

<br>

<div align="center">
<table>
<tr>
  <td width="25%"><img src="resources/demo-1.png" alt="召唤 Agent 团队" /></td>
  <td width="25%"><img src="resources/demo-2.png" alt="分派任务" /></td>
  <td width="25%"><img src="resources/demo-3.png" alt="查看 Agent 工作" /></td>
  <td width="25%"><img src="resources/demo-4.png" alt="PR 合并" /></td>
</tr>
</table>
<sub>飞书移动端 · 召唤团队 · 分派工作 · 跟进进度 · 合并 PR</sub>
</div>

## 两种安装方式：完整版 vs 独立 CLI

MetaBot 已将 **独立 `metabot` CLI** 与 **常驻 `metabot` Bridge / Core 运行时** 分离，可按需单独安装：

```bash
# 方式 A — 完整个人版（Bridge + 本地 Core + Console 3.1.9 + CLI + PM2）
curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install.sh | bash

# 方式 B — 仅安装独立 CLI（无需 Bridge / Core / PM2，自动校验 SHA256）
curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install-cli.sh | bash

# 或直接从你自托管的 Core 服务安装独立 CLI：
curl -fsSL http://localhost:9200/cli/install.sh | METABOT_CORE_TOKEN=mt_xxx bash
```

- **完整版（`install.sh`）**：约五分钟部署本地 Core、仅 Token 登录的 Core Console（3.1.9）、IM Bridge、统一 `metabot` CLI、内置 Skills 与 PM2 服务。
- **独立 CLI（`install-cli.sh`）**：打包完整 `metabot` bash 分发器 + 内置 `lib/core-cli.mjs` + 完整 `/metabot` 技能包（自动安装到 `~/.codex/skills/metabot` 与 `~/.agents/skills/metabot`，零 Claude 路径），无 Node 20+/npm 时自动在本地免 sudo 安装 Node.js 22 LTS。

## 个人版

MetaBot 完全运行在你自己的机器上——**不依赖任何云端资源开通、企业 SSO、OIDC 代理、VPN 或员工目录**。

- **Core Console（3.1.9 个人版）** 默认访问地址为 `http://localhost:9200`。
- 单一统一 Web 前端：Chat、PM 项目星图与工作台、里程碑与 T5T、MetaMemory 阅读器、Skill Hub、Agent Teams、CLI 接入与命令面板（`Cmd/Ctrl+K`）。
- 本地 **Bearer Token** 鉴权：安装器自动生成 Token，以 `0600` 权限保存到 `~/.metabot-core/token`，且绝不会写入日志。
- Core 数据保存在 `~/.metabot-core/`，Bridge 会话与状态保存在 `~/.metabot/`。
- 全新数据库默认干净为空，不预置任何内部路线图或人员名单。
- 分发路径（`/cli/*`、`/install/*`）默认需 Token 访问；仅在你明确要自行分发时才设置 `METABOT_PUBLIC_DISTRIBUTION=1`。
- Release 安装包解压前自动校验 SHA256。已有外部 Core 部署仍可通过 `METABOT_INSTALL_CORE=0` 接入。

自定义路径、源码安装、更新、Windows 状态和外部 Core 配置详见[安装文档](docs/getting-started/installation.zh.md)。

默认安装目录为 `~/metabot`，可通过 `METABOT_HOME=/opt/metabot bash install.sh` 覆盖。

## 引擎（100% 无 Claude）

Codex 为默认引擎，**最新版 Kimi Code** 与 **Gemini Antigravity（`agy` CLI）** 为一级可选引擎。**已全面移除 Claude Code 支持**，零 Anthropic SDK 依赖，并在配置校验阶段显式拒绝 `engine: "claude"`。

| 引擎                   | 接入方式                                         | 认证                                  | 能力                                                                                    |
| ---------------------- | ------------------------------------------------ | ------------------------------------- | --------------------------------------------------------------------------------------- |
| **Codex CLI**          | `codex exec --json` 和 `codex exec resume`       | `codex login` 或 OpenAI 兼容 API 配置 | 支持 `gpt-6.3-astra`、`gpt-6.2-astra`、`gpt-6.2-sol`、JSONL 流式、`/model`、`/effort`、Goal、后台任务 |
| **Kimi Code（最新版）**| 官方本地 `/api/v1` Server API                    | `kimi login`                          | 持久会话、原子快照、问题交互、停止/续接、工具、子 Agent、Goal                          |
| **Gemini Antigravity** | 无头 `agy` CLI（`stream-json` NDJSON）           | `agy login`                           | 支持 Gemini 4 Neon / Carbon / Helium、`--conversation` 续接、工具卡片、子 Agent、`/effort` |

在独立终端安装或登录引擎：

```bash
npm install -g @openai/codex
codex login

npm install -g @moonshot-ai/kimi-code@latest   # Kimi Code 最新版
kimi login

# Gemini Antigravity CLI（可选）
agy login
```

每个 Bot 在 `bots.json` 中独立选择引擎（省略默认为 `codex`）。详见[多 Bot 配置](docs/configuration/multi-bot.zh.md)与[环境变量](docs/configuration/environment-variables.zh.md)。

各引擎工作区约定保持原生：

| 内容       | Codex            | Kimi Code         |
| ---------- | ---------------- | ----------------- |
| 工作区说明 | `AGENTS.md`      | `AGENTS.md`       |
| Skills     | `.codex/skills/` | `.agents/skills/` |
| 订阅状态   | Codex profile    | `~/.kimi-code/`   |

## Core Console（3.1.9 个人版）

打开 `http://localhost:9200`，使用 `~/.metabot-core/token` 中的本地 Token 登录：

- **Chat** — 多引擎选择器（`codex`、`kimi`、`antigravity`）、SSE 实时流式输出、工具调用日志、产出文件卡片、交互确认、停止控制与语音输入。
- **PM 项目星图与工作台** — 用可视化项目树管理项目，按里程碑与工作流组织，追踪 KPI 历史、阻塞项、依赖关系、健康分与效能分析。
- **里程碑与 T5T** — 持久化检查点、进展推送、Goal、评估器、阻塞项、WIP 看板与异常监控（初始为空，由你自由创建项目）。
- **MetaMemory 阅读器** — 跨会话知识库，支持**混合检索**、**收藏夹**、Markdown/TOC 阅读、**交互式 HTML 沙箱**（全屏预览）、**静态 HTML 站点托管**、**MP4 faststart 视频流**、内联媒体资源、文档增删改以及可选飞书知识库同步。
- **Skill Hub** — 浏览、安装并发布可复用技能包到当前活跃引擎。
- **Agent Teams 与 Bus** — 组建专职队友、并行分派任务（支持自动重试退避与上限保护），并在 SQLite 中持久化任务与运行状态。
- **命令面板（`Cmd/Ctrl+K`）** — 秒速跳转会话、项目、文档、Skills、Agent 与工作区快捷操作。
- **CLI 与 Bridge 引导** — 在同一控制台内管理本地 API Token、注册 Bridge Agent 并查看运行健康状态。

## 快速开始

前置条件：**Node.js >= 22.19**、Git，以及至少一个引擎和一个聊天渠道的凭证。

1. 执行上方一行安装命令。
2. 在独立终端完成 Codex、Kimi Code 或 Gemini Antigravity 登录。
3. 按引导连接飞书/Lark、Telegram 或微信；如需 Slack，参考 [Slack 指南](docs/features/slack.zh.md) 配置 Events API。
4. 验证服务并打开控制台：

```bash
metabot status
metabot health
```

打开 `http://localhost:9200`，粘贴 `~/.metabot-core/token` 中的 Token，选择你的 Bot。

| 渠道          | 适合场景                                   | 配置入口                                                    |
| ------------- | ------------------------------------------ | ----------------------------------------------------------- |
| **Web**       | 浏览器 Chat、PM、Memory、Skills、Teams 与设置 | `http://localhost:9200`                                     |
| **飞书/Lark** | 工作空间、流式卡片、文件、群聊路由         | [飞书应用配置](docs/getting-started/feishu-app-setup.zh.md) |
| **Telegram**  | 最快个人配置；无需公网 IP                  | [快速配置](docs/getting-started/quick-setup.zh.md)          |
| **Slack**     | DM 和 @mention 路由；适合已有 Slack 工作区 | [Slack 指南](docs/features/slack.zh.md)                     |
| **微信**      | 通过 ClawBot 接入个人微信                  | [微信指南](docs/features/wechat.zh.md)                      |

飞书使用长连接 WebSocket，Telegram 和微信使用长轮询；Slack 使用带签名校验的 Events API（HTTPS 入口 `/api/slack/events/<botName>`）。

飞书群内普通消息只路由给被准确 @ 的 Bot，群主可通过 `@Bot /group-reply ...` 控制仅 @ 或全部回复模式。详见[聊天命令](docs/usage/chat-commands.zh.md#group-reply-modes)。

## 最小多引擎配置

在同一个 `bots.json` 中混用 Codex、Kimi Code 与 Gemini Antigravity：

```json
{
  "feishuBots": [
    {
      "name": "codex-dev",
      "engine": "codex",
      "feishuAppId": "cli_xxx",
      "feishuAppSecret": "...",
      "defaultWorkingDirectory": "/home/me/project-a",
      "codex": { "model": "gpt-6.3-astra", "reasoningEffort": "high" }
    },
    {
      "name": "kimi-reviewer",
      "engine": "kimi",
      "feishuAppId": "cli_yyy",
      "feishuAppSecret": "...",
      "defaultWorkingDirectory": "/home/me/project-b",
      "kimi": { "thinking": true }
    },
    {
      "name": "gemini-architect",
      "engine": "antigravity",
      "feishuAppId": "cli_zzz",
      "feishuAppSecret": "...",
      "defaultWorkingDirectory": "/home/me/project-c",
      "antigravity": { "model": "gemini-4-neon-high", "effort": "high" }
    }
  ]
}
```

## 常用命令

| 命令                                           | 用途                                               |
| ---------------------------------------------- | -------------------------------------------------- |
| `/model`                                       | 查看或切换当前引擎/模型                            |
| `/effort low\|medium\|high\|xhigh\|max\|ultra` | 设置当前会话推理强度                               |
| `/status`                                      | 查看当前会话与模型                                 |
| `/reset`                                       | 开启新会话，并停止清理当前聊天的 Codex 后台任务    |
| `/stop`                                        | 停止当前任务                                       |
| `/goal <条件>`                                 | 跨轮持续推进，直到完成、阻塞或到达上限             |
| `/background <提示>`                           | 在对话继续进行时运行受支持的后台任务               |
| `@Bot /group-reply mention\|all\|status`       | 控制单个飞书 Bot 在指定群的回复模式                |
| `metabot projects register/push/list/archive`  | 在 CLI 中管理 PM 项目、路径、负责人与进度          |
| `metabot memory` / `metabot skills`            | 检索/管理 MetaMemory 文档与 Skill Hub 技能包       |
| `metabot teams` / `metabot t5t`                | 编排 Agent Teams 与管理 T5T 更新                   |
| `metabot send <agentId> "消息"`                | 通过 Personal Core 发送持久化 Agent Bus 消息       |
| `metabot update`                               | 将 Package 管理的个人版更新到最新 GitHub Release   |

Agent Bus 支持 `--session <sessionId>`、`--idempotency-key <key>` 与 `--implicit`。Core 默认地址 `http://localhost:9200`，远端自托管 Core 可通过 `METABOT_CORE_URL` 与 `METABOT_CORE_TOKEN` 指定。

完整说明详见[聊天命令](docs/usage/chat-commands.zh.md)、[CLI 参考](docs/reference/cli-metabot.zh.md)与 [REST API](docs/reference/api.zh.md)。

## 文档

- 开始：[安装](docs/getting-started/installation.zh.md) · [快速配置](docs/getting-started/quick-setup.zh.md) · [故障排除](docs/troubleshooting.zh.md)
- 产品：[Core Console](docs/features/web-ui.zh.md) · [多 Bot 与引擎](docs/configuration/multi-bot.zh.md) · [Slack](docs/features/slack.zh.md) · [MetaMemory](docs/features/metamemory.zh.md) · [Agent Teams](docs/features/agent-teams.zh.md)
- 参考：[聊天命令](docs/usage/chat-commands.zh.md) · [CLI](docs/reference/cli-metabot.zh.md) · [REST API](docs/reference/api.zh.md) · [环境变量](docs/configuration/environment-variables.zh.md)
- 运维与开发：[架构](docs/concepts/architecture.zh.md) · [生产部署](docs/deployment/production.zh.md) · [贡献指南](CONTRIBUTING.md)

## 更新与开发

```bash
metabot update                                  # 最新 GitHub Release
metabot update --package --version 1.3.4        # 固定版本
metabot update --git                            # 源码 checkout
```

本地开发（Node.js >= 22.19）：

```bash
git clone https://github.com/xvirobotics/metabot.git ~/metabot
cd ~/metabot
npm ci --include=dev
npm test
npm run lint
npm run build
```

提交 PR 前请阅读[贡献指南](CONTRIBUTING.md)。

## 安全

MetaBot Agent 可在配置的工作区中读写和执行代码。请妥善保管 Core 与 Bridge Token，限制 IM Bot 可见范围，仅通过自有鉴权反向代理或私有网络暴露本地端口。

## 关于与许可

MetaBot 由 [XVI Robotics](https://xvirobotics.com) 开发，采用 [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE) 协议发布：面向除 Anthropic, PBC 及其关联方外的所有人提供类似 MIT 的宽松授权。
