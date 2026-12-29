# Agent guide — Fin docs site

This is the documentation **website** for the Fin CLI (a Next.js app), not the
CLI. If a task mentions Fin commands, plugs, or env vars, you are only changing
how they are _rendered_ here — the CLI lives in the parent repo.

## ⚠️ This is NOT the Next.js you know

This project is **Next.js 16** with **React 19**, **Tailwind
CSS v4** and **TypeScript 7**. APIs, conventions, and file structure differ from older training data,
and several things you may "remember" are deprecated or changed.

**Before writing any framework code, read the bundled docs** — they ship with the
installed version and are authoritative:

```
node_modules/next/dist/docs/
  01-app/01-getting-started/   # layouts-and-pages, server-and-client-components, css, fonts, metadata…
  01-app/02-guides/
  01-app/03-api-reference/     # functions, file-conventions, config, 08-turbopack.md
  01-app/01-getting-started/18-upgrading.md   # what changed / deprecations
```

Specifically check `05-server-and-client-components.md`, `11-css.md`,
`13-fonts.md`, `14-metadata-and-og-images.md`, and `08-turbopack.md` before
touching those areas. **Heed deprecation notices** in the upgrading guide rather
than reaching for an older pattern.

Two things that bite agents most:

- **Turbopack is the default bundler in Next 16** (dev and build). Don't add
  webpack config or webpack-specific plugins.
- **Tailwind v4 has no `tailwind.config.js`.** Configuration is CSS-first in
  `app/globals.css` under `@theme { … }`, wired via `postcss.config.mjs`
  (`@tailwindcss/postcss`). Do not create a `tailwind.config.*` file.
- **TypeScript 7 has no JavaScript compiler API.** `tsc` is the native (Go)
  compiler; `next build` type-checks by running the `tsc` CLI (the default —
  don't set `experimental.useTypeScriptCli: false`). Anything built on the TS
  JS API — ESLint's `typescript-eslint` / `eslint-config-next` included — will
  not load, so linting is **Oxlint** (`.oxlintrc.json`: the Next core-web-vitals
  - TypeScript rule set, React Compiler rules included). Suppress with
    `// oxlint-disable-next-line <plugin>/<rule> -- reason`.

## Project layout

```
app/
  layout.tsx              # root layout: fonts, metadata, NavBar + main + Footer + FeedbackFab, body overflow-x-hidden
  page.tsx                # landing page
  globals.css             # @theme tokens + CSS helpers (.bg-grid, .glow, .prose-fin, …)
  docs/
    layout.tsx            # docs shell: Sidebar + max-w-3xl article column
    page.tsx              # Introduction
    <slug>/page.tsx       # one folder per docs section
    plugs/[plug]/         # plug pages from the registry (ISR): page.tsx (latest) + [version]/page.tsx
  feedback/               # public feedback form (page.tsx) + submitFeedback server action (actions.ts)
  api/v1/plugs/           # plug registry API (REGISTRY.md): GET list/plug/versions/version/source/file/docs/download, POST publish
  ap/                     # admin panel (dynamic, NeonDB-backed)
    actions.ts            # logout / updateStatus / user-management server actions
    registry-actions.ts   # yank/unyank, plug metadata, API client create/revoke (audited)
    login/page.tsx        # admin sign-in ("Login with <OIDC_PROVIDER_NAME>")
    auth/login/route.ts   # GET: start the OIDC flow (PKCE/state/nonce -> redirect to the IdP)
    auth/callback/route.ts # GET: finish the flow, create the session
    (panel)/              # auth-gated shell: layout.tsx, overview, users/, [type]/ list, [type]/[id]/ detail,
                          # plugs/, plugs/[name]/, clients/, clients/[id]/, audit/ (plug registry)
proxy.ts                  # /ap/** IP allowlist (ADMIN_IP_ALLOWLIST)
components/               # NavBar, Sidebar, Footer, Terminal, CodeBlock, RegistryPlugList, Prose, icons,
                          # PlugPage, PlugDocs, PlugManifestSections (plug pages),
                          # FeedbackFab, FeedbackForm, LoginButton, AdminSidebar, StatusBadge, RoleBadge,
                          # PlugMetadataForm, ApiClientForm, AuditTable, RegistryBadge (registry)
lib/
  content.ts              # single source of truth: NAV, COMMAND_GROUPS, PROJECT_ENV, SYSTEM_ENV, LABELS, HIGHLIGHTS, INSTALL_ONE_LINER
  feedback.ts             # feedback domain model: request types, per-type fields, statuses, validation
  feedback-store.ts       # feedback queries (server-only)
  db.ts                   # lazy NeonDB client (reads DATABASE_URL on first query)
  auth.ts                 # DB sessions, resolveUser(), requireUser/requireEditor/requireAdmin()
  oidc.ts                 # openid-client wrapper: discovery cache, start/finish authorization
  oidc-config.ts          # pure: OIDC env parsing, transient cookie, login error codes
  roles.ts                # pure: admin | editor | member, permission helpers
  users-store.ts          # users table queries (server-only)
  ip-allowlist.ts         # pure: ADMIN_IP_ALLOWLIST parsing/matching (IPv4/IPv6/CIDR)
  plug-versions.ts        # pure: plug version parsing/ordering (8.12.2 < 8.12.2-1 < 8.12.3)
  plug-registry.ts        # pure: plug names/types, upload-field validation, plug-source/docs/manifest checks
  markdown.ts             # pure: the plug-README Markdown subset → block AST (rendered as text only)
  plug-page.ts            # plug page data: a version, its docs (or the nearest newer one's), the version list
  registry.ts             # registry operations: reads, the publish flow, yank, metadata
  registry-store.ts       # plugs / plug_versions queries (server-only)
  registry-api.ts         # route plumbing: responses, serializers, upload parsing, withClientAuth
  api-clients.ts          # API client credentials (scrypt-hashed secrets, HTTP Basic)
  audit-store.ts          # audit_logs: record, rate-limit counts, filters, per-client stats
  object-store.ts         # Neon Object Storage via the AWS SDK (lazy, server-only)
scripts/schema.mjs        # all DDL (core + registry), shared by db:setup and the registry tests
scripts/db-setup.mjs      # `npm run db:setup` — applies scripts/schema.mjs
tests/                    # vitest
next.config.ts            # empty (defaults)
.oxlintrc.json            # Oxlint rules (replaces ESLint)
postcss.config.mjs        # Tailwind v4 via @tailwindcss/postcss
tsconfig.json             # strict; path alias @/* -> repo root
```

## The `@/` path alias

`@/*` maps to the repo root (`tsconfig.json`). Import internal modules through it:

```ts
import { CodeBlock } from "@/components/CodeBlock";
import { NAV, COMMAND_GROUPS } from "@/lib/content";
import { PageHeader, H2, P } from "@/components/Prose";
```

Don't use long relative paths (`../../components/...`) across directories.

## Conventions

- **All content goes through `lib/content.ts`.** Command tables, env-var tables,
  the sidebar nav, and the landing highlights are data there. Pages render from
  it — don't hard-code command/env data into a page. (Feedback request types,
  fields, and statuses are likewise data in `lib/feedback.ts`.)
