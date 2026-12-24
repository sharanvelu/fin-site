/**
 * Content data for the Fin docs site.
 *
 * Single source of truth for command tables, env-var tables, and nav — kept in
 * one place so pages stay consistent. All values mirror the Fin CLI's README
 * and source (commands, env vars, labels).
 */

export type NavItem = { title: string; href: string };
export type NavSection = { title: string; items: NavItem[] };

export const NAV: NavSection[] = [
  {
    title: "Getting started",
    items: [
      { title: "Introduction", href: "/docs" },
      { title: "Installation", href: "/docs/installation" },
      { title: "Quickstart", href: "/docs/quickstart" },
    ],
  },
  {
    title: "Concepts",
    items: [
      { title: "How it works", href: "/docs/how-it-works" },
      { title: "Plugs", href: "/docs/plugs" },
      { title: "Environment variables", href: "/docs/environment" },
    ],
  },
  {
    title: "Reference",
    items: [
      { title: "Commands", href: "/docs/commands" },
      { title: "Writing a plug", href: "/docs/writing-a-plug" },
      { title: "Troubleshooting", href: "/docs/troubleshooting" },
    ],
  },
];

export type Command = {
  name: string;
  args?: string;
  desc: string;
  aliases?: string;
};

export type CommandGroup = {
  group: string;
  blurb: string;
  commands: Command[];
};

export const COMMAND_GROUPS: CommandGroup[] = [
  {
    group: "System",
    blurb:
      "Lifecycle commands owned by Fin. Reserved commands always win and are never delegated to a plug.",
    commands: [
      {
        name: "up",
        desc: "Prefetch any missing images concurrently, ensure the proxy, start enabled assets, start the primary app container, and auto-create the DB. Requires FIN_APP; offers to install any missing FIN_APP/FIN_PLUGS plugs before starting.",
      },
      {
        name: "down",
        args: "[asset|all] [-f]",
        desc: "Stop and remove containers. Scopes: [asset|all]. No scope = this project; asset = shared assets; all = everything Fin-managed. Running containers shut down gracefully before removal; -f force-removes immediately.",
      },
      {
        name: "stop",
        args: "[asset|all]",
        desc: "Gracefully stop running containers and leave them in place. Same scopes as down; -f is ignored.",
      },
      {
        name: "config",
        args: "enable|disable|get|list",
        desc: "Manage which asset plugs auto-start with up.",
      },
      {
        name: "asset",
        args: "up|stop|down [-f]",
        desc: "Manage the shared asset containers independently of any project. asset down removes all asset containers (graceful stop first); -f force-removes immediately.",
      },
    ],
  },
  {
    group: "Containers",
    blurb: "Inspect and interact with Fin-managed containers.",
    commands: [
      {
        name: "ps",
        aliases: "status, containers",
        desc: "List Fin containers grouped by type (App / Asset / Other). -a includes stopped ones; -s/--stats adds live stats.",
      },
      {
        name: "exec",
        args: "<cmd> [args...]",
        desc: "Exec a command in the current project's primary container. Interactive commands (fin exec sh/bash) attach stdin from a real terminal, so they behave like a normal shell.",
      },
      {
        name: "inspect",
        args: "[name]",
        desc: "Rich JSON inspect of a container (default: the project's primary).",
      },
      {
        name: "logs",
        args: "[name] [--follow] [--tail N] [--since X]",
        desc: "Tail logs (default: the project's primary).",
      },
    ],
  },
  {
    group: "Images",
    blurb:
      "Manage the images Fin uses (the proxy plus every loaded plug's images).",
    commands: [
      {
        name: "images ls",
        aliases: "img (for images), list (for ls)",
        desc: "List Fin-related images.",
      },
      { name: "images rm", args: "<image> [-f]", desc: "Remove an image." },
      {
        name: "images prune",
        desc: "Remove dangling images (asks for confirmation).",
      },
    ],
  },
  {
    group: "Plugs",
    blurb:
      "Discover, install and version plugs. Catalog plugs come from the plug registry (FIN_PLUGS_REGISTRY_URL). Each installed plug is a folder, ~/.fin/plugs/<name>/ holding <name>.py and its README.md; every replaced plug file is kept with its README in ~/.fin/plug-history (last 10 per plug) so it can be rolled back.",
    commands: [
      {
        name: "plugs list",
        aliases: "ls",
        desc: "List installed plugs (name, version, type, commands).",
      },
      {
        name: "plugs info",
        args: "<name> [--version=X]",
        desc: "Show a plug's docs (overview, usage, env vars, commands, containers). The installed version's come offline from the README in its folder, with the tables built from the installed plug, plus its path and rollback history; another version (--version=X) or a plug that isn't installed is read from the registry.",
      },
      {
        name: "plugs search",
        args: "<query>",
        desc: "Search the plug registry by name/description, with each plug's available versions.",
      },
      {
        name: "plugs install",
        args: "<name|git-url> [--version=X]",
        desc: "Install a plug by registry name (e.g. laravel) — the latest version, or a specific one with --version — or from a git URL whose repo holds one plug folder, <name>/<name>.py at its root or under plugs/. Downloads are checksum-verified.",
      },
      {
        name: "plugs update",
        args: "[name] [--version=X]",
        desc: "Update a catalog plug to the latest version (or move it to --version, up or down). With no name, updates every catalog plug, skipping dev-linked ones (a dev-linked plug named explicitly is refused).",
      },
      {
        name: "plugs rollback",
        args: "<name> [--version=X]",
        desc: "Restore the plug file (and its README) replaced most recently (works offline and for git plugs), or install registry version X with --version. Refuses dev-linked plugs.",
      },
      {
        name: "plugs uninstall",
        args: "<name>",
        desc: "Remove an installed plug's folder (file and README) and its rollback history. For a dev-linked folder, only the link is removed.",
      },
    ],
  },
  {
    group: "AI agents",
    blurb:
      "Generate instruction files that teach AI coding agents — including Claude Code, Cursor, Codex, Copilot, Gemini, Aider and more — to run project commands through fin. Command tables are built from the installed plugs' metadata. Commit the files; re-run after changing FIN_APP/FIN_PLUGS or upgrading plugs.",
    commands: [
      {
        name: "agents list",
        aliases: "ls",
        desc: "List supported agents, the file each one writes, and whether it's present.",
      },
      {
        name: "agents install",
        args: "[agent ...|all]",
        desc: "Generate instruction files into the current project. Default set: claude, cursor, codex; more by name or with all. Shared files (AGENTS.md, GEMINI.md, …) are only touched inside a fin:agents marker block.",
      },
    ],
  },
  {
    group: "Laravel plug",
    blurb: "Available when FIN_APP=laravel (or laravel is in FIN_PLUGS).",
    commands: [
      {
        name: "artisan",
        args: "...",
        aliases: "art",
        desc: "Run an artisan command.",
      },
      { name: "composer", args: "...", desc: "Run composer in the container." },
      { name: "tinker", desc: "Open an interactive Laravel tinker session." },
      {
        name: "migrate",
        args: "[fresh|rollback|refresh]",
        desc: "Run migrations.",
      },
      { name: "seed", args: "[class]", desc: "Run database seeders." },
      {
        name: "make",
        args: "<type> <name> ...",
        desc: "Run artisan make:<type>.",
      },
      {
        name: "queue",
        args: "[work|listen|restart]",
        desc: "Run the queue (default listen).",
      },
      {
        name: "bash",
        aliases: "shell",
        desc: "Open an interactive shell in the container.",
      },
      { name: "phpunit", args: "...", desc: "Run ./vendor/bin/phpunit." },
      {
        name: "bin",
        args: "<command> ...",
        desc: "Run ./vendor/bin/<command>.",
      },
      { name: "php", args: "...", desc: "Run the php binary." },
    ],
  },
];

