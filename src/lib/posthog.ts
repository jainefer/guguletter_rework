import type { CaptureResult, PostHog } from "posthog-js";

const POSTHOG_KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY;
const POSTHOG_HOST =
  process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://us.i.posthog.com";

/** 키가 세팅된 경우에만 PostHog를 활성화한다. (미설정 시 전부 no-op) */
export const isPostHogEnabled = Boolean(POSTHOG_KEY);

/**
 * 주소에서 사적인 값을 지운다.
 * - /l/{token}: 토큰만 알면 쪽지를 열 수 있으므로 가린다
 * - 쿼리/해시: 공유 링크(/send/complete?url=)나 이름(/write?name=)이 들어간다
 */
function scrubString(value: string): string {
  const withoutQuery = /^(https?:\/\/|\/)/.test(value)
    ? value.replace(/[?#].*$/, "")
    : value;
  return withoutQuery.replace(/(\/|%2F)l(\/|%2F)[^/?#&%\s]+/gi, "$1l$2[token]");
}

function scrub(value: unknown): unknown {
  if (typeof value === "string") return scrubString(value);
  if (Array.isArray(value)) return value.map(scrub);
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(
      Object.entries(value).map(([key, v]) => [key, scrub(v)])
    );
  }
  return value;
}

/** 모든 이벤트가 전송 직전에 거치는 필터 */
function scrubEvent(event: CaptureResult | null): CaptureResult | null {
  if (!event) return null;
  const properties = scrub(event.properties) as CaptureResult["properties"];
  // 쪽지 링크 페이지의 제목에는 보낸 사람 이름이 들어갈 수 있다
  delete properties.title;
  return {
    ...event,
    properties,
    $set: scrub(event.$set) as CaptureResult["$set"],
    $set_once: scrub(event.$set_once) as CaptureResult["$set_once"],
  };
}

let instance: PostHog | null = null;
let loadingPromise: Promise<PostHog | null> | null = null;

/**
 * PostHog를 지연 로드 + 초기화한다.
 * - 키가 없거나 서버면 null 반환 (posthog-js 청크 자체를 받지 않음)
 * - 여러 번 호출해도 한 번만 초기화
 */
export function loadPostHog(): Promise<PostHog | null> {
  if (typeof window === "undefined" || !isPostHogEnabled) {
    return Promise.resolve(null);
  }
  if (instance) return Promise.resolve(instance);
  if (!loadingPromise) {
    loadingPromise = import("posthog-js").then(({ default: posthog }) => {
      posthog.init(POSTHOG_KEY as string, {
        api_host: POSTHOG_HOST,
        // 쪽지 내용이 섞여 나가지 않도록 자동 수집과 화면 녹화는 끄고,
        // 직접 심은 이벤트(track)와 페이지 조회만 보낸다
        autocapture: false,
        capture_heatmaps: false,
        capture_dead_clicks: false,
        capture_exceptions: false,
        capture_performance: false,
        disable_session_recording: true,
        disable_surveys: true,
        disable_external_dependency_loading: true,
        // 대시보드 설정으로 위 기능이 켜지는 것을 막고, 필터를 거치지 않는 요청도 없앤다
        advanced_disable_flags: true,
        before_send: scrubEvent,
        // App Router에서는 라우트 변경 시 수동으로 $pageview 캡처
        capture_pageview: false,
        capture_pageleave: true,
        // 익명 이벤트는 수집하되, person 프로필은 로그인(identify) 시에만 생성
        person_profiles: "identified_only",
        persistence: "localStorage+cookie",
      });
      instance = posthog;
      return instance;
    });
  }
  return loadingPromise;
}

/** 이미 초기화된 인스턴스를 동기적으로 반환 (없으면 null) */
export function getPostHog(): PostHog | null {
  return instance;
}
