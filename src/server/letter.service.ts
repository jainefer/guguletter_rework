import { after } from "next/server";
import { cache } from "react";
import { customAlphabet } from "nanoid";
import { getAppUrl } from "@/lib/app-url";
import { AppError } from "./errors";
import { notifyNewLetter } from "./letter-mail";
import { getSupabaseAdmin } from "./supabase-admin";
import type { Letter } from "./types";
import { ensureProfile } from "./user.service";

const tokenAlphabet = customAlphabet(
  "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
  24
);

export type EntryPath = "receiver_home" | "sender_home";

export type CreateLetterInput = {
  senderId: string;
  receiverId?: string | null;
  content: string;
  senderNickname: string;
  receiverNickname?: string | null;
  isAnonymous?: boolean;
  entryPath: EntryPath;
  replyToLetterId?: string | null;
};

const ANONYMOUS_NAME = "익명";
const SEND_LIMIT_PER_MINUTE = 10;

function visibleSenderName(
  letter: Pick<Letter, "is_anonymous" | "sender_nickname">
) {
  return letter.is_anonymous ? ANONYMOUS_NAME : letter.sender_nickname;
}

/**
 * 클라이언트로 나가는 쪽지. 상대방의 사용자 id는 어느 방향으로도 내보내지 않고,
 * 받는 사람에게는 익명 쪽지의 보낸 이름도 숨긴다.
 */
function toClientLetter(letter: Letter, view: "received" | "sent") {
  return {
    id: letter.id,
    sender_nickname:
      view === "received" ? visibleSenderName(letter) : letter.sender_nickname,
    receiver_nickname: letter.receiver_nickname,
    content: letter.content,
    is_anonymous: letter.is_anonymous,
    delivery_type: letter.delivery_type,
    is_claimed: Boolean(letter.receiver_id),
    read_at: letter.read_at,
    is_onboarding: letter.is_onboarding,
    created_at: letter.created_at,
  };
}

async function assertSendRate(senderId: string) {
  const { count, error } = await getSupabaseAdmin()
    .from("letters")
    .select("id", { count: "exact", head: true })
    .eq("sender_id", senderId)
    .eq("is_onboarding", false)
    .gte("created_at", new Date(Date.now() - 60_000).toISOString());
  if (error) throw error;
  if ((count ?? 0) >= SEND_LIMIT_PER_MINUTE) {
    throw new AppError(
      429,
      "RATE_LIMITED",
      "쪽지를 너무 빠르게 보내고 있어요. 잠시 후 다시 시도해주세요."
    );
  }
}

