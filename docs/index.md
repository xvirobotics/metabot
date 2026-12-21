---
title: MetaBot — Self-hosted Core Console for Codex, Kimi Code & Gemini Antigravity
description: Run Codex CLI (GPT-6.3 Astra), latest Kimi Code, and Gemini Antigravity from one self-hosted Core Console. Claude completely removed. Licensed under MITNC-1.0.
template: home.html
hide:
  - navigation
  - toc
---

<section class="mb-hero" aria-labelledby="mb-hero-title">
  <div class="mb-container mb-hero-inner">
    <a class="mb-announce" href="https://github.com/xvirobotics/metabot/blob/main/LICENSE">
      <span class="mb-announce-dot" aria-hidden="true"></span>
      <span>NEW LICENSE: MITNC-1.0 (MIT + NO CLAUDE)</span>
      <span aria-hidden="true">·</span>
      <span>Claude Completely Removed →</span>
    </a>

    <h1 class="mb-hero-title" id="mb-hero-title">One console for your <em>agent fleet.</em></h1>
    <p class="mb-hero-sub">MetaBot Personal Edition unifies <strong>Codex CLI (GPT-6.3 Astra)</strong>, <strong>latest Kimi Code</strong>, and <strong>Gemini Antigravity</strong> across the upgraded <strong>Core Console (Chat, PM Workspace, MetaMemory, Skills, Teams)</strong>, Feishu/Lark, Telegram, Slack, and WeChat — 100% Claude-free.</p>

    <div class="mb-engine-pills" aria-label="Supported engines">
      <span class="mb-epill mb-epill-codex"><i aria-hidden="true"></i>Codex CLI · GPT-6.3 Astra</span>
      <span class="mb-epill mb-epill-kimi"><i aria-hidden="true"></i>Kimi Code · Latest</span>
      <span class="mb-epill mb-epill-agy"><i aria-hidden="true"></i>Gemini Antigravity · agy</span>
    </div>

    <div class="mb-hero-ctas">
      <a class="mb-btn mb-btn-primary" href="getting-started/installation/">Install MetaBot <span aria-hidden="true">→</span></a>
      <a class="mb-btn mb-btn-crimson" href="https://github.com/xvirobotics/metabot/blob/main/LICENSE">Read MITNC-1.0</a>
      <a class="mb-btn" href="https://github.com/xvirobotics/metabot">GitHub <span aria-hidden="true">↗</span></a>
    </div>

    <div class="mb-install-widget" data-mb-tabs>
      <div class="mb-install-tabs" role="tablist" aria-label="Install mode">
        <button class="mb-tab-btn" type="button" role="tab" id="tab-unix" aria-controls="panel-unix" aria-selected="true" tabindex="0">Full · Bridge + Core</button>
        <button class="mb-tab-btn" type="button" role="tab" id="tab-cli" aria-controls="panel-cli" aria-selected="false" tabindex="-1">CLI Only (Standalone)</button>
        <button class="mb-tab-btn" type="button" role="tab" id="tab-win" aria-controls="panel-win" aria-selected="false" tabindex="-1">Windows (PowerShell)</button>
      </div>
      <div class="mb-install-panel" role="tabpanel" id="panel-unix" aria-labelledby="tab-unix">
        <div class="mb-install-cmd"><span class="mb-prompt" aria-hidden="true">$</span><code>curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install.sh | bash</code></div>
        <button class="mb-copy" type="button" data-mb-copy="curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install.sh | bash" data-mb-copied="copied"><span data-mb-copy-label>copy</span></button>
      </div>
      <div class="mb-install-panel" role="tabpanel" id="panel-cli" aria-labelledby="tab-cli" hidden>
        <div class="mb-install-cmd"><span class="mb-prompt" aria-hidden="true">$</span><code>curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install-cli.sh | bash</code></div>
        <button class="mb-copy" type="button" data-mb-copy="curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install-cli.sh | bash" data-mb-copied="copied"><span data-mb-copy-label>copy</span></button>
      </div>
      <div class="mb-install-panel" role="tabpanel" id="panel-win" aria-labelledby="tab-win" hidden>
        <div class="mb-install-cmd"><span class="mb-prompt" aria-hidden="true">&gt;</span><code>irm https://github.com/xvirobotics/metabot/releases/latest/download/install.ps1 | iex</code></div>
        <button class="mb-copy" type="button" data-mb-copy="irm https://github.com/xvirobotics/metabot/releases/latest/download/install.ps1 | iex" data-mb-copied="copied"><span data-mb-copy-label>copy</span></button>
      </div>
    </div>

    <div class="mb-hero-meta">
      <span>Node.js ≥ 22.19</span>
      <span>Standalone CLI &amp; Bridge</span>
      <span>Light &amp; Dark Mode</span>
      <span>100% Claude-Free · MITNC-1.0</span>
    </div>

    <div class="mb-showcase" data-mb-tabs>
      <div class="mb-showcase-bar" role="tablist" aria-label="Product preview">
        <button class="mb-showcase-tab" type="button" role="tab" id="view-web" aria-controls="panel-web" aria-selected="true" tabindex="0">Core Console · Chat</button>
        <button class="mb-showcase-tab" type="button" role="tab" id="view-pm" aria-controls="panel-pm" aria-selected="false" tabindex="-1">Core Console · PM Tree</button>
        <button class="mb-showcase-tab" type="button" role="tab" id="view-mobile" aria-controls="panel-mobile" aria-selected="false" tabindex="-1">Mobile Coding (Feishu)</button>
      </div>

      <div class="mb-showcase-panel" role="tabpanel" id="panel-web" aria-labelledby="view-web">
        <figure class="mb-browser">
          <div class="mb-browser-chrome" aria-hidden="true">
            <span class="mb-chrome-dots"><i></i><i></i><i></i></span>
            <span class="mb-chrome-url">http://localhost:9200/chat</span>
          </div>
          <img class="mb-browser-img mb-img-light" src="/assets/images/web-ui.png" alt="MetaBot Core Console 3.1.9 Chat interface in light mode showing Codex, Kimi Code, and Gemini Antigravity collaborating." width="1728" height="1080">
          <img class="mb-browser-img mb-img-dark" src="/assets/images/web-ui-dark.png" alt="MetaBot Core Console 3.1.9 Chat interface in dark mode showing Codex, Kimi Code, and Gemini Antigravity collaborating." width="1728" height="1080">
        </figure>
        <figcaption class="mb-hero-caption"><b>Core Console 3.1.9 · Chat</b> · Codex (GPT-6.3 Astra) · Kimi Code · Gemini Antigravity · Light &amp; Dark</figcaption>
      </div>

      <div class="mb-showcase-panel" role="tabpanel" id="panel-pm" aria-labelledby="view-pm" hidden>
        <figure class="mb-browser">
          <div class="mb-browser-chrome" aria-hidden="true">
            <span class="mb-chrome-dots"><i></i><i></i><i></i></span>
            <span class="mb-chrome-url">http://localhost:9200/</span>
          </div>
          <img class="mb-browser-img mb-img-light" src="/assets/images/web-ui-pm.png" alt="MetaBot Core Console 3.1.9 PM Project Tree in light mode showing milestones, workstreams, and projects." width="1728" height="1080" loading="lazy">
          <img class="mb-browser-img mb-img-dark" src="/assets/images/web-ui-pm-dark.png" alt="MetaBot Core Console 3.1.9 PM Project Tree in dark mode showing milestones, workstreams, and projects." width="1728" height="1080" loading="lazy">
        </figure>
        <figcaption class="mb-hero-caption"><b>Core Console 3.1.9 · PM Tree</b> · milestones · workstreams · health scores · <code>metabot projects</code></figcaption>
      </div>

      <div class="mb-showcase-panel" role="tabpanel" id="panel-mobile" aria-labelledby="view-mobile" hidden>
        <div class="mb-phone-grid">
          <figure class="mb-phone">
            <img src="/assets/images/demo-1.png" alt="Summon an agent team in Feishu mobile" width="1320" height="2868" loading="lazy">
            <figcaption class="mb-phone-cap"><b>01</b> Summon team</figcaption>
          </figure>
          <figure class="mb-phone">
            <img src="/assets/images/demo-2.png" alt="Dispatch a task from Feishu mobile" width="1320" height="2868" loading="lazy">
            <figcaption class="mb-phone-cap"><b>02</b> Dispatch task</figcaption>
          </figure>
          <figure class="mb-phone">
            <img src="/assets/images/demo-3.png" alt="Track live agent progress in Feishu mobile" width="1320" height="2868" loading="lazy">
            <figcaption class="mb-phone-cap"><b>03</b> Track progress</figcaption>
          </figure>
          <figure class="mb-phone">
            <img src="/assets/images/demo-4.png" alt="Merge the pull request from Feishu mobile" width="1320" height="2868" loading="lazy">
            <figcaption class="mb-phone-cap"><b>04</b> Merge PR</figcaption>
          </figure>
        </div>
        <figcaption class="mb-hero-caption"><b>Feishu Mobile</b> · summon a team · dispatch work · inspect progress · merge the PR</figcaption>
      </div>
    </div>
  </div>
