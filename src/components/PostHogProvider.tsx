"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { trackLoginComplete } from "@/lib/login-tracking";
import { loadPostHog, isPostHogEnabled } from "@/lib/posthog";

/** 라우트 변경마다 $pageview 캡처 (App Router 수동 방식) */
function PostHogPageview() {
  const pathname = usePathname();

  useEffect(() => {
    if (!pathname) return;
    const url = window.origin + pathname;
    loadPostHog().then((ph) => ph?.capture("$pageview", { $current_url: url }));
  }, [pathname]);

  return null;
}

/** 로그인 상태에 따라 유저를 식별(identify)/초기화(reset) */
function PostHogIdentify() {
  useEffect(() => {
    if (!isPostHogEnabled) return;
    const supabase = createClient();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      loadPostHog().then((ph) => {
        if (!ph) return;
        if (session?.user) {
          // 이메일 등 개인정보는 보내지 않고 사용자 ID로만 구분한다
          ph.identify(session.user.id);
          trackLoginComplete();
        } else if (event === "SIGNED_OUT") {
          ph.reset();
        }
      });
    });

    return () => subscription.unsubscribe();
  }, []);

  return null;
}

export function PostHogProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    // 마운트 시 즉시 로드/초기화
    loadPostHog();
  }, []);

  return (
    <>
      <PostHogPageview />
      <PostHogIdentify />
      {children}
    </>
  );
}
