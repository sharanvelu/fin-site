/** An error with an HTTP status and a stable machine-readable code. */
export class RegistryError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "RegistryError";
  }
}

export const notFound = (message: string) =>
  new RegistryError(404, "not_found", message);
export const badRequest = (message: string, details?: unknown) =>
  new RegistryError(400, "bad_request", message, details);
export const conflict = (message: string, details?: unknown) =>
  new RegistryError(409, "conflict", message, details);
