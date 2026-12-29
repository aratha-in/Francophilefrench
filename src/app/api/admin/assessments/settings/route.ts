import { NextResponse } from "next/server";
import { computeSlotCapacity } from "@/lib/assessment-allocator";
import { requireAdminSession } from "@/lib/assessment-auth";
import {
  getAdminSettings,
  updateAdminSettings,
} from "@/lib/assessment-store";
import { AdminSettingsRecord, AssessmentError } from "@/lib/assessment-types";

export const dynamic = "force-dynamic";

export async function GET() {
  const { response } = await requireAdminSession();
  if (response) return response;

  try {
    const settings = await getAdminSettings();
    const capacity = computeSlotCapacity({
      startTime: settings.examination_start_time,
      endTime: settings.examination_end_time,
      assessmentDuration: settings.assessment_duration,
      bufferDuration: settings.buffer_duration,
      numberOfStations: settings.number_of_stations,
    });
    return NextResponse.json({ ok: true, settings, slotCapacity: capacity });
  } catch (err) {
    console.error("get settings error:", err);
    return NextResponse.json(
      { ok: false, error: "Unable to load settings." },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
  const { response } = await requireAdminSession();
  if (response) return response;

  try {
    const body = (await request.json()) as Partial<
      Omit<AdminSettingsRecord, "id" | "updated_at">
    >;
    const updated = await updateAdminSettings(body);
    const capacity = computeSlotCapacity({
      startTime: updated.examination_start_time,
      endTime: updated.examination_end_time,
      assessmentDuration: updated.assessment_duration,
      bufferDuration: updated.buffer_duration,
      numberOfStations: updated.number_of_stations,
    });
    return NextResponse.json({ ok: true, settings: updated, slotCapacity: capacity });
  } catch (err) {
    if (err instanceof AssessmentError) {
      return NextResponse.json(
        { ok: false, code: err.code, error: err.message },
        { status: err.status }
      );
    }
    console.error("update settings error:", err);
    return NextResponse.json(
      { ok: false, error: "Unable to save settings." },
      { status: 500 }
    );
  }
}
