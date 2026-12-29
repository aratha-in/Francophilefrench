import { NextResponse } from "next/server";
import {
  createAdminSessionCookie,
  getConfiguredAdminCredentials,
  verifyAdminCredentials,
} from "@/lib/assessment-auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    if (!getConfiguredAdminCredentials()) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Admin credentials are not configured. Set ADMIN_EMAIL, ADMIN_PASSWORD, and ASSESSMENT_ADMIN_SECRET in .env.local.",
        },
        { status: 503 }
      );
    }

    const body = (await request.json()) as { email?: string; password?: string };
    const email = (body.email ?? "").trim();
    const password = body.password ?? "";

    if (!email || !password) {
      return NextResponse.json(
        { ok: false, error: "Email and password are required." },
        { status: 400 }
      );
    }

    if (!verifyAdminCredentials(email, password)) {
      return NextResponse.json(
        { ok: false, error: "Invalid administrator email or password." },
        { status: 401 }
      );
    }

    const cookie = createAdminSessionCookie(email);
    const response = NextResponse.json({
      ok: true,
      admin: { email: email.toLowerCase(), role: "admin" },
    });
    response.cookies.set(cookie.name, cookie.value, cookie.options);
    return response;
  } catch (err) {
    console.error("admin login error:", err);
    return NextResponse.json(
      { ok: false, error: "Authentication service error." },
      { status: 500 }
    );
  }
}
