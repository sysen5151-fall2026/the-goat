/**
 * A deliberate, user-safe error with its own HTTP status (e.g. a plan that
 * isn't found or isn't yours). Framework-free so data modules can throw it;
 * lib/api-helpers.ts errorResponse turns it into the standard error body.
 */
export class ApiError extends Error {
  constructor(
    public readonly status: 400 | 404 | 409 | 500,
    public readonly code: "INVALID_REQUEST" | "NOT_FOUND" | "LIMIT_REACHED" | "INTERNAL_ERROR",
    message: string,
  ) {
    super(message);
  }
}