async function getActiveReceiver(receiverId: string) {
  const { data, error } = await getSupabaseAdmin()
    .from("profiles")
    .select("id, nickname")
    .eq("id", receiverId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw error;
  return data;
}

function assertContent(content: string) {
  const trimmed = content.trim();
  if (trimmed.length < 1) {
    throw new AppError(400, "CONTENT_TOO_SHORT", "메시지를 입력해주세요.");
  }
  if (trimmed.length > 200) {
    throw new AppError(400, "CONTENT_TOO_LONG", "200자까지만 작성할 수 있어요.");
  }
  return trimmed;
}

function assertNickname(nickname: string) {
  const trimmed = nickname.trim();
  if (!trimmed || trimmed.length > 20) {
    throw new AppError(400, "INVALID_NICKNAME", "닉네임을 입력해주세요.");
  }
  return trimmed;
}

/** 응답을 보낸 뒤 받는 사람에게 메일로 알린다. */
function notifyReceiver(letter: Letter) {
  const receiverId = letter.receiver_id;
  if (!receiverId) return;
  after(() =>
    notifyNewLetter({
      id: letter.id,
      receiverId,
      senderName: visibleSenderName(letter),
      isAnonymous: letter.is_anonymous,
      content: letter.content,
    })
  );
}

export async function createLetter(input: CreateLetterInput) {
  await ensureProfile(input.senderId);
  await assertSendRate(input.senderId);

  const content = assertContent(input.content);
  const senderNickname = assertNickname(input.senderNickname);
  const isAnonymous = Boolean(input.isAnonymous);

  // 답장: 원본 쪽지 기준으로 To/From·수신자 결정
  if (input.replyToLetterId) {
    const { data: original, error: originalError } = await getSupabaseAdmin()
      .from("letters")
      .select("*")
      .eq("id", input.replyToLetterId)
      .eq("receiver_id", input.senderId)
      .eq("is_hidden", false)
      .maybeSingle();

    if (originalError) throw originalError;
    if (!original) {
      throw new AppError(404, "NOT_FOUND", "쪽지를 찾을 수 없어요.");
    }

    if (original.sender_id === input.senderId) {
      throw new AppError(400, "SELF_SEND_NOT_ALLOWED", "답장할 수 없는 쪽지예요.");
    }
    if (!(await getActiveReceiver(original.sender_id))) {
      throw new AppError(404, "NOT_FOUND", "탈퇴한 사용자에게는 답장할 수 없어요.");
    }

    const replyToNickname = assertNickname(visibleSenderName(original));
    const replyFromNickname = assertNickname(
      original.receiver_nickname || senderNickname
    );

    const { data: letter, error } = await getSupabaseAdmin()
      .from("letters")
      .insert({
        receiver_id: original.sender_id,
        sender_id: input.senderId,
        sender_nickname: replyFromNickname,
        receiver_nickname: replyToNickname,
        content,
        is_anonymous: false,
        delivery_type: "direct",
      })
      .select("*")
      .single();

    if (error) throw error;
    notifyReceiver(letter);
    return {
      letter: toClientLetter(letter, "sent"),
      shareUrl: null as string | null,
    };
  }

  if (input.entryPath === "receiver_home") {
    if (!input.receiverId) {
      throw new AppError(400, "RECEIVER_REQUIRED", "받는 사람을 찾을 수 없어요.");
    }

    if (input.receiverId === input.senderId) {
      throw new AppError(400, "SELF_SEND_NOT_ALLOWED", "나에게는 쪽지를 보낼 수 없어요.");
    }

    const receiver = await getActiveReceiver(input.receiverId);
    if (!receiver) {
      throw new AppError(404, "NOT_FOUND", "존재하지 않는 페이지예요.");
    }

    const receiverNickname = assertNickname(
      input.receiverNickname || receiver.nickname
    );

    const { data: letter, error } = await getSupabaseAdmin()
      .from("letters")
      .insert({
        receiver_id: receiver.id,
        sender_id: input.senderId,
        sender_nickname: senderNickname,
        receiver_nickname: receiverNickname,
        content,
        is_anonymous: isAnonymous,
        delivery_type: "direct",
      })
      .select("*")
      .single();

    if (error) throw error;
    notifyReceiver(letter);
    return {
      letter: toClientLetter(letter, "sent"),
      shareUrl: null as string | null,
    };
  }

  // sender_home → link delivery (To는 작성자가 직접 입력)
  const receiverNickname = assertNickname(
    input.receiverNickname ?? ""
  );

  const { data: letter, error } = await getSupabaseAdmin()
    .from("letters")
    .insert({
      receiver_id: null,
      sender_id: input.senderId,
      sender_nickname: senderNickname,
      receiver_nickname: receiverNickname,
      content,
      is_anonymous: isAnonymous,
      delivery_type: "link",
    })
    .select("*")
    .single();

  if (error) throw error;

  const token = tokenAlphabet();
  const { error: linkError } = await getSupabaseAdmin().from("letter_links").insert({
    letter_id: letter.id,
    token,
  });

  if (linkError) throw linkError;

  return {
    letter: toClientLetter(letter, "sent"),
    shareUrl: `${getAppUrl()}/l/${token}`,
  };
}

const ONBOARDING_CONTENT = `구구레터에 오신 걸 환영해요 🎉
지금 받으신 이 쪽지처럼 구구레터는 친구에게 마음을 쪽지로 전하는 서비스예요.
간단한 사용법을 알려드릴게요!

[ 쪽지를 받아보고 싶다면 ]
① 공유하기 버튼을 눌러 나의 홈링크를 친구에게 직접 보내거나 SNS에 공유해요
② 친구가 링크를 통해 나의 홈에 들어와 상태메시지를 보고 쪽지를 남길 수 있어요
홈에서 상태메세지를 설정하면 친구가 쪽지를 더 편하게 작성할 수 있어요

[ 쪽지를 보내고 싶다면 ]
① 쪽지 보내기 탭에서 쪽지를 작성해요
② 링크를 복사하여 친구에게 전달해요
③ 친구가 링크를 열면 받은 쪽지 확인이 가능해요.
구구레터와 함께 따뜻한 마음을 주고받아보세요💌`;

export async function ensureOnboardingLetter(
  userId: string,
  nickname: string
): Promise<boolean> {
  const { data: existing } = await getSupabaseAdmin()
    .from("letters")
    .select("id")
    .eq("receiver_id", userId)
    .eq("is_onboarding", true)
    .maybeSingle();

  if (existing) return false;

  // 시스템 auth 유저 없이 FK를 만족하려면 sender_id = userId + is_onboarding
  // (자가 claim 버그와 무관: delivery_type direct, receiver 이미 지정)
  const { error } = await getSupabaseAdmin().from("letters").insert({
    receiver_id: userId,
    sender_id: userId,
    sender_nickname: "구구",
    receiver_nickname: nickname,
    content: ONBOARDING_CONTENT,
    is_anonymous: false,
    delivery_type: "direct",
    is_onboarding: true,
  });

  if (error) {
    if (error.code === "23505") return false;
    throw error;
  }
  return true;
}

export async function listReceivedLetters(
  userId: string,
  options: { cursor?: string; limit?: number } = {}
) {
  const limit = Math.min(options.limit ?? 20, 50);

  let query = getSupabaseAdmin()
    .from("letters")
    .select("*")
    .eq("receiver_id", userId)
    .eq("is_hidden", false)
    .order("created_at", { ascending: false })
    .limit(limit + 1);

  if (options.cursor) {
    query = query.lt("created_at", options.cursor);
  }

  const { data, error } = await query;
  if (error) throw error;

  const items = data ?? [];
  const hasMore = items.length > limit;
  const page = hasMore ? items.slice(0, limit) : items;
  const nextCursor = hasMore ? page[page.length - 1]?.created_at ?? null : null;

  const letterIds = page.map((letter) => letter.id);
  const { data: reactions } = letterIds.length
    ? await getSupabaseAdmin()
        .from("letter_reactions")
        .select("letter_id, emoji")
        .eq("user_id", userId)
        .in("letter_id", letterIds)
    : { data: [] as { letter_id: string; emoji: string }[] };

  const reactionMap = new Map(
    (reactions ?? []).map((row) => [row.letter_id, row.emoji])
  );

  const enriched = page.map((letter) => ({
    ...toClientLetter(letter, "received"),
    reaction: reactionMap.get(letter.id) ?? null,
  }));

  return { items: enriched, nextCursor };
}

export async function getReceivedLetter(userId: string, letterId: string) {
  const { data, error } = await getSupabaseAdmin()
    .from("letters")
    .select("*")
    .eq("id", letterId)
    .eq("receiver_id", userId)
    .eq("is_hidden", false)
    .maybeSingle();

  if (error) throw error;
  if (!data) {
    throw new AppError(404, "NOT_FOUND", "쪽지를 찾을 수 없어요.");
  }

  if (!data.read_at) {
    const now = new Date().toISOString();
    await getSupabaseAdmin()
      .from("letters")
      .update({ read_at: now })
      .eq("id", letterId);
    data.read_at = now;
  }

  const { data: reaction } = await getSupabaseAdmin()
    .from("letter_reactions")
    .select("emoji")
    .eq("letter_id", letterId)
    .eq("user_id", userId)
    .maybeSingle();

  return {
    ...toClientLetter(data, "received"),
    reaction: reaction?.emoji ?? null,
  };
}

export async function listSentLetters(
  userId: string,
  options: { cursor?: string; limit?: number } = {}
) {
  const limit = Math.min(options.limit ?? 20, 50);

  let query = getSupabaseAdmin()
    .from("letters")
    .select("*")
    .eq("sender_id", userId)
    .eq("is_onboarding", false)
    .order("created_at", { ascending: false })
    .limit(limit + 1);

  if (options.cursor) {
    query = query.lt("created_at", options.cursor);
  }

  const { data, error } = await query;
  if (error) throw error;

  const items = data ?? [];
  const hasMore = items.length > limit;
  const page = hasMore ? items.slice(0, limit) : items;
  const nextCursor = hasMore ? page[page.length - 1]?.created_at ?? null : null;

  const receiverIds = [
    ...new Set(
      page
        .map((letter) => letter.receiver_id)
        .filter((id): id is string => Boolean(id))
    ),
  ];
  const letterIds = page.map((letter) => letter.id);

  const [{ data: profiles }, { data: reactions }] = await Promise.all([
    receiverIds.length
      ? getSupabaseAdmin()
          .from("profiles")
          .select("id, nickname")
          .in("id", receiverIds)
      : Promise.resolve({ data: [] as { id: string; nickname: string }[] }),
    letterIds.length
      ? getSupabaseAdmin()
          .from("letter_reactions")
          .select("letter_id, emoji")
          .in("letter_id", letterIds)
      : Promise.resolve({ data: [] as { letter_id: string; emoji: string }[] }),
  ]);

  const nicknameMap = new Map(
    (profiles ?? []).map((profile) => [profile.id, profile.nickname])
  );
  const reactionMap = new Map(
    (reactions ?? []).map((reaction) => [reaction.letter_id, reaction.emoji])
  );

  const enriched = page.map((letter) => ({
    ...toClientLetter(letter, "sent"),
    receiver_nickname:
      letter.receiver_nickname ??
      (letter.receiver_id
        ? (nicknameMap.get(letter.receiver_id) ?? null)
        : null),
    reaction: reactionMap.get(letter.id) ?? null,
  }));

  return { items: enriched, nextCursor };
}

export async function getSentLetter(userId: string, letterId: string) {
  const { data, error } = await getSupabaseAdmin()
    .from("letters")
    .select("*")
    .eq("id", letterId)
    .eq("sender_id", userId)
    .maybeSingle();

  if (error) throw error;
  if (!data) {
    throw new AppError(404, "NOT_FOUND", "쪽지를 찾을 수 없어요.");
  }

  // 온보딩 쪽지는 보낸 함에서 제외(자기 자신 sender)
  if (data.is_onboarding) {
    throw new AppError(404, "NOT_FOUND", "쪽지를 찾을 수 없어요.");
  }

  let reaction: string | null = null;
  let receiverNickname: string | null = data.receiver_nickname ?? null;
  let shareUrl: string | null = null;

  // direct/link 구분 없이 보낸 쪽지 상세에서 복사 가능한 링크를 제공한다.
  const { data: foundLink, error: linkSelectError } = await getSupabaseAdmin()
    .from("letter_links")
    .select("token")
    .eq("letter_id", letterId)
    .maybeSingle();
  if (linkSelectError) throw linkSelectError;
  let link = foundLink;

  if (!link) {
    const token = tokenAlphabet();
    const { data: createdLink, error: linkInsertError } = await getSupabaseAdmin()
      .from("letter_links")
      .insert({ letter_id: letterId, token })
      .select("token")
      .single();

    if (linkInsertError?.code === "23505") {
      const { data: existingLink, error: existingLinkError } =
        await getSupabaseAdmin()
          .from("letter_links")
          .select("token")
          .eq("letter_id", letterId)
          .single();
      if (existingLinkError) throw existingLinkError;
      link = existingLink;
    } else if (linkInsertError) {
      throw linkInsertError;
    } else {
      link = createdLink;
    }
  }

  if (link?.token) {
    shareUrl = `${getAppUrl()}/l/${link.token}`;
  }

  if (data.receiver_id) {
    const [{ data: reactionRow }, { data: receiverProfile }] =
      await Promise.all([
        getSupabaseAdmin()
          .from("letter_reactions")
          .select("emoji")
          .eq("letter_id", letterId)
          .eq("user_id", data.receiver_id)
          .maybeSingle(),
        !receiverNickname
          ? getSupabaseAdmin()
              .from("profiles")
              .select("nickname")
              .eq("id", data.receiver_id)
              .maybeSingle()
          : Promise.resolve({ data: null }),
      ]);
    reaction = reactionRow?.emoji ?? null;
    if (!receiverNickname) {
      receiverNickname = receiverProfile?.nickname ?? null;
    }
  }

  return {
    ...toClientLetter(data, "sent"),
    reaction,
    receiver_nickname: receiverNickname,
    shareUrl,
    is_opened: Boolean(data.read_at) || data.delivery_type === "direct",
  };
}

/** 로그인 전 링크 화면용. 보낸 사람 이름만 내보내고 쪽지 내용은 조회하지도 않는다. */
export const getLetterPreview = cache(async (token: string) => {
  const { data: link, error: linkError } = await getSupabaseAdmin()
    .from("letter_links")
    .select("letter_id")
    .eq("token", token)
    .maybeSingle();
  if (linkError) throw linkError;
  if (!link) return null;

  const { data: letter, error } = await getSupabaseAdmin()
    .from("letters")
    .select("sender_nickname, is_anonymous")
    .eq("id", link.letter_id)
    .maybeSingle();
  if (error) throw error;
  return letter ? { senderName: visibleSenderName(letter) } : null;
});

export type ClaimLetterResult = {
  view: "received" | "sent";
  letter: Awaited<ReturnType<typeof getReceivedLetter>> | Awaited<
    ReturnType<typeof getSentLetter>
  >;
};

export async function claimLetterByToken(
  userId: string,
  token: string
): Promise<ClaimLetterResult> {
  await ensureProfile(userId);

  const { data: link, error: linkError } = await getSupabaseAdmin()
    .from("letter_links")
    .select("*")
    .eq("token", token)
    .maybeSingle();

  if (linkError) throw linkError;
  if (!link) {
    throw new AppError(404, "NOT_FOUND", "존재하지 않는 쪽지예요.");
  }

  const { data: letterRow, error: letterError } = await getSupabaseAdmin()
    .from("letters")
    .select("*")
    .eq("id", link.letter_id)
    .maybeSingle();

  if (letterError) throw letterError;
  if (!letterRow) {
    throw new AppError(404, "NOT_FOUND", "존재하지 않는 쪽지예요.");
  }

  const letter: Letter = letterRow;

  // 작성자가 자신의 링크를 열면 receiver로 claim하지 않고 보낸 쪽지 상세만 노출
  if (letter.sender_id === userId) {
    const sent = await getSentLetter(userId, letter.id);
    return { view: "sent", letter: sent };
  }

  if (letter.receiver_id && letter.receiver_id !== userId) {
    throw new AppError(403, "FORBIDDEN", "접근 할 수 없는 화면이에요.");
  }

  if (!letter.receiver_id) {
    const now = new Date().toISOString();
    // receiver_id가 아직 비어 있을 때만 갱신되므로 동시에 열어도 한 명만 받는다.
    const { data: claimed, error: updateLetterError } = await getSupabaseAdmin()
      .from("letters")
      .update({ receiver_id: userId, read_at: now })
      .eq("id", letter.id)
      .is("receiver_id", null)
      .select("id");
    if (updateLetterError) throw updateLetterError;
    if (!claimed?.length) {
      // 간발의 차로 다른 요청이 먼저 받았다. 같은 사용자의 중복 요청이면 통과시킨다.
      const { data: current, error: currentError } = await getSupabaseAdmin()
        .from("letters")
        .select("receiver_id")
        .eq("id", letter.id)
        .single();
      if (currentError) throw currentError;
      if (current.receiver_id !== userId) {
        throw new AppError(403, "FORBIDDEN", "접근 할 수 없는 화면이에요.");
      }
    }

    const { error: updateLinkError } = await getSupabaseAdmin()
      .from("letter_links")
      .update({ claimed_at: now })
      .eq("id", link.id);
    if (updateLinkError) throw updateLinkError;
  }

  const received = await getReceivedLetter(userId, letter.id);
  return { view: "received", letter: received };
}

export async function reportLetter(userId: string, letterId: string) {
  const { data: letter, error } = await getSupabaseAdmin()
    .from("letters")
    .select("id, receiver_id")
    .eq("id", letterId)
    .eq("receiver_id", userId)
    .maybeSingle();

  if (error) throw error;
  if (!letter) {
    throw new AppError(404, "NOT_FOUND", "쪽지를 찾을 수 없어요.");
  }

  const { error: reportError } = await getSupabaseAdmin()
    .from("letter_reports")
    .upsert(
      {
        letter_id: letterId,
        reporter_id: userId,
      },
      { onConflict: "letter_id,reporter_id" }
    );

  if (reportError) throw reportError;

  const { error: hideError } = await getSupabaseAdmin()
    .from("letters")
    .update({ is_hidden: true })
    .eq("id", letterId);

  if (hideError) throw hideError;
  return { ok: true };
}

const ALLOWED_EMOJI = [
  "😊",
  "🥰",
  "😘",
  "🥹",
  "🤭",
  "😎",
  "🤩",
  "👏",
  "💪",
  "🍀",
] as const;

export async function upsertReaction(
  userId: string,
  letterId: string,
  emoji: string | null
) {
  const { data: letter, error } = await getSupabaseAdmin()
    .from("letters")
    .select("id, receiver_id")
    .eq("id", letterId)
    .eq("receiver_id", userId)
    .eq("is_hidden", false)
    .maybeSingle();

  if (error) throw error;
  if (!letter) {
    throw new AppError(404, "NOT_FOUND", "쪽지를 찾을 수 없어요.");
  }

  if (emoji === null) {
    await getSupabaseAdmin()
      .from("letter_reactions")
      .delete()
      .eq("letter_id", letterId)
      .eq("user_id", userId);
    return { emoji: null };
  }

  if (!ALLOWED_EMOJI.includes(emoji as (typeof ALLOWED_EMOJI)[number])) {
    throw new AppError(400, "INVALID_EMOJI", "선택할 수 없는 이모지예요.");
  }

  const { data: existing } = await getSupabaseAdmin()
    .from("letter_reactions")
    .select("emoji")
    .eq("letter_id", letterId)
    .eq("user_id", userId)
    .maybeSingle();

  if (existing?.emoji === emoji) {
    await getSupabaseAdmin()
      .from("letter_reactions")
      .delete()
      .eq("letter_id", letterId)
      .eq("user_id", userId);
    return { emoji: null };
  }

  const now = new Date().toISOString();
  const { error: upsertError } = await getSupabaseAdmin()
    .from("letter_reactions")
    .upsert(
      {
        letter_id: letterId,
        user_id: userId,
        emoji,
        updated_at: now,
      },
      { onConflict: "letter_id,user_id" }
    );

  if (upsertError) throw upsertError;
  return { emoji };
}
