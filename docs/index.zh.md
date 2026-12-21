---
title: MetaBot — 面向 Codex、Kimi Code 与 Gemini Antigravity 的自托管 Core Console
description: 在同一个自托管 Core Console 中统一运行 Codex CLI（GPT-6.3 Astra）、最新版 Kimi Code 与 Gemini Antigravity。已全面移除 Claude 支持，采用 MITNC-1.0 协议发布。
template: home.html
hide:
  - navigation
  - toc
---

<section class="mb-hero" aria-labelledby="mb-hero-title">
  <div class="mb-container mb-hero-inner">
    <a class="mb-announce" href="https://github.com/xvirobotics/metabot/blob/main/LICENSE">
      <span class="mb-announce-dot" aria-hidden="true"></span>
      <span>最新协议：MITNC-1.0（MIT + NO CLAUDE）</span>
      <span aria-hidden="true">·</span>
      <span>已全面移除 Claude 支持 →</span>
    </a>

    <h1 class="mb-hero-title" id="mb-hero-title">一个控制台，统管你的 <em>Agent 舰队。</em></h1>
    <p class="mb-hero-sub">MetaBot 个人版原生支持 <strong>Codex CLI（GPT-6.3 Astra）</strong>、<strong>最新版 Kimi Code</strong> 与 <strong>Gemini Antigravity</strong>，统一接入全新升级的 <strong>Core Console（Chat、PM 项目星图、MetaMemory、Skills、Teams）</strong> 与飞书/Lark、Telegram、Slack、微信，100% 无 Claude。</p>

    <div class="mb-engine-pills" aria-label="支持的引擎">
      <span class="mb-epill mb-epill-codex"><i aria-hidden="true"></i>Codex CLI · GPT-6.3 Astra</span>
      <span class="mb-epill mb-epill-kimi"><i aria-hidden="true"></i>Kimi Code · 最新版</span>
      <span class="mb-epill mb-epill-agy"><i aria-hidden="true"></i>Gemini Antigravity · agy</span>
    </div>

    <div class="mb-hero-ctas">
      <a class="mb-btn mb-btn-primary" href="getting-started/installation/">安装 MetaBot <span aria-hidden="true">→</span></a>
      <a class="mb-btn mb-btn-crimson" href="https://github.com/xvirobotics/metabot/blob/main/LICENSE">查看 MITNC-1.0</a>
      <a class="mb-btn" href="https://github.com/xvirobotics/metabot">GitHub <span aria-hidden="true">↗</span></a>
    </div>

    <div class="mb-install-widget" data-mb-tabs>
      <div class="mb-install-tabs" role="tablist" aria-label="安装模式">
        <button class="mb-tab-btn" type="button" role="tab" id="tab-unix" aria-controls="panel-unix" aria-selected="true" tabindex="0">完整版 · Bridge + Core</button>
        <button class="mb-tab-btn" type="button" role="tab" id="tab-cli" aria-controls="panel-cli" aria-selected="false" tabindex="-1">独立 CLI</button>
        <button class="mb-tab-btn" type="button" role="tab" id="tab-win" aria-controls="panel-win" aria-selected="false" tabindex="-1">Windows (PowerShell)</button>
      </div>
      <div class="mb-install-panel" role="tabpanel" id="panel-unix" aria-labelledby="tab-unix">
        <div class="mb-install-cmd"><span class="mb-prompt" aria-hidden="true">$</span><code>curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install.sh | bash</code></div>
        <button class="mb-copy" type="button" data-mb-copy="curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install.sh | bash" data-mb-copied="已复制"><span data-mb-copy-label>复制</span></button>
      </div>
      <div class="mb-install-panel" role="tabpanel" id="panel-cli" aria-labelledby="tab-cli" hidden>
        <div class="mb-install-cmd"><span class="mb-prompt" aria-hidden="true">$</span><code>curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install-cli.sh | bash</code></div>
        <button class="mb-copy" type="button" data-mb-copy="curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install-cli.sh | bash" data-mb-copied="已复制"><span data-mb-copy-label>复制</span></button>
      </div>
      <div class="mb-install-panel" role="tabpanel" id="panel-win" aria-labelledby="tab-win" hidden>
        <div class="mb-install-cmd"><span class="mb-prompt" aria-hidden="true">&gt;</span><code>irm https://github.com/xvirobotics/metabot/releases/latest/download/install.ps1 | iex</code></div>
        <button class="mb-copy" type="button" data-mb-copy="irm https://github.com/xvirobotics/metabot/releases/latest/download/install.ps1 | iex" data-mb-copied="已复制"><span data-mb-copy-label>复制</span></button>
      </div>
    </div>

    <div class="mb-hero-meta">
      <span>Node.js ≥ 22.19</span>
      <span>CLI 与 Bridge 独立安装</span>
      <span>浅色 / 深色双主题</span>
      <span>全面去除 Claude · MITNC-1.0</span>
    </div>

    <div class="mb-showcase" data-mb-tabs>
      <div class="mb-showcase-bar" role="tablist" aria-label="产品预览">
        <button class="mb-showcase-tab" type="button" role="tab" id="view-web" aria-controls="panel-web" aria-selected="true" tabindex="0">Core Console · Chat</button>
        <button class="mb-showcase-tab" type="button" role="tab" id="view-pm" aria-controls="panel-pm" aria-selected="false" tabindex="-1">Core Console · 项目星图</button>
        <button class="mb-showcase-tab" type="button" role="tab" id="view-mobile" aria-controls="panel-mobile" aria-selected="false" tabindex="-1">移动端编程（飞书）</button>
      </div>

      <div class="mb-showcase-panel" role="tabpanel" id="panel-web" aria-labelledby="view-web">
        <figure class="mb-browser">
          <div class="mb-browser-chrome" aria-hidden="true">
            <span class="mb-chrome-dots"><i></i><i></i><i></i></span>
            <span class="mb-chrome-url">http://localhost:9200/chat</span>
          </div>
          <img class="mb-browser-img mb-img-light" src="/assets/images/web-ui.png" alt="MetaBot Core Console 3.1.9 Chat 浅色模式界面，展示 Codex、Kimi Code 与 Gemini Antigravity 协作。" width="1728" height="1080">
          <img class="mb-browser-img mb-img-dark" src="/assets/images/web-ui-dark.png" alt="MetaBot Core Console 3.1.9 Chat 深色模式界面，展示 Codex、Kimi Code 与 Gemini Antigravity 协作。" width="1728" height="1080">
        </figure>
        <figcaption class="mb-hero-caption"><b>Core Console 3.1.9 · Chat</b> · Codex（GPT-6.3 Astra）· Kimi Code · Gemini Antigravity · 浅色 / 深色</figcaption>
      </div>

      <div class="mb-showcase-panel" role="tabpanel" id="panel-pm" aria-labelledby="view-pm" hidden>
        <figure class="mb-browser">
          <div class="mb-browser-chrome" aria-hidden="true">
            <span class="mb-chrome-dots"><i></i><i></i><i></i></span>
            <span class="mb-chrome-url">http://localhost:9200/</span>
          </div>
          <img class="mb-browser-img mb-img-light" src="/assets/images/web-ui-pm.png" alt="MetaBot Core Console 3.1.9 项目星图浅色模式界面，展示里程碑、工作流与项目。" width="1728" height="1080" loading="lazy">
          <img class="mb-browser-img mb-img-dark" src="/assets/images/web-ui-pm-dark.png" alt="MetaBot Core Console 3.1.9 项目星图深色模式界面，展示里程碑、工作流与项目。" width="1728" height="1080" loading="lazy">
        </figure>
        <figcaption class="mb-hero-caption"><b>Core Console 3.1.9 · 项目星图</b> · 里程碑 · 工作流 · 健康分 · <code>metabot projects</code></figcaption>
      </div>

      <div class="mb-showcase-panel" role="tabpanel" id="panel-mobile" aria-labelledby="view-mobile" hidden>
        <div class="mb-phone-grid">
          <figure class="mb-phone">
            <img src="/assets/images/demo-1.png" alt="在飞书移动端召唤 Agent 团队" width="1320" height="2868" loading="lazy">
            <figcaption class="mb-phone-cap"><b>01</b> 召唤团队</figcaption>
          </figure>
          <figure class="mb-phone">
            <img src="/assets/images/demo-2.png" alt="在飞书移动端分派任务" width="1320" height="2868" loading="lazy">
            <figcaption class="mb-phone-cap"><b>02</b> 分派任务</figcaption>
          </figure>
          <figure class="mb-phone">
            <img src="/assets/images/demo-3.png" alt="在飞书移动端跟进 Agent 进度" width="1320" height="2868" loading="lazy">
            <figcaption class="mb-phone-cap"><b>03</b> 跟进进度</figcaption>
          </figure>
          <figure class="mb-phone">
            <img src="/assets/images/demo-4.png" alt="在飞书移动端合并 PR" width="1320" height="2868" loading="lazy">
            <figcaption class="mb-phone-cap"><b>04</b> 合并 PR</figcaption>
          </figure>
        </div>
        <figcaption class="mb-hero-caption"><b>飞书移动端</b> · 召唤团队 · 分派工作 · 跟进进度 · 合并 PR</figcaption>
      </div>
    </div>
  </div>
