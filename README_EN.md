<div align="center">

# 🤖 MetaBot

### Run Codex, Kimi Code, and Gemini Antigravity from Feishu/Lark, Telegram, Slack, WeChat, or the Web

_A self-hosted personal agent workspace powered by Codex CLI (GPT-6.3 Astra), latest Kimi Code, and Gemini Antigravity. Claude support has been completely removed under MITNC-1.0._

<p>
  <a href="https://github.com/openai/codex"><img src="https://img.shields.io/badge/Engine-Codex_CLI-412991?style=for-the-badge&logo=openai&logoColor=white" alt="Codex CLI"></a>
  <a href="https://www.kimi.com/code"><img src="https://img.shields.io/badge/Engine-Kimi_Code-1A73E8?style=for-the-badge" alt="Kimi Code"></a>
  <a href="https://antigravity.google"><img src="https://img.shields.io/badge/Engine-Gemini_Antigravity-0EA5E9?style=for-the-badge" alt="Gemini Antigravity"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MITNC--1.0-red.svg?style=for-the-badge" alt="MITNC-1.0 License"></a>
  <img src="https://img.shields.io/badge/Node.js-%3E%3D22.19-339933?style=for-the-badge&logo=node.js&logoColor=white" alt="Node.js 22.19 or newer">
</p>

