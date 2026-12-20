---
title: MetaBot — Self-hosted Core Console for Codex and Kimi Code
description: Run Codex CLI and Kimi Code from one self-hosted Core Console, the Web, Feishu/Lark, Telegram, Slack, and WeChat. Licensed under MITNC-1.0.
template: home.html
hide:
  - navigation
  - toc
---

<section class="mb-hero" aria-labelledby="mb-hero-title">
  <div class="mb-container mb-hero-inner">
    <div class="mb-badges mb-reveal">
      <span class="mb-pill"><span class="mb-pill-dot" aria-hidden="true"></span> Self-hosted · Codex &amp; Kimi Code</span>
      <a class="mb-pill mb-pill-crimson" href="https://github.com/xvirobotics/metabot/blob/main/LICENSE">License: MITNC-1.0</a>
    </div>
    <h1 class="mb-hero-title mb-reveal" id="mb-hero-title">One console for your <em>agent fleet.</em></h1>
    <p class="mb-hero-sub mb-reveal">MetaBot Personal Edition runs <strong>Codex CLI</strong> by default and <strong>Kimi Code 0.27+</strong> as a first-class peer — unified across Web Core Console, Feishu/Lark, Telegram, Slack, and WeChat. Your logins, memory, and code stay on your own machine.</p>
    <div class="mb-hero-ctas mb-reveal">
      <a class="mb-btn mb-btn-primary" href="getting-started/installation/">Install MetaBot <span aria-hidden="true">→</span></a>
      <a class="mb-btn" href="https://github.com/xvirobotics/metabot">View on GitHub <span aria-hidden="true">↗</span></a>
      <a class="mb-textlink" href="features/web-ui/">Explore Core Console</a>
    </div>

    <div class="mb-install-widget mb-reveal" data-mb-tabs>
      <div class="mb-install-tabs" role="tablist" aria-label="Install platform">
        <button class="mb-tab-btn" type="button" role="tab" id="tab-unix" aria-controls="panel-unix" aria-selected="true" tabindex="0">Linux / macOS</button>
        <button class="mb-tab-btn" type="button" role="tab" id="tab-win" aria-controls="panel-win" aria-selected="false" tabindex="-1">Windows (PowerShell)</button>
      </div>
      <div class="mb-install-panel" role="tabpanel" id="panel-unix" aria-labelledby="tab-unix">
        <div class="mb-install-cmd"><span class="mb-prompt" aria-hidden="true">$</span><code>curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install.sh | bash</code></div>
        <button class="mb-copy" type="button" data-mb-copy="curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install.sh | bash" data-mb-copied="copied"><span data-mb-copy-label>copy</span></button>
      </div>
      <div class="mb-install-panel" role="tabpanel" id="panel-win" aria-labelledby="tab-win" hidden>
        <div class="mb-install-cmd"><span class="mb-prompt" aria-hidden="true">&gt;</span><code>irm https://github.com/xvirobotics/metabot/releases/latest/download/install.ps1 | iex</code></div>
        <button class="mb-copy" type="button" data-mb-copy="irm https://github.com/xvirobotics/metabot/releases/latest/download/install.ps1 | iex" data-mb-copied="copied"><span data-mb-copy-label>copy</span></button>
      </div>
    </div>

    <div class="mb-hero-meta mb-reveal">
      <span>Node.js ≥ 22.19</span>
      <span>No SSO / OIDC</span>
      <span>Token mode 0600</span>
      <span>SHA256 verified</span>
    </div>

    <div class="mb-showcase mb-reveal" data-mb-tabs>
      <div class="mb-showcase-bar" role="tablist" aria-label="Product preview">
        <button class="mb-showcase-tab" type="button" role="tab" id="view-web" aria-controls="panel-web" aria-selected="true" tabindex="0">Core Console (Web UI)</button>
        <button class="mb-showcase-tab" type="button" role="tab" id="view-mobile" aria-controls="panel-mobile" aria-selected="false" tabindex="-1">Mobile Coding (Feishu)</button>
      </div>

      <div class="mb-showcase-panel" role="tabpanel" id="panel-web" aria-labelledby="view-web">
        <figure class="mb-browser">
          <div class="mb-browser-chrome" aria-hidden="true">
            <span class="mb-chrome-dots"><i></i><i></i><i></i></span>
            <span class="mb-chrome-url">http://localhost:9200/chat</span>
          </div>
          <img class="mb-browser-img" src="/metabot/assets/images/web-ui.png" alt="MetaBot Core Console Chat interface showing live runs, tool activity, files, and user confirmation." width="1728" height="1080">
        </figure>
        <figcaption class="mb-hero-caption"><b>Core Console Chat</b> · live streaming runs · tool logs · output files · interactive questions · voice input</figcaption>
      </div>

      <div class="mb-showcase-panel" role="tabpanel" id="panel-mobile" aria-labelledby="view-mobile" hidden>
        <div class="mb-phone-grid">
          <figure class="mb-phone">
            <img src="/metabot/assets/images/demo-1.png" alt="Summon an agent team in Feishu mobile" width="1320" height="2868" loading="lazy">
            <figcaption class="mb-phone-cap"><b>01</b> Summon team</figcaption>
          </figure>
          <figure class="mb-phone">
            <img src="/metabot/assets/images/demo-2.png" alt="Dispatch a task from Feishu mobile" width="1320" height="2868" loading="lazy">
            <figcaption class="mb-phone-cap"><b>02</b> Dispatch task</figcaption>
          </figure>
          <figure class="mb-phone">
            <img src="/metabot/assets/images/demo-3.png" alt="Track live agent progress in Feishu mobile" width="1320" height="2868" loading="lazy">
            <figcaption class="mb-phone-cap"><b>03</b> Track progress</figcaption>
          </figure>
          <figure class="mb-phone">
            <img src="/metabot/assets/images/demo-4.png" alt="Merge the pull request from Feishu mobile" width="1320" height="2868" loading="lazy">
            <figcaption class="mb-phone-cap"><b>04</b> Merge PR</figcaption>
          </figure>
        </div>
        <figcaption class="mb-hero-caption"><b>Feishu Mobile</b> · summon a team · dispatch work · inspect progress · merge the PR</figcaption>
      </div>
    </div>
  </div>
