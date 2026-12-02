import { NextResponse } from "next/server";
import { ApiError } from "@/lib/api-error";
import { authErrorBody, isAuthError } from "@/lib/auth";

export function newRequestId() {
  return `req_${crypto.randomUUID()}`;
}

export { ApiError };

/** Maps auth errors and ApiErrors to their status; everything else to a safe 400/500 message. */
export function errorResponse(error: unknown, requestId: string, fallback: string, status: 400 | 500 = 400) {
  if (isAuthError(error)) return NextResponse.json(authErrorBody(error, requestId), { status: error.status });
  if (error instanceof ApiError) return NextResponse.json({ error: { code: error.code, message: error.message, retryable: error.status === 500 }, requestId }, { status: error.status });
  const message = error instanceof Error && error.message ? error.message : fallback;
  return NextResponse.json({ error: { code: status === 500 ? "INTERNAL_ERROR" : "INVALID_REQUEST", message, retryable: status === 500 }, requestId }, { status });
}
