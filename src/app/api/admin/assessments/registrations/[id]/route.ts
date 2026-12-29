import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/assessment-auth";
import { updateRegistrationAdmin } from "@/lib/assessment-store";
import { AssessmentError, AssessmentType } from "@/lib/assessment-types";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { response } = await requireAdminSession();
  if (response) return response;

  try {
    const { id } = await context.params;
    const body = (await request.json()) as {
      fullName?: string;
      mobileNumber?: string;
      email?: string;
      assessmentType?: AssessmentType;
      action?: "cancel" | "restore";
      reopenSession?: boolean;
      allocatedStartTime?: string | null;
      allocatedEndTime?: string | null;
      stationNumber?: number | null;
    };

    const result = await updateRegistrationAdmin(id, body);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof AssessmentError) {
      return NextResponse.json(
        { ok: false, code: err.code, error: err.message },
        { status: err.status }
      );
    }
    console.error("registration update error:", err);
    return NextResponse.json(
      { ok: false, error: "Unable to update registration." },
      { status: 500 }
    );
  }
}
