import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/assessment-auth";
import { createOrGetSaturdaySession } from "@/lib/assessment-store";
import { AssessmentError } from "@/lib/assessment-types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const { response } = await requireAdminSession();
  if (response) return response;

  try {
    const body = (await request.json()) as {
      examinationDate?: string;
      maximumCapacity?: number;
      startTime?: string;
      endTime?: string;
    };
    const session = await createOrGetSaturdaySession({
      examinationDate: body.examinationDate ?? "",
      maximumCapacity:
        body.maximumCapacity !== undefined ? Number(body.maximumCapacity) : undefined,
      startTime: body.startTime,
      endTime: body.endTime,
    });
    return NextResponse.json({ ok: true, session }, { status: 201 });
  } catch (err) {
    if (err instanceof AssessmentError) {
      return NextResponse.json(
        { ok: false, code: err.code, error: err.message },
        { status: err.status }
      );
    }
    console.error("create session error:", err);
    return NextResponse.json(
      { ok: false, error: "Unable to create examination session." },
      { status: 500 }
    );
  }
}
