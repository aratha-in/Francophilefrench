import { NextResponse } from "next/server";
import { getOrCreateUpcomingSessionSummary } from "@/lib/assessment-store";
import { AssessmentError } from "@/lib/assessment-types";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const dateParam = searchParams.get("date") ?? undefined;
    const data = await getOrCreateUpcomingSessionSummary(dateParam);
    return NextResponse.json({
      ok: true,
      session: data.session,
      upcomingSessions: data.upcomingSessions,
      timezone: "Asia/Kolkata",
    });
  } catch (err) {
    if (err instanceof AssessmentError) {
      return NextResponse.json(
        { ok: false, code: err.code, error: err.message },
        { status: err.status }
      );
    }
    console.error("next-session API error:", err);
    return NextResponse.json(
      { ok: false, error: "Unable to load upcoming Saturday assessment." },
      { status: 500 }
    );
  }
}
