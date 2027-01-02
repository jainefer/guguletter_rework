// PostHog에 "구구레터 통합 대시보드"를 만든다. 실행할 때마다 새 대시보드가 생긴다.
// 확인만: node scripts/posthog-dashboard.mjs --dry
// 생성:   .env.local에 POSTHOG_PERSONAL_API_KEY(phx_, 비밀)를 넣고 node scripts/posthog-dashboard.mjs
import "./load-env.mjs";

const HOST = process.env.POSTHOG_APP_HOST ?? "https://us.posthog.com";
const KEY = process.env.POSTHOG_PERSONAL_API_KEY;
const dry = process.argv.includes("--dry");

const prop = (key, value, operator = "exact") => ({ type: "event", key, value, operator });
const sql = (key) => ({ type: "hogql", key });
const step = (event, custom_name, properties = []) => ({ kind: "EventsNode", event, name: event ?? "All events", custom_name, properties });
const viz = (source) => ({ kind: "InsightVizNode", source });
const funnel = (series, extra = {}) => viz({
  kind: "FunnelsQuery", series, dateRange: { date_from: "all" },
  funnelsFilter: { funnelVizType: "steps", funnelOrderType: "ordered", funnelWindowInterval: 1, funnelWindowIntervalUnit: "day" },
  ...extra,
});
const number = (event, properties = [], date_from = "all", math = "total") => viz({
  kind: "TrendsQuery", series: [{ ...step(event, undefined, properties), math }],
  dateRange: { date_from }, trendsFilter: { display: "BoldNumber" },
});
const line = (series, interval = "day") => viz({
  kind: "TrendsQuery", series, interval, dateRange: { date_from: "-30d" }, trendsFilter: { display: "ActionsLineGraph" },
});
const latest = (expr) => ({
  kind: "DataVisualizationNode", display: "BoldNumber",
  source: { kind: "HogQLQuery", query: `SELECT ${expr} AS value FROM events WHERE event = 'db_stats' ORDER BY timestamp DESC LIMIT 1` },
});
const rate = (opened, total) => latest(
  `concat(toString(round(100 * toFloat(properties.${opened}) / nullIf(toFloat(properties.${total}), 0), 1)), '%')`
);

const friend = [prop("is_reply", ["false"])];
const friendWrite = [prop("entry_path", ["home_link"]), ...friend];
const friendSent = [prop("entry_path", ["receiver_home"]), ...friend];
const mineSent = [prop("entry_path", ["sender_home"])];
// 테스트 계정(쉼표로 구분한 사용자 ID). 로그인 전 기록까지 같은 사람으로 보고 뺀다
const testIds = (process.env.POSTHOG_TEST_USER_IDS ?? "").split(",").map((v) => v.trim()).filter((v) => /^[0-9a-f-]{36}$/.test(v));
const noTest = testIds.length
  ? [sql(`person_id NOT IN (SELECT person_id FROM events WHERE distinct_id IN (${testIds.map((v) => `'${v}'`).join(", ")}))`)]
  : [];
const channel = "multiIf(properties.$session_entry_pathname LIKE '/u/%', '친구 홈', properties.$session_entry_pathname LIKE '/l/%', '쪽지 링크', properties.$session_entry_referring_domain LIKE '%instagram%', '인스타그램', '기타')";

const INTRO = `# 👋 구구레터 대시보드
1. 핵심 가설: 공유된 친구 쪽지함이 **"쪽지 쓸 계기"**가 되는가
2. 쪽지 작성 경로
   - **친구 홈에서 쪽지 작성(Main)**: 서비스 안에서 친구에게 직접 전달
   - **내 홈에서 내가 작성(Sub)**: 작성 후 외부 링크로 전달

"DB 기준" 숫자는 하루 한 번(00시대) 갱신됩니다.`;

