import { NextResponse } from "next/server";
import { lookupCandidateRegistration } from "@/lib/assessment-store";
import { AssessmentError } from "@/lib/assessment-types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      rollNumber?: string;
      email?: string;
    };
    const result = await lookupCandidateRegistration({
      rollNumber: body.rollNumber ?? "",
      email: body.email ?? "",
    });
    return NextResponse.json({ ok: true, registration: result });
  } catch (err) {
    if (err instanceof AssessmentError) {
      return NextResponse.json(
        { ok: false, code: err.code, error: err.message },
        { status: err.status }
      );
    }
    console.error("lookup API error:", err);
    return NextResponse.json(
      { ok: false, error: "Unable to check registration status." },
      { status: 500 }
    );
  }
}
