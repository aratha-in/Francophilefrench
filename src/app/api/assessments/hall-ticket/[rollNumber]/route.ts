import { NextResponse } from "next/server";
import { getAdminSessionFromCookies } from "@/lib/assessment-auth";
import {
  findRegistrationByRollNumber,
  getAdminSettings,
} from "@/lib/assessment-store";
import { generateHallTicketPdf } from "@/lib/hall-ticket-pdf";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ rollNumber: string }> }
) {
  try {
    const { rollNumber } = await context.params;
    const { searchParams } = new URL(request.url);
    const emailParam = (searchParams.get("email") ?? "").trim().toLowerCase();

    const adminSession = await getAdminSessionFromCookies();
    const record = await findRegistrationByRollNumber(rollNumber);
    if (!record) {
      return NextResponse.json(
        { ok: false, error: "Registration not found." },
        { status: 404 }
      );
    }

    const { registration, session } = record;
    const emailMatches =
      Boolean(emailParam) &&
      registration.candidate.email.toLowerCase() === emailParam;

    if (!adminSession && !emailMatches) {
      return NextResponse.json(
        { ok: false, error: "Email verification is required to download this Hall Ticket." },
        { status: 403 }
      );
    }

    if (
      !adminSession &&
      (session.publication_status !== "Published" ||
        registration.registration_status !== "Confirmed" ||
        !registration.allocated_start_time ||
        !registration.allocated_end_time)
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: "Hall ticket is available only after the examination schedule is published.",
        },
        { status: 403 }
      );
    }

    const settings = await getAdminSettings();
    const pdfBytes = await generateHallTicketPdf({
      registration,
      session,
      settings,
    });

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="Hall-Ticket-${registration.roll_number}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("hall-ticket API error:", err);
    return NextResponse.json(
      { ok: false, error: "Unable to generate PDF hall ticket." },
      { status: 500 }
    );
  }
}