- **Server Components by default; `"use client"` only when required.** Add the
  `"use client"` directive _only_ if a component uses a browser hook or API:
  `usePathname`, `useState`/`useEffect`, event handlers, `navigator.*`. Today
  the client components are `NavBar`, `Sidebar`, `CodeBlock`, `RegistryPlugList`,
  `FeedbackFab`, `FeedbackForm`, `AdminSidebar`, `PlugMetadataForm`, and
  `ApiClientForm`. Everything else (`Prose`, `Terminal`, `Footer`, `icons`,
  `StatusBadge`, `RoleBadge`, `LoginButton`, `AuditTable`, `RegistryBadge`) is
  a server
  component — keep it that way unless you genuinely need interactivity.
- **Style with theme-token utilities, not arbitrary hex — and not arbitrary
  `var()`.** Use the generated utilities: `bg-panel`, `bg-bg-soft`, `text-accent`,
  `text-fg-muted`, `border-border`, `text-term-green`, `rounded-card`, etc. Every
  token in the `@theme` block generates a matching utility, so a `--radius-card`
  token gives you `rounded-card` and `--color-bg-soft` gives you `bg-bg-soft`. If
  you need a new color/radius, add a token to `@theme` rather than inlining a hex
  value. **Do not** write arbitrary `var()` utilities like
  `rounded-[var(--radius-card)]` or `bg-[var(--color-bg-soft)]` — Tailwind v4's
  Turbopack **dev** scanner mis-parses these against Next's streaming HTML and
  produces broken CSS (a 500 in `next dev` that does _not_ surface in
  `next build`). Always use the token utility instead.
