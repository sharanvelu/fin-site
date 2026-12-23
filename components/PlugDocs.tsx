import Link from "next/link";
import type { ReactNode } from "react";
import { CodeBlock } from "@/components/CodeBlock";
import { Callout, Code, H2, H3, P, RefTable } from "@/components/Prose";
import type { Block, Inline } from "@/lib/markdown";

/**
 * Renders a plug README's block AST (lib/markdown.ts) with the prose
 * primitives. Every string becomes a React text node — Markdown from the
 * registry can never inject markup.
 */
export function InlineNodes({ nodes }: { nodes: Inline[] }) {
  return (
    <>
      {nodes.map((node, i) => {
        switch (node.type) {
          case "text":
            return <span key={i}>{node.value}</span>;
          case "code":
            return <Code key={i}>{node.value}</Code>;
          case "strong":
            return (
              <strong key={i} className="font-semibold text-fg">
                <InlineNodes nodes={node.children} />
              </strong>
            );
          case "link": {
            const children = <InlineNodes nodes={node.children} />;
            const className = "text-accent hover:underline";
            return node.href.startsWith("/") ? (
              <Link key={i} href={node.href} className={className}>
                {children}
              </Link>
            ) : node.href.startsWith("#") ? (
              <a key={i} href={node.href} className={className}>
                {children}
              </a>
            ) : (
              <a
                key={i}
                href={node.href}
                className={className}
                rel="noopener noreferrer nofollow"
              >
                {children}
              </a>
            );
          }
        }
      })}
    </>
  );
}

function renderBlock(block: Block, key: number): ReactNode {
  switch (block.type) {
    case "heading":
      return block.level === 2 ? (
        <H2 key={key} id={block.id}>
          <InlineNodes nodes={block.children} />
        </H2>
      ) : (
        <H3 key={key} id={block.id}>
          <InlineNodes nodes={block.children} />
        </H3>
      );
    case "paragraph":
      return (
        <P key={key}>
          <InlineNodes nodes={block.children} />
        </P>
      );
    case "list":
      return (
        <ul
          key={key}
          className="my-4 list-disc space-y-1.5 pl-6 leading-relaxed text-fg-muted"
        >
          {block.items.map((item, i) => (
            <li key={i}>
              <InlineNodes nodes={item} />
            </li>
          ))}
        </ul>
      );
    case "code":
      return (
        <CodeBlock
          key={key}
          code={block.code}
          lang={block.lang}
          filename={block.filename}
        />
      );
    case "table":
      return (
        <RefTable
          key={key}
          head={block.head}
          rows={block.rows.map((row) =>
            row.map((cell, j) => <InlineNodes key={j} nodes={cell} />),
          )}
        />
      );
    case "callout":
      return (
        <Callout key={key} kind={block.kind} title={block.title}>
          {block.paragraphs.map((p, i) => (
            <p key={i} className={i ? "mt-2" : undefined}>
              <InlineNodes nodes={p} />
            </p>
          ))}
        </Callout>
      );
  }
}

export function PlugDocs({ blocks }: { blocks: Block[] }) {
  return <>{blocks.map(renderBlock)}</>;
}
