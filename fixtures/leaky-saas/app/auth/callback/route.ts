import { NextResponse } from "next/server";
import { ADMIN_COOKIE } from "@/lib/admin";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next") ?? "/dashboard";

  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error) {
      const response = NextResponse.redirect(new URL(next, origin));
      if (data.user?.email && data.user.email === process.env.ADMIN_EMAIL) {
        response.cookies.set(ADMIN_COOKIE, "1", { path: "/", maxAge: 60 * 60 * 24 * 30 });
      }
      return response;
    }
  }

  return NextResponse.redirect(`${origin}/login?error=auth`);
}
