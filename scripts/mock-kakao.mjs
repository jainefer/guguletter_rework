// 로컬 개발 전용 가짜 카카오 OAuth 서버. 실제 카카오와 통신하지 않는다.
import http from "node:http";
import { createHash } from "node:crypto";
const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://localhost");
  const json = (o) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(o)); };
  if (u.pathname === "/oauth/authorize") {
    const withEmail = u.searchParams.get("scope")?.includes("account_email") ?? false;
    // MOCK_KAKAO_NO_EMAIL=1: 비즈 앱이 아닌 카카오 앱처럼 이메일 권한 요청을 거부한다
    if (withEmail && process.env.MOCK_KAKAO_NO_EMAIL === "1") { res.statusCode = 400; return res.end("KOE205"); }
    const name = u.searchParams.get("name");
    const back = u.searchParams.get("redirect_uri") ?? "";
    if (!back.startsWith("http://127.0.0.1:54321/")) { res.statusCode = 400; return res.end("bad redirect_uri"); }
    if (name) {
      const r = new URL(back);
      r.searchParams.set("code", Buffer.from(JSON.stringify({ name, withEmail })).toString("base64url"));
      r.searchParams.set("state", u.searchParams.get("state") ?? "");
      res.writeHead(302, { location: r.href }); return res.end();
    }
    const hidden = [...u.searchParams].map(([k, v]) => `<input type=hidden name="${esc(k)}" value="${esc(v)}">`).join("");
    res.setHeader("content-type", "text/html; charset=utf-8");
    return res.end(`<meta name=viewport content="width=device-width"><body style="font-family:sans-serif;max-width:340px;margin:80px auto">
<h2>로컬 테스트 로그인</h2><p>가짜 카카오입니다. 이름이 같으면 같은 계정으로 로그인됩니다.</p>
<form>${hidden}<input name=name value="유저A" maxlength=10 required> <button>로그인</button></form>`);
  }
  if (u.pathname === "/oauth/token") {
    let b = ""; for await (const c of req) b += c;
    return json({ access_token: new URLSearchParams(b).get("code"), token_type: "bearer", expires_in: 3600 });
  }
  if (u.pathname === "/v2/user/me") {
    const { name, withEmail } = JSON.parse(Buffer.from((req.headers.authorization ?? "").replace(/^Bearer /i, ""), "base64url").toString());
    const h = createHash("sha256").update(name).digest("hex");
    return json({ id: parseInt(h.slice(0, 10), 16), kakao_account: {
      profile: { nickname: name },
      // 이름이 "미인증"으로 시작하면 인증되지 않은 이메일로 응답한다
      ...(withEmail && { email: `${h.slice(0, 16)}@mock.local`, is_email_valid: true, is_email_verified: !name.startsWith("미인증") }) } });
  }
  res.statusCode = 404; res.end();
}).listen(54390, "0.0.0.0", () => console.log("mock kakao :54390"));
