import { NextResponse } from "next/server";
import { getAdminSessionFromCookies } from "@/lib/assessment-auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getAdminSessionFromCookies();
  if (!session) {
    return NextResponse.json({ ok: false, authenticated: false }, { status: 401 });
  }
  return NextResponse.json({
    ok: true,
    authenticated: true,
    admin: { email: session.email, role: session.role },
  });
}