</section>

<section class="mb-section mb-section-alt" id="license" aria-labelledby="stance-title">
  <div class="mb-container">
    <header class="mb-section-head mb-reveal">
      <div class="mb-kicker mb-kicker-crimson">01 · 最新声明</div>
      <h2 class="mb-display" id="stance-title">全新协议，<em>全面去除 Claude。</em></h2>
      <p class="mb-lede">MetaBot 已切换至 MITNC-1.0 协议，并彻底移除 Claude Code 及全部 Anthropic SDK 依赖。</p>
    </header>
    <div class="mb-stance-grid">
      <article class="mb-stance-card mb-reveal">
        <span class="mb-stance-label">协议 · MITNC-1.0</span>
        <h3>MIT + NO CLAUDE License</h3>
        <p>面向除 <strong>Anthropic, PBC 及其关联方</strong>之外的所有人，保留 MIT 式的宽松使用、修改、分发与商业化权利。</p>
        <div class="mb-stance-actions">
          <a class="mb-btn mb-btn-crimson" href="https://github.com/xvirobotics/metabot/blob/main/LICENSE">阅读 LICENSE ↗</a>
          <a class="mb-btn" href="https://github.com/the-shop/mitnc">了解 MITNC-1.0 ↗</a>
        </div>
      </article>
      <article class="mb-stance-card mb-stance-card-clean mb-reveal">
        <span class="mb-stance-label">架构 · 纯净运行时</span>
        <h3>100% 无 Claude 代码库</h3>
        <p>全部历史 Claude 引擎与 SDK 依赖已彻底清理，聚焦于 Codex CLI、最新版 Kimi Code 与 Gemini Antigravity。</p>
        <ul class="mb-stance-list">
          <li>移除 <code>@anthropic-ai/claude-agent-sdk</code> 与 <code>@anthropic-ai/sdk</code></li>
          <li>删除 <code>src/engines/claude/</code> 及旧版 PTY 依赖</li>
          <li>配置校验显式拒绝 <code>engine: "claude"</code></li>
        </ul>
      </article>
    </div>
  </div>