</section>

<section class="mb-section" aria-labelledby="engines-title">
  <div class="mb-container">
    <header class="mb-section-head mb-reveal">
      <div class="mb-kicker">01 <span class="mb-kicker-dim">Engines</span></div>
      <h2 class="mb-display" id="engines-title">Codex-first, with <em>Kimi Code</em> as a first-class peer.</h2>
      <p class="mb-lede">Every bot chooses its own engine and workspace. MetaBot keeps channels, sessions, memory, and supervision consistent across the fleet — with zero Anthropic or Claude dependencies.</p>
    </header>
    <div class="mb-engine-grid">
      <article class="mb-engine mb-engine-codex mb-reveal">
        <div class="mb-engine-top">
          <span class="mb-engine-name">Codex CLI</span>
          <span class="mb-engine-tag">Default</span>
        </div>
        <div class="mb-engine-role">Built for autonomous coding loops.</div>
        <p class="mb-engine-desc"><code>codex exec --json</code> and <code>resume</code> drive structured turns, tools, model switching, reasoning effort, and bridge-managed goal loops.</p>
        <div class="mb-engine-feat">
          <b>Sessions</b> · native resume &amp; compaction<br>
          <b>Control</b> · <code>/model</code> &amp; <code>/effort</code><br>
          <b>Auth</b> · <code>codex login</code> or OpenAI-compatible API
        </div>
      </article>
      <article class="mb-engine mb-engine-kimi mb-reveal" style="--reveal-delay:.08s">
        <div class="mb-engine-top">
          <span class="mb-engine-name">Kimi Code 0.27+</span>
          <span class="mb-engine-tag">First-class</span>
        </div>
        <div class="mb-engine-role">A durable local Agent server.</div>
        <p class="mb-engine-desc">Connects directly to Kimi's official loopback Server API — the exact session layer powering Kimi's own Web UI, with live snapshots and subagents.</p>
        <div class="mb-engine-feat">
          <b>Sessions</b> · durable snapshots &amp; subagents<br>
          <b>Control</b> · ask / stop / resume / goals<br>
          <b>Auth</b> · <code>kimi login</code>
        </div>
      </article>
    </div>

    <div class="mb-config-preview mb-reveal">
      <div class="mb-config-head"><span>bots.json — mix Codex and Kimi in one Bridge process</span><span>JSON</span></div>
      <pre><code>{
  <span class="k">"feishuBots"</span>: [
    {
      <span class="k">"name"</span>: <span class="s">"codex-dev"</span>,
      <span class="k">"engine"</span>: <span class="s">"codex"</span>,
      <span class="k">"feishuAppId"</span>: <span class="s">"cli_xxx"</span>,
      <span class="k">"feishuAppSecret"</span>: <span class="s">"..."</span>,
      <span class="k">"defaultWorkingDirectory"</span>: <span class="s">"/home/me/project-a"</span>
    },
    {
      <span class="k">"name"</span>: <span class="s">"kimi-reviewer"</span>,
      <span class="k">"engine"</span>: <span class="s">"kimi"</span>,
      <span class="k">"feishuAppId"</span>: <span class="s">"cli_yyy"</span>,
      <span class="k">"feishuAppSecret"</span>: <span class="s">"..."</span>,
      <span class="k">"defaultWorkingDirectory"</span>: <span class="s">"/home/me/project-b"</span>,
      <span class="k">"kimi"</span>: { <span class="k">"thinking"</span>: true }
    }
  ]
}</code></pre>
    </div>
    <p class="mb-section-note mb-reveal">Need Slack, Telegram, WeChat, or Lark global domain? <a class="mb-textlink" href="configuration/multi-bot/">See multi-bot configuration →</a></p>
  </div>
