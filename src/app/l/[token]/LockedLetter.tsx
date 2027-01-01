"use client";

import { useState } from "react";
import { FigmaImage } from "@/components/ui/FigmaImage";
import { KakaoButton } from "@/components/ui/Button";
import { useDraftStore } from "@/lib/draft-store";
import { startKakaoLogin } from "@/lib/kakao-login";
import { track } from "@/lib/analytics";

const TILE = 9;
// 줄마다 칸 수. 실제 쪽지와 무관한 장식이라 내용이나 길이를 짐작할 수 없다.
const LINES = [29, 25, 28, 16];
const SHADES = ["#d9d9d9", "#bdbdbd", "#e6e6e6", "#a9a9a9", "#cfcfcf"];

function Mosaic() {
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${30 * TILE} ${LINES.length * 3 * TILE - TILE}`}
      className="w-full"
      shapeRendering="crispEdges"
    >
      {LINES.flatMap((tiles, line) =>
        Array.from({ length: tiles * 2 }, (_, i) => (
          <rect
            key={`${line}-${i}`}
            x={(i % tiles) * TILE}
            y={(line * 3 + Math.floor(i / tiles)) * TILE}
            width={TILE}
            height={TILE}
            fill={SHADES[(i * 7 + line * 3 + ((i * i) % 11)) % SHADES.length]}
          />
        ))
      )}
    </svg>
  );
}

/** 로그인 전: 보낸 사람만 보여주고 내용은 모자이크로 가린다 */
export function LockedLetter({
  token,
  senderName,
}: {
  token: string;
  senderName: string;
}) {
  const [loading, setLoading] = useState(false);
  const setAuthContext = useDraftStore((s) => s.setAuthContext);

  function login() {
    setLoading(true);
    const returnUrl = `/l/${token}`;
    setAuthContext("MESSAGE_READ", returnUrl);
    track("signup_start", { login_type: "KAKAO", entry_path: "MESSAGE_READ" });
    startKakaoLogin(returnUrl);
  }

  return (
    <main className="flex min-h-[100dvh] flex-col bg-[var(--color-bg-content)] px-[30px] pb-10 pt-8">
      <FigmaImage
        src="/images/logo-gugu-letter-header.png"
        alt="GUGU LETTER"
        width={160}
        height={17}
        className="mx-auto h-[17px] w-auto object-contain"
      />

      <div className="flex flex-1 flex-col items-center justify-center py-10">
        <h1 className="break-keep text-center text-[20px] font-semibold leading-[1.5] tracking-[-0.22px] text-[#484848]">
          <span className="break-all text-black">{senderName}</span>
          {senderName === "익명" ? "의 친구가" : "님이"}
          <br />
          쪽지를 보냈어요
        </h1>

        <article className="mt-8 flex w-full flex-col gap-5 rounded-[16px] border border-black bg-white px-6 py-6">
          <Mosaic />
          <p className="sr-only">쪽지 내용은 로그인한 뒤 볼 수 있어요.</p>
          <p className="break-all text-right text-[18px] font-semibold text-[var(--color-text)]">
            From. {senderName}
          </p>
        </article>
      </div>

      <p className="mb-4 text-center text-[15px] text-[var(--color-text-secondary)]">
        쪽지 내용을 보려면 로그인해주세요
      </p>
      <KakaoButton disabled={loading} onClick={login}>
        {loading ? "연결 중…" : "카카오로 로그인하고 쪽지 보기"}
      </KakaoButton>
    </main>
  );
}