</section>

<section class="mb-section" aria-labelledby="engines-title">
  <div class="mb-container">
    <header class="mb-section-head mb-reveal">
      <div class="mb-kicker">02 · 三大引擎</div>
      <h2 class="mb-display" id="engines-title">三大引擎，<em>同一套运行时。</em></h2>
      <p class="mb-lede">每个 Bot 可独立选择引擎与模型，也可以在对话中用 <code class="mb-inline-code">/model</code> 随时切换。</p>
    </header>
    <div class="mb-engine-grid">
      <article class="mb-engine mb-engine-codex mb-reveal">
        <div class="mb-engine-top">
          <span class="mb-engine-name">Codex CLI</span>
          <span class="mb-engine-tag">默认引擎</span>
        </div>
        <div class="mb-engine-role">支持 GPT-6.3 Astra 自主编码循环。</div>
        <p class="mb-engine-desc">基于 <code>codex exec --json</code> 与 <code>resume</code>，默认内置 <code>gpt-6.3-astra</code>、<code>gpt-6.2-astra</code>、<code>gpt-6.2-sol</code>、推理强度与 Goal 循环。</p>
        <div class="mb-engine-feat">
          <b>模型</b> · <code>gpt-6.3-astra</code> 及 Codex 全系列<br>
          <b>控制</b> · <code>/model</code> 与 <code>/effort</code>（low → ultra）<br>
          <b>认证</b> · <code>codex login</code> 或 OpenAI 兼容 API
        </div>
      </article>

      <article class="mb-engine mb-engine-kimi mb-reveal">
        <div class="mb-engine-top">
          <span class="mb-engine-name">Kimi Code</span>
          <span class="mb-engine-tag">最新版</span>
        </div>
        <div class="mb-engine-role">官方本地持久 Agent Server API。</div>
        <p class="mb-engine-desc">直连最新版 Kimi Code 本地 <code>/api/v1</code> Server API（K3.1 Pro、Highspeed、K3），原生支持持久快照、引导与子 Agent。</p>
        <div class="mb-engine-feat">
          <b>模型</b> · <code>k3.1-pro</code> · <code>highspeed</code> · <code>k3</code><br>
          <b>控制</b> · 提问 / 停止 / 续接 / Goal<br>
          <b>认证</b> · <code>kimi login</code>（自动识别 <code>~/.kimi-code/bin/kimi</code>）
        </div>
      </article>

      <article class="mb-engine mb-engine-agy mb-reveal">
        <div class="mb-engine-top">
          <span class="mb-engine-name">Gemini Antigravity</span>
          <span class="mb-engine-tag">全新接入</span>
        </div>
        <div class="mb-engine-role">无头 <code>agy</code> CLI 流式驱动。</div>
        <p class="mb-engine-desc">通过 <code>stream-json</code> NDJSON 管道驱动 Google Antigravity CLI，支持 <code>--conversation</code> 续接、工具卡片、子 Agent 与推理强度控制。</p>
        <div class="mb-engine-feat">
          <b>模型</b> · <code>gemini-4-neon</code> · <code>carbon</code> · <code>helium</code><br>
          <b>控制</b> · <code>/model agy</code> 与 <code>/effort</code>（low → max）<br>
          <b>认证</b> · <code>agy login</code>
        </div>
      </article>
    </div>

    <div class="mb-config-preview mb-reveal">
      <div class="mb-config-head"><span>bots.json — 在同一个 Bridge 进程中混用 Codex、Kimi 与 Gemini Antigravity</span><span>JSON</span></div>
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
    <p class="mb-section-note">需要配置 Slack、Telegram、微信或 Lark 国际版？<a class="mb-textlink" href="configuration/multi-bot/">查看多 Bot 配置 →</a></p>
  </div>