</section>

<section class="mb-section mb-section-alt" id="license" aria-labelledby="stance-title">
  <div class="mb-container">
    <header class="mb-section-head mb-reveal">
      <div class="mb-kicker mb-kicker-crimson">01 · Policy Update</div>
      <h2 class="mb-display" id="stance-title">New license. <em>Zero Claude.</em></h2>
      <p class="mb-lede">MetaBot has transitioned to MITNC-1.0 and permanently removed Claude Code and all Anthropic SDK dependencies from the codebase.</p>
    </header>
    <div class="mb-stance-grid">
      <article class="mb-stance-card mb-reveal">
        <span class="mb-stance-label">License · MITNC-1.0</span>
        <h3>MIT + NO CLAUDE License</h3>
        <p>Permissive MIT-style rights to use, copy, modify, merge, publish, distribute, sublicense, and sell copies of MetaBot — <strong>except Anthropic, PBC and its affiliates</strong>.</p>
        <div class="mb-stance-actions">
          <a class="mb-btn mb-btn-crimson" href="https://github.com/xvirobotics/metabot/blob/main/LICENSE">Read LICENSE ↗</a>
          <a class="mb-btn" href="https://github.com/the-shop/mitnc">About MITNC-1.0 ↗</a>
        </div>
      </article>
      <article class="mb-stance-card mb-stance-card-clean mb-reveal">
        <span class="mb-stance-label">Runtime · Clean Architecture</span>
        <h3>100% Claude-Free Codebase</h3>
        <p>Every legacy Claude runtime dependency and adapter has been stripped out. MetaBot now focuses exclusively on Codex CLI, Kimi Code, and Gemini Antigravity.</p>
        <ul class="mb-stance-list">
          <li>Removed <code>@anthropic-ai/claude-agent-sdk</code> &amp; <code>@anthropic-ai/sdk</code></li>
          <li>Removed <code>src/engines/claude/</code> &amp; legacy PTY dependencies</li>
          <li>Explicit guard rejects <code>engine: "claude"</code> in configs</li>
        </ul>
      </article>
    </div>
  </div>
