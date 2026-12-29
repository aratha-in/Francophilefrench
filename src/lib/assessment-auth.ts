import crypto from "crypto";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";

export const ADMIN_COOKIE_NAME = "ff_assessment_admin";
const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours

export interface AdminSessionPayload {
  sub: string;
  email: string;
  role: "admin";
  exp: number;
}

function getSigningSecret(): string {
  const secret = process.env.ASSESSMENT_ADMIN_SECRET || process.env.JWT_SECRET;
  if (!secret) {
    throw new Error(
      "ASSESSMENT_ADMIN_SECRET (or JWT_SECRET) must be set in environment variables."
    );
  }
  return secret;
}

export function getConfiguredAdminCredentials(): {
  email: string;
  password: string;
} | null {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) return null;
  return { email, password };
}

function timingSafeEqualsString(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function verifyAdminCredentials(email: string, password: string): boolean {
  const configured = getConfiguredAdminCredentials();
  if (!configured) return false;
  const normalizedEmail = email.trim().toLowerCase();
  return (
    timingSafeEqualsString(normalizedEmail, configured.email) &&
    timingSafeEqualsString(password, configured.password)
  );
}

function signToken(payload: AdminSessionPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyAdminToken(token: string | undefined | null): AdminSessionPayload | null {
  if (!token) return null;
  try {
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [encoded, signature] = parts;
    const expected = crypto
      .createHmac("sha256", getSigningSecret())
      .update(encoded)
      .digest("base64url");

    const sigBuf = Buffer.from(signature, "utf8");
    const expBuf = Buffer.from(expected, "utf8");
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as AdminSessionPayload;
    if (payload.role !== "admin" || !payload.email || !payload.exp) return null;
    if (Date.now() / 1000 > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function createAdminSessionCookie(email: string): {
  name: string;
  value: string;
  options: {
    httpOnly: boolean;
    secure: boolean;
    sameSite: "lax";
    path: string;
    maxAge: number;
  };
} {
  const payload: AdminSessionPayload = {
    sub: "assessment-admin",
    email: email.trim().toLowerCase(),
    role: "admin",
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  return {
    name: ADMIN_COOKIE_NAME,
    value: signToken(payload),
    options: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    },
  };
}

export async function getAdminSessionFromCookies(): Promise<AdminSessionPayload | null> {
  const store = await cookies();
  const token = store.get(ADMIN_COOKIE_NAME)?.value;
  return verifyAdminToken(token);
}

export async function requireAdminSession(): Promise<
  { session: AdminSessionPayload; response: null } | { session: null; response: NextResponse }
> {
  const session = await getAdminSessionFromCookies();
  if (!session) {
    return {
      session: null,
      response: NextResponse.json(
        { ok: false, error: "Administrator authentication required." },
        { status: 401 }
      ),
    };
  }
  return { session, response: null };
}