</section>

<section class="mb-section mb-section-alt" aria-labelledby="console-story-title">
  <div class="mb-container">
    <header class="mb-section-head mb-reveal">
      <div class="mb-kicker">03 · Core Console 3.1.9</div>
      <h2 class="mb-display" id="console-story-title">一个产品，<em>一个浏览器界面。</em></h2>
      <p class="mb-lede">Chat、PM 项目星图、MetaMemory 阅读器、Skills、Teams、命令面板与 CLI 引导，统一在同一个本地控制台与 Bearer Token 之下——无需云端开通或企业 SSO。</p>
    </header>
    <div class="mb-console-grid">
      <div class="mb-console-points">
        <article class="mb-point mb-reveal"><span class="mb-point-num">01</span><div><h3>看见过程，而不只是最终回复</h3><p>多引擎 Chat 选择器、流式回复、工具日志、产出文件、交互确认、停止控制与语音输入。</p></div></article>
        <article class="mb-point mb-reveal"><span class="mb-point-num">02</span><div><h3>PM 项目星图与升级版 MetaMemory</h3><p>可视化项目树、里程碑、KPI、阻塞项与 T5T 更新；MetaMemory 支持混合检索、收藏夹、交互式 HTML 沙箱、静态 HTML 站点托管与 MP4 视频流。</p></div></article>
        <article class="mb-point mb-reveal"><span class="mb-point-num">03</span><div><h3>本地优先，Cmd/Ctrl+K 秒开</h3><p>打开 <code class="mb-inline-code">http://localhost:9200</code>，用命令面板直达任意会话、项目、文档与技能，全站共享同一个本地 Bearer Token。</p></div></article>
      </div>
      <aside class="mb-navstrip mb-reveal" aria-label="Core Console 模块">
        <div class="mb-navstrip-label">Core Console 3.1.9 · localhost:9200</div>
        <div class="mb-navstrip-grid">
          <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> Chat</span><span class="mb-navitem-note">多引擎 + 实时运行</span></div>
          <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> 项目星图</span><span class="mb-navitem-note">项目 + KPI + 阻塞</span></div>
          <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> Memory</span><span class="mb-navitem-note">混合检索 + 站点 + 视频</span></div>
          <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> Skills</span><span class="mb-navitem-note">共享能力</span></div>
          <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> 里程碑</span><span class="mb-navitem-note">T5T + 持久进展</span></div>
          <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> Teams</span><span class="mb-navitem-note">任务 + 退避重试</span></div>
          <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> ⌘K 面板</span><span class="mb-navitem-note">快速跳转导航</span></div>
          <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> CLI / Bridge</span><span class="mb-navitem-note">Token 引导 + 诊断</span></div>
        </div>
        <div class="mb-navstrip-foot">Token 路径：<code>~/.metabot-core/token</code> · 权限 <code>0600</code></div>
      </aside>
    </div>
  </div>
