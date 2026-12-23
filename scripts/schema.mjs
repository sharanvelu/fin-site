/**
 * The site's database schema as idempotent DDL, shared by
 * `npm run db:setup` (scripts/db-setup.mjs) and the registry tests (which
 * apply it to an in-process PGlite database).
 */

/** Feedback, admin-panel users, and their sessions. */
export const CORE_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS feedback (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    type TEXT NOT NULL CHECK (
      type IN ('feedback', 'issue', 'feature-request', 'proposing-change')
    ),
    title TEXT NOT NULL,
    name TEXT,
    email TEXT,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'new' CHECK (
      status IN ('new', 'in-review', 'planned', 'in-progress', 'resolved', 'closed')
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS feedback_type_created_idx
    ON feedback (type, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS users (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    issuer TEXT NOT NULL,
    subject TEXT NOT NULL,
    email TEXT,
    name TEXT,
    role TEXT NOT NULL DEFAULT 'member' CHECK (
      role IN ('admin', 'editor', 'member')
    ),
    disabled BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_login_at TIMESTAMPTZ,
    UNIQUE (issuer, subject)
  )`,
  `CREATE INDEX IF NOT EXISTS users_email_idx ON users (lower(email))`,
  `CREATE TABLE IF NOT EXISTS admin_sessions (
    token_hash TEXT PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS admin_sessions_expires_idx
    ON admin_sessions (expires_at)`,
];

/**
 * The plug registry: plugs, their immutable published versions, the API
 * clients that publish them (GitHub Actions), and the audit trail of every
 * private-API call and registry admin action. Versions order numerically by
 * (version_base, version_revision) — 8.12.2 < 8.12.2-1 < 8.12.3 — mirroring
 * fin-plugs' scripts/plug_versions.py.
 */
export const REGISTRY_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS plugs (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    type TEXT NOT NULL CHECK (type IN ('APP', 'ASSET', 'GLOBAL')),
    description TEXT NOT NULL,
    commands TEXT[] NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS api_clients (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id TEXT NOT NULL UNIQUE,
    secret_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at TIMESTAMPTZ,
    last_used_ip TEXT,
    revoked_at TIMESTAMPTZ
  )`,
  `CREATE TABLE IF NOT EXISTS plug_versions (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    plug_id INTEGER NOT NULL REFERENCES plugs(id) ON DELETE CASCADE,
    version TEXT NOT NULL,
    version_base INTEGER[] NOT NULL,
    version_revision INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published')),
    type TEXT NOT NULL CHECK (type IN ('APP', 'ASSET', 'GLOBAL')),
    description TEXT NOT NULL,
    commands TEXT[] NOT NULL DEFAULT '{}',
    object_key TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    published_by INTEGER REFERENCES api_clients(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    published_at TIMESTAMPTZ,
    yanked_at TIMESTAMPTZ,
    yank_reason TEXT,
    UNIQUE (plug_id, version)
  )`,
  `CREATE INDEX IF NOT EXISTS plug_versions_order_idx
    ON plug_versions (plug_id, version_base DESC, version_revision DESC)`,
  // Per-version docs: the plug's README.md and its generated manifest.json,
  // stored next to the plug file. NULL for versions published without docs.
  `ALTER TABLE plug_versions ADD COLUMN IF NOT EXISTS docs_key TEXT`,
  `ALTER TABLE plug_versions ADD COLUMN IF NOT EXISTS docs_sha256 TEXT`,
  `ALTER TABLE plug_versions ADD COLUMN IF NOT EXISTS docs_size INTEGER`,
  `ALTER TABLE plug_versions ADD COLUMN IF NOT EXISTS manifest_key TEXT`,
  `ALTER TABLE plug_versions ADD COLUMN IF NOT EXISTS manifest_sha256 TEXT`,
  `CREATE TABLE IF NOT EXISTS audit_logs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    actor_type TEXT NOT NULL CHECK (actor_type IN ('client', 'user', 'anonymous')),
    api_client_id INTEGER REFERENCES api_clients(id) ON DELETE SET NULL,
    user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
    actor_label TEXT,
    action TEXT NOT NULL,
    target TEXT,
    outcome TEXT NOT NULL CHECK (outcome IN ('success', 'failure')),
    status_code INTEGER,
    method TEXT,
    path TEXT,
    ip TEXT,
    user_agent TEXT,
    duration_ms INTEGER,
    metadata JSONB
  )`,
  `CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS audit_logs_client_idx
    ON audit_logs (api_client_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS audit_logs_ip_action_idx
    ON audit_logs (ip, action, created_at DESC)`,
];

export const STATEMENTS = [...CORE_STATEMENTS, ...REGISTRY_STATEMENTS];
