import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/assessment-auth";
import { formatIstDateTime, formatTime12h } from "@/lib/assessment-dates";
import { getAdminOverview, sanitizeCsvCell } from "@/lib/assessment-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { response } = await requireAdminSession();
  if (response) return response;

  try {
    const { searchParams } = new URL(request.url);
    const data = await getAdminOverview({
      sessionId: searchParams.get("sessionId") ?? undefined,
    });

    const headers = [
      "Roll Number",
      "Candidate Name",
      "Mobile",
      "Email",
      "Exam Type",
      "Examination Date",
      "Time Slot (IST)",
      "Station",
      "Registration Status",
      "Notification Status",
      "Registered At (IST)",
    ];

    const rows = data.registrations.map((r) => {
      const slot =
        r.allocated_start_time && r.allocated_end_time
          ? `${formatTime12h(r.allocated_start_time)} - ${formatTime12h(r.allocated_end_time)}`
          : "Pending";
      return [
        r.roll_number,
        r.candidate.full_name,
        r.candidate.mobile_number,
        r.candidate.email,
        r.assessment_type,
        data.selectedSession?.examinationDate ?? "",
        slot,
        r.station_number ? `Station ${r.station_number}` : "",
        r.registration_status,
        r.notification_status,
        formatIstDateTime(r.registered_at),
      ]
        .map(sanitizeCsvCell)
        .join(",");
    });

    // UTF-8 BOM makes Excel open accented characters cleanly
    const csv = `\uFEFF${headers.map(sanitizeCsvCell).join(",")}\r\n${rows.join("\r\n")}`;
    const filenameDate = data.selectedSession?.examinationDate ?? "all";

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="tcf-tef-candidates-${filenameDate}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("export CSV error:", err);
    return NextResponse.json(
      { ok: false, error: "Unable to export CSV." },
      { status: 500 }
    );
  }
}