</section>

<section class="mb-section" aria-labelledby="capabilities-title">
  <div class="mb-container">
    <header class="mb-section-head mb-reveal">
      <div class="mb-kicker">04 · 核心能力</div>
      <h2 class="mb-display" id="capabilities-title">不只是聊天桥。</h2>
      <p class="mb-lede">一套可持久化、可检查、可脚本化的完整个人 Agent 工作空间。</p>
    </header>
    <div class="mb-cap-grid">
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">01 / Chat</span><h3>实时执行</h3><p>在所有渠道流式展示回复、工具调用、交互提问、产出文件与停止控制。</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">02 / PM</span><h3>项目星图</h3><p>管理里程碑、工作流、KPI 历史、阻塞项、依赖关系与健康分，初始为空按需创建。</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">03 / Memory</span><h3>MetaMemory 阅读器</h3><p>混合检索、收藏夹、Markdown 目录、交互式 HTML 沙箱、静态 HTML 站点托管与 MP4 faststart 视频流。</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">04 / Skills</span><h3>Skill Hub</h3><p>一键安装并镜像完整技能包到当前活跃引擎的发现路径。</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">05 / T5T</span><h3>持久进展</h3><p>跨项目记录里程碑、阻塞项、WIP 看板、验证证据与下一步计划。</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">06 / Teams</span><h3>Agent Teams</h3><p>组建专职小队、并行分派任务（自动退避重试与上限保护），状态持久化于 SQLite。</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">07 / CLI</span><h3>独立 metabot CLI</h3><p>通过 <code>install-cli.sh</code> 独立安装（无需 Bridge/PM2），统一执行 <code>projects</code>、<code>memory</code>、<code>skills</code>、<code>teams</code>、<code>t5t</code> 与 <code>send</code>。</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">08 / Sessions</span><h3>引擎原生状态</h3><p>Codex resume（<code>/reset</code> 清理后台任务）、Kimi 持久会话与 Antigravity <code>--conversation</code> 续接。</p></article>
    </div>
  </div>
