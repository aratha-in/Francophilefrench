import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/assessment-auth";
import { resendNotificationForRegistration } from "@/lib/assessment-store";
import { AssessmentError } from "@/lib/assessment-types";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { response } = await requireAdminSession();
  if (response) return response;

  try {
    const { id } = await context.params;
    const body = (await request.json()) as { kind?: "confirmation" | "allocation" };
    const kind = body.kind === "allocation" ? "allocation" : "confirmation";
    const result = await resendNotificationForRegistration(id, kind);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof AssessmentError) {
      return NextResponse.json(
        { ok: false, code: err.code, error: err.message },
        { status: err.status }
      );
    }
    console.error("resend notification error:", err);
    return NextResponse.json(
      { ok: false, error: "Unable to resend notification." },
      { status: 500 }
    );
  }
}
