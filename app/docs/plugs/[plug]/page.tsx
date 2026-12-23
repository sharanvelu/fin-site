import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PlugPage } from "@/components/PlugPage";
import { loadPlugPage } from "@/lib/plug-page";

/*
 * The one exception to "docs stay static": plug pages render from the plug
 * registry (README + manifest per version). Nothing is prerendered at build
 * time — the build needs no database — each page renders on first request,
 * is cached, revalidated every 5 minutes, and revalidated on demand when a
 * version is published or yanked.
 */
export const revalidate = 300;
export const dynamicParams = true;

export function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ plug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { plug } = await params;
  const data = await loadPlugPage(plug, "latest");
  if (!data) return {};
  return {
    title: `${data.docs?.title ?? data.plug.name} plug`,
    description: data.docs?.summary ?? data.version.description,
  };
}

export default async function LatestPlugPage({ params }: Props) {
  const { plug } = await params;
  const data = await loadPlugPage(plug, "latest");
  if (!data) notFound();
  return <PlugPage data={data} />;
}
