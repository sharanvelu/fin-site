# CLAUDE.md — Fin docs site

This is the **documentation website** for the Fin CLI — a standalone Next.js app
(not the CLI itself). The docs are fully static; a small feedback form and an
admin panel (`/ap`) are the dynamic, NeonDB-backed parts — plus the **plug
registry** (`/api/v1/plugs/**`, see `REGISTRY.md`), the versioned plug store
the Fin CLI installs from. It is dark-first
and terminal-inspired, with a teal/cyan accent that mirrors Fin's Rich CLI. Docs
pages render from data in `lib/content.ts`; there are no external UI, icon,
content, or syntax-highlighting libraries — everything is in-repo (the only
runtime libraries beyond Next/React are `@neondatabase/serverless` for the
database, `openid-client` for admin login, and `@aws-sdk/client-s3` +
`@aws-sdk/s3-request-presigner` for registry plug files in Neon Object
Storage).

## Most important conventions

- **Next.js 16 + React 19 + Tailwind v4 + TypeScript 7 — not the versions in
  your training data.** Read `node_modules/next/dist/docs/` before writing
  framework code. Turbopack is the default bundler. Tailwind v4 is CSS-first via `@theme` in
  `app/globals.css` — **there is no `tailwind.config.js`**. TypeScript 7 is the
  native (Go) compiler with no JS compiler API, so linting is **Oxlint**
  (`.oxlintrc.json`), not ESLint — don't add ESLint or `typescript-eslint`.
- **Content-driven.** Commands, env vars, sidebar nav, and landing highlights all
  live in `lib/content.ts`. Edit that, not the pages, to change content.
- **Style with theme-token utilities** (`bg-panel`, `text-accent`,
  `border-border`, `text-term-green`), not arbitrary hex. New colors/radii go in
  the `@theme` block.
- **Server Components by default;** add `"use client"` only for browser
  hooks/APIs (client today: `NavBar`, `Sidebar`, `CodeBlock`, `RegistryPlugList`,
  `FeedbackFab`, `FeedbackForm`, `AdminSidebar`).
- **Docs stay static; only `/feedback`, `/ap/**` and `/api/v1/plugs/**` may be
  dynamic.** `/` and every `/docs/**` route must always prerender (`○`/`●` in
  `npm run build`) — no server data fetching, no runtime env/DB dependency.
  `/feedback` (public form, submits via a server action), `/ap/**` (admin
  panel, reads NeonDB per request) and the plug registry API are the only
  routes allowed to be dynamic. No other API routes: the only route handlers
  are the two OIDC handlers under `app/ap/auth/*` (login start + callback) and
  the registry under `app/api/v1/plugs/**` (REGISTRY.md). `proxy.ts`
  exists only for the `/ap/**` IP allowlist — its matcher must stay `/ap/:path*`.
  **One exception — plug pages.** `/docs/plugs/[plug]` and
  `/docs/plugs/[plug]/[version]` render from the plug registry (each version's
  README + manifest, via `lib/plug-page.ts`). They are ISR: `generateStaticParams`
  returns `[]` (the build never touches the database), each page renders on
  first request, `revalidate = 300`, and publishes/yanks revalidate them on
  demand. The docs layout and `/docs/plugs` itself stay static.
- **DB access is lazy and server-only.** `lib/db.ts` builds the Neon client on
  first query, never at module load, so the static build works without
  `DATABASE_URL`. Only server actions and `/ap/**` may query it. Every admin page
  **and** admin server action must call `requireUser()`, `requireEditor()` or
  `requireAdmin()` itself (`lib/auth.ts`); registry actions gate on
  `canManagePlugs` (editors + admins) or `requireAdmin()`. Every private
  registry API call goes through `withClientAuth` (`lib/registry-api.ts`:
  client auth, rate limits, audit). Published plug versions are immutable —
  yank, never rewrite. OIDC env and the object store are read lazily per
  request, never at module load.
- **`@/` path alias** → repo root (e.g. `@/components/Prose`, `@/lib/content`).
- Adding a docs page = `app/docs/<slug>/page.tsx` (export `metadata` +
  component) **and** add it to `NAV` in `lib/content.ts`.

## Run / build

```bash
npm run dev        # Turbopack dev server at http://localhost:3000
npm run build      # production build (docs prerendered)
npm run start      # serve the production build
npm run lint       # oxlint (config: .oxlintrc.json)
npm run typecheck  # tsc --noEmit
npm test           # vitest
npm run db:setup   # create feedback/users/session + registry tables (needs .env)
```

Feedback/admin needs a git-ignored `.env` — copy `.env.example`: `DATABASE_URL`
(NeonDB), `APP_URL`, `OIDC_ISSUER` / `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET`, and
optionally `OIDC_PROVIDER_NAME` (login button label), `OIDC_SCOPES`,
`OIDC_JIT_PROVISIONING`, and `ADMIN_IP_ALLOWLIST`; the registry adds the Neon
Object Storage `AWS_*` variables and `PLUGS_BUCKET`. Running `db:setup` changes
database state — don't run it without the user's go-ahead.

## More detail

- **AGENTS.md** — full working guide: the Next 16 warning, project layout,
  conventions, how to add pages/commands, gotchas.
- **REGISTRY.md** — the plug registry: public + private API, publish flow,
  audit/rate limits, admin pages, setup, tests.
- **DESIGN.md** — architecture, the design-token system, layout/component
  catalog, the CodeBlock highlighter, and the mobile-overflow rules.
