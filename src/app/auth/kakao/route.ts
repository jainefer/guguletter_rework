import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * 카카오 로그인 시작.
 * Supabase는 카카오에 account_email을 항상 요청하는데, 비즈 앱이 아니면 이 권한이 없어
 * KOE205로 실패한다. 이 서비스는 이메일을 쓰지 않으므로 닉네임만 요청하도록 바꿔 보낸다.
 */
export async function GET(request: NextRequest) {
  const { origin, searchParams } = request.nextUrl;
  const callbackUrl = new URL("/auth/callback", origin);
  callbackUrl.searchParams.set("next", searchParams.get("next") ?? "/home");

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "kakao",
      options: { redirectTo: callbackUrl.toString(), skipBrowserRedirect: true },
    });
    if (error) throw error;

    const response = await fetch(data.url, {
      redirect: "manual",
      cache: "no-store",
    });
    const location = response.headers.get("location");
    if (!location) throw new Error(`authorize responded ${response.status}`);

    const kakaoUrl = new URL(location);
    kakaoUrl.searchParams.set("scope", "profile_nickname");
    return NextResponse.redirect(kakaoUrl);
  } catch (error) {
    console.error("[auth/kakao]", error);
    return NextResponse.redirect(new URL("/login?error=auth", origin));
  }
}
