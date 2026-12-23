/**
 * A small, safe Markdown parser for plug READMEs (pure). Plug docs come from
 * the registry, so they are rendered as text only: this produces a block AST
 * that components/PlugDocs.tsx maps onto the prose primitives — never HTML.
 *
 * The subset (documented for plug authors in AGENTS.md):
 *   ## / ### headings (a single # is treated as ##, #### as ###)
 *   paragraphs, **bold**, `code`, [text](url) — http(s), /relative or #anchor
 *   - / * bullet lists
 *   ```lang filename=.env fenced code
 *   | pipe | tables | (with a --- separator row)
 *   > [!NOTE|TIP|WARNING] Title — callouts (a plain > quote is a NOTE)
 * Anything else is a paragraph of plain text.
 */

export type Inline =
  | { type: "text"; value: string }
  | { type: "code"; value: string }
  | { type: "strong"; children: Inline[] }
  | { type: "link"; href: string; children: Inline[] };

export type CalloutKind = "info" | "tip" | "warn";

export type Block =
  | { type: "heading"; level: 2 | 3; id: string; children: Inline[] }
  | { type: "paragraph"; children: Inline[] }
  | { type: "list"; items: Inline[][] }
  | { type: "code"; code: string; lang?: string; filename?: string }
  | { type: "table"; head: string[]; rows: Inline[][][] }
  | {
      type: "callout";
      kind: CalloutKind;
      title?: string;
      paragraphs: Inline[][];
    };

/* ---------- inline ------------------------------------------------------- */

/** Links allowed to render as links; anything else renders as its text. */
export function isSafeHref(href: string): boolean {
  return (
    /^https?:\/\//i.test(href) || /^\/(?!\/)/.test(href) || /^#/.test(href)
  );
}

const INLINE_RE =
  /(`+)([\s\S]*?[^`])\1(?!`)|\*\*([\s\S]+?)\*\*|\[([^\]\n]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  const pushText = (value: string) => {
    if (!value) return;
    const last = out.at(-1);
    if (last?.type === "text") last.value += value;
    else out.push({ type: "text", value });
  };
  let index = 0;
  for (const m of text.matchAll(INLINE_RE)) {
    pushText(text.slice(index, m.index));
    if (m[1] !== undefined) {
      out.push({ type: "code", value: m[2].trim() || m[2] });
    } else if (m[3] !== undefined) {
      out.push({ type: "strong", children: parseInline(m[3]) });
    } else {
      const children = parseInline(m[4]);
      if (isSafeHref(m[5])) out.push({ type: "link", href: m[5], children });
      else
        children.forEach((c) =>
          c.type === "text" ? pushText(c.value) : out.push(c),
        );
    }
    index = m.index + m[0].length;
  }
  pushText(text.slice(index));
  return out;
}

/** The plain text of inline nodes (for ids and table headers). */
export function inlineText(nodes: Inline[]): string {
  return nodes
    .map((n) =>
      n.type === "text" || n.type === "code" ? n.value : inlineText(n.children),
    )
    .join("");
}

/* ---------- blocks ------------------------------------------------------- */

const FENCE_RE = /^\s*(`{3,}|~{3,})\s*(.*)$/;
const HEADING_RE = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const LIST_RE = /^\s*[-*+]\s+(.*)$/;
const QUOTE_RE = /^\s*>\s?(.*)$/;
const CALLOUT_RE =
  /^\[!(NOTE|INFO|TIP|WARNING|WARN|CAUTION|IMPORTANT)\]\s*(.*)$/i;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;

const CALLOUT_KINDS: Record<string, CalloutKind> = {
  NOTE: "info",
  INFO: "info",
  IMPORTANT: "info",
  TIP: "tip",
  WARNING: "warn",
  WARN: "warn",
  CAUTION: "warn",
};

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "section"
  );
}

function splitRow(line: string): string[] {
  let row = line.trim();
  if (row.startsWith("|")) row = row.slice(1);
  if (row.endsWith("|") && !row.endsWith("\\|")) row = row.slice(0, -1);
  return row
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, "|"));
}

const isTableStart = (lines: string[], i: number) =>
  lines[i].trim().startsWith("|") &&
  i + 1 < lines.length &&
  TABLE_SEP_RE.test(lines[i + 1]) &&
  lines[i + 1].includes("-");

