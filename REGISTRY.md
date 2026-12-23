# Plug registry

The site also hosts the **plug registry** behind `fin plugs search`,
`install` and `update`: plug metadata in NeonDB (the same database as feedback
and the admin panel), plug files in **Neon Object Storage** (S3-compatible),
a public read API for the CLI, a private publish API for
[fin-plugs](https://github.com/sharanvelu/fin-plugs)' release workflow, and
registry pages in the admin panel.

```
fin-plugs master ──(scripts/publish_plugs.py, API client)──► POST /api/v1/plugs/{name}/versions
                                                                 ├► NeonDB: plugs, plug_versions, audit_logs
                                                                 └► Neon Object Storage: plugs/{name}/{version}/{name}.py
                                                                                         (+ README.md, manifest.json)
fin plugs search|install|update ──► GET /api/v1/plugs/… ──► the plug source as JSON (…/source)
editors / admins ──(OIDC)──► /ap/plugs, /ap/clients, /ap/audit
```

## Public API (no auth, CDN-cacheable)

| Endpoint                                                       | Returns                                                                                                                                                                                         |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/plugs?q=&type=`                                   | `{plugs: [{name, type, description, commands, latest_version, updated_at}]}` — plugs with an installable version; `q` matches name/description, `type` filters                                  |
| `GET /api/v1/plugs/{name}`                                     | the plug plus `versions: [{version, published_at, sha256, size, yanked, source_url, file_url, download_url}]`, newest first (`?include_yanked=1` adds yanked ones)                              |
| `GET /api/v1/plugs/{name}/versions`                            | `{name, latest_version, versions}`                                                                                                                                                              |
| `GET /api/v1/plugs/{name}/versions/{version\|latest}`          | `{name, version, type, description, commands, sha256, size, published_at, yanked, yank_reason, file, source_url, file_url, download_url}`                                                       |
| `GET /api/v1/plugs/{name}/versions/{version\|latest}/source`   | `{name, version, sha256, size, source}` (JSON); an exact version is `immutable`-cached, `latest` is a `302` to it                                                                               |
| `GET /api/v1/plugs/{name}/versions/{version\|latest}/file`     | the plug file itself (inline `text/plain`), from this origin; an exact version is `immutable`-cached, `latest` is a `302` to it; `X-Plug-Version` / `X-Plug-Sha256` headers                     |
| `GET /api/v1/plugs/{name}/versions/{version\|latest}/download` | `302` to a presigned object URL (`REGISTRY_DOWNLOAD_TTL_SECONDS`); `X-Plug-Version` / `X-Plug-Sha256` headers                                                                                   |
| `GET /api/v1/plugs/{name}/versions/{version\|latest}/docs`     | `{name, version, title, summary, markdown, manifest, docs_sha256, manifest_sha256}`; an exact version is `immutable`-cached, `latest` is a `302` to it; `404 no_docs` when the version has none |

Errors are `{"error": {"code", "message", "details?"}}` with a matching
status. Versions order like fin-plugs' `scripts/plug_versions.py`:
`8.12.2 < 8.12.2-1 < 8.12.3`. A **yanked** version leaves lists and `latest`,
but an exact version still resolves, so pinned installs keep working. Clients
should check the downloaded file against `sha256`. Version responses carry `source_url`, `file_url` and `download_url`,
plus `docs_sha256` and `docs_url` (both `null` for a version published
without docs).
Clients should use `source_url`: it returns the source inside JSON from the
registry's own origin. Corporate proxies block the object store's host that
`download_url` redirects to, and TLS-inspecting proxies (e.g. Zscaler's Cloud
Sandbox) hold back file downloads like `/file` for minutes of analysis, but
they pass API JSON straight through. The registry verifies each stored file
against its recorded sha256 before serving it, and the CDN caches it, so
storage is read about once per version.

## Private API: publishing

`POST /api/v1/plugs/{name}/versions`, authenticated with HTTP Basic
`client_id:client_secret` (an API client created at `/ap/clients`), with a
`multipart/form-data` body:

| Field         |                                                                                 |
| ------------- | ------------------------------------------------------------------------------- |
| `version`     | dotted numbers + optional `-N` revision; must equal the file's `version = "…"`  |
| `type`        | `APP` \| `ASSET` \| `GLOBAL`                                                    |
| `description` | 1–500 characters                                                                |
| `commands`    | JSON array of command names (or repeated fields)                                |
| `sha256`      | optional; must match the file                                                   |
| `backfill`    | optional `true`/`false`; `true` allows a version below the newest published one |
| `file`        | `<name>.py`, declaring `name = "<name>"`                                        |
| `docs`        | optional `README.md` (≤ 256 KiB); requires `manifest`                           |
| `manifest`    | optional `manifest.json` (≤ 64 KiB), generated from the plug; requires `docs`   |

`201` published · `200` the identical version is already published
(idempotent) · `400` invalid · `401` bad credentials · `409` the version
exists with different bytes, or is lower than the newest published one
(without `backfill`) · `429` rate-limited.

**Docs** are the plug's `README.md` and a `manifest.json` that fin-plugs'
`scripts/plug_manifest.py` generates by loading the plug through fincli. They
are stored next to the file (`plugs/{name}/{version}/README.md`,
`…/manifest.json`) and are **immutable with the version**: a re-publish is
`200` only when both the file and the README match what was published, and
`409` otherwise, including adding docs to a version published without them.
The manifest is derived from the file, so it is not compared: the copy stored
at first publish stays. Checks:

- README: valid UTF-8, starts with a `---` frontmatter holding `title` (≤ 100
  chars) and `summary` (≤ 500), every code fence closed, no raw HTML outside
  code (write placeholders like `<name>` in backticks).
- Manifest (schema 1): `name` and `version` equal the upload's, `type`, and
  `env[] {name, required, default, choices, type, description}`,
  `commands[] {name, help, aliases}`, `containers[] {service, container_name,
image, ports, volumes, web_port, workdir_mount}`. Unknown keys are ignored.

A publish that creates a version revalidates the docs site's plug pages
(`/docs/plugs`, `/docs/plugs/{name}`, `/docs/plugs/{name}/{version}`); a yank
or unyank in the panel revalidates `/docs/plugs/{name}`.

**Backfill** publishes an older line (e.g. `postgres` 17.12 after 19.0). It
lifts only the only-increase rule: the version is still immutable, `latest`
and the plug's metadata still come from the newest version, and the audit
entry records `backfill: true`.

**Flow** (`lib/registry.ts`): find-or-create the plug; reserve the version as
`pending` in one atomic statement that refuses a published version or a
lower-than-published one (unless backfilling); upload the file; then mark it `published` and — if
it is now the newest installable version — refresh the plug's metadata, in
one transaction. A failed upload leaves an invisible `pending` row that the
next identical publish completes. The Neon HTTP driver has no interactive
transactions, so these invariants rest on single statements, the
`(plug_id, version)` unique constraint, and one non-interactive
`transaction([...])` (`lib/registry-store.ts`).

**Audit and rate limits** (`lib/registry-api.ts` → `withClientAuth`): every
private call — failed authentication included — is written to `audit_logs`
with the client, IP, user agent, action, target, status and duration. The
same table drives the limits (`REGISTRY_CLIENT_REQUESTS_PER_MINUTE` per
client; `REGISTRY_AUTH_FAILURES_PER_IP` failures per IP per 10 minutes) and the
per-client stats. Client secrets are stored only as scrypt hashes and shown
once.

## Admin panel

| Page               | Who             | What                                                                                                                                                |
| ------------------ | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/ap/plugs`        | editors, admins | every plug with published / yanked / pending counts                                                                                                 |
| `/ap/plugs/[name]` | editors, admins | versions with state (latest / published / yanked / pending upload) and whether they carry docs, yank with a reason, unyank, edit description + type |
| `/ap/clients`      | admins          | create (secret shown once), revoke, restore                                                                                                         |
| `/ap/clients/[id]` | admins          | requests per hour / day / week, failures, avg and p95 latency, source IPs, daily volume, recent calls                                               |
| `/ap/audit`        | admins          | the full trail, filterable by actor, outcome, action, IP and client                                                                                 |

Panel actions (yank, unyank, metadata edits, client create/revoke/restore)
are audited too. Versions are immutable and cannot be deleted from the panel.

## Setup

1. Neon Object Storage: create a **private** bucket (`neon buckets create
fin-plugs`) and a storage credential with `storage:read` +
   `storage:write`; `neon env pull` writes the `AWS_*` variables. Set them and
   `PLUGS_BUCKET` (see `.env.example`).
2. `npm run db:setup` — creates the registry tables alongside the existing ones
   (idempotent; DDL in `scripts/schema.mjs`).
3. Sign in as an admin, create an API client at `/ap/clients`, and store it in
   fin-plugs as the secrets `FIN_REGISTRY_CLIENT_ID` /
   `FIN_REGISTRY_CLIENT_SECRET` plus the variable `FIN_REGISTRY_URL` (this
   site's origin). The next push to fin-plugs master publishes every plug.

## Tests

`tests/registry*.test.ts` run the real schema on **PGlite** (in-process
Postgres, a dev dependency) behind a stand-in for the Neon tagged-template
client (`tests/registry-helpers.ts`), with an in-memory object store — no
network, no credentials.
