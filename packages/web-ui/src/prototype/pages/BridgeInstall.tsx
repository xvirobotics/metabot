import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import { CodeBlock, PageHero } from '@/components/shared';

const installCommand = 'curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install.sh | bash';
const quickStart = [
  'cd /path/to/project',
  'metabot agent create my-agent --workspace . --adopt --engine codex',
  'metabot agent status my-agent',
  'metabot send my-agent "检查这个项目"',
].join('\n');

const bindFeishu = `bash -c 'read -rsp "飞书 App Secret: " app_secret || exit 1; printf "\\n";
printf "%s" "$app_secret" | metabot agent channel add my-agent feishu --app-id cli_xxx --app-secret-stdin'`;

export default function BridgeInstall() {
  return (
    <div className="mx-auto max-w-[860px] px-4 py-10 sm:px-6">
      <PageHero
        eyebrow="GET STARTED"
        title="安装 MetaBot"
        description="使用已有 Agent，或在自己的机器上运行 Agent。飞书接入可以按需添加。"
      />

      <nav aria-label="安装方式" className="mt-6 grid gap-3 sm:grid-cols-3">
        <Link to="/cli" className="xvi-panel xvi-panel-interactive block p-4">
          <div className="text-[12px] font-medium text-[var(--accent-ink)]">01 · CLI</div>
          <span className="mt-1.5 flex items-center gap-2 text-sm font-medium text-1">
            使用已有 Agent <ArrowRight size={14} className="text-accent" aria-hidden />
          </span>
          <span className="mt-1.5 block text-[12.5px] font-light leading-relaxed text-2">装 MetaBot CLI，配置 Core 令牌。</span>
        </Link>
        <a href="#bridge" className="xvi-panel xvi-panel-interactive block p-4">
          <div className="text-[12px] font-medium text-[var(--accent-ink)]">02 · RUNTIME</div>
          <span className="mt-1.5 flex items-center gap-2 text-sm font-medium text-1">
            自己运行 Agent <ArrowRight size={14} className="text-accent" aria-hidden />
          </span>
          <span className="mt-1.5 block text-[12.5px] font-light leading-relaxed text-2">安装 Bridge，连接 Core 并创建 Agent。</span>
        </a>
        <a href="#feishu" className="xvi-panel xvi-panel-interactive block p-4">
          <div className="text-[12px] font-medium text-[var(--accent-ink)]">03 · FEISHU</div>
          <span className="mt-1.5 flex items-center gap-2 text-sm font-medium text-1">
            让 Agent 接入飞书 <ArrowRight size={14} className="text-accent" aria-hidden />
          </span>
          <span className="mt-1.5 block text-[12.5px] font-light leading-relaxed text-2">准备飞书 Bot，再绑定到 Bridge 上的 Agent。</span>
        </a>
      </nav>

      <section id="bridge" className="mt-8 scroll-mt-24 space-y-6">
        <div className="space-y-2">
          <h2 className="text-xl font-semibold text-1">自己运行 Agent</h2>
          <p className="text-sm leading-6 text-2">Bridge 自带 MetaBot CLI。安装 Bridge 后即可使用 metabot 命令。</p>
        </div>
        <section className="space-y-3">
          <h3 className="text-base font-semibold text-1">1. 安装 Bridge</h3>
          <p className="text-sm leading-6 text-2">
            在能访问 MetaBot Core 的 Linux 或 macOS 主机上准备 Node.js 20+ 和 npm，再执行以下命令。默认无需配置飞书。
          </p>
          <CodeBlock title="Linux / macOS" code={installCommand} />
        </section>

        <section className="space-y-3">
          <h3 className="text-base font-semibold text-1">2. 初始化并连接 Core</h3>
          <p className="text-sm leading-6 text-2">
            到 <Link to="/cli" className="text-accent underline">CLI 接入页</Link>签发 Core 令牌，然后在本机终端运行
            <code className="mx-1">metabot init</code>。已有令牌会自动读取，否则按提示粘贴。初始化完成后会启动 Bridge。
          </p>
          <CodeBlock title="初始化与健康检查" code={'metabot init\nmetabot health'} />
        </section>

        <section className="space-y-3">
          <h3 className="text-base font-semibold text-1">3. 创建 Agent 并发送一条任务</h3>
          <p className="text-sm leading-6 text-2">
            先安装并登录要使用的引擎。以下以 Codex 为例，将第一行替换为实际项目路径。
            <code className="mx-1">--adopt</code>允许 Agent 使用已有项目目录。状态显示
            <code className="mx-1">online</code>后即可发送任务。
          </p>
          <CodeBlock title="项目目录" code={quickStart} />
        </section>

      </section>

      <section id="feishu" className="mt-10 scroll-mt-24 space-y-6">
        <div className="space-y-2">
          <h2 className="text-xl font-semibold text-1">让 Agent 接入飞书</h2>
          <p className="text-sm leading-6 text-2">
            有可用的飞书 Bot 时，可以直接使用现有应用的凭据。新建 Bot 推荐用 lark-cli 发起飞书应用创建。
          </p>
        </div>

        <section className="space-y-3">
          <h3 className="text-base font-semibold text-1">1. 创建飞书应用</h3>
          <CodeBlock title="新建应用" code={'npm install -g @larksuite/cli\nlark-cli config init --new'} />
          <p className="text-sm leading-6 text-2">
            按提示在浏览器中完成创建。也可以在
            <a href="https://open.feishu.cn/app" className="mx-1 text-accent underline">飞书开放平台</a>
            手动创建企业自建应用。确认已添加机器人能力，并在「凭证与基础信息」里记下 App ID 和 App Secret。
          </p>
          <p className="text-sm leading-6 text-2">
            在「权限管理」确认应用有消息读写权限（<code>im:message</code>、<code>im:message:readonly</code>）。
            如需回传图片和文件，开通 <code>im:resource</code>。群聊信息读取使用 <code>im:chat:readonly</code>。
          </p>
        </section>

        <section className="space-y-3">
          <h3 className="text-base font-semibold text-1">2. 创建 Agent 并绑定 Bot</h3>
          <p className="text-sm leading-6 text-2">
            按上面的 <a href="#bridge" className="text-accent underline">Bridge 步骤</a>安装和创建 Agent。
            将下面的 my-agent 和 cli_xxx 替换为实际名称和 App ID，再按提示粘贴 App Secret。
          </p>
          <CodeBlock title="绑定飞书渠道" code={bindFeishu} />
        </section>

        <section className="space-y-3">
          <h3 className="text-base font-semibold text-1">3. 订阅消息并验证</h3>
          <p className="text-sm leading-6 text-2">
            Bridge 连接后，在飞书开放平台的「事件与回调」中选择长连接，订阅
            <code className="mx-1">im.message.receive_v1</code>。
            发布应用后，在飞书中打开 Bot 私聊并发一条消息，确认 Agent 能回复。
          </p>
        </section>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="text-xl font-semibold text-1">更新 Bridge</h2>
        <p className="text-sm leading-6 text-2">在 Bridge 主机上运行以下命令。更新会重启运行中的 Bridge。</p>
        <CodeBlock title="更新到最新版本" code="metabot update" />
      </section>
    </div>
  );
}