</section>

<section class="mb-section" aria-labelledby="engines-title">
  <div class="mb-container">
    <header class="mb-section-head mb-reveal">
      <div class="mb-kicker">02 · Engines</div>
      <h2 class="mb-display" id="engines-title">Three engines. <em>One unified runtime.</em></h2>
      <p class="mb-lede">Pick the best model and CLI per bot — or switch engines mid-conversation with <code class="mb-inline-code">/model</code>.</p>
    </header>
    <div class="mb-engine-grid">
      <article class="mb-engine mb-engine-codex mb-reveal">
        <div class="mb-engine-top">
          <span class="mb-engine-name">Codex CLI</span>
          <span class="mb-engine-tag">Default</span>
        </div>
        <div class="mb-engine-role">GPT-6.3 Astra autonomous coding.</div>
        <p class="mb-engine-desc">Built on <code>codex exec --json</code> and <code>resume</code> with native support for <code>gpt-6.3-astra</code>, <code>gpt-6.2-astra</code>, <code>gpt-6.2-sol</code>, reasoning effort, and goal loops.</p>
        <div class="mb-engine-feat">
          <b>Models</b> · <code>gpt-6.3-astra</code> &amp; full Codex family<br>
          <b>Control</b> · <code>/model</code> &amp; <code>/effort</code> (low → ultra)<br>
          <b>Auth</b> · <code>codex login</code> or OpenAI-compatible API
        </div>
      </article>

      <article class="mb-engine mb-engine-kimi mb-reveal">
        <div class="mb-engine-top">
          <span class="mb-engine-name">Kimi Code</span>
          <span class="mb-engine-tag">Latest</span>
        </div>
        <div class="mb-engine-role">Durable local Agent Server API.</div>
        <p class="mb-engine-desc">Connects directly to the latest Kimi Code local <code>/api/v1</code> Server API (K3.1 Pro, Highspeed, K3) with durable snapshots, steering, and subagents.</p>
        <div class="mb-engine-feat">
          <b>Models</b> · <code>k3.1-pro</code> · <code>highspeed</code> · <code>k3</code><br>
          <b>Control</b> · ask / stop / resume / goals<br>
          <b>Auth</b> · <code>kimi login</code> (auto-finds <code>~/.kimi-code/bin/kimi</code>)
        </div>
      </article>

      <article class="mb-engine mb-engine-agy mb-reveal">
        <div class="mb-engine-top">
          <span class="mb-engine-name">Gemini Antigravity</span>
          <span class="mb-engine-tag">New</span>
        </div>
        <div class="mb-engine-role">Headless <code>agy</code> CLI streaming.</div>
        <p class="mb-engine-desc">Drives Google Antigravity CLI via <code>stream-json</code> NDJSON pipes with <code>--conversation</code> resume, tool tracking, subagent cards, and effort control.</p>
        <div class="mb-engine-feat">
          <b>Models</b> · <code>gemini-4-neon</code> · <code>carbon</code> · <code>helium</code><br>
          <b>Control</b> · <code>/model agy</code> &amp; <code>/effort</code> (low → max)<br>
          <b>Auth</b> · <code>agy login</code>
        </div>
      </article>
    </div>

    <div class="mb-config-preview mb-reveal">
      <div class="mb-config-head"><span>bots.json — mix Codex, Kimi, and Gemini Antigravity in one Bridge</span><span>JSON</span></div>
      <pre><code>{
  <span class="k">"feishuBots"</span>: [
    {
      <span class="k">"name"</span>: <span class="s">"codex-dev"</span>,
      <span class="k">"engine"</span>: <span class="s">"codex"</span>,
      <span class="k">"feishuAppId"</span>: <span class="s">"cli_xxx"</span>,
      <span class="k">"feishuAppSecret"</span>: <span class="s">"..."</span>,
      <span class="k">"defaultWorkingDirectory"</span>: <span class="s">"/home/me/project-a"</span>,
      <span class="k">"codex"</span>: { <span class="k">"model"</span>: <span class="s">"gpt-6.3-astra"</span>, <span class="k">"reasoningEffort"</span>: <span class="s">"high"</span> }
    },
    {
      <span class="k">"name"</span>: <span class="s">"kimi-reviewer"</span>,
      <span class="k">"engine"</span>: <span class="s">"kimi"</span>,
      <span class="k">"feishuAppId"</span>: <span class="s">"cli_yyy"</span>,
      <span class="k">"feishuAppSecret"</span>: <span class="s">"..."</span>,
      <span class="k">"defaultWorkingDirectory"</span>: <span class="s">"/home/me/project-b"</span>,
      <span class="k">"kimi"</span>: { <span class="k">"thinking"</span>: <span class="b">true</span> }
    },
    {
      <span class="k">"name"</span>: <span class="s">"gemini-architect"</span>,
      <span class="k">"engine"</span>: <span class="s">"antigravity"</span>,
      <span class="k">"feishuAppId"</span>: <span class="s">"cli_zzz"</span>,
      <span class="k">"feishuAppSecret"</span>: <span class="s">"..."</span>,
      <span class="k">"defaultWorkingDirectory"</span>: <span class="s">"/home/me/project-c"</span>,
      <span class="k">"antigravity"</span>: { <span class="k">"model"</span>: <span class="s">"gemini-4-neon-high"</span>, <span class="k">"effort"</span>: <span class="s">"high"</span> }
    }
  ]
}</code></pre>
    </div>
    <p class="mb-section-note">Need Slack, Telegram, WeChat, or Lark global domain? <a class="mb-textlink" href="configuration/multi-bot/">See multi-bot configuration →</a></p>
  </div>
