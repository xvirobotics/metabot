---
title: MetaBot — 面向 Codex 与 Kimi Code 的自托管 Core Console
description: 在同一个自托管 Core Console、Web、飞书/Lark、Telegram、Slack 和微信中运行 Codex CLI 与 Kimi Code。采用 MITNC-1.0 协议发布。
template: home.html
hide:
  - navigation
  - toc
---

<section class="mb-hero" aria-labelledby="mb-hero-title">
  <div class="mb-container mb-hero-inner">
    <div class="mb-badges mb-reveal">
      <span class="mb-pill"><span class="mb-pill-dot" aria-hidden="true"></span> 自托管 · Codex &amp; Kimi Code</span>
      <a class="mb-pill mb-pill-crimson" href="https://github.com/xvirobotics/metabot/blob/main/LICENSE">License: MITNC-1.0</a>
    </div>
    <h1 class="mb-hero-title mb-reveal" id="mb-hero-title">一个控制台，调度你的整个 <em>Agent 舰队。</em></h1>
    <p class="mb-hero-sub mb-reveal">MetaBot 个人版默认运行 <strong>Codex CLI</strong>，并将 <strong>Kimi Code 0.27+</strong> 作为一级伙伴——统一接入 Web Core Console、飞书/Lark、Telegram、Slack 与微信。登录凭证、记忆与代码只留在你自己的机器上。</p>
    <div class="mb-hero-ctas mb-reveal">
      <a class="mb-btn mb-btn-primary" href="getting-started/installation/">安装 MetaBot <span aria-hidden="true">→</span></a>
      <a class="mb-btn" href="https://github.com/xvirobotics/metabot">查看 GitHub <span aria-hidden="true">↗</span></a>
      <a class="mb-textlink" href="features/web-ui/">探索 Core Console</a>
    </div>

    <div class="mb-install-widget mb-reveal" data-mb-tabs>
      <div class="mb-install-tabs" role="tablist" aria-label="选择安装平台">
        <button class="mb-tab-btn" type="button" role="tab" id="tab-unix-zh" aria-controls="panel-unix-zh" aria-selected="true" tabindex="0">Linux / macOS</button>
        <button class="mb-tab-btn" type="button" role="tab" id="tab-win-zh" aria-controls="panel-win-zh" aria-selected="false" tabindex="-1">Windows (PowerShell)</button>
      </div>
      <div class="mb-install-panel" role="tabpanel" id="panel-unix-zh" aria-labelledby="tab-unix-zh">
        <div class="mb-install-cmd"><span class="mb-prompt" aria-hidden="true">$</span><code>curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install.sh | bash</code></div>
        <button class="mb-copy" type="button" data-mb-copy="curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install.sh | bash" data-mb-copied="已复制"><span data-mb-copy-label>复制</span></button>
      </div>
      <div class="mb-install-panel" role="tabpanel" id="panel-win-zh" aria-labelledby="tab-win-zh" hidden>
        <div class="mb-install-cmd"><span class="mb-prompt" aria-hidden="true">&gt;</span><code>irm https://github.com/xvirobotics/metabot/releases/latest/download/install.ps1 | iex</code></div>
        <button class="mb-copy" type="button" data-mb-copy="irm https://github.com/xvirobotics/metabot/releases/latest/download/install.ps1 | iex" data-mb-copied="已复制"><span data-mb-copy-label>复制</span></button>
      </div>
    </div>

    <div class="mb-hero-meta mb-reveal">
      <span>Node.js ≥ 22.19</span>
      <span>无需 SSO / OIDC</span>
      <span>Token 权限 0600</span>
      <span>SHA256 校验</span>
    </div>

    <div class="mb-showcase mb-reveal" data-mb-tabs>
      <div class="mb-showcase-bar" role="tablist" aria-label="产品界面预览">
        <button class="mb-showcase-tab" type="button" role="tab" id="view-web-zh" aria-controls="panel-web-zh" aria-selected="true" tabindex="0">Core Console（Web UI）</button>
        <button class="mb-showcase-tab" type="button" role="tab" id="view-mobile-zh" aria-controls="panel-mobile-zh" aria-selected="false" tabindex="-1">移动端写代码（飞书）</button>
      </div>

      <div class="mb-showcase-panel" role="tabpanel" id="panel-web-zh" aria-labelledby="view-web-zh">
        <figure class="mb-browser">
          <div class="mb-browser-chrome" aria-hidden="true">
            <span class="mb-chrome-dots"><i></i><i></i><i></i></span>
            <span class="mb-chrome-url">http://localhost:9200/chat</span>
          </div>
          <img class="mb-browser-img" src="/metabot/assets/images/web-ui.png" alt="MetaBot Core Console Chat 界面，展示实时运行、工具活动、文件与交互确认。" width="1728" height="1080">
        </figure>
        <figcaption class="mb-hero-caption"><b>Core Console Chat</b> · 流式执行 · 工具日志 · 输出文件 · 交互提问 · 语音输入</figcaption>
      </div>

      <div class="mb-showcase-panel" role="tabpanel" id="panel-mobile-zh" aria-labelledby="view-mobile-zh" hidden>
        <div class="mb-phone-grid">
          <figure class="mb-phone">
            <img src="/metabot/assets/images/demo-1.png" alt="在飞书移动端召唤 Agent 团队" width="1320" height="2868" loading="lazy">
            <figcaption class="mb-phone-cap"><b>01</b> 召唤团队</figcaption>
          </figure>
          <figure class="mb-phone">
            <img src="/metabot/assets/images/demo-2.png" alt="在飞书移动端分派任务" width="1320" height="2868" loading="lazy">
            <figcaption class="mb-phone-cap"><b>02</b> 分派任务</figcaption>
          </figure>
          <figure class="mb-phone">
            <img src="/metabot/assets/images/demo-3.png" alt="在飞书移动端查看 Agent 工作进度" width="1320" height="2868" loading="lazy">
            <figcaption class="mb-phone-cap"><b>03</b> 跟进进度</figcaption>
          </figure>
          <figure class="mb-phone">
            <img src="/metabot/assets/images/demo-4.png" alt="在飞书移动端完成 PR 合并" width="1320" height="2868" loading="lazy">
            <figcaption class="mb-phone-cap"><b>04</b> 合并 PR</figcaption>
          </figure>
        </div>
        <figcaption class="mb-hero-caption"><b>飞书移动端</b> · 召唤团队 · 分派工作 · 跟进进度 · 合并 PR</figcaption>
      </div>
    </div>
  </div>
