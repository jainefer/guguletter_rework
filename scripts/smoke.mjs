// 로컬 통합 테스트: Supabase(로컬) + mock-kakao + Next 서버가 떠 있어야 한다.
// 실행: npm run test:local
import { createHash } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import "./load-env.mjs";

const APP = process.env.TEST_APP_URL ?? "http://localhost:3000";
const SB = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(SB ?? "")) {
  console.error("로컬 Supabase에서만 실행할 수 있습니다."); process.exit(1);
}
const admin = createClient(SB, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = Date.now().toString(36).slice(-5);
const created = new Set();
let failed = 0;
const check = (name, ok, detail) => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : " " + JSON.stringify(detail)?.slice(0, 400)}`);
};
const http = (url, o = {}) => fetch(url, { redirect: "manual", ...o, signal: AbortSignal.timeout(20_000) });

/** 브라우저처럼 카카오 로그인 → /auth/callback 까지 수행하고 쿠키를 보관한다 */
async function login(name) {
  const jar = new Map();
  const sb = createServerClient(SB, ANON, { cookies: {
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    setAll: (cs) => cs.forEach((c) => jar.set(c.name, c.value)),
  } });
  const u = { jar, name };
  u.fetch = async (path, o = {}) => {
    const res = await http(path.startsWith("http") ? path : APP + path, { ...o, headers: { ...o.headers, cookie: [...jar].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("; ") } });
    for (const c of res.headers.getSetCookie()) {
      const kv = c.split(";")[0], i = kv.indexOf("="), v = decodeURIComponent(kv.slice(i + 1));
      if (v) jar.set(kv.slice(0, i), v); else jar.delete(kv.slice(0, i));
    }
    return res;
  };
  u.api = async (method, path, body) => {
    const res = await u.fetch(`/api${path}`, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
    const text = await res.text();
    return { s: res.status, j: text ? JSON.parse(text) : null, text };
  };
  let r = await u.fetch("/auth/kakao?next=/home");
  r = await http(`${r.headers.get("location")}&name=${encodeURIComponent(name)}`);
  r = await http(r.headers.get("location"));
  const cb = await u.fetch(r.headers.get("location"));
  const { data: s } = await sb.auth.getSession();
  if (!s.session) throw new Error(`login failed: ${cb.status} ${cb.headers.get("location")}`);
  u.id = s.session.user.id; u.token = s.session.access_token; created.add(u.id);
  u.me = await u.api("GET", "/profiles/me");
  return u;
}
const rest = async (token, path, o = {}) => (await http(`${SB}/rest/v1/${path}`, { ...o, headers: { apikey: ANON, authorization: `Bearer ${token}`, "content-type": "application/json" } })).status;
const letter = (o) => ({ content: "안녕", senderNickname: "보낸이", entryPath: "receiver_home", ...o });

async function main() {
  const [A, B, C, D, W, L] = await Promise.all([..."ABCDW", "가나다라마바사아자차카타파하가나다라마바사"].map((n) => login(n + run)));
  check("로그인 + 프로필", A.me.s === 200 && A.me.j.data.received_count === 1, A.me);
  check("긴 카카오 닉네임 가입(10자로 자름)", L.me.j.data.nickname === "가나다라마바사아자차", L.me);
  const anonymous = await http(`${APP}/api/profiles/me`);
  check("비로그인 401", anonymous.status === 401, anonymous.status);

  // 쪽지 발송/수신/익명
  const sent = await A.api("POST", "/letters", letter({ receiverId: B.id, isAnonymous: true, senderNickname: "실명A" }));
  check("쪽지 발송", sent.s === 201, sent);
  const list = await B.api("GET", "/letters/received");
  const got = list.j.data.items.find((x) => x.is_anonymous);
  const detail = await B.api("GET", `/letters/received/${got?.id}`);
  check("익명 발신자 비노출", got?.sender_nickname === "익명" && ![list, detail].some((x) => x.text.includes(A.id) || x.text.includes("실명A")), detail);
  const reply = await B.api("POST", "/letters", letter({ replyToLetterId: got.id }));
  check("익명 답장 시에도 비노출", reply.s === 201 && !reply.text.includes(A.id) && !reply.text.includes("실명A"), reply);
  check("답장이 원래 발신자에게 도착", (await A.api("GET", "/letters/received")).j.data.items.length === 2);
  const react = await B.api("PUT", `/letters/${got.id}/reaction`, { emoji: "😊" });
  const sentDetail = await A.api("GET", `/letters/sent/${got.id}`);
  check("이모지 반응", react.s === 200 && sentDetail.j.data.reaction === "😊", sentDetail);
  check("남의 쪽지 조회 404", (await C.api("GET", `/letters/received/${got.id}`)).s === 404);

  // 입력 검증
  for (const [n, body] of [["빈 객체", {}], ["깨진 JSON", "{bad"], ["201자", letter({ receiverId: B.id, content: "a".repeat(201) })]]) {
    const r = await A.api("POST", "/letters", body);
    check(`잘못된 입력 400 (${n})`, r.s === 400 && r.j.message === "요청 값을 확인해주세요.", r);
  }
  check("잘못된 cursor 400", (await A.api("GET", "/letters/received?cursor=abc")).s === 400);
  check("자기에게 발송 400", (await A.api("POST", "/letters", letter({ receiverId: A.id }))).s === 400);
  const onboarding = (await C.api("GET", "/letters/received")).j.data.items.find((x) => x.is_onboarding);
  check("환영 쪽지 답장 400", (await C.api("POST", "/letters", letter({ replyToLetterId: onboarding.id }))).s === 400);
  const status = await A.api("PATCH", "/profiles/me", { status_message: "   " });
  check("공백 상태메시지 → null", status.s === 200 && status.j.data.status_message === null, status);

  // 페이지네이션
  const p1 = await A.api("GET", "/letters/received?limit=1");
  const p2 = await A.api("GET", `/letters/received?limit=1&cursor=${encodeURIComponent(p1.j.data.nextCursor)}`);
  check("페이지네이션", p2.s === 200 && p2.j.data.items.length === 1 && p2.j.data.items[0].id !== p1.j.data.items[0].id, p2);

  // 로그인 전 링크 화면
  const secret = `비밀내용${run}`;
  const locked = await Promise.all([false, true].map(async (isAnonymous) => {
    const l = await L.api("POST", "/letters", letter({ entryPath: "sender_home", receiverNickname: "받는이름", senderNickname: "실명L", content: secret, isAnonymous }));
    const html = await (await http(`${APP}/l/${l.j.data.shareUrl.split("/l/")[1]}`)).text();
    return { html, id: l.j.data.letter.id };
  }));
  check("링크 화면: 보낸 사람만 표시", locked[0].html.includes("실명L님이 쪽지를 보냈어요") && locked[0].html.includes("og-letter.png") && locked[0].html.includes("로그인하고 쪽지 보기"));
  check("링크 화면: 내용·받는 이름·id 비노출", locked.every(({ html, id }) => ![secret, "받는이름", L.id, id].some((x) => html.includes(x))));
  check("링크 화면: 익명 이름 비노출", !locked[1].html.includes("실명L") && locked[1].html.includes("익명의 친구가"));
  check("링크 화면만 열면 수령되지 않음", (await L.api("GET", `/letters/sent/${locked[0].id}`)).j.data.is_claimed === false);
  check("없는 링크 안내", (await (await http(`${APP}/l/nope`)).text()).includes("존재하지 않는 쪽지예요"));

  // 링크 쪽지 동시 수령
  const races = await Promise.all(Array.from({ length: 5 }, async () => {
    const l = await A.api("POST", "/letters", letter({ entryPath: "sender_home", receiverNickname: "친구" }));
    const path = `/letters/claim/${l.j.data.shareUrl.split("/l/")[1]}`;
    return (await Promise.all([B.api("POST", path), C.api("POST", path)])).map((x) => x.s).sort().join("/");
  }));
  check("링크 동시 수령은 한 명만, 나머지 403", races.every((x) => x === "200/403"), races);

  // 신고
  const rp = await B.api("POST", `/letters/${got.id}/report`);
  check("신고 후 숨김", rp.s === 200 && (await B.api("GET", `/letters/received/${got.id}`)).s === 404, rp);

  // 도배 방지
  const burst = [];
  for (let i = 0; i < 11; i++) burst.push((await D.api("POST", "/letters", letter({ receiverId: C.id }))).s);
  check("분당 10건 초과 429", burst.filter((x) => x === 201).length === 10 && burst[10] === 429, burst);

  // DB 직접 접근 차단
  const denied = [
    await rest(ANON, "profiles?select=id"),
    await rest(C.token, `profiles?id=eq.${C.id}`, { method: "PATCH", body: '{"home_slug":"hacked"}' }),
    await rest(C.token, "letters?select=sender_id"),
    await rest(C.token, "letters?select=content"),
    await rest(C.token, "letter_reactions?select=*"),
    await rest(C.token, "letter_links?select=*"),
  ];
  check("DB 직접 접근 차단", denied.every((s) => s === 401 || s === 403), denied);

  // Realtime
  const rt = createClient(SB, ANON, { auth: { persistSession: false } });
  await rt.realtime.setAuth(C.token);
  const event = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 20_000);
    rt.channel("smoke").on("postgres_changes", { event: "*", schema: "public", table: "letters", filter: `receiver_id=eq.${C.id}` }, (p) => { clearTimeout(timer); resolve(p); })
      .on("system", {}, (m) => { if (m.extension === "postgres_changes" && m.status === "ok") void B.api("POST", "/letters", letter({ receiverId: C.id })); })
      .subscribe();
  });
  await rt.removeAllChannels();
  check("실시간 수신 + 발신자 비노출", event?.new?.receiver_id === C.id && !("sender_id" in event.new) && !("content" in event.new), event);

  // 페이지
  const pages = await Promise.all(["/home", "/write", "/settings", `/u/${B.me.j.data.home_slug}`, "/write?to=x&name=100%25"].map(async (p) => (await A.fetch(p)).status));
  check("페이지 200", pages.every((s) => s === 200), pages);
  const og = await (await http(`${APP}/u/${B.me.j.data.home_slug}`)).text();
  check("친구 홈 메타데이터에 닉네임", og.includes(`${B.me.j.data.nickname}에게`));

  // 예전 계정 연결 (서버에 KAKAO_EMAIL_SCOPE=1 필요)
  const sha = (s) => createHash("sha256").update(s).digest("hex");
  const legacy = async (name) => {
    const { data, error } = await admin.auth.admin.createUser({ email: `legacy-${sha(name).slice(0, 12)}@old.local`, user_metadata: { name: "예전닉" } });
    if (error) throw error;
    created.add(data.user.id);
    const { data: p } = await admin.from("profiles").select("home_slug").eq("id", data.user.id).single();
    const ins = await admin.from("legacy_accounts").insert({ user_id: data.user.id, email_hash: sha(`${sha(name).slice(0, 16)}@mock.local`) });
    if (ins.error) throw ins.error;
    await B.api("POST", "/letters", letter({ receiverId: data.user.id, content: "예전 쪽지" }));
    return { id: data.user.id, slug: p.home_slug };
  };
  const contents = async (u) => (await u.api("GET", "/letters/received")).text.includes("예전 쪽지");
  const E1 = await login("E" + run); // 새 사이트에 먼저 가입한 뒤 예전 계정이 연결되는 경우
  const old = await legacy("E" + run);
  const E2 = await login("E" + run);
  check("예전 계정 연결: 닉네임·홈 주소·쪽지", E2.id === E1.id && E2.me.j.data.home_slug === old.slug && E2.me.j.data.nickname === "예전닉" && (await contents(E2)), E2.me);
  check("예전 계정은 정리됨", (await admin.from("profiles").select("id").eq("id", old.id)).data.length === 0 && (await admin.from("legacy_accounts").select("user_id").eq("user_id", old.id)).data.length === 0);
  check("다시 로그인해도 유지", (await login("E" + run)).me.j.data.home_slug === old.slug);
  const un = await legacy("미인증" + run);
  const U = await login("미인증" + run);
  check("미인증 이메일은 연결 안 됨", U.me.j.data.home_slug !== un.slug && !(await contents(U)), U.me);
  const rpc = await Promise.all([ANON, C.token].flatMap((t) => [
    rest(t, "rpc/claim_legacy_account", { method: "POST", body: JSON.stringify({ p_user: C.id }) }),
    rest(t, "rpc/merge_account", { method: "POST", body: JSON.stringify({ p_old: B.id, p_new: C.id }) }),
    rest(t, "legacy_accounts?select=*"),
  ]));
  check("계정 연결 기능 직접 호출 차단", rpc.every((s) => s === 401 || s === 403), rpc);

  // 탈퇴
  const wl = await W.api("POST", "/letters", letter({ receiverId: B.id, senderNickname: "탈퇴자" }));
  check("탈퇴 204", wl.s === 201 && (await W.api("DELETE", "/profiles/me")).s === 204);
  check("탈퇴 후 기존 세션 거부", (await W.api("GET", "/profiles/me")).s === 401);
  check("탈퇴 프로필 미복구", (await B.api("GET", `/profiles/${W.id}`)).s === 404);
  const wr = (await B.api("GET", "/letters/received")).j.data.items.find((x) => x.sender_nickname === "탈퇴자");
  check("탈퇴자에게 답장 404", (await B.api("POST", "/letters", letter({ replyToLetterId: wr.id }))).s === 404);
  const W2 = await login("W" + run);
  check("같은 카카오로 재가입", W2.me.s === 200 && W2.id !== W.id, W2.me);
}

try {
  await main();
} catch (e) {
  failed++; console.error(e);
} finally {
  // 이 실행에서 만든 계정만 정리
  const ids = [...created];
  if (ids.length) {
    await admin.from("letters").delete().in("sender_id", ids);
    await admin.from("letters").delete().in("receiver_id", ids);
    await Promise.all(ids.map((id) => admin.auth.admin.deleteUser(id)));
  }
}
console.log(failed ? `\n${failed}개 실패` : "\n모두 통과");
process.exit(failed ? 1 : 0);