export type EnvVar = { name: string; meaning: string; default?: string };

export const PROJECT_ENV: EnvVar[] = [
  {
    name: "FIN_APP",
    meaning:
      "Name of the primary app plug for this project (e.g. laravel). Required by fin up. Alias: FIN_PLUG.",
  },
  {
    name: "FIN_PLUGS",
    meaning:
      "Comma-separated list of auxiliary plugs to consider/start (e.g. mysql,redis).",
  },
  {
    name: "FIN_SITE",
    meaning:
      "The host the app is routed at (e.g. myapp.localhost). Drives Traefik routing.",
  },
  {
    name: "FIN_ADDITIONAL_HOSTS",
    meaning:
      "Comma-separated extra hosts routed to the same app container (e.g. app2.localhost,app3.test). Only applies when FIN_SITE is set — it supplements FIN_SITE, never replaces it. Wildcards (*.) work per host.",
  },
  {
    name: "FIN_CONTAINER_NAME",
    meaning:
      "Override the project name (defaults to the cwd basename, lowercased).",
  },
  {
    name: "FIN_OVERRIDE_ASSETS",
    meaning:
      "Comma-separated assets to start, overriding the persisted enable flags.",
  },
  {
    name: "DB_CONNECTION, DB_DATABASE, DB_HOST…",
    meaning:
      "Standard Laravel DB config. fin up auto-creates DB_DATABASE in the shared MySQL/Postgres engine.",
  },
  {
    name: "REDIS_*",
    meaning: "Standard Redis config (parsed alongside DB_*).",
  },
];

/**
 * Variables declared by the Laravel plug's env_spec() — read by the plug, not
 * by the fin core. Other plugs declare their own (see each plug's page).
 */
export const LARAVEL_PLUG_ENV: EnvVar[] = [
  {
    name: "FIN_PHP_VERSION",
    meaning: "PHP/image tag, e.g. 8.3, 8.2, latest.",
    default: "latest",
  },
  {
    name: "FIN_COMPOSER_VERSION",
    meaning: "Composer major version, 1 or 2.",
    default: "2",
  },
  {
    name: "FIN_DOCKER_IMAGE",
    meaning: "Override the primary container image.",
    default: "sharanvelu/laravel-php:<FIN_PHP_VERSION>",
  },
];