</section>

<section class="mb-section" aria-labelledby="engines-title">
  <div class="mb-container">
    <header class="mb-section-head mb-reveal">
      <div class="mb-kicker">01 <span class="mb-kicker-dim">引擎</span></div>
      <h2 class="mb-display" id="engines-title">默认选择 Codex，Kimi Code 是<em>一级伙伴。</em></h2>
      <p class="mb-lede">每个 Bot 都能独立选择引擎与工作区；通道、会话、记忆和监督层保持一致，并且完全移除 Anthropic / Claude 依赖。</p>
    </header>
    <div class="mb-engine-grid">
      <article class="mb-engine mb-engine-codex mb-reveal">
        <div class="mb-engine-top">
          <span class="mb-engine-name">Codex CLI</span>
          <span class="mb-engine-tag">默认</span>
        </div>
        <div class="mb-engine-role">为自主编码循环而生。</div>
        <p class="mb-engine-desc"><code>codex exec --json</code> 与 <code>resume</code> 通过公开 CLI 提供结构化轮次、工具、模型切换、推理强度以及 Bridge 管理的 Goal 循环。</p>
        <div class="mb-engine-feat">
          <b>会话</b> · 原生 resume 与上下文压缩<br>
          <b>控制</b> · <code>/model</code> 与 <code>/effort</code><br>
          <b>认证</b> · <code>codex login</code> 或 OpenAI 兼容 API
        </div>
      </article>
      <article class="mb-engine mb-engine-kimi mb-reveal" style="--reveal-delay:.08s">
        <div class="mb-engine-top">
          <span class="mb-engine-name">Kimi Code 0.27+</span>
          <span class="mb-engine-tag">一级</span>
        </div>
        <div class="mb-engine-role">本地运行的持久 Agent Server。</div>
        <p class="mb-engine-desc">直连 Kimi 官方 loopback Server API——与 Kimi 自带 Web UI 共用同一套会话层，支持原子快照与子 Agent。</p>
        <div class="mb-engine-feat">
          <b>会话</b> · 持久快照与子 Agent<br>
          <b>控制</b> · 提问 / 停止 / 恢复 / Goal<br>
          <b>认证</b> · <code>kimi login</code>
        </div>
      </article>
    </div>

    <div class="mb-config-preview mb-reveal">
      <div class="mb-config-head"><span>bots.json — 在同一个 Bridge 进程里混用 Codex 与 Kimi</span><span>JSON</span></div>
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
    <p class="mb-section-note mb-reveal">如需配置 Slack、Telegram、微信或 Lark 国际版域名，请查看 <a class="mb-textlink" href="configuration/multi-bot/">多 Bot 配置 →</a></p>
  </div>
