import { track } from "@/lib/analytics";

const KEY = "guguletter-login-pending";
const MAX_AGE_MS = 30 * 60 * 1000;

/** 카카오로 이동하기 전에 로그인 시도를 적어 둔다. 돌아왔을 때 완료 이벤트를 한 번만 보내기 위함 */
export function markLoginPending(entryPath: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ entryPath, at: Date.now() }));
  } catch {
    // 저장소를 쓸 수 없어도 로그인은 계속한다
  }
}

export function trackLoginComplete() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    localStorage.removeItem(KEY);
    const { entryPath, at } = JSON.parse(raw);
    if (Date.now() - at > MAX_AGE_MS) return;
    track("login_complete", { login_type: "KAKAO", entry_path: entryPath });
  } catch {
    // 분석 때문에 화면이 멈추지 않게 한다
  }
}
