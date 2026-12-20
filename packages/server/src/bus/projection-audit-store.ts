import * as crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { Logger } from 'pino';

export interface ProjectionAuditSnapshotInput {
  source: 'agent-teams';
  teamName: string;
  roomId: string;
  mode: 'snapshot';
  readiness: Record<string, unknown>;
  records: Array<Record<string, unknown>>;
}

export interface ProjectionAuditSnapshot extends ProjectionAuditSnapshotInput {
  id: string;
  createdByCredentialId: string;
  createdByOwner: string;
  createdByBot: string;
  createdAt: number;
}

export type ProjectionAuditSnapshotSummary = Omit<ProjectionAuditSnapshot, 'records'>;

interface RawProjectionAuditSnapshot {
  id: string;
  source: 'agent-teams';
  team_name: string;
  room_id: string;
  mode: 'snapshot';
  readiness_json: string;
  records_json?: string;
  created_by_credential_id: string;
  created_by_owner: string;
  created_by_bot: string;
  created_at: number;
}

export class ProjectionAuditStore {
  constructor(
    private readonly db: Database.Database,
    logger: Logger,
  ) {
    this.migrate();
    logger.child({ module: 'projection-audit' }).info('Projection audit store initialized');
  }

  createSnapshot(
    input: ProjectionAuditSnapshotInput,
    creator: {
      credentialId: string;
      owner: string;
      bot: string;
    },
  ): ProjectionAuditSnapshot {
    const id = `bus-proj-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const createdAt = Date.now();
    this.db
      .prepare(
        `
        INSERT INTO bus_projection_audit_snapshots (
          id, source, team_name, room_id, mode, readiness_json, records_json,
          created_by_credential_id, created_by_owner, created_by_bot, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        id,
        input.source,
        input.teamName,
        input.roomId,
        input.mode,
        JSON.stringify(input.readiness),
        JSON.stringify(input.records),
        creator.credentialId,
        creator.owner,
        creator.bot,
        createdAt,
      );
    return this.getSnapshot(id)!;
  }

  listSnapshots(input: {
    credentialId?: string;
    teamName?: string;
    limit?: number;
  }): ProjectionAuditSnapshotSummary[] {
    const limit = clampLimit(input.limit);
    const where: string[] = [];
    const params: unknown[] = [];
    if (input.credentialId) {
      where.push('created_by_credential_id = ?');
      params.push(input.credentialId);
    }
    if (input.teamName) {
      where.push('team_name = ?');
      params.push(input.teamName);
    }
    params.push(limit);
    const rows = this.db
      .prepare(
        `
        SELECT id, source, team_name, room_id, mode, readiness_json,
               created_by_credential_id, created_by_owner, created_by_bot, created_at
        FROM bus_projection_audit_snapshots
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY created_at DESC
        LIMIT ?
      `,
      )
      .all(...params) as RawProjectionAuditSnapshot[];
    return rows.map((row) => this.rowToSummary(row));
  }

  getSnapshot(id: string): ProjectionAuditSnapshot | undefined {
    const row = this.db
      .prepare(
        `
        SELECT *
        FROM bus_projection_audit_snapshots
        WHERE id = ?
      `,
      )
      .get(id) as RawProjectionAuditSnapshot | undefined;
    return row ? this.rowToSnapshot(row) : undefined;
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS bus_projection_audit_snapshots (
        id TEXT PRIMARY KEY,
        source TEXT NOT NULL,
        team_name TEXT NOT NULL,
        room_id TEXT NOT NULL,
        mode TEXT NOT NULL,
        readiness_json TEXT NOT NULL,
        records_json TEXT NOT NULL,
        created_by_credential_id TEXT NOT NULL,
        created_by_owner TEXT NOT NULL,
        created_by_bot TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_bus_projection_audit_creator
        ON bus_projection_audit_snapshots(created_by_credential_id, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_bus_projection_audit_team
        ON bus_projection_audit_snapshots(team_name, created_at DESC);
    `);
  }

  private rowToSnapshot(row: RawProjectionAuditSnapshot): ProjectionAuditSnapshot {
    return {
      ...this.rowToSummary(row),
      records: parseJsonArray(row.records_json),
    };
  }

  private rowToSummary(row: RawProjectionAuditSnapshot): ProjectionAuditSnapshotSummary {
    return {
      id: row.id,
      source: row.source,
      teamName: row.team_name,
      roomId: row.room_id,
      mode: row.mode,
      readiness: parseJsonObject(row.readiness_json),
      createdByCredentialId: row.created_by_credential_id,
      createdByOwner: row.created_by_owner,
      createdByBot: row.created_by_bot,
      createdAt: row.created_at,
    };
  }
}

function clampLimit(limit: number | undefined): number {
  if (!Number.isFinite(limit)) return 20;
  return Math.min(Math.max(Math.floor(limit || 20), 1), 200);
}

function parseJsonObject(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function parseJsonArray(value = '[]'): Array<Record<string, unknown>> {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as Array<Record<string, unknown>>) : [];
  } catch {
    return [];
  }
}