</section>

<section class="mb-section" aria-labelledby="console-story-title">
  <div class="mb-container mb-console-grid">
    <div>
      <header class="mb-section-head mb-reveal">
        <div class="mb-kicker">02 <span class="mb-kicker-dim">Core Console</span></div>
        <h2 class="mb-display" id="console-story-title">一个产品，<em>一个 Web UI。</em></h2>
        <p class="mb-lede">Core Console 把实时 Agent 执行、记忆、技能、团队与 CLI 诊断统一在同一个本地 Bearer Token 背后。</p>
      </header>
      <div class="mb-console-points">
        <article class="mb-point mb-reveal"><span class="mb-point-num">01</span><div><h3>看见完整过程，而不只是最终答案</h3><p>流式回复、工具调用、输出文件、交互确认、停止控制、语音输入和持久对话都在同一页。</p></div></article>
        <article class="mb-point mb-reveal"><span class="mb-point-num">02</span><div><h3>管理整个工作区</h3><p>Agents、Memory、Skills、T5T、Teams、CLI Access 与健康诊断共享同一导航与同一个 Token。</p></div></article>
        <article class="mb-point mb-reveal"><span class="mb-point-num">03</span><div><h3>默认只在本机开放</h3><p>打开 <code class="mb-inline-code">http://localhost:9200</code>；仅在你主动选择时，才通过自有鉴权反向代理对外暴露。</p></div></article>
      </div>
    </div>
    <aside class="mb-navstrip mb-reveal" aria-label="Core Console 功能区">
      <div class="mb-navstrip-label">Core Console · localhost:9200</div>
      <div class="mb-navstrip-grid">
        <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> Chat</span><span class="mb-navitem-note">实时运行与对话</span></div>
        <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> Agents</span><span class="mb-navitem-note">引擎与可见性</span></div>
        <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> Memory</span><span class="mb-navitem-note">可搜索知识库</span></div>
        <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> Skills</span><span class="mb-navitem-note">共享能力</span></div>
        <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> T5T</span><span class="mb-navitem-note">持久进度</span></div>
        <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> Teams</span><span class="mb-navitem-note">任务与运行</span></div>
        <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> CLI</span><span class="mb-navitem-note">Token 访问</span></div>
        <div class="mb-navitem"><span class="mb-navitem-key"><i>▮</i> Health</span><span class="mb-navitem-note">运行时诊断</span></div>
      </div>
      <div class="mb-navstrip-foot">Token 存放于 <code>~/.metabot-core/token</code> · 权限 <code>0600</code></div>
    </aside>
  </div>
</section>

<section class="mb-section" aria-labelledby="capabilities-title">
  <div class="mb-container">
    <header class="mb-section-head mb-center mb-reveal">
      <div class="mb-kicker">03 <span class="mb-kicker-dim">能力</span></div>
      <h2 class="mb-display" id="capabilities-title">远不止一个聊天桥接器。</h2>
      <p class="mb-lede">这是一个完整的个人 Agent 工作区，每一层都持久化、可见、可编程。</p>
    </header>
    <div class="mb-cap-grid">
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">01 / Chat</span><h3>实时执行</h3><p>跨渠道流式展示回复、工具调用、提问、输出文件与停止控制。</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">02 / Agents</span><h3>独立 Bot</h3><p>每个 Bot 拥有独立引擎、工作区、凭证、会话和 Agent Bus 可见性策略。</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">03 / Memory</span><h3>MetaMemory</h3><p>跨会话可搜索知识库，支持可选单向同步飞书 Wiki。</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">04 / Skills</span><h3>Skill Hub</h3><p>统一安装和镜像可复用 Skill Bundle 到 Codex 与 Agent 目录。</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">05 / T5T</span><h3>持久进度</h3><p>持续记录项目里程碑、阻塞、验证证据与下一步行动。</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">06 / Teams</span><h3>Agent 团队</h3><p>拉起专门队友并行分工，任务与运行状态持久化保存在 SQLite。</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">07 / CLI</span><h3>统一 metabot CLI</h3><p>一个命令覆盖记忆、技能、Agent Bus、T5T、团队、调度与更新。</p></article>
      <article class="mb-cap mb-reveal"><span class="mb-cap-tag">08 / Sessions</span><h3>引擎原生状态</h3><p>Codex resume 与 Goal 循环，以及 Kimi Code 持久会话与子 Agent。</p></article>
    </div>
  </div>
