export type BusActorKind = 'user' | 'agent' | 'system' | 'bridge';
export type BusTargetKind = 'agent' | 'user' | 'room' | 'role';
export type BusDeliveryMode = 'async' | 'wait';

export type BusMessageKind = 'chat' | 'ask' | 'answer' | 'task.assign' | 'task.update' | 'run.event' | 'system';

export interface BusActor {
  kind: BusActorKind;
  ref: string;
  displayName?: string;
}

export interface BusTarget {
  kind: BusTargetKind;
  ref: string;
}

export interface BusEnvelope {
  roomId?: string;
  correlationId?: string;
  from: BusActor;
  to: BusTarget[];
  kind: BusMessageKind;
  text?: string;
  task?: {
    subject?: string;
    description?: string;
    owner?: string;
    status?: 'pending' | 'in_progress' | 'completed' | 'blocked' | 'deleted';
  };
  delivery?: {
    mode: BusDeliveryMode;
    timeoutMs?: number;
  };
  metadata?: Record<string, unknown>;
}

export interface BusRunLease {
  runId: string;
  roomId: string;
  targetAgentRef: string;
  leasedBy: string;
  leasedUntil: string;
  attempt: number;
  heartbeatAt?: string;
}

export interface BusRunInput {
  inputId: string;
  runId: string;
  messageId: string;
  senderRef: string;
  text: string;
  status: 'pending' | 'acked' | 'rejected';
  attempt: number;
  reason: string | null;
  createdAt: string;
  updatedAt: string;
  settledAt: string | null;
}

export type BusEventType =
  | 'message.created'
  | 'run.available'
  | 'run.leased'
  | 'run.heartbeat'
  | 'run.input'
  | 'run.event'
  | 'run.canceled'
  | 'wait.completed'
  | 'wait.pending'
  | 'system';

export interface BusEvent {
  id: string;
  type: BusEventType;
  roomId?: string;
  agentRef?: string;
  correlationId?: string;
  messageId?: string;
  runId?: string;
  payload?: Record<string, unknown>;
  createdAt: string;
}