</section>

<section class="mb-section mb-section-alt" aria-labelledby="console-story-title">
  <div class="mb-container">
    <header class="mb-section-head mb-reveal">
      <div class="mb-kicker">03 · Core Console 3.1.9</div>
      <h2 class="mb-display" id="console-story-title">One product. <em>One browser UI.</em></h2>
      <p class="mb-lede">Chat, PM Workspace, MetaMemory Reader, Skills, Teams, Command Palette, and CLI onboarding share one local console and Bearer token — zero cloud provisioning or corporate SSO.</p>
    </header>
    <div class="mb-console-grid">
      <div class="mb-console-points">
        <article class="mb-point mb-reveal"><span class="mb-point-num">01</span><div><h3>See the run, not just the final message</h3><p>Multi-engine Chat selector, streaming replies, tool logs, generated artifacts, interactive confirmations, stop controls, and voice input.</p></div></article>
        <article class="mb-point mb-reveal"><span class="mb-point-num">02</span><div><h3>PM Workspace &amp; upgraded MetaMemory</h3><p>Visual Project Tree, milestones, KPIs, blockers, T5T updates — plus MetaMemory hybrid search, favorites, interactive HTML sandbox, static HTML site hosting, and MP4 video streaming.</p></div></article>
        <article class="mb-point mb-reveal"><span class="mb-point-num">03</span><div><h3>Local-first with Cmd/Ctrl+K</h3><p>Open <code class="mb-inline-code">http://localhost:9200</code>. Jump across conversations, projects, docs, and skills instantly with the Command Palette and one local Bearer token.</p></div></article>
      </div>
      <aside class="mb-navstrip mb-reveal" aria-label="Core Console areas">
        <div class="mb-navstrip-label">Core Console 3.1.9 · localhost:9200</div>
        <div class="mb-navstrip-grid">
          <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> Chat</span><span class="mb-navitem-note">multi-engine + live runs</span></div>
          <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> PM Tree</span><span class="mb-navitem-note">projects + KPIs + blockers</span></div>
          <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> Memory</span><span class="mb-navitem-note">hybrid search + sites + video</span></div>
          <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> Skills</span><span class="mb-navitem-note">shared capabilities</span></div>
          <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> Milestones</span><span class="mb-navitem-note">T5T + durable progress</span></div>
          <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> Teams</span><span class="mb-navitem-note">tasks + bounded retries</span></div>
          <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> ⌘K Palette</span><span class="mb-navitem-note">instant navigation</span></div>
          <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> CLI / Bridge</span><span class="mb-navitem-note">token onboarding + health</span></div>
        </div>
        <div class="mb-navstrip-foot">Token stored at <code>~/.metabot-core/token</code> · mode <code>0600</code></div>
      </aside>
    </div>
  </div>