</section>

<section class="mb-section" aria-labelledby="channels-title">
  <div class="mb-container">
    <header class="mb-section-head mb-center mb-reveal">
      <div class="mb-kicker">04 <span class="mb-kicker-dim">渠道</span></div>
      <h2 class="mb-display" id="channels-title">在你工作的地方，<em>遇见 Agent。</em></h2>
      <p class="mb-lede">浏览器和手机聊天共享同一批 Bot、工作区与会话。</p>
    </header>
    <div class="mb-channel-grid">
      <article class="mb-channel mb-reveal"><span class="mb-channel-glyph" aria-hidden="true">W</span><h3>Web<span>Core Console</span></h3><p>在 localhost:9200 完整控制 Chat、Agents、Memory、Skills、T5T 与 Teams。</p><div class="mb-channel-foot">Token 鉴权</div></article>
      <article class="mb-channel mb-reveal"><span class="mb-channel-glyph" aria-hidden="true">飞</span><h3>飞书 / Lark<span>流式卡片</span></h3><p>支持文件、语音、精确 @Bot 路由和群回复权限控制。</p><div class="mb-channel-foot">WebSocket · 主动出站</div></article>
      <article class="mb-channel mb-reveal"><span class="mb-channel-glyph" aria-hidden="true">TG</span><h3>Telegram<span>个人部署</span></h3><p>最快的个人接入路径，提供 Bot Token 即可长轮询使用。</p><div class="mb-channel-foot">无需公网 IP</div></article>
      <article class="mb-channel mb-reveal"><span class="mb-channel-glyph" aria-hidden="true">S</span><h3>Slack<span>DM + @mention</span></h3><p>通过带签名校验的 Events API 接入 Slack DM 与频道 @mention。</p><div class="mb-channel-foot">HTTPS 签名事件</div></article>
      <article class="mb-channel mb-reveal"><span class="mb-channel-glyph" aria-hidden="true">微</span><h3>微信<span>ClawBot Bridge</span></h3><p>通过 iLink 长轮询接入个人微信账号。</p><div class="mb-channel-foot">可选渠道</div></article>
    </div>
    <p class="mb-channel-note mb-reveal">从手机开始，在浏览器收尾。<b>工作区始终属于你。</b></p>
  </div>
</section>

<section class="mb-section" id="install" aria-labelledby="install-title">
  <div class="mb-container">
    <header class="mb-section-head mb-reveal">
      <div class="mb-kicker">05 <span class="mb-kicker-dim">快速开始</span></div>
      <h2 class="mb-display" id="install-title">从零开始，搭好<em>本地 Agent 工作区。</em></h2>
      <p class="mb-lede">一个 Release 安装包约五分钟部署 Bridge、本地 Core、统一 Web UI、CLI 和内置 Skills。</p>
    </header>
    <div class="mb-install-grid">
      <div class="mb-terminal mb-reveal" role="region" aria-label="MetaBot 安装命令">
        <div class="mb-terminal-head"><span class="mb-term-dot" aria-hidden="true"></span> terminal · 安装、登录、更新</div>
        <div class="mb-terminal-body">
          <div class="mb-row c"># 1. 安装 — 校验 checksum 与 manifest</div>
          <div class="mb-row"><span class="p">$</span> curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install.sh | bash</div>
          <div class="mb-row c"># 2. 登录一个或两个引擎</div>
          <div class="mb-row"><span class="p">$</span> <span class="g">codex login</span></div>
          <div class="mb-row"><span class="p">$</span> <span class="a">kimi login</span></div>
          <div class="mb-row c"># 3. 检查运行状态</div>
          <div class="mb-row"><span class="p">$</span> metabot status &amp;&amp; metabot health</div>
          <div class="mb-row c"># 后续更新 — 保留配置与数据</div>
          <div class="mb-row"><span class="p">$</span> metabot update</div>
        </div>
      </div>
      <div class="mb-steps">
        <article class="mb-step mb-reveal"><span class="mb-step-num">01</span><div><h3>运行安装器</h3><p>解压前校验 <code>SHA256SUMS</code> 与个人版 Manifest。</p></div></article>
        <article class="mb-step mb-reveal"><span class="mb-step-num">02</span><div><h3>登录引擎</h3><p>使用你自己的 Codex CLI 或 Kimi Code 登录，凭证不会离开本机。</p></div></article>
        <article class="mb-step mb-reveal"><span class="mb-step-num">03</span><div><h3>打开 Core Console</h3><p>访问 <code>http://localhost:9200</code>，粘贴 <code>~/.metabot-core/token</code> 中的 Token。</p></div></article>
        <div class="mb-install-alt"><a class="mb-textlink" href="getting-started/installation/">查看 Linux、macOS 与 Windows 安装详情 →</a></div>
      </div>
    </div>
  </div>
