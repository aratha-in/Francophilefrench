import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);

    const { count, error } = await supabase
      .from("inquiries")
      .select("id", { count: "exact", head: true });

    if (error) {
      return NextResponse.json(
        {
          ok: false,
          error: error.message,
          code: error.code ?? null,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      table: "inquiries",
      rowCount: count ?? 0,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to connect to Supabase";
    return NextResponse.json(
      {
        ok: false,
        error: message,
      },
      { status: 500 }
    );
  }
}
