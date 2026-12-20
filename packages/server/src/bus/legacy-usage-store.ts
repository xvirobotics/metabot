import type Database from 'better-sqlite3';
import type { Logger } from 'pino';

export const LEGACY_USAGE_SURFACES = ['bus', 'core_chat', 'inbox'] as const;

export const LEGACY_USAGE_ACTIONS = [
  'agents_talk_bus_send',
  'core_chat_inbox_enqueue',
  'inbox_clear',
  'inbox_enqueue',
  'inbox_peek',
  'inbox_poll_empty',
  'inbox_poll_hit',
] as const;
export const LEGACY_USAGE_CATEGORIES = ['user', 'system', 'smoke'] as const;

export type LegacyUsageSurface = (typeof LEGACY_USAGE_SURFACES)[number];
export type LegacyUsageAction = (typeof LEGACY_USAGE_ACTIONS)[number];
export type LegacyUsageCategory = (typeof LEGACY_USAGE_CATEGORIES)[number];

export interface LegacyUsageRow {
  day: string;
  hour?: string;
  surface: LegacyUsageSurface;
  action: LegacyUsageAction;
  count: number;
  updatedAt: string;
}

export interface LegacyUsageCategoryRow extends LegacyUsageRow {
  category: LegacyUsageCategory;
}

interface RawLegacyUsageRow {
  day: string;
  hour?: string;
  surface: LegacyUsageSurface;
  action: LegacyUsageAction;
  count: number;
  updated_at: string;
}

interface RawLegacyUsageCategoryRow extends RawLegacyUsageRow {
  category: LegacyUsageCategory;
}

/**
 * Aggregate-only usage telemetry for legacy cleanup decisions.
 *
 * This intentionally stores no prompt/body text, chat ids, agent names,
 * credential ids, owners, tokens, room ids, run ids, or hidden-agent details.
 */
export class LegacyUsageStore {
  private db: Database.Database;
  private logger: Logger;