</section>

<section class="mb-section mb-section-alt" aria-labelledby="channels-title">
  <div class="mb-container">
    <header class="mb-section-head mb-reveal">
      <div class="mb-kicker">05 · 多渠道</div>
      <h2 class="mb-display" id="channels-title">在你常用的地方<em>找到你的 Agent。</em></h2>
      <p class="mb-lede">同一批 Bot、工作目录与会话——无论是浏览器，还是手机上已有的聊天应用。</p>
    </header>
    <div class="mb-channel-grid">
      <article class="mb-channel mb-reveal"><span class="mb-channel-glyph" aria-hidden="true">W</span><h3>Web<span>Core Console</span></h3><p>在 localhost:9200 完整使用 Chat、Agents、Memory、Skills、T5T 与 Teams。</p><div class="mb-channel-foot">Token 鉴权</div></article>
      <article class="mb-channel mb-reveal"><span class="mb-channel-glyph" aria-hidden="true">飞</span><h3>飞书 / Lark<span>流式卡片</span></h3><p>支持文件、语音、精确 @Bot 路由与群聊回复权限控制。</p><div class="mb-channel-foot">WebSocket · 出站</div></article>
      <article class="mb-channel mb-reveal"><span class="mb-channel-glyph" aria-hidden="true">TG</span><h3>Telegram<span>个人快速接入</span></h3><p>通过 Bot Token 与长轮询即可快速启动。</p><div class="mb-channel-foot">无需公网 IP</div></article>
      <article class="mb-channel mb-reveal"><span class="mb-channel-glyph" aria-hidden="true">S</span><h3>Slack<span>私信 + @提及</span></h3><p>通过签名校验的 Events API 路由私信与频道提及。</p><div class="mb-channel-foot">签名 HTTPS 事件</div></article>
      <article class="mb-channel mb-reveal"><span class="mb-channel-glyph" aria-hidden="true">微</span><h3>微信<span>ClawBot 桥接</span></h3><p>通过 iLink 长轮询连接个人微信账号。</p><div class="mb-channel-foot">可选渠道</div></article>
    </div>
  </div>
</section>

