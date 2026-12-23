"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { createApiClient, setApiClientRevoked } from "@/lib/api-clients";
import { recordAudit } from "@/lib/audit-store";
import { requireAdmin, requireUser, type SessionUser } from "@/lib/auth";
import { clientIpFromHeaders } from "@/lib/ip-allowlist";
import { MAX_DESCRIPTION, isPlugType } from "@/lib/plug-registry";
import { editPlugMetadata, yankVersion } from "@/lib/registry";
import { canManagePlugs, displayName } from "@/lib/roles";
import { redirect } from "next/navigation";

/** Admins and editors — the registry's plug/version management gate. */
async function requirePlugManager(): Promise<SessionUser> {
  const user = await requireUser();
  if (!canManagePlugs(user.role)) redirect("/ap");
  return user;
}

async function audit(
  user: SessionUser,
  action: string,
  target: string,
  metadata?: Record<string, unknown>,
) {
  const h = await headers();
  await recordAudit({
    actorType: "user",
    userId: Number(user.id),
    actorLabel: displayName(user),
    action,
    target,
    outcome: "success",
    ip: clientIpFromHeaders(h),
    userAgent: h.get("user-agent")?.slice(0, 512) ?? null,
    metadata: metadata ?? null,
  });
}

export type FormState = { ok?: string; error?: string } | null;

export async function updatePlugMetadataAction(
  _: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requirePlugManager();
  const name = String(formData.get("name") ?? "");
  const type = String(formData.get("type") ?? "");
  const description = String(formData.get("description") ?? "").trim();
  if (!isPlugType(type)) return { error: "Invalid type." };
  if (!description || description.length > MAX_DESCRIPTION) {
    return {
      error: `Description is required (max ${MAX_DESCRIPTION} characters).`,
    };
  }
  try {
    await editPlugMetadata(name, { type, description });
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Update failed." };
  }
  await audit(user, "plug.update", name, { type, description });
  revalidatePath(`/ap/plugs/${name}`);
  return { ok: "Saved." };
}

export async function setVersionYankedAction(
  formData: FormData,
): Promise<void> {
  const user = await requirePlugManager();
  const name = String(formData.get("name") ?? "");
  const version = String(formData.get("version") ?? "");
  const yank = String(formData.get("yank") ?? "") === "true";
  const reason =
    String(formData.get("reason") ?? "")
      .trim()
      .slice(0, 500) || null;
  await yankVersion(name, version, yank, reason);
  await audit(
    user,
    yank ? "version.yank" : "version.unyank",
    `${name}@${version}`,
    yank && reason ? { reason } : undefined,
  );
  revalidatePath(`/ap/plugs/${name}`);
  revalidatePath("/ap/plugs");
  // A yank can move `latest`, so the public plug pages change too.
  revalidatePath(`/docs/plugs/${name}`, "layout");
}

export type CreateClientState =
  | { error: string }
  | { clientId: string; clientSecret: string; name: string }
  | null;

export async function createApiClientAction(
  _: CreateClientState,
  formData: FormData,
): Promise<CreateClientState> {
  const user = await requireAdmin();
  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim() || null;
  if (!name || name.length > 100) {
    return { error: "Name is required (max 100 characters)." };
  }
  if (description && description.length > 500) {
    return { error: "Description is too long (max 500 characters)." };
  }
  const { client, clientSecret } = await createApiClient({
    name,
    description,
    createdBy: Number(user.id),
  });
  await audit(user, "client.create", client.client_id, { name });
  revalidatePath("/ap/clients");
  return { clientId: client.client_id, clientSecret, name: client.name };
}

export async function setApiClientRevokedAction(
  formData: FormData,
): Promise<void> {
  const user = await requireAdmin();
  const id = Number(formData.get("id"));
  if (!Number.isInteger(id) || id <= 0) throw new Error("Invalid client.");
  const revoke = String(formData.get("revoke") ?? "") === "true";
  const client = await setApiClientRevoked(id, revoke);
  if (client) {
    await audit(
      user,
      revoke ? "client.revoke" : "client.restore",
      client.client_id,
    );
  }
  revalidatePath("/ap/clients");
  revalidatePath(`/ap/clients/${id}`);
}
