import { getSupabaseAdmin } from "@/server/supabase-admin";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/supabase/env";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

function resolveRedirectOrigin(request: NextRequest, fallbackOrigin: string) {
  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProto = request.headers.get("x-forwarded-proto") ?? "https";

  if (process.env.NODE_ENV === "development") {
    return fallbackOrigin;
  }

  if (forwardedHost) {
    return `${forwardedProto}://${forwardedHost}`;
  }

  return fallbackOrigin;
}

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  let next = searchParams.get("next") ?? "/home";

  if (!next.startsWith("/")) {
    next = "/home";
  }

  const redirectOrigin = resolveRedirectOrigin(request, origin);

  if (!code) {
    return NextResponse.redirect(`${redirectOrigin}/login?error=auth`);
  }

  const cookieStore = await cookies();
  const supabase = createServerClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        },
      },
    }
  );

  const { data, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    console.error("[auth/callback] exchangeCodeForSession failed:", error.message);
    return NextResponse.redirect(`${redirectOrigin}/login?error=auth`);
  }

  // 예전 서비스 계정이 있으면 이어준다. 실패해도 로그인은 막지 않고 다음 로그인 때 다시 시도한다.
  const { error: claimError } = await getSupabaseAdmin().rpc(
    "claim_legacy_account",
    { p_user: data.user.id }
  );
  if (claimError) {
    console.error("[auth/callback] claim_legacy_account failed:", claimError.message);
  }

  return NextResponse.redirect(`${redirectOrigin}${next}`);
}