[中文](README.md) · **English** · [Documentation](https://metabot.xvirobotics.com/)

</div>

<div align="center">
<img src="resources/web-ui.png" alt="MetaBot Core Console Chat" />
<br>
<sub>Core Console · Chat · Codex / Kimi Code · tools · files · user confirmation</sub>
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

```bash
curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install.sh | bash
```

The signed-checksum installer deploys the complete personal edition in about five minutes: local Core, token-only Web UI, IM Bridge, CLI, skills, and PM2 services.

## Personal Edition

MetaBot runs on your machine and does not require corporate SSO, OIDC, a VPN, or an employee directory.

- The local Core and personal console default to `http://localhost:9200`.
- There is one Web frontend: Core Console. The former Bridge URL at `http://localhost:9100/web/` redirects to `http://localhost:9200/chat` and is no longer built or maintained separately.
- The installer generates a Bearer token, stores it at `~/.metabot-core/token` with mode `0600`, and never prints it into logs.
- Core data stays under `~/.metabot-core/`; Bridge state stays under `~/.metabot/`.
- Release assets are checksum-verified before extraction.
- Existing external Core deployments remain supported with `METABOT_INSTALL_CORE=0`.

See [Installation](docs/getting-started/installation.md) for custom paths, source installs, updates, Windows status, and external-Core setup.

The default install directory is `~/metabot`. Override it with
`METABOT_HOME=/opt/metabot bash install.sh`; source checkouts and Release
installs retain separate update paths so `metabot update` never guesses blindly.

## Engines

Codex is the default engine, with latest Kimi Code and Gemini Antigravity (`agy` CLI) as first-class alternatives. Claude Code support has been completely removed; MetaBot no longer depends on any Anthropic SDK or service.

| Engine                 | Connects through                                          | Authentication                                       | Current OSS behavior                                                                                           |
| ---------------------- | --------------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| **Codex CLI**          | `codex exec --json` and `codex exec resume`               | `codex login` or OpenAI-compatible API configuration | `gpt-6.3-astra` support, JSONL streaming, tools, session resume, `/model`, `/effort`, goals, background tasks |
| **Kimi Code (latest)** | Official local `/api/v1` Server API                       | `kimi login`                                         | Durable Sessions, live snapshots, questions, stop/resume, tools, subagents, and goals                          |
| **Gemini Antigravity** | Headless `agy` CLI (`stream-json` NDJSON)                 | `agy login`                                          | Gemini 4 Neon/Carbon/Helium, `--conversation` resume, tool tracking, subagents, and `/effort`                  |

The public Codex adapter currently uses `codex exec`; Codex app-server and Feishu mid-turn steering for Codex/Kimi remain gated on the later shared reliability foundation.

Install or authenticate an engine from a standalone terminal:

```bash
npm install -g @openai/codex
codex login

npm install -g @moonshot-ai/kimi-code@latest   # latest Kimi Code
kimi login

# Optional: Gemini Antigravity CLI
agy login
```

Each bot selects an engine in `bots.json`; if omitted, the engine defaults to `codex`. See [Multi-Bot Configuration](docs/configuration/multi-bot.md) and [Environment Variables](docs/configuration/environment-variables.md).

Engine workspace conventions remain native:

| Content            | Codex            | Kimi Code         |
| ------------------ | ---------------- | ----------------- |
| Instructions       | `AGENTS.md`      | `AGENTS.md`       |
| Skills             | `.codex/skills/` | `.agents/skills/` |
| Subscription state | Codex profile    | `~/.kimi-code/`   |

The installer mirrors MetaBot's bundled skills into the active engine paths;
your existing locally modified skills are preserved.

## Quick Start

Prerequisites: **Node.js >= 22.19**, Git, and credentials for at least one engine and one chat channel.

1. Run the one-line installer above.
2. Choose Codex or Kimi Code and complete its login in a separate terminal.
3. Connect Feishu/Lark, Telegram, or WeChat when prompted; for Slack, follow the [Slack Guide](docs/features/slack.md) to configure Events API.
4. Verify the services and open the local console:

```bash
metabot status
metabot health
```

Open `http://localhost:9200`, paste the token from `~/.metabot-core/token`, and select your bot.

Core Console Chat shows streamed responses, live tool activity, output-file
cards, interactive Agent questions, run cancellation, and browser or
Bridge-backed speech input. Agents, Memory, Skills, T5T, Teams, and CLI Access
share the same token-authenticated console.

| Channel         | Best for                                                | Setup                                                        |
| --------------- | ------------------------------------------------------- | ------------------------------------------------------------ |
| **Feishu/Lark** | Workspaces, streaming cards, files, group routing       | [Feishu App Setup](docs/getting-started/feishu-app-setup.md) |
| **Telegram**    | Fast personal setup; no public IP required              | [Quick Setup](docs/getting-started/quick-setup.md)           |
| **Slack**       | DM and @mention routing for existing Slack workspaces   | [Slack Guide](docs/features/slack.md)                        |
| **WeChat**      | Personal WeChat through ClawBot; currently gray testing | [WeChat Guide](docs/features/wechat.md)                      |
| **Web**         | Browser chat, Core, Memory, Teams, and settings         | `http://localhost:9200`                                      |

Feishu uses a persistent WebSocket; Telegram and WeChat use long polling.
Slack uses Events API and requires a Slack-reachable HTTPS reverse-proxied
`/api/slack/events/<botName>` endpoint.

In Feishu groups, normal messages route to the exact bot that was @mentioned.
The group owner can select mention-only or all-message mode per bot and group
with `@Bot /group-reply ...`; bare commands and commands addressed to another
bot are ignored. Unmentioned files remain available for the next @Bot prompt
in mention-only mode. See [Chat Commands](docs/usage/chat-commands.md#group-reply-modes).

## Minimal Dual-Bot Configuration

`bots.json` can mix engines and workspaces in one Bridge process:

```json
{
  "feishuBots": [
    {
      "name": "codex-dev",
      "engine": "codex",
      "feishuAppId": "cli_xxx",
      "feishuAppSecret": "...",
      "defaultWorkingDirectory": "/home/me/project-a"
    },
    {
      "name": "kimi-reviewer",
      "engine": "kimi",
      "feishuAppId": "cli_yyy",
      "feishuAppSecret": "...",
      "defaultWorkingDirectory": "/home/me/project-b",
      "kimi": { "thinking": true }
    }
  ],
  "slackBots": [
    {
      "name": "slack-codex",
      "engine": "codex",
      "slackBotToken": "xoxb-...",
      "slackSigningSecret": "...",
      "defaultWorkingDirectory": "/home/me/project-c"
    }
  ]
}
```

Each bot has its own channel credentials, engine, workspace, and sessions. Bots can still collaborate through Agent Teams and the Agent Bus.

## What You Get

- **Mobile coding** — edit code, run tests, inspect tools, and follow long tasks from chat.
- **Agent Teams** — spawn focused teammates, assign parallel work, and keep durable task/run state. [Guide](docs/features/agent-teams.md)
- **MetaMemory** — searchable knowledge shared across sessions with optional Feishu Wiki sync. [Guide](docs/features/metamemory.md)
- **T5T and goals** — durable project checkpoints plus supervised multi-turn execution. The Core Console's T5T board opens on a read-only company-core projection (WBC, VLM Brain, G1 Wuji Teleoperation, and configured platform anchors); switch to all projects when needed. Governance anomalies include a derived `no_evaluator` warning after a 24-hour initialization grace period. [Chat Commands](docs/usage/chat-commands.md)
- **Skill Hub** — install and publish reusable agent skills through the single `metabot` CLI.
- **Unified Core Console** — token-authenticated Chat, Agents, Memory, Skills, T5T, Teams, CLI Access, and diagnostics, with no second Bridge Web UI to maintain.
- **Channels and media** — text, rich posts, images, files, audio, smart batching, and exact @Bot routing.
- **Peers, scheduling, and voice** — optional capabilities for larger personal setups. [Feature docs](docs/)

## Essential Commands

| Command                                        | Purpose                                                                |
| ---------------------------------------------- | ---------------------------------------------------------------------- |
| `/model`                                       | Show or switch the current engine/model                                |
| `/effort low\|medium\|high\|xhigh\|max\|ultra` | Set Codex reasoning effort for this chat                               |
| `/status`                                      | Show the current session and model                                     |
| `/reset`                                       | Start a fresh session                                                  |
| `/stop`                                        | Stop the active task                                                   |
| `/goal <condition>`                            | Keep working across turns until complete, blocked, or capped           |
| `/background <prompt>`                         | Run a supported background task while the chat continues               |
| `@Bot /group-reply mention\|all\|status`       | Control one Feishu bot's reply mode in one group                       |
| `metabot update`                               | Update a package-managed personal edition to the latest GitHub Release |
| `metabot update --package --version 1.3.4`     | Install exactly the immutable v1.3.4 Release package                   |
| `metabot send <agentId> "message"`             | Send a durable Agent Bus message through Personal Core                  |

Agent Bus messages can target a stable session and be retried safely: use
`--session <sessionId>` for an exact session, `--idempotency-key <key>` to
deduplicate retries, and `--implicit` to hide run presentation. Personal Core
defaults to `http://localhost:9200`; configure a remote self-hosted Core with
`METABOT_CORE_URL` and `METABOT_CORE_TOKEN`.

Session registration accepts only `online`, `resumable`, `offline`, or
`provisioning`. Sends never silently target an explicitly offline session and
filter usable sessions before applying the listing cap, so a stale session
cannot hide a resumable one.

See [Chat Commands](docs/usage/chat-commands.md), the [CLI Reference](docs/reference/cli-metabot.md), and the [REST API](docs/reference/api.md) for the complete surfaces.

## Documentation

- Start: [Installation](docs/getting-started/installation.md) · [Quick Setup](docs/getting-started/quick-setup.md) · [Troubleshooting](docs/troubleshooting.md)
- Product: [Core Console](docs/features/web-ui.md) · [Multi-Bot and Engines](docs/configuration/multi-bot.md) · [Slack](docs/features/slack.md) · [MetaMemory](docs/features/metamemory.md) · [Agent Teams](docs/features/agent-teams.md)
- Reference: [Chat Commands](docs/usage/chat-commands.md) · [CLI](docs/reference/cli-metabot.md) · [REST API](docs/reference/api.md) · [Environment Variables](docs/configuration/environment-variables.md)
- Operations and development: [Architecture](docs/concepts/architecture.md) · [Production](docs/deployment/production.md) · [Contributing](CONTRIBUTING.md)

## Update and Development

For a normal package-managed personal edition, `metabot update` defaults to the
latest GitHub Release. Pin an immutable version when reproducibility matters;
source checkouts retain an explicit Git path:

```bash
metabot update                                  # latest GitHub Release
metabot update --package --version 1.3.4        # exactly v1.3.4
metabot update --git                            # source checkout
```

Package updates verify `SHA256SUMS`, validate the complete personal-edition
manifest and its version, and reject a pinned-version mismatch. The overlay
preserves `.env`, `bots.json`, `data/`, `logs/`, `~/.metabot/`, and
`~/.metabot-core/`; only the package-owned `~/.metabot/default.env` may be
refreshed with new safe defaults.

For development:

```bash
git clone https://github.com/xvirobotics/metabot.git ~/metabot
cd ~/metabot
npm ci --include=dev
npm test
```

Use Node.js >= 22.19. See [Contributing](CONTRIBUTING.md) before opening a PR.

## Security

MetaBot agents can read, write, and execute code in their configured workspace. Keep Core and Bridge tokens private, restrict IM bot visibility, and expose local ports only through your own authenticated reverse proxy or private network.

## About and License

MetaBot is built by [XVI Robotics](https://xvirobotics.com) and released under the [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE), which grants permissive MIT-style terms to everyone except Anthropic, PBC and its affiliates.
