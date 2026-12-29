import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/assessment-auth";
import { getAdminOverview } from "@/lib/assessment-store";
import { AssessmentError } from "@/lib/assessment-types";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { response } = await requireAdminSession();
  if (response) return response;

  try {
    const { searchParams } = new URL(request.url);
    const data = await getAdminOverview({
      sessionId: searchParams.get("sessionId") ?? undefined,
      search: searchParams.get("search") ?? undefined,
      assessmentType: searchParams.get("type") ?? undefined,
      status: searchParams.get("status") ?? undefined,
    });
    return NextResponse.json({ ok: true, ...data });
  } catch (err) {
    if (err instanceof AssessmentError) {
      return NextResponse.json(
        { ok: false, code: err.code, error: err.message },
        { status: err.status }
      );
    }
    console.error("admin overview error:", err);
    return NextResponse.json(
      { ok: false, error: "Unable to load admin overview." },
      { status: 500 }
    );
  }
}