- **Docs stay static; only `/feedback`, `/ap/**` and `/api/v1/plugs/**` may be
  dynamic.** `/` and
  every `/docs/**` route must always prerender (`npm run build` shows `○`/`●`
  for them). Don't add server data fetching, runtime env-var dependencies, or
  dynamic APIs (`cookies()`, `headers()`, `searchParams`, `connection()`) to the
  landing page, docs pages, or any layout above them — the root layout in
  particular must stay static. `/feedback` (form + server action), `/ap/**`
  (admin panel, reads NeonDB per request) and the plug registry API
  (`app/api/v1/plugs/**`, see REGISTRY.md) are the only routes allowed to be
  dynamic. No other API routes: besides the registry, the only route handlers
  are the two OIDC handlers under `app/ap/auth/*`. `proxy.ts` exists only for the `/ap/**` IP allowlist and its
  matcher must stay `/ap/:path*` so the docs remain static.
  **One exception — plug pages.** `/docs/plugs/[plug]` and
  `/docs/plugs/[plug]/[version]` render from the plug registry (each version's
  README + manifest, via `lib/plug-page.ts`). They are ISR: `generateStaticParams`
  returns `[]` (the build never touches the database), each page renders on
  first request, `revalidate = 300`, and publishes/yanks revalidate them on
  demand. The docs layout and `/docs/plugs` itself stay static.
- **Database rules.** The NeonDB client in `lib/db.ts` is lazy — it must never
  run at module load, or the static build breaks when `DATABASE_URL` is unset.
  Only server actions, `/ap/**` and the registry API query it (the object store
  in `lib/object-store.ts` is lazy the same way). Every `/ap` page **and**
  every admin server action calls `requireUser()`, `requireEditor()` or
  `requireAdmin()` itself (registry actions: `canManagePlugs` or
  `requireAdmin()`); a layout check is not a security boundary. Use the Neon
  tagged-template client (parameterized) — never string concatenation. Schema
  changes go in `scripts/schema.mjs` as idempotent DDL. The Neon HTTP driver
  has no interactive transactions: hold invariants with single statements,
  constraints, or one `sql.transaction([...])`.
- **Registry rules.** Published plug versions are immutable: never add a path
  that changes a published version's bytes, sha256 or object key — yank
  instead. Every private registry call goes through `withClientAuth`
  (`lib/registry-api.ts`: client auth, rate limits, audit). Never log or store
  client secrets; only scrypt hashes.
- **Reuse the prose primitives.** Build docs pages from `PageHeader`, `H2`, `H3`,
  `P`, `Lead`, `Callout`, `RefTable`, `Code`, `Pager`, and `CodeBlock` rather
  than raw tags, so typography and spacing stay consistent.

## How to add a docs page

1. Create `app/docs/<slug>/page.tsx`. Export a `metadata` object (at minimum
   `title` — the root layout templates it to `"<title> — Fin docs"`) and a
   default component:

   ```tsx
   import type { Metadata } from "next";
   import { PageHeader, H2, P, Pager } from "@/components/Prose";

   export const metadata: Metadata = {
     title: "My section",
     description: "One-line summary for SEO/OpenGraph.",
   };

   export default function MySectionPage() {
     return (
       <>
         <PageHeader title="My section" lead="Intro paragraph." />
         <H2 id="overview">Overview</H2>
         <P>…</P>
         <Pager
           prev={{ title: "Previous", href: "/docs/previous" }}
           next={{ title: "Next", href: "/docs/next" }}
         />
       </>
     );
   }
   ```

2. **Add it to the `NAV` array in `lib/content.ts`** under the right section, with
   matching `title` and `href` (`/docs/<slug>`). The sidebar and active-state
   highlighting are driven by `NAV` — a page not listed there won't appear in
   navigation. Keep `Pager` prev/next consistent with the `NAV` order.

## Plug pages (from the registry)

There is no plug data in this repo. Every plug's page —
`/docs/plugs/<name>` (latest) and `/docs/plugs/<name>/<version>` — renders the
`README.md` and `manifest.json` that fin-plugs publishes with each version
(REGISTRY.md → _Docs_). Docs are immutable per version; a version published
without docs shows the nearest newer version's docs with a notice. The page is
built by `components/PlugPage.tsx`: header, version links, Install, then the
README, with the manifest's sections (environment variables, commands,
containers) inserted after the README's first `##` section (or at the end).

READMEs are rendered by `lib/markdown.ts` → `components/PlugDocs.tsx` as
React text only — never `dangerouslySetInnerHTML`. The supported subset:

- `---` frontmatter with `title` and `summary` (the page title and lead)
- `##` / `###` headings (anchor ids are slugs; `#` counts as `##`)
- paragraphs, `**bold**`, `` `code` ``, `[text](url)` — `https://`, `/docs/…`
  or `#anchor` links only; any other link renders as its text
