import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/assessment-auth";
import { updateSessionAction } from "@/lib/assessment-store";
import { AssessmentError } from "@/lib/assessment-types";

export const dynamic = "force-dynamic";

const ALLOWED_ACTIONS = new Set([
  "close",
  "reopen",
  "cancel",
  "generate_schedule",
  "publish_schedule",
  "unpublish_schedule",
]);

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { response } = await requireAdminSession();
  if (response) return response;

  try {
    const { id } = await context.params;
    const body = (await request.json()) as { action?: string };
    const action = body.action ?? "";
    if (!ALLOWED_ACTIONS.has(action)) {
      return NextResponse.json(
        { ok: false, error: "Unsupported session action." },
        { status: 400 }
      );
    }

    const result = await updateSessionAction(
      id,
      action as
        | "close"
        | "reopen"
        | "cancel"
        | "generate_schedule"
        | "publish_schedule"
        | "unpublish_schedule"
    );
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof AssessmentError) {
      return NextResponse.json(
        { ok: false, code: err.code, error: err.message },
        { status: err.status }
      );
    }
    console.error("session action error:", err);
    return NextResponse.json(
      { ok: false, error: "Unable to update examination session." },
      { status: 500 }
    );
  }
}