// [제목, 설명, 쿼리]. 문자열은 구역 제목
const tiles = [
  INTRO,
  ["[전체] 친구 홈 진입 → 쪽지 입력 → 작성 완료", "답장 제외", funnel([
    step("card_write_start", "친구 홈 진입", friendWrite), step("card_input_start", "쪽지 입력 시작", friendWrite), step("card_write_complete", "쪽지 작성 완료", friendSent)])],
  ["[전체] 쪽지함 공유하기(홈) 링크 클릭 횟수", "", number("home_link_copy_click")],
  ["친구 홈 쪽지 발송수", "PostHog 이벤트 기준, 답장 제외", number("card_write_complete", friendSent)],
  "## 내 홈에서 내가 작성(Sub)한 경우",
  ["[전체] 내 홈 쪽지 작성 완료 → 쪽지 링크 복사", "", funnel([
    step("card_write_complete", "쪽지 작성 완료", mineSent), step("home_letter_send_link_copy_click", "링크 복사")])],
  ["[전체] 내 홈 쪽지 작성 완료 → 링크 복사 전환율 (테스트 계정 제외)", "", funnel([
    step("card_write_complete", "쪽지 작성 완료", [...mineSent, ...noTest]), step("home_letter_send_link_copy_click", "링크 복사", noTest)])],
  ["내 홈 쪽지 발송 대비 열람률 (DB 기준)", "링크로 보낸 쪽지 중 열린 비율", rate("link_letters_opened", "link_letters_total")],
  "## 보조 퍼널",
  ["[전체] 발송 쪽지 대비 열람률 (DB 기준)", "", rate("letters_opened", "letters_total")],
  ["유입 경로별 로그인 전환율", "첫 화면 → 로그인 시작 → 로그인 완료. 세션의 첫 페이지와 유입 도메인으로 구분", funnel([
    step("$pageview", "방문"), step(null, "로그인 시작", [sql("event IN ('login_start', 'signup_start')")]), step("login_complete", "로그인 완료")],
    { breakdownFilter: { breakdown: channel, breakdown_type: "hogql" } })],
  ["유입 경로", "유입 도메인별 방문자. $direct는 카카오톡 공유 등 도메인을 알 수 없는 방문", viz({
    kind: "TrendsQuery", series: [{ ...step("$pageview"), math: "dau" }], dateRange: { date_from: "-30d" },
    breakdownFilter: { breakdown: "$session_entry_referring_domain", breakdown_type: "event" }, trendsFilter: { display: "ActionsBarValue" } })],
  ["가입자 수 (탈퇴자 제외, DB 기준)", "", latest("toInt(properties.members_active)")],
  ["전체 가입자 수 (DB 기준)", "탈퇴 포함", latest("toInt(properties.members_total)")],
  ["전체 쪽지 수 (DB 기준)", "환영 쪽지 제외", latest("toInt(properties.letters_total)")],
  ["오늘 쪽지 발송수", "한국 시간 기준", {
    kind: "DataVisualizationNode", display: "BoldNumber",
    source: { kind: "HogQLQuery", query: "SELECT count() AS value FROM events WHERE event = 'card_write_complete' AND toDate(toTimeZone(timestamp, 'Asia/Seoul')) = toDate(toTimeZone(now(), 'Asia/Seoul'))" } }],
  ["총 페이지 뷰 수 (반복 조회 포함)", "", number("$pageview")],
  "## 추가 지표",
  ["일별 방문자와 쪽지 발송", "", line([{ ...step("$pageview", "방문자"), math: "dau" }, { ...step("card_write_complete", "쪽지 발송"), math: "total" }])],
  ["주간 재방문율", "방문한 사람이 다음 주에도 오는가", viz({ kind: "RetentionQuery", dateRange: { date_from: "-8w" }, retentionFilter: {
    period: "Week", totalIntervals: 8, retentionType: "retention_first_time",
    targetEntity: { id: "$pageview", type: "events" }, returningEntity: { id: "$pageview", type: "events" } } })],
  ["쪽지를 받은 사람이 다시 쓰는가", "받은 쪽지 열람 → 쪽지 발송", funnel([
    step("$pageview", "받은 쪽지 열람", [prop("$pathname", "^/letters/received/[^/]+$", "regex")]), step("card_write_complete", "쪽지 발송")])],
];