</section>

<section class="mb-section" aria-labelledby="capabilities-title">
  <div class="mb-container">
    <header class="mb-section-head mb-reveal">
      <div class="mb-kicker">04 · Capabilities</div>
      <h2 class="mb-display" id="capabilities-title">More than a chat bridge.</h2>
      <p class="mb-lede">A complete personal agent workspace where every layer is durable, inspectable, and scriptable.</p>
    </header>
    <div class="mb-cap-grid">
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">01 / Chat</span><h3>Live execution</h3><p>Stream replies, tool calls, questions, output files, and stop controls across every channel.</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">02 / PM</span><h3>Project Tree</h3><p>Organize milestones, workstreams, KPI history, blockers, dependencies, and health scores — starting empty for your own work.</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">03 / Memory</span><h3>MetaMemory Reader</h3><p>Hybrid search, favorites, Markdown TOC, interactive HTML sandbox, static HTML site hosting, and MP4 faststart video streaming.</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">04 / Skills</span><h3>Skill Hub</h3><p>Install and mirror complete reusable skill bundles across your active agent engines.</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">05 / T5T</span><h3>Durable progress</h3><p>Track milestones, bottlenecks, WIP items, verification evidence, and next actions across projects.</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">06 / Teams</span><h3>Agent Teams</h3><p>Spawn specialist teammates, dispatch parallel tasks with bounded automatic retries, and persist state in SQLite.</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">07 / CLI</span><h3>Standalone metabot CLI</h3><p>Install independently via <code>install-cli.sh</code> (no Bridge/PM2 needed) to run <code>projects</code>, <code>memory</code>, <code>skills</code>, <code>teams</code>, <code>t5t</code>, and <code>send</code>.</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">08 / Sessions</span><h3>Engine-native state</h3><p>Codex resume (with background cleanup on <code>/reset</code>), Kimi durable sessions, and Antigravity <code>--conversation</code> threads.</p></article>
    </div>
  </div>
