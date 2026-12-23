/** Registry limits, tunable by env (read per call, never at module load). */
function intEnv(name: string, fallback: number): number {
  const value = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export const registryLimits = {
  /** Largest plug file accepted by the publish API, bytes. */
  maxPlugBytes: () => intEnv("REGISTRY_MAX_PLUG_BYTES", 256 * 1024),
  /** Lifetime of presigned download URLs, seconds. */
  downloadUrlTtl: () => intEnv("REGISTRY_DOWNLOAD_TTL_SECONDS", 300),
  /** Private-API requests allowed per client per minute. */
  clientRequestsPerMinute: () =>
    intEnv("REGISTRY_CLIENT_REQUESTS_PER_MINUTE", 120),
  /** Failed private-API authentications allowed per IP per 10 minutes. */
  authFailuresPerIp: () => intEnv("REGISTRY_AUTH_FAILURES_PER_IP", 10),
};