</section>

<section class="mb-section" aria-labelledby="console-story-title">
  <div class="mb-container mb-console-grid">
    <div>
      <header class="mb-section-head mb-reveal">
        <div class="mb-kicker">02 <span class="mb-kicker-dim">Core Console</span></div>
        <h2 class="mb-display" id="console-story-title">One product. <em>One browser UI.</em></h2>
        <p class="mb-lede">Core Console unifies live agent execution, memory, skills, teams, and CLI diagnostics behind a single local Bearer token.</p>
      </header>
      <div class="mb-console-points">
        <article class="mb-point mb-reveal"><span class="mb-point-num">01</span><div><h3>See the run, not just the final message</h3><p>Streaming replies, tool calls, generated artifacts, interactive confirmations, stop controls, voice input, and durable conversations.</p></div></article>
        <article class="mb-point mb-reveal"><span class="mb-point-num">02</span><div><h3>Manage the whole workspace</h3><p>Agents, Memory, Skills, T5T, Teams, CLI Access, and runtime health share one navigation and one token.</p></div></article>
        <article class="mb-point mb-reveal"><span class="mb-point-num">03</span><div><h3>Local-first by default</h3><p>Open <code class="mb-inline-code">http://localhost:9200</code>. Put it behind your own authenticated reverse proxy only if you choose to expose it.</p></div></article>
      </div>
    </div>
    <aside class="mb-navstrip mb-reveal" aria-label="Core Console areas">
      <div class="mb-navstrip-label">Core Console · localhost:9200</div>
      <div class="mb-navstrip-grid">
        <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> Chat</span><span class="mb-navitem-note">live runs + conversations</span></div>
        <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> Agents</span><span class="mb-navitem-note">engines + visibility</span></div>
        <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> Memory</span><span class="mb-navitem-note">searchable knowledge</span></div>
        <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> Skills</span><span class="mb-navitem-note">shared capabilities</span></div>
        <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> T5T</span><span class="mb-navitem-note">durable progress</span></div>
        <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> Teams</span><span class="mb-navitem-note">tasks + runs</span></div>
        <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> CLI</span><span class="mb-navitem-note">token access</span></div>
        <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> Health</span><span class="mb-navitem-note">runtime diagnostics</span></div>
      </div>
      <div class="mb-navstrip-foot">Token stored at <code>~/.metabot-core/token</code> · mode <code>0600</code></div>
    </aside>
  </div>
