import { useDraftStore } from "@/lib/draft-store";
import { markLoginPending } from "@/lib/login-tracking";

export function startKakaoLogin(next: string) {
  markLoginPending(useDraftStore.getState().entryPath ?? "DIRECT");
  window.location.assign(`/auth/kakao?${new URLSearchParams({ next })}`);
}
