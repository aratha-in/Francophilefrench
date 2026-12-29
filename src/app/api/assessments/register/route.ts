import { NextResponse } from "next/server";
import { registerCandidate } from "@/lib/assessment-store";
import { AssessmentError } from "@/lib/assessment-types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const confirmation = await registerCandidate({
      fullName: body.fullName,
      mobileNumber: body.mobileNumber,
      email: body.email,
      assessmentType: body.assessmentType,
      examinationDate: body.examinationDate,
    });

    return NextResponse.json({ ok: true, confirmation }, { status: 201 });
  } catch (err) {
    if (err instanceof AssessmentError) {
      return NextResponse.json(
        { ok: false, code: err.code, error: err.message },
        { status: err.status }
      );
    }
    console.error("register API error:", err);
    return NextResponse.json(
      { ok: false, error: "An unexpected error occurred during registration." },
      { status: 500 }
    );
  }
}
