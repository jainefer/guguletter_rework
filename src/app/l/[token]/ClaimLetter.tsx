"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { apiFetch, ApiError } from "@/lib/api-client";
import { useDraftStore } from "@/lib/draft-store";
import { ErrorState } from "@/components/common/ErrorState";
import type { Letter } from "@/types";

/** 로그인한 사용자가 링크를 열면 쪽지를 받고 상세 화면으로 이동한다 */
export function ClaimLetter({ token }: { token: string }) {
  const router = useRouter();
  const clearAuthContext = useDraftStore((s) => s.clearAuthContext);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    clearAuthContext();
    async function claim() {
      try {
        const res = await apiFetch<{
          data: Letter;
          view?: "received" | "sent";
        }>(`/letters/claim/${token}`, { method: "POST" });
        router.replace(
          `/letters/${res.view === "sent" ? "sent" : "received"}/${res.data.id}`
        );
      } catch (e) {
        if (e instanceof ApiError && e.status === 403) {
          setError("접근 할 수 없는 화면이에요");
        } else if (e instanceof ApiError && e.status === 404) {
          setError("존재하지 않는 쪽지예요");
        } else {
          setError("쪽지를 불러오지 못했어요.");
        }
      }
    }
    void claim();
  }, [token, router, clearAuthContext]);

  if (error) {
    return <ErrorState title={error} homeHref="/home" />;
  }

  return (
    <main className="min-h-screen bg-[var(--color-bg)]" aria-busy="true" />
  );
}