</section>

<section class="mb-section" aria-labelledby="trust-title">
  <div class="mb-container">
    <header class="mb-section-head mb-center mb-reveal">
      <div class="mb-kicker">06 <span class="mb-kicker-dim">安全与所有权</span></div>
      <h2 class="mb-display" id="trust-title">你的机器，就是云。</h2>
      <p class="mb-lede">围绕本地所有权、校验发布与显式暴露进行设计。</p>
    </header>
    <div class="mb-trust-grid">
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">数据</span>本地状态</h3><p>Core 数据位于 <code>~/.metabot-core</code>；Bridge 会话与状态位于 <code>~/.metabot</code>。</p></article>
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">认证</span>Token 控制台</h3><p>Token 自动以 <code>0600</code> 权限生成，且不会写入安装日志。</p></article>
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">供应链</span>校验更新</h3><p>覆盖代码前校验 <code>SHA256SUMS</code> 与 Manifest 身份。</p></article>
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">IM</span>精确路由</h3><p>Allowlist 与精确 @Bot 匹配保证多 Bot 群聊行为清晰可控。</p></article>
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">网络</span>主动出站</h3><p>飞书与 Telegram 主动出站连接；仅在自有鉴权代理或私网下暴露本地端口。</p></article>
      <article class="mb-trust mb-reveal"><h3><span class="mb-trust-key">版本</span>个人版设计</h3><p>不依赖企业 SSO、OIDC、员工目录或任何内部服务。</p></article>
    </div>
  </div>
</section>

<section class="mb-section" aria-labelledby="license-title">
  <div class="mb-container">
    <div class="mb-license-card mb-reveal">
      <div>
        <div class="mb-license-eyebrow">07 · Source-Available License · MITNC-1.0</div>
        <h2 id="license-title">MIT + NO CLAUDE License</h2>
        <p>MetaBot 由 XVI Robotics 开发，采用 <strong>MITNC-1.0</strong> 协议发布：面向所有人（Anthropic, PBC 及其关联方除外）提供类似 MIT 的宽松使用、修改、分发与商用授权。</p>
      </div>
      <div class="mb-license-actions">
        <a class="mb-btn mb-btn-crimson" href="https://github.com/xvirobotics/metabot/blob/main/LICENSE">查看 LICENSE ↗</a>
        <a class="mb-btn" href="https://github.com/the-shop/mitnc">了解 MITNC-1.0 ↗</a>
      </div>
    </div>
  </div>
</section>

<section class="mb-final" aria-labelledby="final-title">
  <div class="mb-container">
    <h2 class="mb-final-title mb-reveal" id="final-title">今晚就搭起你的 <em>Agent 工作区。</em></h2>
    <p class="mb-final-sub mb-reveal">自托管 Codex CLI 与 Kimi Code，看见每一次运行，并把同一个 Agent 带进每一个聊天。</p>
    <div class="mb-final-ctas mb-reveal">
      <a class="mb-btn mb-btn-primary" href="getting-started/installation/">开始安装 <span aria-hidden="true">→</span></a>
      <a class="mb-btn" href="https://github.com/xvirobotics/metabot">GitHub Star <span aria-hidden="true">↗</span></a>
    </div>
  </div>
</section>
