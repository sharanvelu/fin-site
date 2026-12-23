import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PlugPage } from "@/components/PlugPage";
import { loadPlugPage } from "@/lib/plug-page";

/* One version's docs — ISR like /docs/plugs/[plug] (see there). */
export const revalidate = 300;
export const dynamicParams = true;

export function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ plug: string; version: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { plug, version } = await params;
  const data = await loadPlugPage(plug, version);
  if (!data) return {};
  return {
    title: `${data.docs?.title ?? data.plug.name} plug ${data.version.version}`,
    description: data.docs?.summary ?? data.version.description,
  };
}

export default async function PlugVersionPage({ params }: Props) {
  const { plug, version } = await params;
  if (version === "latest") notFound();
  const data = await loadPlugPage(plug, version);
  if (!data) notFound();
  return <PlugPage data={data} />;
}
