<div align="center">

# 🤖 MetaBot

### Run Codex, Kimi Code, and Gemini Antigravity from Feishu/Lark, Telegram, Slack, WeChat, or the Web

_A self-hosted personal AI agent workspace & Core Console (Chat, PM, Memory, Skills, Teams) powered by Codex CLI (GPT-6.3 Astra), latest Kimi Code, and Gemini Antigravity — 100% Claude-free under MITNC-1.0._

<p>
  <a href="https://github.com/openai/codex"><img src="https://img.shields.io/badge/Engine-Codex_CLI-412991?style=for-the-badge&logo=openai&logoColor=white" alt="Codex CLI"></a>
  <a href="https://www.kimi.com/code"><img src="https://img.shields.io/badge/Engine-Kimi_Code-1A73E8?style=for-the-badge" alt="Kimi Code"></a>
  <a href="https://antigravity.google"><img src="https://img.shields.io/badge/Engine-Gemini_Antigravity-0EA5E9?style=for-the-badge" alt="Gemini Antigravity"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MITNC--1.0-red.svg?style=for-the-badge" alt="MITNC-1.0 License"></a>
  <img src="https://img.shields.io/badge/Node.js-%3E%3D22.19-339933?style=for-the-badge&logo=node.js&logoColor=white" alt="Node.js 22.19 or newer">
</p>