</section>

<section class="mb-section" aria-labelledby="capabilities-title">
  <div class="mb-container">
    <header class="mb-section-head mb-center mb-reveal">
      <div class="mb-kicker">03 <span class="mb-kicker-dim">Capabilities</span></div>
      <h2 class="mb-display" id="capabilities-title">More than a chat bridge.</h2>
      <p class="mb-lede">A complete personal agent workspace where every layer is durable, inspectable, and scriptable.</p>
    </header>
    <div class="mb-cap-grid">
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">01 / Chat</span><h3>Live execution</h3><p>Stream replies, tool calls, questions, output files, and stop controls across every channel.</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">02 / Agents</span><h3>Independent bots</h3><p>Each bot owns its engine, workspace, credentials, sessions, and Agent Bus visibility.</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">03 / Memory</span><h3>MetaMemory</h3><p>Searchable cross-session knowledge with optional one-way Feishu Wiki sync.</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">04 / Skills</span><h3>Skill Hub</h3><p>Install and mirror complete reusable skill bundles to Codex and Agent discovery paths.</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">05 / T5T</span><h3>Durable progress</h3><p>Track milestones, blockers, verification evidence, and next actions across projects.</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">06 / Teams</span><h3>Agent Teams</h3><p>Spawn specialist teammates, dispatch parallel tasks, and persist run state in SQLite.</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">07 / CLI</span><h3>Unified metabot CLI</h3><p>Drive memory, skills, agents, bus messages, T5T, teams, scheduling, and updates from one binary.</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">08 / Sessions</span><h3>Engine-native state</h3><p>Codex resume &amp; goal loops alongside Kimi Code durable sessions and subagents.</p></article>
    </div>
  </div>
</section>

<section class="mb-section" aria-labelledby="channels-title">
  <div class="mb-container">
    <header class="mb-section-head mb-center mb-reveal">
      <div class="mb-kicker">04 <span class="mb-kicker-dim">Channels</span></div>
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
    <p class="mb-channel-note mb-reveal">Start on your phone. Finish in the browser. <b>The workspace remains yours.</b></p>
  </div>
</section>

<section class="mb-section" id="install" aria-labelledby="install-title">
  <div class="mb-container">
    <header class="mb-section-head mb-reveal">
      <div class="mb-kicker">05 <span class="mb-kicker-dim">Quick Start</span></div>
      <h2 class="mb-display" id="install-title">From zero to <em>local Agent workspace.</em></h2>
      <p class="mb-lede">One release installer deploys the Bridge, local Core, Core Console, unified CLI, and bundled Skills in about five minutes.</p>
    </header>
    <div class="mb-install-grid">
      <div class="mb-terminal mb-reveal" role="region" aria-label="MetaBot installation commands">
        <div class="mb-terminal-head"><span class="mb-term-dot" aria-hidden="true"></span> terminal · install, authenticate, update</div>
        <div class="mb-terminal-body">
          <div class="mb-row c"># 1. install — checksum &amp; manifest verified</div>
          <div class="mb-row"><span class="p">$</span> curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install.sh | bash</div>
          <div class="mb-row c"># 2. authenticate one or both engines</div>
          <div class="mb-row"><span class="p">$</span> <span class="g">codex login</span></div>
          <div class="mb-row"><span class="p">$</span> <span class="a">kimi login</span></div>
          <div class="mb-row c"># 3. verify health &amp; send Agent Bus messages</div>
          <div class="mb-row"><span class="p">$</span> metabot status &amp;&amp; metabot health</div>
          <div class="mb-row c"># later — preserve config &amp; data, refresh code</div>
          <div class="mb-row"><span class="p">$</span> metabot update</div>
        </div>
      </div>
      <div class="mb-steps">
        <article class="mb-step mb-reveal"><span class="mb-step-num">01</span><div><h3>Run the installer</h3><p>Verifies <code>SHA256SUMS</code> and the Personal Edition manifest before unpacking.</p></div></article>
        <article class="mb-step mb-reveal"><span class="mb-step-num">02</span><div><h3>Login to your engine</h3><p>Use your own Codex CLI or Kimi Code login. Credentials never leave your host.</p></div></article>
        <article class="mb-step mb-reveal"><span class="mb-step-num">03</span><div><h3>Open Core Console</h3><p>Visit <code>http://localhost:9200</code> and paste the token from <code>~/.metabot-core/token</code>.</p></div></article>
        <div class="mb-install-alt"><a class="mb-textlink" href="getting-started/installation/">Linux, macOS, and Windows installation guide →</a></div>
      </div>
    </div>
  </div>
