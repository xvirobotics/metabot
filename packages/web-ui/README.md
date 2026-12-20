# @xvirobotics/metabot-core-web-ui

Internal browser console for metabot-core — meta-memory documents, the skill
hub, the T5T board, the agent registry, and agent chat.

> The console is **no longer read-only**. From the browser (cookie SSO
> identity) you can already: star/unstar documents, create and delete memory
> documents (confined to your own `/users/<email>/` namespace), kill/reopen a
> T5T project, edit Top-5 items, post entry feedback, run the full T5T ops
> surface (push entry, set goal/bottleneck, manage WIP, evaluators and
> collaborators), run full chat conversations (DM/group, rename/archive/delete
> conversations, manage participants, send messages, answer run questions,
> cancel runs, mark read — realtime over SSE), and self-issue a personal CLI
> token in Settings. Skill mutations, memory folder mutations and everything
> under `/admin/*` remain Bearer-only — the web identity's write allowlist in
> `packages/server/src/server.ts` (`isWebWritableRoute`) 404s them, so use
> the `metabot` CLI (a token from `/settings#cli`). The exact admitted write
> surface is frozen in
> `docs/metabot-core/internal/web-redesign-api-contract.md` (§B chat, §D t5t,
> §E memory); see also `docs/metabot-core/internal/web-ui-arch.md`.

## Redesign (feature/web-redesign)

The console was rebuilt on the `feature/web-redesign` branch: an OKLCH
dual-theme design-token layer (`src/styles/tokens.css` + `base.css` + a `ui/`
component kit — Button, Dialog, DropdownMenu, Toast, AsyncState, EmptyState,
Skeleton…), a new app shell (grouped sidebar, topbar + breadcrumb, `⌘K`
palette, keyboard shortcuts, Overview and Settings pages), a rebuild of all
five partitions (Memory reader v2, Chat over SSE, T5T ops symmetry,
Skills/Agents/Search), and the matching server surface (chat conversation
management + SSE, T5T web ops, the memory write allowlist). Normative
references:

- `docs/metabot-core/internal/web-ui-redesign-v1.md` — design contract;
  §9 is the pre-merge acceptance checklist.
- `docs/metabot-core/internal/web-redesign-api-contract.md` — frozen API
  contract for the web surface (endpoint shapes, SSE payloads, error codes).

Two acceptance helpers live in `scripts/`:
`node scripts/check-theme-mirror.mjs` (light theme must mirror every
theme-variant token) and `node scripts/check-contrast.mjs` (WCAG ratios for
the semantic token pairs, both themes).

## Stack

- React 18 + React Router 6, built with Vite.
- `marked` + `DOMPurify` for Markdown rendering (sanitized before injection).
- Stored HTML documents render inside a sandboxed `<iframe srcdoc>` with
  `sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"` —
  scripts are allowed so reports can render interactive charts, but
  `allow-same-origin` is deliberately withheld, so the frame runs in an
  opaque origin and cannot reach the parent page or session cookies. An
  injected script `postMessage`s the document height back for auto-resize
  (frame grows to the full document height, like the markdown reader),
  signed memory-asset videos are deferred and lazy-load
  ±600px around the viewport, and a toolbar button opens a fullscreen
  overlay (ESC exits). See `src/lib/render-html.tsx`.

## Dev

```bash
# from repo root, deps are workspace-hoisted:
npm install

# run the metabot-core server somewhere reachable on :9200, then:
cd packages/web-ui
npm run dev          # Vite dev server on http://localhost:5173
```

The dev server proxies `/api`, `/admin`, and `/health` to
`http://127.0.0.1:9200`, so a local metabot-core server works without CORS
fuss. In production the SPA has no login screen of its own — auth lives in
oauth2-proxy in front of metabot-core; see the Runtime expectations section.

## Build

```bash
npm run build        # tsc && vite build
```

Output goes to **`../server/static/`** (not a local `dist/`). That directory
is gitignored and is what `packages/server` serves when a request arrives on
the `METABOT_CORE_UI_HOST` hostname. `deploy/install.sh` rsyncs it to
`/opt/metabot-core/static/` when present.

## Runtime expectations

- By default, Personal Edition serves the SPA from `localhost` (or any host
  when `METABOT_CORE_UI_HOST` is unset). Set `METABOT_CORE_UI_HOST=<host>` to
  restrict the Web UI to a specific hostname.
- **Auth: Local Bearer Token (Personal Edition).** The SPA stores the local
  API token via `src/lib/auth.ts`, attaches `Authorization: Bearer <token>` on
  `/api/*` requests with `credentials: 'same-origin'`, and shows the in-app
  token login screen (`TokenLogin`) whenever a request returns `401`. "Sign out"
  clears the stored token locally via `clearApiToken(true)`.

## Routes

13 route entries plus a catch-all 404 (`src/App.tsx`), all lazy-loaded behind the app shell
(grouped sidebar, topbar + breadcrumb, `⌘K` command palette, `?` shortcut
help). Access is stated from the browser cookie identity: **read** = GET
only, **write** = the page also issues mutating calls allowed by the
server's web write allowlist.

| Path | View | Access |
|---|---|---|
| `/` | Overview — workspace surface: activity stream, stuck/anomaly radar, your pinned items | read |
| `/memory` | Memory hub landing — folder tree + last 50 documents; `?view=favorites` starred docs, `?view=owners` per-owner tree (the merged `/users`) | read |
| `/memory/*path` | folder listing or document reader v2 (TOC, backlinks, toolbar) — deep-linkable | read + write (star/unstar, create document, delete own-namespace document) |
| `/users` | redirect → `/memory?view=owners` (`?u=<key>` translates to `owner=<key>`) | — |
| `/skills` | published skill registry — stats, versions, filters | read |
| `/skills/:name` | rendered SKILL.md + metadata sidebar + references | read |
| `/t5t` | t5t board — anomaly zone, projects, top-5, recent entries; tree / by-owner / flat views | read + write (push entry, new project) |
| `/t5t/:slug` | project detail — goal, evaluators, bottleneck, WIP board, top-5, timeline, feedback, related docs | read + write (goal/bottleneck/WIP/evaluators/collaborators, kill/reopen, top-5, feedback, "+ new doc") |
| `/agents` | agent registry (name, host, owner, last-seen) | read |
| `/chat` | conversations — realtime over SSE (`/api/chat/conversations/:id/stream`, no message polling; the sidebar list refreshes at 15s), DM/group creation, per-conversation engine/model, run cards, output files | read + write (create/rename/archive/delete conversation, remove participant, post message, answer run questions, cancel run, mark read) |
| `/cli` | redirect → `/settings#cli` | — |
| `/settings` | profile, theme (light/dark), keyboard map, CLI token self-service (generate/regenerate; rotation revokes the previous self-service token) | read + write (issue token) |
| `/search?q=…` | unified full-text search across memory, skills, t5t projects, and agents | read |
