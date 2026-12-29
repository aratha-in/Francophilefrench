import { NextResponse } from "next/server";
import { getPublicCertificate } from "@/lib/certificate-service";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const trimmed = id.trim();

    if (!trimmed) {
      return NextResponse.json(
        { message: "Certificate number is required." },
        { status: 400 }
      );
    }

    const certificate = await getPublicCertificate(trimmed);
    if (!certificate) {
      return NextResponse.json(
        { message: `Certificate "${trimmed}" not found.` },
        { status: 404 }
      );
    }

    return NextResponse.json(certificate);
  } catch (error) {
    console.error("GET public certificate error:", error);
    return NextResponse.json(
      { message: "An unexpected error occurred retrieving certificate details." },
      { status: 500 }
    );
  }
}
