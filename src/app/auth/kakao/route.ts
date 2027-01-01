import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * 카카오 로그인 시작.
 * Supabase는 카카오에 account_email을 항상 요청하는데, 비즈 앱이 아니면 이 권한이 없어
 * KOE205로 실패한다. 그래서 기본은 닉네임만 요청하고, 카카오에서 이메일 동의항목을 켠 뒤
 * KAKAO_EMAIL_SCOPE=1을 설정하면 예전 계정 연결에 쓸 이메일도 요청한다.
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
    kakaoUrl.searchParams.set(
      "scope",
      process.env.KAKAO_EMAIL_SCOPE === "1"
        ? "profile_nickname account_email"
        : "profile_nickname"
    );
    return NextResponse.redirect(kakaoUrl);
  } catch (error) {
    console.error("[auth/kakao]", error);
    return NextResponse.redirect(new URL("/login?error=auth", origin));
  }
}
