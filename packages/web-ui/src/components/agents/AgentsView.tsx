/* ============================================================
   AgentsView — /agents (redesign §5.6): owner rail + full-width
   registry table. Read-only (register / visibility stay CLI-only
   until v2). Presentational — the route owns fetching.
   ============================================================ */

import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Bot, Check, Copy, MessageSquare } from 'lucide-react';
import type { AgentSummary } from '../../lib/api';
import { formatAbsolute, formatRelative } from '../../lib/format';
import { Badge, Button, EmptyState, useToast } from '../../ui';
import { agentChatHref, agentRef, bucketByOwner, selectGroup, type OwnerGroup } from './agent-utils';
import styles from './AgentsView.module.css';

/** Verified against packages/cli/src/agents.ts: registration is CLI-only. */
export const AGENT_REGISTER_COMMAND_HINT = 'metabot agents register --url <bot-url>';

function CopyRefButton({ botName }: { botName: string }) {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    const ref = agentRef(botName);
    try {
      await navigator.clipboard.writeText(ref);
      setCopied(true);
      toast({ title: `Copied ${ref} — paste it in chat to mention this agent.`, variant: 'success' });
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
      toast({ title: `Copy failed — the reference is ${ref}.`, variant: 'error' });
    }
  };

  return (
    <Button variant="ghost" size="sm" onClick={copy} aria-label={`Copy reference for ${botName}`}>
      {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
      {copied ? 'Copied' : 'Copy ref'}
    </Button>
  );
}

function AgentRow({ agent, owner }: { agent: AgentSummary; owner: string }) {
  const nav = useNavigate();
  return (
    <tr className={styles.row}>
      <td className={styles.cellName}>
        <div className={styles.nameLine}>
          <span className={styles.botName}>{agent.botName}</span>
          <Badge tone="outline">{owner}</Badge>
        </div>
        {agent.description ? <div className={styles.desc}>{agent.description}</div> : null}
      </td>
      <td className={styles.cellUrl} title={agent.url}>
        <code>{agent.url}</code>
      </td>
      <td className={styles.cellTime} title={formatAbsolute(agent.lastSeenAt)}>
        {formatRelative(agent.lastSeenAt)}
      </td>
      <td>
        <Badge tone={agent.visible ? 'success' : 'outline'} dot>
          {agent.visible ? 'visible' : 'hidden'}
        </Badge>
      </td>
      <td className={styles.cellActions}>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => nav(agentChatHref(agent.botName))}
          aria-label={`Chat with ${agent.botName}`}
        >
          <MessageSquare size={14} aria-hidden />
          Chat
        </Button>
        <CopyRefButton botName={agent.botName} />
      </td>
    </tr>
  );
}

function AgentsTable({ group }: { group: OwnerGroup }) {
  return (
    <div className={styles.tableScroll}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>Agent</th>
            <th>URL</th>
            <th>Last seen</th>
            <th>Visibility</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {group.agents.map((a) => (
            <AgentRow key={a.botName} agent={a} owner={group.owner} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AgentsEmpty() {
  const { toast } = useToast();
  const copyRegister = async () => {
    try {
      await navigator.clipboard.writeText(AGENT_REGISTER_COMMAND_HINT);
      toast({ title: 'Register command copied — run it from the bot host.', variant: 'success' });
    } catch {
      toast({ title: 'Copy failed — type the command manually in a terminal.', variant: 'error' });
    }
  };
  return (
    <EmptyState
      icon={<Bot size={24} aria-hidden />}
      title="No agents registered"
      description="Agents are bots reachable over the agent bus. Registering a bot is CLI-only — run the register command on its host and it appears here."
      action={<Button onClick={copyRegister}>Copy register command</Button>}
    />
  );
}

export function AgentsView({ agents }: { agents: AgentSummary[] }) {
  const [params, setParams] = useSearchParams();
  const groups = useMemo(() => bucketByOwner(agents), [agents]);
  const selected = selectGroup(groups, params.get('owner'));

  if (agents.length === 0) return <AgentsEmpty />;

  return (
    <div className={styles.layout}>
      <nav className={styles.rail} aria-label="Owners">
        <p className={styles.eyebrow}>
          Owners
        </p>
        <ul className={styles.ownerList}>
          {groups.map((g) => {
            const active = g.owner === selected?.owner;
            return (
              <li key={g.owner}>
                <button
                  type="button"
                  className={styles.ownerButton}
                  aria-current={active ? 'true' : undefined}
                  onClick={() => setParams({ owner: g.owner }, { replace: true })}
                >
                  <span className={styles.ownerName}>{g.owner}</span>
                  <span className={styles.ownerCount}>{g.agents.length}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <p className={styles.railNote}>
          Registered bot agents reachable over the agent bus, grouped by owner. Registration and
          visibility changes are CLI-only for now.
        </p>
      </nav>

      <div className={styles.content}>
        {selected ? (
          <>
            <h2 className={styles.groupTitle}>
              {selected.owner}
              <span className={styles.groupCount}>{selected.agents.length}</span>
            </h2>
            <AgentsTable group={selected} />
          </>
        ) : null}
      </div>
    </div>
  );
}