</section>

<section class="mb-section" aria-labelledby="trust-title">
  <div class="mb-container">
    <header class="mb-section-head mb-center mb-reveal">
      <div class="mb-kicker">06 <span class="mb-kicker-dim">Trust</span></div>
      <h2 class="mb-display" id="trust-title">Your machine is the cloud.</h2>
      <p class="mb-lede">Built around local ownership, checksum-verified releases, and explicit exposure.</p>
    </header>
    <div class="mb-trust-grid">
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">Data</span>Local state</h3><p>Core data stays under <code>~/.metabot-core</code>; Bridge sessions and state stay under <code>~/.metabot</code>.</p></article>
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">Auth</span>Token-only console</h3><p>Generated with mode <code>0600</code> and never written to installer logs.</p></article>
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">Supply</span>Verified updates</h3><p>Every package update validates <code>SHA256SUMS</code> and manifest identity before overlaying files.</p></article>
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">IM</span>Exact routing</h3><p>Allowlists and exact @Bot matching keep multi-bot group behavior predictable.</p></article>
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">Network</span>Outbound-first</h3><p>Feishu and Telegram connect outbound. Expose ports only behind your own auth proxy or VPN.</p></article>
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">Edition</span>Personal by design</h3><p>No corporate SSO, OIDC, employee directory, or internal service dependencies.</p></article>
    </div>
  </div>
</section>

<section class="mb-section" aria-labelledby="license-title">
  <div class="mb-container">
    <div class="mb-license-card mb-reveal">
      <div>
        <div class="mb-license-eyebrow">07 · Source-Available License · MITNC-1.0</div>
        <h2 id="license-title">MIT + NO CLAUDE License</h2>
        <p>MetaBot is built by XVI Robotics and released under <strong>MITNC-1.0</strong>: permissive MIT-style rights to use, modify, distribute, and sell for everyone — except Anthropic, PBC and its affiliates.</p>
      </div>
      <div class="mb-license-actions">
        <a class="mb-btn mb-btn-crimson" href="https://github.com/xvirobotics/metabot/blob/main/LICENSE">Read LICENSE ↗</a>
        <a class="mb-btn" href="https://github.com/the-shop/mitnc">About MITNC-1.0 ↗</a>
      </div>
    </div>
  </div>
</section>

<section class="mb-final" aria-labelledby="final-title">
  <div class="mb-container">
    <h2 class="mb-final-title mb-reveal" id="final-title">Build your agent workspace <em>tonight.</em></h2>
    <p class="mb-final-sub mb-reveal">Self-host Codex CLI and Kimi Code, inspect every run, and carry the same agents into every chat you use.</p>
    <div class="mb-final-ctas mb-reveal">
      <a class="mb-btn mb-btn-primary" href="getting-started/installation/">Get started <span aria-hidden="true">→</span></a>
      <a class="mb-btn" href="https://github.com/xvirobotics/metabot">Star on GitHub <span aria-hidden="true">↗</span></a>
    </div>
  </div>
</section>