if (dry) {
  for (const t of tiles) console.log(typeof t === "string" ? `\n${t.split("\n")[0]}` : `- ${t[0]} [${t[2].source.kind}]`);
  process.exit(0);
}
if (!KEY?.startsWith("phx_")) {
  console.error("POSTHOG_PERSONAL_API_KEY(phx_...)가 필요합니다."); process.exit(1);
}

async function api(method, path, body) {
  const res = await fetch(`${HOST}/api/projects/@current${path}`, {
    method, headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`${method} ${path} ${res.status} ${(await res.text()).slice(0, 500)}`);
  return res.json();
}

// 잘못된 쿼리가 있으면 대시보드를 만들기 전에 멈춘다
const charts = tiles.filter((t) => typeof t !== "string");
if (!testIds.length) console.warn("POSTHOG_TEST_USER_IDS가 없어 테스트 계정이 제외되지 않습니다.");
const errors = (await Promise.all(charts.map((t) =>
  api("POST", "/query/", { query: t[2].source }).then(() => null, (e) => `${t[0]}: ${e.message}`)
))).filter(Boolean);
if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
console.log(`쿼리 ${charts.length}개 확인`);

// 기존 대시보드에 그래프 하나만 추가: --add <대시보드 ID> <제목 일부> <x,y,w,h>
const add = process.argv.indexOf("--add");
if (add > 0) {
  const [id, title, box] = process.argv.slice(add + 1);
  const found = charts.filter((t) => t[0].includes(title));
  if (found.length !== 1) { console.error(`제목이 맞는 그래프: ${found.length}개`); process.exit(1); }
  const [t] = found;
  const [x, y, w, h] = box.split(",").map(Number);
  const insight = await api("POST", "/insights/", { name: t[0], description: t[1], query: t[2], dashboards: [Number(id)] });
  const board = await api("GET", `/dashboards/${id}/`);
  const tile = board.tiles.find((m) => m.insight?.id === insight.id);
  await api("PATCH", `/dashboards/${id}/`, { tiles: [{ id: tile.id, layouts: { sm: { x, y, w, h } } }] });
  console.log("추가:", t[0]);
  process.exit(0);
}

const dashboard = await api("POST", "/dashboards/", { name: "구구레터 통합 대시보드", description: "쪽지 작성, 공유, 로그인 흐름" });
console.log(`${HOST}/dashboard/${dashboard.id}`);
let x = 0, y = 0;
const layouts = [];
for (const t of tiles) {
  const text = typeof t === "string";
  const small = !text && ["BoldNumber"].includes(t[2].display ?? t[2].source.trendsFilter?.display);
  const w = text ? 12 : small ? 4 : 6, h = text ? (t === INTRO ? 4 : 1) : small ? 2 : 5;
  const prev = layouts.at(-1);
  if (x + w > 12 || (prev && prev.h !== h)) { y += prev?.h ?? 0; x = 0; }
  const box = { x, y, w, h };
  layouts.push(box); x += w;
  if (text) {
    await api("PATCH", `/dashboards/${dashboard.id}/`, { tiles: [{ text: { body: t }, layouts: { sm: box } }] });
  } else {
    const insight = await api("POST", "/insights/", { name: t[0], description: t[1], query: t[2], dashboards: [dashboard.id] });
    box.insight = insight.id;
  }
  console.log("ok", text ? t.split("\n")[0] : t[0]);
}
const { tiles: made } = await (await fetch(`${HOST}/api/projects/@current/dashboards/${dashboard.id}/`, { headers: { authorization: `Bearer ${KEY}` } })).json();
await api("PATCH", `/dashboards/${dashboard.id}/`, {
  tiles: made.filter((m) => m.insight).map((m) => {
    const { x, y, w, h } = layouts.find((l) => l.insight === m.insight.id);
    return { id: m.id, layouts: { sm: { x, y, w, h } } };
  }),
});
console.log("배치 완료");