function startsBlock(lines: string[], i: number): boolean {
  const line = lines[i];
  return (
    FENCE_RE.test(line) ||
    HEADING_RE.test(line) ||
    LIST_RE.test(line) ||
    QUOTE_RE.test(line) ||
    isTableStart(lines, i)
  );
}

function parseFenceInfo(info: string): { lang?: string; filename?: string } {
  const result: { lang?: string; filename?: string } = {};
  for (const token of info.trim().split(/\s+/).filter(Boolean)) {
    const kv = /^filename=(?:"([^"]*)"|(\S+))$/.exec(token);
    if (kv) result.filename = kv[1] ?? kv[2];
    else if (!result.lang && !token.includes("=")) result.lang = token;
  }
  return result;
}

export function parseMarkdown(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  const ids = new Map<string, number>();
  const uniqueId = (text: string) => {
    const base = slugify(text);
    const n = ids.get(base) ?? 0;
    ids.set(base, n + 1);
    return n ? `${base}-${n}` : base;
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }

    const fence = FENCE_RE.exec(line);
    if (fence) {
      const marker = fence[1];
      const body: string[] = [];
      i++;
      while (i < lines.length) {
        const close = /^\s*(`{3,}|~{3,})\s*$/.exec(lines[i]);
        if (
          close &&
          close[1][0] === marker[0] &&
          close[1].length >= marker.length
        ) {
          i++;
          break;
        }
        body.push(lines[i]);
        i++;
      }
      blocks.push({
        type: "code",
        code: body.join("\n"),
        ...parseFenceInfo(fence[2]),
      });
      continue;
    }

    const heading = HEADING_RE.exec(line);
    if (heading) {
      const children = parseInline(heading[2]);
      blocks.push({
        type: "heading",
        level: heading[1].length <= 2 ? 2 : 3,
        id: uniqueId(inlineText(children)),
        children,
      });
      i++;
      continue;
    }

    if (isTableStart(lines, i)) {
      const head = splitRow(lines[i]).map((cell) =>
        inlineText(parseInline(cell)),
      );
      const rows: Inline[][][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const cells = splitRow(lines[i]);
        rows.push(head.map((_, j) => parseInline(cells[j] ?? "")));
        i++;
      }
      blocks.push({ type: "table", head, rows });
      continue;
    }

    if (QUOTE_RE.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && QUOTE_RE.test(lines[i])) {
        quoted.push(QUOTE_RE.exec(lines[i])![1]);
        i++;
      }
      const marker = CALLOUT_RE.exec(quoted[0].trim());
      const kind = marker ? CALLOUT_KINDS[marker[1].toUpperCase()] : "info";
      const title = marker?.[2].trim() || undefined;
      const rest = marker ? quoted.slice(1) : quoted;
      const paragraphs: Inline[][] = [];
      let current: string[] = [];
      for (const q of [...rest, ""]) {
        if (q.trim()) current.push(q.trim());
        else if (current.length) {
          paragraphs.push(parseInline(current.join(" ")));
          current = [];
        }
      }
      blocks.push({ type: "callout", kind, title, paragraphs });
      continue;
    }

    if (LIST_RE.test(line)) {
      const items: string[] = [];
      while (i < lines.length) {
        const item = LIST_RE.exec(lines[i]);
        if (item) items.push(item[1]);
        else if (lines[i].trim() && /^\s+/.test(lines[i]) && items.length) {
          items[items.length - 1] += ` ${lines[i].trim()}`;
        } else break;
        i++;
      }
      blocks.push({ type: "list", items: items.map(parseInline) });
      continue;
    }

    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      (para.length === 0 || !startsBlock(lines, i))
    ) {
      para.push(lines[i].trim());
      i++;
    }
    blocks.push({ type: "paragraph", children: parseInline(para.join(" ")) });
  }
  return blocks;
}

/**
 * Where a plug page inserts its generated sections (env vars, commands,
 * containers): after the README's first `##` section — i.e. before its
 * second `##` heading — or at the end when it has at most one.
 */
export function splitForManifest(blocks: Block[]): [Block[], Block[]] {
  const h2 = blocks
    .map((b, i) => (b.type === "heading" && b.level === 2 ? i : -1))
    .filter((i) => i >= 0);
  if (h2.length < 2) return [blocks, []];
  return [blocks.slice(0, h2[1]), blocks.slice(h2[1])];
}
