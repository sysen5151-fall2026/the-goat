import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, errorResponse, newRequestId } from "@/lib/api-helpers";
import { requireAuthenticatedUser } from "@/lib/auth";
import { PLAN_TITLE_MAX, deleteItinerary, renameItinerary } from "@/lib/nyc-account";

type RouteContext = { params: Promise<{ id: string }> };

// Whitespace runs collapse to one space; the data layer re-checks the same rule.
const renameSchema = z.object({ title: z.string().transform((value) => value.replace(/\s+/g, " ").trim()).pipe(z.string().min(1).max(PLAN_TITLE_MAX)) });

/** Rename one of the caller's saved plans: body { title }. */
export async function PATCH(request: Request, context: RouteContext) {
  const requestId = newRequestId();
  try {
    const user = await requireAuthenticatedUser(request);
    const { id } = await context.params;
    const parsed = renameSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new ApiError(400, "INVALID_REQUEST", `Plan names need 1–${PLAN_TITLE_MAX} characters.`);
    const itinerary = await renameItinerary(user.id, id, parsed.data.title);
    return NextResponse.json({ requestId, ok: true, itinerary });
  } catch (error) {
    return errorResponse(error, requestId, "This plan couldn't be renamed.");
  }
}

/** Permanently delete one of the caller's saved plans. */
export async function DELETE(request: Request, context: RouteContext) {
  const requestId = newRequestId();
  try {
    const user = await requireAuthenticatedUser(request);
    const { id } = await context.params;
    await deleteItinerary(user.id, id);
    return NextResponse.json({ requestId, ok: true });
  } catch (error) {
    return errorResponse(error, requestId, "This plan couldn't be deleted.");
  }
}