</section>

<section class="mb-section mb-section-alt" aria-labelledby="channels-title">
  <div class="mb-container">
    <header class="mb-section-head mb-reveal">
      <div class="mb-kicker">05 · Channels</div>
      <h2 class="mb-display" id="channels-title">Meet your agents <em>where you work.</em></h2>
      <p class="mb-lede">The same bots, workspaces, and sessions — from the browser or the chat apps already on your phone.</p>
    </header>
    <div class="mb-channel-grid">
      <article class="mb-channel mb-reveal"><span class="mb-channel-glyph" aria-hidden="true">W</span><h3>Web<span>Core Console</span></h3><p>Full Chat, Agents, Memory, Skills, T5T, and Teams control at localhost:9200.</p><div class="mb-channel-foot">token authenticated</div></article>
      <article class="mb-channel mb-reveal"><span class="mb-channel-glyph" aria-hidden="true">飞</span><h3>Feishu / Lark<span>Streaming cards</span></h3><p>Files, voice, exact @Bot routing, and owner-gated group reply controls.</p><div class="mb-channel-foot">websocket · outbound</div></article>
      <article class="mb-channel mb-reveal"><span class="mb-channel-glyph" aria-hidden="true">TG</span><h3>Telegram<span>Personal setup</span></h3><p>Fastest personal onboarding via Bot token and long polling.</p><div class="mb-channel-foot">no public ip needed</div></article>
      <article class="mb-channel mb-reveal"><span class="mb-channel-glyph" aria-hidden="true">S</span><h3>Slack<span>DM + mentions</span></h3><p>Route DMs and channel @mentions through signed Events API requests.</p><div class="mb-channel-foot">signed https events</div></article>
      <article class="mb-channel mb-reveal"><span class="mb-channel-glyph" aria-hidden="true">微</span><h3>WeChat<span>ClawBot bridge</span></h3><p>Connect a personal WeChat account via iLink long polling.</p><div class="mb-channel-foot">optional channel</div></article>
    </div>
  </div>
</section>

