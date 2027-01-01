import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export class RulesDatabase {
  readonly raw: Database;

  constructor(path: string) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.raw = new Database(path, { create: true, strict: false });
    this.raw.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    this.migrate();
  }

  private migrate() {
    this.raw.exec(`
      CREATE TABLE IF NOT EXISTS owners (
        id TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS passkeys (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
        label TEXT NOT NULL DEFAULT 'Passkey',
        public_key BLOB NOT NULL,
        counter INTEGER NOT NULL DEFAULT 0,
        transports_json TEXT NOT NULL DEFAULT '[]',
        device_type TEXT,
        backed_up INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        last_used_at TEXT
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
        passkey_id TEXT,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        user_agent TEXT
      );

      CREATE TABLE IF NOT EXISTS invitations (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        used_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS challenges (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        challenge TEXT NOT NULL,
        context_json TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS api_tokens (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        scopes_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        last_used_at TEXT,
        revoked_at TEXT
      );

      CREATE TABLE IF NOT EXISTS feed_tokens (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        last_version INTEGER,
        last_fetched_at TEXT,
        last_ip TEXT,
        created_at TEXT NOT NULL,
        revoked_at TEXT
      );

      CREATE TABLE IF NOT EXISTS draft_rules (
        id TEXT PRIMARY KEY,
        position INTEGER NOT NULL,
        action TEXT NOT NULL CHECK(action IN ('DIRECT', 'PROXY', 'BLOCK')),
        matcher TEXT NOT NULL CHECK(matcher IN ('DOMAIN', 'SUFFIX', 'IP_CIDR', 'GEOSITE', 'GEOIP')),
        value TEXT NOT NULL,
        group_name TEXT NOT NULL DEFAULT '',
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS revisions (
        id TEXT PRIMARY KEY,
        version INTEGER NOT NULL UNIQUE,
        rules_json TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        actor TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        actor TEXT NOT NULL,
        action TEXT NOT NULL,
        resource TEXT NOT NULL,
        resource_id TEXT,
        detail_json TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);

    const cols = this.raw.query<{ name: string }, []>("PRAGMA table_info(draft_rules)").all();
    if (!cols.some((col) => col.name === "group_name")) {
      this.raw.exec("ALTER TABLE draft_rules ADD COLUMN group_name TEXT NOT NULL DEFAULT ''");
    }

    const sessionCols = this.raw.query<{ name: string }, []>("PRAGMA table_info(sessions)").all();
    if (!sessionCols.some((col) => col.name === "passkey_id")) {
      this.raw.exec("ALTER TABLE sessions ADD COLUMN passkey_id TEXT");
    }
  }

  setting<T>(key: string, fallback: T): T {
    const row = this.raw.query<{ value_json: string }, string>("SELECT value_json FROM settings WHERE key = ?").get(key);
    if (!row) return fallback;
    try {
      return JSON.parse(row.value_json) as T;
    } catch {
      return fallback;
    }
  }

  setSetting(key: string, value: unknown) {
    this.raw.query(`
      INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
    `).run(key, JSON.stringify(value), nowIso());
  }

  audit(actor: string, action: string, resource: string, resourceId?: string, detail?: unknown) {
    this.raw.query(`
      INSERT INTO audit_log (actor, action, resource, resource_id, detail_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(actor, action, resource, resourceId ?? null, detail === undefined ? null : JSON.stringify(detail), nowIso());
  }

  close() {
    this.raw.close();
  }
}

export function nowIso() {
  return new Date().toISOString();
}

export function addHours(hours: number) {
  return new Date(Date.now() + hours * 60 * 60 * 1_000).toISOString();
}