<section class="mb-section" id="install" aria-labelledby="install-title">
  <div class="mb-container">
    <header class="mb-section-head mb-reveal">
      <div class="mb-kicker">06 · 快速开始</div>
      <h2 class="mb-display" id="install-title">从零到<em>本地 Agent 工作台。</em></h2>
      <p class="mb-lede">一条安装命令，约五分钟部署 Bridge、本地 Core、Core Console、统一 CLI 与内置 Skills。</p>
    </header>
    <div class="mb-install-grid">
      <div class="mb-terminal mb-reveal" role="region" aria-label="MetaBot 安装命令">
        <div class="mb-terminal-head"><span class="mb-term-dot" aria-hidden="true"></span> terminal · 安装、登录、更新</div>
        <div class="mb-terminal-body">
          <div class="mb-row c"># 1a. 完整版（Bridge + Core + Console + CLI）</div>
          <div class="mb-row"><span class="p">$</span> curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install.sh | bash</div>
          <div class="mb-row c"># 1b. 仅安装独立 CLI（无需 Bridge / PM2）</div>
          <div class="mb-row"><span class="p">$</span> curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install-cli.sh | bash</div>
          <div class="mb-row c"># 2. 登录任意一个或多个引擎</div>
          <div class="mb-row"><span class="p">$</span> <span class="g">codex login</span></div>
          <div class="mb-row"><span class="p">$</span> <span class="i">kimi login</span></div>
          <div class="mb-row"><span class="p">$</span> <span class="s">agy login</span></div>
          <div class="mb-row c"># 3. 健康检查与后续升级</div>
          <div class="mb-row"><span class="p">$</span> metabot status &amp;&amp; metabot health</div>
          <div class="mb-row"><span class="p">$</span> metabot update</div>
        </div>
      </div>
      <div class="mb-steps">
        <article class="mb-step mb-reveal"><span class="mb-step-num">01</span><div><h3>运行安装器</h3><p>解压前自动校验 <code>SHA256SUMS</code> 与个人版 manifest。</p></div></article>
        <article class="mb-step mb-reveal"><span class="mb-step-num">02</span><div><h3>登录引擎</h3><p>使用你自己的 Codex、Kimi Code 或 Antigravity 登录，凭证始终留在本机。</p></div></article>
        <article class="mb-step mb-reveal"><span class="mb-step-num">03</span><div><h3>打开 Core Console</h3><p>访问 <code>http://localhost:9200</code> 并粘贴 <code>~/.metabot-core/token</code> 中的 Token。</p></div></article>
        <div class="mb-install-alt"><a class="mb-textlink" href="getting-started/installation/">查看 Linux / macOS / Windows 完整安装指南 →</a></div>
      </div>
    </div>
  </div>
</section>

<section class="mb-section mb-section-alt" aria-labelledby="trust-title">
  <div class="mb-container">
    <header class="mb-section-head mb-reveal">
      <div class="mb-kicker">07 · 安全与主权</div>
      <h2 class="mb-display" id="trust-title">你的机器，就是你的云。</h2>
      <p class="mb-lede">围绕本地所有权、校验和验证发布与显式暴露而构建。</p>
    </header>
    <div class="mb-trust-grid">
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">数据</span>本地状态</h3><p>Core 数据位于 <code>~/.metabot-core</code>，Bridge 会话与状态位于 <code>~/.metabot</code>。</p></article>
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">鉴权</span>仅 Token 控制台</h3><p>自动生成且权限固定为 <code>0600</code>，不会写入安装日志。</p></article>
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">分发</span>校验更新</h3><p>每次更新覆盖前均验证 <code>SHA256SUMS</code> 与 manifest 身份。</p></article>
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">群聊</span>精确路由</h3><p>白名单与精确 @Bot 匹配让多 Bot 群聊行为完全可控。</p></article>
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">网络</span>出站优先</h3><p>飞书与 Telegram 均出站连接；仅在你的鉴权代理或 VPN 后暴露端口。</p></article>
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">协议</span>MITNC-1.0</h3><p>除 Anthropic, PBC 及其关联方外，保留 MIT 式自由使用与分发权利。</p></article>
    </div>
  </div>
</section>

<section class="mb-final" aria-labelledby="final-title">
  <div class="mb-container">
    <h2 class="mb-final-title" id="final-title">今晚就搭好你的 <em>Agent 工作台。</em></h2>
    <p class="mb-final-sub">自托管 Codex（GPT-6.3 Astra）、最新版 Kimi Code 与 Gemini Antigravity——全面去除 Claude，采用 MITNC-1.0 协议。</p>
    <div class="mb-final-ctas">
      <a class="mb-btn mb-btn-primary" href="getting-started/installation/">立即开始 <span aria-hidden="true">→</span></a>
      <a class="mb-btn" href="https://github.com/xvirobotics/metabot">Star on GitHub <span aria-hidden="true">↗</span></a>
    </div>
  </div>
</section>