- `-` bullet lists
- fenced code: ` ```dotenv filename=.env ` (language, optional filename)
- pipe tables with a `| --- |` separator row
- callouts: `> [!NOTE] Title`, `> [!TIP] …`, `> [!WARNING] …`, then `> body`
  lines (a plain `>` quote is a note)

No raw HTML (the registry rejects it). Don't write env-var, command or
container tables in a README — the manifest renders them from the plug itself.

## How to add or edit commands / env vars

Edit `lib/content.ts` — do not edit the rendering pages. Add a `Command` to the
right `CommandGroup` (or a new group), or an `EnvVar` to `PROJECT_ENV` /
`SYSTEM_ENV`. `app/docs/commands/page.tsx` and `app/docs/environment/page.tsx`
re-render automatically from that data. Keep values truthful to the actual Fin
CLI behavior.

## Run / build

```bash
npm install
npm run dev        # Turbopack dev server at http://localhost:3000
npm run build      # production build (docs prerendered, /ap dynamic)
npm run start      # serve the production build
npm run lint       # oxlint (npx oxlint --fix to autofix)
npm run typecheck  # tsc --noEmit
npm test           # vitest run (npm run test:watch to watch)
npm run format     # prettier --write (format:check to verify)
npm run db:setup   # create feedback/users/session tables (reads .env)
```

Feedback and the admin panel need a `.env` (git-ignored) with `DATABASE_URL`
(NeonDB) plus the OIDC settings — see `.env.example`. The docs themselves need
no env to build, and OIDC env is read lazily per request, never at module load.

### Auth model (`/ap`)

- **Login:** OIDC Authorization Code + PKCE via `openid-client`. `/ap/login`
  shows "Login with `OIDC_PROVIDER_NAME`" → `/ap/auth/login` → IdP →
  `/ap/auth/callback` (`${APP_URL}/ap/auth/callback` is the redirect URI to
  register). A DB-backed session (`admin_sessions`, cookie `fin_admin_session`)
  follows; logout is local only.
- **Roles:** `admin` (everything, incl. `/ap/users`, registry API clients and
  the audit log), `editor` (view/triage feedback; manage plugs — yank/unyank,
  edit metadata), `member` (signed in, sees only an "awaiting approval" page).
- **Provisioning:** with `OIDC_JIT_PROVISIONING=true`, unknown users are created
  as `member` on first login; otherwise they are rejected. Promote the first
  admin by SQL: `UPDATE users SET role = 'admin' WHERE email = '…';`. After that
  manage roles, disable/enable, and delete users at `/ap/users` (admins cannot
  change their own account).
- **IP allowlist:** `ADMIN_IP_ALLOWLIST` (comma-separated IPv4/IPv6 addresses or
  CIDRs) restricts all of `/ap/**` via `proxy.ts`; the auth gates re-check it for
  server actions. It trusts `x-forwarded-for` / `x-real-ip`, so it is only
  reliable behind a proxy that sets them (e.g. Vercel).

After changes, `npm run typecheck`, `npm run lint`, `npm test`, and
`npm run build` should all pass.

## Gotchas

- **Tailwind v4 token utilities.** Utilities like `bg-panel` / `text-accent` only
  exist because the matching token exists in the `@theme` block. If a class
  produces no styling, the token is probably missing or misnamed.
- **Stale class output.** If utility classes look stale or missing after editing
  `globals.css`, restart the dev server and/or clear the `.next/` cache, then
  re-run `npm run dev`.
- **Mobile overflow rules are load-bearing.** Keep `overflow-x-hidden` on the
  `<body>`, start grids at `grid-cols-1`, use `minmax(0,1fr)` for the docs
  content track, and keep `min-w-0` on flex/grid children that hold scrollable
  content (wide code blocks). Removing any of these can reintroduce a horizontal
  scroll bug on small screens. See DESIGN.md → _Responsiveness & overflow_.
- **Throwaway artifacts.** Anything under `.playwright-mcp/`, ad-hoc screenshots,
  and `.next/` is disposable build/inspection output — don't commit it or treat
  it as source.
- **Don't add dependencies casually.** Runtime deps are `next`, `react`,
  `react-dom`, `@neondatabase/serverless` (database), `openid-client` (admin
  login), and `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` (registry
  plug files); `@electric-sql/pglite` is a dev dependency for the registry's
  database tests. Icons,
  prose, and code highlighting are all in-repo; prefer extending those over
  pulling in a library.
- **Build-time version lookup.** `lib/version.ts` fetches the latest Fin release
  from GitHub during the build and falls back to a pinned version on failure
  (you'll see a "GitHub release lookup failed" log when offline) — that is not a
  build error.

See **DESIGN.md** for the full architecture, token list, and component catalog.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
