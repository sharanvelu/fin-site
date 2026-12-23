import { describe, expect, it } from "vitest";
import {
  inlineText,
  isSafeHref,
  parseInline,
  parseMarkdown,
  splitForManifest,
} from "@/lib/markdown";

describe("parseInline", () => {
  it("parses code, bold and links", () => {
    expect(parseInline("Run `fin up` **now** via [docs](/docs/x).")).toEqual([
      { type: "text", value: "Run " },
      { type: "code", value: "fin up" },
      { type: "text", value: " " },
      { type: "strong", children: [{ type: "text", value: "now" }] },
      { type: "text", value: " via " },
      {
        type: "link",
        href: "/docs/x",
        children: [{ type: "text", value: "docs" }],
      },
      { type: "text", value: "." },
    ]);
  });

  it("renders unsafe links as their text", () => {
    expect(parseInline("[click](javascript:alert(1))")).toEqual([
      { type: "text", value: "click" },
    ]);
    expect(parseInline("[x](//evil.test)")).toEqual([
      { type: "text", value: "x" },
    ]);
    expect(isSafeHref("https://fin.sharan.dev")).toBe(true);
    expect(isSafeHref("#install")).toBe(true);
    expect(isSafeHref("data:text/html,x")).toBe(false);
  });

  it("keeps HTML as plain text", () => {
    expect(parseInline("<script>alert(1)</script>")).toEqual([
      { type: "text", value: "<script>alert(1)</script>" },
    ]);
  });

  it("does not format inside code", () => {
    expect(parseInline("`**x**`")).toEqual([{ type: "code", value: "**x**" }]);
  });
});

describe("parseMarkdown", () => {
  it("parses headings with unique slug ids", () => {
    const blocks = parseMarkdown("## Usage\n### The `.env`\n## Usage\n# Top");
    expect(
      blocks.map((b) => (b.type === "heading" ? [b.level, b.id] : b.type)),
    ).toEqual([
      [2, "usage"],
      [3, "the-env"],
      [2, "usage-1"],
      [2, "top"],
    ]);
  });

  it("joins paragraph lines and splits on blank lines", () => {
    const blocks = parseMarkdown("one\ntwo\n\nthree");
    expect(blocks).toEqual([
      { type: "paragraph", children: [{ type: "text", value: "one two" }] },
      { type: "paragraph", children: [{ type: "text", value: "three" }] },
    ]);
  });

  it("parses lists with continuation lines", () => {
    const [list] = parseMarkdown("- a\n  more\n* `b`\n");
    expect(list).toEqual({
      type: "list",
      items: [
        [{ type: "text", value: "a more" }],
        [{ type: "code", value: "b" }],
      ],
    });
  });

  it("parses fenced code with lang and filename, verbatim", () => {
    const [code] = parseMarkdown(
      "```dotenv filename=.env\nFIN_APP=laravel\n\n## not a heading\n```",
    );
    expect(code).toEqual({
      type: "code",
      lang: "dotenv",
      filename: ".env",
      code: "FIN_APP=laravel\n\n## not a heading",
    });
    expect(parseMarkdown("~~~\nx\n~~~")[0]).toEqual({
      type: "code",
      code: "x",
    });
  });

  it("parses pipe tables with inline formatting in cells", () => {
    const [table] = parseMarkdown(
      "| Property | Value |\n| --- | :---: |\n| Host | `fin_mysql` |\n| Pipe | a \\| b |",
    );
    expect(table).toEqual({
      type: "table",
      head: ["Property", "Value"],
      rows: [
        [
          [{ type: "text", value: "Host" }],
          [{ type: "code", value: "fin_mysql" }],
        ],
        [[{ type: "text", value: "Pipe" }], [{ type: "text", value: "a | b" }]],
      ],
    });
  });

  it("parses callouts and plain quotes", () => {
    const blocks = parseMarkdown(
      "> [!WARNING] Shared credentials\n> Local only.\n>\n> Second.\n\n> plain",
    );
    expect(blocks).toEqual([
      {
        type: "callout",
        kind: "warn",
        title: "Shared credentials",
        paragraphs: [
          [{ type: "text", value: "Local only." }],
          [{ type: "text", value: "Second." }],
        ],
      },
      {
        type: "callout",
        kind: "info",
        title: undefined,
        paragraphs: [[{ type: "text", value: "plain" }]],
      },
    ]);
    expect(parseMarkdown("> [!TIP]\n> x")[0]).toMatchObject({
      kind: "tip",
      title: undefined,
    });
  });

  it("treats a pipe line without a separator as a paragraph", () => {
    expect(parseMarkdown("| a |")[0].type).toBe("paragraph");
  });
});

describe("splitForManifest", () => {
  it("splits before the second H2", () => {
    const blocks = parseMarkdown("## Overview\nx\n### Sub\n## Usage\ny");
    const [before, after] = splitForManifest(blocks);
    expect(before.map((b) => b.type)).toEqual([
      "heading",
      "paragraph",
      "heading",
    ]);
    expect(after[0]).toMatchObject({ type: "heading", id: "usage" });
  });

  it("puts everything before when there is at most one H2", () => {
    const blocks = parseMarkdown("## Overview\nx");
    expect(splitForManifest(blocks)).toEqual([blocks, []]);
  });
});

it("inlineText flattens nodes", () => {
  expect(inlineText(parseInline("**a** `b` [c](/d)"))).toBe("a b c");
});
