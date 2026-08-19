/**
 * A single error type carrying an HTTP-ish status so the domain layer can stay
 * transport-agnostic while the Express layer maps it to a response.
 */
export class DomainError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export const notFound = (message: string): DomainError =>
  new DomainError(404, message, "not_found");

export const forbidden = (message: string): DomainError =>
  new DomainError(403, message, "forbidden");

export const badRequest = (message: string): DomainError =>
  new DomainError(400, message, "bad_request");

export const conflict = (message: string): DomainError =>
  new DomainError(409, message, "conflict");
