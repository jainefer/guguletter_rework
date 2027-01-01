import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { getAppUrl } from "@/lib/app-url";
import { getSupabaseAdmin } from "./supabase-admin";

const PREVIEW_LENGTH = 5;
/** 한 사람이 10분 동안 받는 알림 메일 수. 쪽지 도배가 메일 폭탄이 되지 않게 한다. */
const MAX_MAILS_PER_10_MINUTES = 5;

export type NewLetter = {
  id: string;
  receiverId: string;
  senderName: string;
  isAnonymous: boolean;
  content: string;
};

let transporter: Transporter | null = null;

/** SMTP_USER, SMTP_PASS가 없으면 메일 알림을 끈다. */
function getTransporter() {
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.replace(/\s/g, "");
  if (!user || !pass) return null;
  const port = Number(process.env.SMTP_PORT || 465);
  transporter ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port,
    secure: port === 465,
    auth: { user, pass },
    connectionTimeout: 8_000,
    greetingTimeout: 8_000,
    socketTimeout: 15_000,
  });
  return { transporter, user };
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** 앞 5글자만 남긴다. 짧은 쪽지도 전체가 드러나지 않도록 최소 한 글자는 가린다. */
export function previewOf(content: string) {
  const chars = Array.from(
    new Intl.Segmenter("ko", { granularity: "grapheme" }).segment(
      content.trim().replace(/\s+/g, " ")
    ),
    (s) => s.segment
  );
  return chars
    .slice(0, Math.min(PREVIEW_LENGTH, chars.length - 1))
    .join("")
    .trim();
}

export function renderLetterMail(
  letter: Pick<NewLetter, "id" | "senderName" | "isAnonymous" | "content">
) {
  const appUrl = getAppUrl();
  const url = `${appUrl}/letters/received/${letter.id}`;
  const sender = letter.isAnonymous
    ? "익명의 친구가"
    : `${letter.senderName.replace(/\s+/g, " ").trim()}님이`;
  const subject = `${sender} 소중한 편지를 보냈어요!`;
  const preview = previewOf(letter.content);

  const text = `${subject}

"${preview}..."

나머지 내용은 구구레터에서 확인해 주세요.
${url}

구구레터에 쪽지가 도착해 보내드린 알림 메일이에요.`;

  const bar = (width: string) =>
    `<table role="presentation" width="${width}" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px;"><tr><td height="12" style="height:12px;line-height:12px;font-size:0;background-color:#F1DDD8;border-radius:6px;">&nbsp;</td></tr></table>`;
  const font =
    "font-family:'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',Arial,sans-serif;";

  const html = `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F4F2EC;">
<div style="display:none;max-height:0;overflow:hidden;">봉투를 열어 마음을 확인해 보세요.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F4F2EC;">
<tr><td align="center" style="padding:36px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:440px;${font}">
<tr><td align="center" style="padding-bottom:18px;">
<img src="${appUrl}/images/mail-pigeon.png" width="112" height="94" alt="구구레터" style="display:block;border:0;">
</td></tr>
<tr><td align="center" style="padding:0 8px 24px;font-size:21px;line-height:1.5;font-weight:bold;color:#2B2B2B;word-break:keep-all;">
<span style="color:#D65F5F;">${escapeHtml(sender)}</span><br>소중한 편지를 보냈어요!
</td></tr>
<tr><td style="background-color:#FFFFFF;border:1px solid #EADFD6;border-top:6px solid #E37272;border-radius:16px;padding:28px 26px 30px;">
<div style="font-size:12px;line-height:1;letter-spacing:1px;color:#B89A90;">TO. 소중한 당신에게</div>
<div style="padding-top:20px;font-size:19px;line-height:1.6;color:#2B2B2B;word-break:break-all;">${escapeHtml(preview)}<span style="color:#D9A9A2;">&hellip;</span></div>
${bar("100%")}${bar("86%")}${bar("54%")}
<div style="padding-top:22px;font-size:13px;line-height:1.6;color:#9A8F89;text-align:center;">나머지 이야기는 구구레터에서 기다리고 있어요</div>
</td></tr>
<tr><td align="center" style="padding-top:24px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="#E37272" style="border-radius:14px;">
<a href="${escapeHtml(url)}" target="_blank" style="display:inline-block;padding:16px 40px;font-size:16px;font-weight:bold;line-height:1;color:#FFFFFF;text-decoration:none;${font}">편지 열어보기</a>
</td></tr></table>
</td></tr>
<tr><td align="center" style="padding-top:30px;font-size:12px;line-height:1.7;color:#A39C94;">
구구레터에 쪽지가 도착해 보내드린 알림 메일이에요.<br>
<a href="${appUrl}" target="_blank" style="color:#A39C94;">구구레터 바로가기</a>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  return { subject, text, html };
}

/** 카카오가 인증한 이메일이 있는 사람에게만 보낸다. */
async function getReceiverEmail(userId: string) {
  const { data, error } = await getSupabaseAdmin().auth.admin.getUserById(userId);
  if (error) throw error;
  const kakao = data.user.identities?.find((i) => i.provider === "kakao");
  const email = kakao?.identity_data?.email;
  return kakao?.identity_data?.email_verified === true &&
    typeof email === "string"
    ? email
    : null;
}

/** 쪽지 도착 알림 메일. 실패해도 쪽지 발송에는 영향을 주지 않는다. */
export async function notifyNewLetter(letter: NewLetter) {
  try {
    const mail = getTransporter();
    if (!mail) return;

    const { count, error } = await getSupabaseAdmin()
      .from("letters")
      .select("id", { count: "exact", head: true })
      .eq("receiver_id", letter.receiverId)
      .eq("is_onboarding", false)
      .eq("delivery_type", "direct")
      .gte("created_at", new Date(Date.now() - 600_000).toISOString());
    if (error) throw error;
    if ((count ?? 0) > MAX_MAILS_PER_10_MINUTES) return;

    const to = await getReceiverEmail(letter.receiverId);
    if (!to) return;

    await mail.transporter.sendMail({
      from: { name: "구구레터", address: mail.user },
      to: { name: "", address: to },
      ...renderLetterMail(letter),
    });
  } catch (error) {
    // 받는 사람 주소가 로그에 남지 않도록 오류 코드만 남긴다
    const code = (error as { code?: string })?.code ?? "UNKNOWN";
    console.error("[letter-mail] failed:", letter.id, code);
  }
}