/**
 * Variables set by a plug inside a ContainerSpec's environment and read back
 * by Fin's orchestrator — plug-author-facing, not project .env config.
 */
export const PLUG_CONTAINER_ENV: EnvVar[] = [
  {
    name: "FIN_ASSET_SITE",
    meaning:
      "An asset plug MAY set this inside a ContainerSpec's environment to override the hostname its web UI is routed at. Read by Fin's orchestrator when the asset is web-exposed; plugs that don't set it (e.g. MinIO) get the <service>.localhost default.",
    default: "<service>.localhost",
  },
];

export const SYSTEM_ENV: EnvVar[] = [
  {
    name: "FIN_DATA_DIR",
    meaning:
      "Per-user data dir — holds config.json, registry.db, certs/, plugs/ and plug-history/.",
    default: "~/.fin",
  },
  {
    name: "FIN_PROXY_IMAGE",
    meaning: "Traefik image for the proxy.",
    default: "traefik:v3.6",
  },
  {
    name: "FIN_PLUGS_REGISTRY_URL",
    meaning:
      "Base URL of the plug registry that fin plugs search / install / update use (<base>/api/v1/plugs) — point at a mirror to install from somewhere else.",
    default: "https://fin.sharan.dev",
  },
  {
    name: "FIN_PYTHON",
    meaning:
      "Force a specific Python interpreter for the source-path fin launcher. Not used by the prebuilt binary (it embeds its own interpreter).",
    default: "auto-detected",
  },
  {
    name: "DOCKER_HOST",
    meaning: "If set, Fin defers to the Docker SDK's own socket handling.",
    default: "unset",
  },
];

export type Label = { name: string; value: string };
export const LABELS: Label[] = [
  { name: "FIN_MANAGED", value: "always true (the master filter)" },
  { name: "FIN_TYPE", value: "app | asset | global | proxy" },
  { name: "FIN_SERVICE", value: "web, mysql, redis, postgres, proxy, …" },
  { name: "FIN_SITE", value: "the routed URL, or -" },
  {
    name: "FIN_PROJECT",
    value: "the project name, or - for shared containers",
  },
];

export const HIGHLIGHTS = [
  {
    title: "One command up",
    body: "fin up ensures the proxy, starts enabled shared assets, starts your app container, and creates the project database — idempotently.",
    icon: "bolt",
  },
  {
    title: "Plugin-driven",
    body: "Apps and services are plugs: small declarative Python classes that describe containers and contribute commands. The plug registry carries versioned plugs for Laravel, Django, MySQL, MariaDB, PostgreSQL, MongoDB, SQL Server, Redis, OpenSearch, MinIO and more.",
    icon: "plug",
  },
  {
    title: "Automatic routing",
    body: "A built-in Traefik proxy routes web-exposed containers by hostname — no port juggling, no localhost:xxxx.",
    icon: "route",
  },
  {
    title: "Shared assets",
    body: "One MySQL / Postgres / Redis container is shared across every project, so multiple apps reuse the same database server.",
    icon: "stack",
  },
  {
    title: "Friendly errors",
    body: "No raw tracebacks — Docker problems render as clean panels with meaningful exit codes.",
    icon: "shield",
  },
  {
    title: "No Python required",
    body: "Fin ships as a prebuilt, standalone binary per OS/arch that embeds its own Python interpreter — no Python, pip, or virtualenv on your machine. Just Docker.",
    icon: "feather",
  },
];

export const INSTALL_ONE_LINER =
  'bash -c "$(curl -fsSL https://raw.githubusercontent.com/sharanvelu/fin/master/install.sh)"';

/** Environment overrides read by install.sh (not by the fin binary itself). */
export const INSTALLER_ENV: EnvVar[] = [
  {
    name: "FIN_VERSION",
    meaning:
      'Release to install — "latest" resolves via GitHub\'s releases/latest redirect to the newest published release; a version like 0.1.0 pins the immutable v0.1.0 release.',
    default: "latest",
  },
  {
    name: "FIN_HOME_DIR",
    meaning:
      "Install location — the package root holding the fin executable and its _internal/ runtime.",
    default: "$HOME/.local/lib/fin-cli",
  },
  {
    name: "FIN_BIN_DIR",
    meaning: "Where the fin symlink is placed.",
    default: "auto-detected writable PATH dir",
  },
  {
    name: "FIN_DATA_DIR",
    meaning:
      "Per-user data dir — the plugs directory is created at <FIN_DATA_DIR>/plugs.",
    default: "$HOME/.fin",
  },
  {
    name: "FIN_RELEASE_REPO",
    meaning: "GitHub repo hosting the release tarballs.",
    default: "sharanvelu/fin",
  },
];