**English** · [中文](README_ZH.md) · [Documentation](https://metabot.xvirobotics.com/)

</div>

<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="resources/web-ui-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="resources/web-ui.png">
  <img src="resources/web-ui.png" alt="MetaBot Core Console 3.1.9 Chat" />
</picture>
<br>
<sub>Core Console 3.1.9 · Chat · Codex (GPT-6.3 Astra) / Kimi Code / Gemini Antigravity · Light &amp; Dark Mode</sub>
</div>

<br>

<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="resources/web-ui-pm-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="resources/web-ui-pm.png">
  <img src="resources/web-ui-pm.png" alt="MetaBot Core Console 3.1.9 PM Project Tree" />
</picture>
<br>
<sub>Core Console 3.1.9 · PM Project Tree · Milestones · Workstreams · Health Scores · <code>metabot projects</code></sub>
</div>

<br>

<div align="center">
<table>
<tr>
  <td width="25%"><img src="resources/demo-1.png" alt="Spawn an agent team" /></td>
  <td width="25%"><img src="resources/demo-2.png" alt="Dispatch a task" /></td>
  <td width="25%"><img src="resources/demo-3.png" alt="Watch agents work" /></td>
  <td width="25%"><img src="resources/demo-4.png" alt="PR merged" /></td>
</tr>
</table>
<sub>Feishu mobile · Spawn a team · Dispatch work · Follow progress · Merge the PR</sub>
</div>

## Two Install Paths: Full Runtime vs Standalone CLI

MetaBot separates the **standalone `metabot` CLI** from the **resident `metabot` Bridge / Core runtime** — install only what you need:

```bash
# Option A — Full Personal Edition (Bridge + local Core + Console 3.1.9 + CLI + PM2)
curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install.sh | bash

# Option B — Standalone CLI only (zero Bridge / Core / PM2 required; auto-verifies SHA256)
curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install-cli.sh | bash

# Or install the standalone CLI directly from your own self-hosted Core server:
curl -fsSL http://localhost:9200/cli/install.sh | METABOT_CORE_TOKEN=mt_xxx bash
```

- **Full Runtime (`install.sh`)**: deploys local Core, token-only Core Console (3.1.9), IM Bridge, unified `metabot` CLI, bundled Skills, and PM2 services in about five minutes.
- **Standalone CLI (`install-cli.sh`)**: ships the full `metabot` bash dispatcher + bundled `lib/core-cli.mjs` + complete `/metabot` skill bundle (installed into `~/.codex/skills/metabot` and `~/.agents/skills/metabot`, zero Claude paths), with automatic local Node.js 22 LTS fallback (no sudo).

## Personal Edition

MetaBot runs entirely on your own machine — **no cloud provisioning, no corporate SSO, no OIDC proxy, no VPN, and no employee directory required**.

- **Core Console (3.1.9 Personal Edition)** defaults to `http://localhost:9200`.
- Single unified Web frontend: Chat, PM Workspace & Project Tree, Milestones & T5T, MetaMemory Reader, Skill Hub, Agent Teams, CLI Access, and Command Palette (`Cmd/Ctrl+K`).
- Local **Bearer Token** authentication: the installer generates a token stored at `~/.metabot-core/token` (mode `0600`) and never prints it to logs.
- Core data lives under `~/.metabot-core/`; Bridge sessions and state live under `~/.metabot/`.
- Starts with a clean, empty database — zero pre-seeded corporate roadmaps or sample employee lists.
- Distribution routes (`/cli/*`, `/install/*`) are token-gated by default; set `METABOT_PUBLIC_DISTRIBUTION=1` only when intentionally self-distributing.
- Release assets are SHA256-verified before extraction. Existing external Core deployments remain supported via `METABOT_INSTALL_CORE=0`.

See [Installation](docs/getting-started/installation.md) for custom paths, source installs, updates, Windows status, and external-Core setup.

The default install directory is `~/metabot`. Override it with `METABOT_HOME=/opt/metabot bash install.sh`.

## Engines (100% Claude-Free)

Codex is the default engine, with **latest Kimi Code** and **Gemini Antigravity (`agy` CLI)** as first-class alternatives. **Claude Code support has been completely removed**; MetaBot has zero Anthropic SDK dependencies and rejects `engine: "claude"` in configuration.

| Engine                 | Connects through                           | Authentication                                       | Capabilities                                                                                              |
| ---------------------- | ------------------------------------------ | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| **Codex CLI**          | `codex exec --json` and `codex exec resume`| `codex login` or OpenAI-compatible API configuration | `gpt-6.3-astra`, `gpt-6.2-astra`, `gpt-6.2-sol`, JSONL streaming, `/model`, `/effort`, goals, background  |
| **Kimi Code (latest)** | Official local `/api/v1` Server API        | `kimi login`                                         | Durable sessions, live snapshots, questions, stop/resume, tools, subagents, goals                         |
| **Gemini Antigravity** | Headless `agy` CLI (`stream-json` NDJSON)  | `agy login`                                          | Gemini 4 Neon / Carbon / Helium, `--conversation` resume, tool tracking, subagents, `/effort`             |

Install or authenticate any engine from a standalone terminal:

```bash
npm install -g @openai/codex
codex login

npm install -g @moonshot-ai/kimi-code@latest   # latest Kimi Code
kimi login

# Optional: Gemini Antigravity CLI
agy login
```

Each bot selects an engine in `bots.json` (defaults to `codex`). See [Multi-Bot Configuration](docs/configuration/multi-bot.md) and [Environment Variables](docs/configuration/environment-variables.md).

Engine workspace conventions remain native:

| Content            | Codex            | Kimi Code         |
| ------------------ | ---------------- | ----------------- |
| Instructions       | `AGENTS.md`      | `AGENTS.md`       |
| Skills             | `.codex/skills/` | `.agents/skills/` |
| Subscription state | Codex profile    | `~/.kimi-code/`   |

## Core Console (3.1.9 Personal Edition)

Open `http://localhost:9200` and authenticate with your local token from `~/.metabot-core/token`:

- **Chat** — multi-engine selector (`codex`, `kimi`, `antigravity`), live SSE streaming, tool call logs, output-file cards, interactive Agent questions, cancellation, and voice input.
- **PM Workspace & Project Tree** — register and organize projects in a visual tree, group by milestones and workstreams, track KPIs with history, record blockers and dependencies, inspect health scores, and manage project analytics.
- **Milestones & T5T** — durable checkpoints, progress pushes, goals, evaluators, bottlenecks, WIP board, and anomaly monitoring (starts empty for your own projects).
- **MetaMemory Reader** — cross-session knowledge base with **hybrid search**, **favorites**, Markdown/TOC reader, **interactive HTML sandbox** (fullscreen preview), **static HTML site hosting**, **MP4 faststart video streaming**, inline media assets, document CRUD, and optional Feishu Wiki sync.
- **Skill Hub** — browse, install, and publish reusable skill bundles across your active engines.
- **Agent Teams & Bus** — spawn specialist teammates, dispatch parallel tasks with bounded automatic retries, and track durable task/run state in SQLite.
- **Command Palette (`Cmd/Ctrl+K`)** — jump instantly across conversations, projects, documents, skills, agents, and workspace actions.
- **CLI & Bridge Onboarding** — manage local API tokens, register Bridge agents, and inspect runtime health from one console.

## Quick Start

Prerequisites: **Node.js >= 22.19**, Git, and credentials for at least one engine and one chat channel.

1. Run the one-line installer above.
2. Authenticate Codex, Kimi Code, or Gemini Antigravity in a separate terminal.
3. Connect Feishu/Lark, Telegram, or WeChat when prompted; for Slack, follow the [Slack Guide](docs/features/slack.md) to configure Events API.
4. Verify services and open the console:

```bash
metabot status
metabot health
```

Open `http://localhost:9200`, paste the token from `~/.metabot-core/token`, and select your bot.

| Channel         | Best for                                              | Setup                                                        |
| --------------- | ----------------------------------------------------- | ------------------------------------------------------------ |
| **Web**         | Browser Chat, PM, Memory, Skills, Teams, and settings | `http://localhost:9200`                                      |
| **Feishu/Lark** | Workspaces, streaming cards, files, group routing     | [Feishu App Setup](docs/getting-started/feishu-app-setup.md) |
| **Telegram**    | Fast personal setup; no public IP required            | [Quick Setup](docs/getting-started/quick-setup.md)           |
| **Slack**       | DM and @mention routing for existing Slack workspaces | [Slack Guide](docs/features/slack.md)                        |
| **WeChat**      | Personal WeChat through ClawBot                       | [WeChat Guide](docs/features/wechat.md)                      |

Feishu uses a persistent WebSocket; Telegram and WeChat use long polling. Slack uses signed Events API requests via an HTTPS endpoint (`/api/slack/events/<botName>`).

In Feishu groups, normal messages route to the exact bot @mentioned. Group owners can switch mention-only or all-message mode per bot with `@Bot /group-reply ...`. See [Chat Commands](docs/usage/chat-commands.md#group-reply-modes).

## Minimal Multi-Engine Configuration

Mix Codex, Kimi Code, and Gemini Antigravity inside one `bots.json`:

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

## Essential Commands

| Command                                        | Purpose                                                                |
| ---------------------------------------------- | ---------------------------------------------------------------------- |
| `/model`                                       | Show or switch the current engine/model                                |
| `/effort low\|medium\|high\|xhigh\|max\|ultra` | Set reasoning effort for this chat                                     |
| `/status`                                      | Show the current session and model                                     |
| `/reset`                                       | Start a fresh session and clear active Codex background tasks          |
| `/stop`                                        | Stop the active task                                                   |
| `/goal <condition>`                            | Keep working across turns until complete, blocked, or capped           |
| `/background <prompt>`                         | Run a supported background task while the chat continues               |
| `@Bot /group-reply mention\|all\|status`       | Control one Feishu bot's reply mode in one group                       |
| `metabot projects register/push/list/archive`  | Manage PM Workspace projects, paths, owners, and progress from CLI     |
| `metabot memory` / `metabot skills`            | Search/manage MetaMemory documents and Skill Hub bundles               |
| `metabot teams` / `metabot t5t`                | Orchestrate Agent Teams and T5T updates                                |
| `metabot send <agentId> "message"`             | Send a durable Agent Bus message through Personal Core                 |
| `metabot update`                               | Update a package-managed personal edition to the latest GitHub Release |

Agent Bus messages support `--session <sessionId>`, `--idempotency-key <key>`, and `--implicit`. Personal Core defaults to `http://localhost:9200`; point to a remote self-hosted Core with `METABOT_CORE_URL` and `METABOT_CORE_TOKEN`.

See [Chat Commands](docs/usage/chat-commands.md), the [CLI Reference](docs/reference/cli-metabot.md), and the [REST API](docs/reference/api.md) for the complete reference.

## Documentation

- Start: [Installation](docs/getting-started/installation.md) · [Quick Setup](docs/getting-started/quick-setup.md) · [Troubleshooting](docs/troubleshooting.md)
- Product: [Core Console](docs/features/web-ui.md) · [Multi-Bot & Engines](docs/configuration/multi-bot.md) · [Slack](docs/features/slack.md) · [MetaMemory](docs/features/metamemory.md) · [Agent Teams](docs/features/agent-teams.md)
- Reference: [Chat Commands](docs/usage/chat-commands.md) · [CLI](docs/reference/cli-metabot.md) · [REST API](docs/reference/api.md) · [Environment Variables](docs/configuration/environment-variables.md)
- Operations & Dev: [Architecture](docs/concepts/architecture.md) · [Production](docs/deployment/production.md) · [Contributing](CONTRIBUTING.md)

## Update and Development

```bash
metabot update                                  # latest GitHub Release
metabot update --package --version 1.3.4        # pinned release
metabot update --git                            # source checkout
```

For local development (Node.js >= 22.19):

```bash
git clone https://github.com/xvirobotics/metabot.git ~/metabot
cd ~/metabot
npm ci --include=dev
npm test
npm run lint
npm run build
```

See [Contributing](CONTRIBUTING.md) before opening a PR.

## Security

MetaBot agents can read, write, and execute code in their configured workspaces. Keep Core and Bridge tokens private, restrict IM bot visibility, and expose local ports only behind your own authenticated reverse proxy or private network.

## About and License

MetaBot is built by [XVI Robotics](https://xvirobotics.com) and released under the [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE), which grants permissive MIT-style terms to everyone except Anthropic, PBC and its affiliates.