  constructor(db: Database.Database, logger: Logger) {
    this.db = db;
    this.logger = logger;
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS legacy_usage_daily (
        day         TEXT NOT NULL,
        surface     TEXT NOT NULL,
        action      TEXT NOT NULL,
        count       INTEGER NOT NULL DEFAULT 0,
        updated_at  TEXT NOT NULL,
        PRIMARY KEY(day, surface, action)
      );

      CREATE INDEX IF NOT EXISTS legacy_usage_daily_day
        ON legacy_usage_daily(day);

      CREATE TABLE IF NOT EXISTS legacy_usage_daily_by_category (
        day         TEXT NOT NULL,
        surface     TEXT NOT NULL,
        action      TEXT NOT NULL,
        category    TEXT NOT NULL,
        count       INTEGER NOT NULL DEFAULT 0,
        updated_at  TEXT NOT NULL,
        PRIMARY KEY(day, surface, action, category)
      );

      CREATE INDEX IF NOT EXISTS legacy_usage_daily_by_category_day
        ON legacy_usage_daily_by_category(day);

      CREATE TABLE IF NOT EXISTS legacy_usage_hourly (
        hour        TEXT NOT NULL,
        day         TEXT NOT NULL,
        surface     TEXT NOT NULL,
        action      TEXT NOT NULL,
        count       INTEGER NOT NULL DEFAULT 0,
        updated_at  TEXT NOT NULL,
        PRIMARY KEY(hour, surface, action)
      );

      CREATE INDEX IF NOT EXISTS legacy_usage_hourly_hour
        ON legacy_usage_hourly(hour);

      CREATE TABLE IF NOT EXISTS legacy_usage_hourly_by_category (
        hour        TEXT NOT NULL,
        day         TEXT NOT NULL,
        surface     TEXT NOT NULL,
        action      TEXT NOT NULL,
        category    TEXT NOT NULL,
        count       INTEGER NOT NULL DEFAULT 0,
        updated_at  TEXT NOT NULL,
        PRIMARY KEY(hour, surface, action, category)
      );

      CREATE INDEX IF NOT EXISTS legacy_usage_hourly_by_category_hour
        ON legacy_usage_hourly_by_category(hour);
    `);
  }

  record(
    surface: LegacyUsageSurface,
    action: LegacyUsageAction,
    category: LegacyUsageCategory = 'user',
    at: Date = new Date(),
  ): void {
    const day = at.toISOString().slice(0, 10);
    const hour = at.toISOString().slice(0, 13);
    const updatedAt = at.toISOString();
    try {
      const safeCategory: LegacyUsageCategory = LEGACY_USAGE_CATEGORIES.includes(category) ? category : 'user';
      this.db.prepare(`
        INSERT INTO legacy_usage_daily (day, surface, action, count, updated_at)
        VALUES (?, ?, ?, 1, ?)
        ON CONFLICT(day, surface, action) DO UPDATE SET
          count = count + 1,
          updated_at = excluded.updated_at
      `).run(day, surface, action, updatedAt);
      this.db.prepare(`
        INSERT INTO legacy_usage_daily_by_category (day, surface, action, category, count, updated_at)
        VALUES (?, ?, ?, ?, 1, ?)
        ON CONFLICT(day, surface, action, category) DO UPDATE SET
          count = count + 1,
          updated_at = excluded.updated_at
      `).run(day, surface, action, safeCategory, updatedAt);
      this.db.prepare(`
        INSERT INTO legacy_usage_hourly (hour, day, surface, action, count, updated_at)
        VALUES (?, ?, ?, ?, 1, ?)
        ON CONFLICT(hour, surface, action) DO UPDATE SET
          count = count + 1,
          updated_at = excluded.updated_at
      `).run(hour, day, surface, action, updatedAt);
      this.db.prepare(`
        INSERT INTO legacy_usage_hourly_by_category (hour, day, surface, action, category, count, updated_at)
        VALUES (?, ?, ?, ?, ?, 1, ?)
        ON CONFLICT(hour, surface, action, category) DO UPDATE SET
          count = count + 1,
          updated_at = excluded.updated_at
      `).run(hour, day, surface, action, safeCategory, updatedAt);
    } catch (err) {
      this.logger.warn({ err, surface, action, category }, 'legacy usage telemetry record failed');
    }
  }

  summary(days = 14, now: Date = new Date()): LegacyUsageRow[] {
    const safeDays = Math.max(1, Math.min(366, Math.floor(days)));
    const start = new Date(now);
    start.setUTCDate(start.getUTCDate() - safeDays + 1);
    const startDay = start.toISOString().slice(0, 10);
    const rows = this.db.prepare(`
      SELECT day, surface, action, count, updated_at
        FROM legacy_usage_daily
       WHERE day >= ?
    ORDER BY day DESC, surface ASC, action ASC
    `).all(startDay) as RawLegacyUsageRow[];
    return rows.map((row) => ({
      day: row.day,
      hour: row.hour,
      surface: row.surface,
      action: row.action,
      count: row.count,
      updatedAt: row.updated_at,
    }));
  }

  summaryByCategory(days = 14, now: Date = new Date()): LegacyUsageCategoryRow[] {
    const safeDays = Math.max(1, Math.min(366, Math.floor(days)));
    const start = new Date(now);
    start.setUTCDate(start.getUTCDate() - safeDays + 1);
    const startDay = start.toISOString().slice(0, 10);
    const rows = this.db.prepare(`
      SELECT day, surface, action, category, count, updated_at
        FROM legacy_usage_daily_by_category
       WHERE day >= ?
    ORDER BY day DESC, category ASC, surface ASC, action ASC
    `).all(startDay) as RawLegacyUsageCategoryRow[];
    return rows.map((row) => ({
      day: row.day,
      hour: row.hour,
      surface: row.surface,
      action: row.action,
      category: row.category,
      count: row.count,
      updatedAt: row.updated_at,
    }));
  }

  summaryHours(hours = 24, now: Date = new Date()): LegacyUsageRow[] {
    const safeHours = Math.max(1, Math.min(8784, Math.floor(hours)));
    const start = new Date(now);
    start.setUTCMinutes(0, 0, 0);
    start.setUTCHours(start.getUTCHours() - safeHours + 1);
    const startHour = start.toISOString().slice(0, 13);
    const rows = this.db.prepare(`
      SELECT hour, day, surface, action, count, updated_at
        FROM legacy_usage_hourly
       WHERE hour >= ?
    ORDER BY hour DESC, surface ASC, action ASC
    `).all(startHour) as RawLegacyUsageRow[];
    return rows.map((row) => ({
      hour: row.hour,
      day: row.day,
      surface: row.surface,
      action: row.action,
      count: row.count,
      updatedAt: row.updated_at,
    }));
  }

  summaryHoursByCategory(hours = 24, now: Date = new Date()): LegacyUsageCategoryRow[] {
    const safeHours = Math.max(1, Math.min(8784, Math.floor(hours)));
    const start = new Date(now);
    start.setUTCMinutes(0, 0, 0);
    start.setUTCHours(start.getUTCHours() - safeHours + 1);
    const startHour = start.toISOString().slice(0, 13);
    const rows = this.db.prepare(`
      SELECT hour, day, surface, action, category, count, updated_at
        FROM legacy_usage_hourly_by_category
       WHERE hour >= ?
    ORDER BY hour DESC, category ASC, surface ASC, action ASC
    `).all(startHour) as RawLegacyUsageCategoryRow[];
    return rows.map((row) => ({
      hour: row.hour,
      day: row.day,
      surface: row.surface,
      action: row.action,
      category: row.category,
      count: row.count,
      updatedAt: row.updated_at,
    }));
  }
}