<section class="mb-section" id="install" aria-labelledby="install-title">
  <div class="mb-container">
    <header class="mb-section-head mb-reveal">
      <div class="mb-kicker">06 · Quick Start</div>
      <h2 class="mb-display" id="install-title">From zero to <em>local Agent workspace.</em></h2>
      <p class="mb-lede">One release installer deploys the Bridge, local Core, Core Console, unified CLI, and bundled Skills in about five minutes.</p>
    </header>
    <div class="mb-install-grid">
      <div class="mb-terminal mb-reveal" role="region" aria-label="MetaBot installation commands">
        <div class="mb-terminal-head"><span class="mb-term-dot" aria-hidden="true"></span> terminal · install, authenticate, update</div>
        <div class="mb-terminal-body">
          <div class="mb-row c"># 1a. full runtime (Bridge + Core + Console + CLI)</div>
          <div class="mb-row"><span class="p">$</span> curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install.sh | bash</div>
          <div class="mb-row c"># 1b. standalone CLI only (zero Bridge / PM2)</div>
          <div class="mb-row"><span class="p">$</span> curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install-cli.sh | bash</div>
          <div class="mb-row c"># 2. authenticate one or more engines</div>
          <div class="mb-row"><span class="p">$</span> <span class="g">codex login</span></div>
          <div class="mb-row"><span class="p">$</span> <span class="i">kimi login</span></div>
          <div class="mb-row"><span class="p">$</span> <span class="s">agy login</span></div>
          <div class="mb-row c"># 3. verify health &amp; keep updated</div>
          <div class="mb-row"><span class="p">$</span> metabot status &amp;&amp; metabot health</div>
          <div class="mb-row"><span class="p">$</span> metabot update</div>
        </div>
      </div>
      <div class="mb-steps">
        <article class="mb-step mb-reveal"><span class="mb-step-num">01</span><div><h3>Run the installer</h3><p>Verifies <code>SHA256SUMS</code> and the Personal Edition manifest before unpacking.</p></div></article>
        <article class="mb-step mb-reveal"><span class="mb-step-num">02</span><div><h3>Login to your engine</h3><p>Use your own Codex, Kimi Code, or Antigravity login. Credentials stay local.</p></div></article>
        <article class="mb-step mb-reveal"><span class="mb-step-num">03</span><div><h3>Open Core Console</h3><p>Visit <code>http://localhost:9200</code> and paste the token from <code>~/.metabot-core/token</code>.</p></div></article>
        <div class="mb-install-alt"><a class="mb-textlink" href="getting-started/installation/">Linux, macOS, and Windows installation guide →</a></div>
      </div>
    </div>
  </div>
</section>

<section class="mb-section mb-section-alt" aria-labelledby="trust-title">
  <div class="mb-container">
    <header class="mb-section-head mb-reveal">
      <div class="mb-kicker">07 · Trust</div>
      <h2 class="mb-display" id="trust-title">Your machine is the cloud.</h2>
      <p class="mb-lede">Built around local ownership, checksum-verified releases, and explicit exposure.</p>
    </header>
    <div class="mb-trust-grid">
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">Data</span>Local state</h3><p>Core data stays under <code>~/.metabot-core</code>; Bridge sessions and state stay under <code>~/.metabot</code>.</p></article>
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">Auth</span>Token-only console</h3><p>Generated with mode <code>0600</code> and never written to installer logs.</p></article>
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">Supply</span>Verified updates</h3><p>Every package update validates <code>SHA256SUMS</code> and manifest identity before overlaying files.</p></article>
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">IM</span>Exact routing</h3><p>Allowlists and exact @Bot matching keep multi-bot group behavior predictable.</p></article>
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">Network</span>Outbound-first</h3><p>Feishu and Telegram connect outbound. Expose ports only behind your own auth proxy or VPN.</p></article>
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">License</span>MITNC-1.0</h3><p>MIT-style freedom for everyone except Anthropic, PBC and its affiliates.</p></article>
    </div>
  </div>
</section>

<section class="mb-final" aria-labelledby="final-title">
  <div class="mb-container">
    <h2 class="mb-final-title" id="final-title">Build your agent workspace <em>tonight.</em></h2>
    <p class="mb-final-sub">Self-host Codex (GPT-6.3 Astra), latest Kimi Code, and Gemini Antigravity — 100% Claude-free under MITNC-1.0.</p>
    <div class="mb-final-ctas">
      <a class="mb-btn mb-btn-primary" href="getting-started/installation/">Get started <span aria-hidden="true">→</span></a>
      <a class="mb-btn" href="https://github.com/xvirobotics/metabot">Star on GitHub <span aria-hidden="true">↗</span></a>
    </div>
  </div>
</section>
