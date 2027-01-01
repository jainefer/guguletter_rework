export function startKakaoLogin(next: string) {
  window.location.assign(`/auth/kakao?${new URLSearchParams({ next })}`);
}
