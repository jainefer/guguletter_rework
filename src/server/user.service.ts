import { customAlphabet } from "nanoid";
import { AppError } from "./errors";
import { getSupabaseAdmin } from "./supabase-admin";
import type { Profile } from "./types";

const slugAlphabet = customAlphabet(
  "abcdefghijklmnopqrstuvwxyz0123456789",
  10
);

function defaultNickname(): string {
  return `구구${slugAlphabet().slice(0, 4)}`;
}

export async function ensureProfile(userId: string): Promise<Profile> {
  const { data: existing, error } = await getSupabaseAdmin()
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();

  if (error) throw error;
  if (existing?.deleted_at) {
    // 탈퇴한 프로필은 되살리지 않는다. 재가입하면 Supabase Auth가 새 id를 발급한다.
    throw new AppError(401, "DELETED_ACCOUNT", "탈퇴한 계정이에요.");
  }
  if (existing) return existing;

  const { data: created, error: insertError } = await getSupabaseAdmin()
    .from("profiles")
    .insert({
      id: userId,
      nickname: defaultNickname(),
      home_slug: slugAlphabet(),
    })
    .select("*")
    .single();

  if (insertError) throw insertError;
  return created;
}

export async function getMyProfile(userId: string) {
  const profile = await ensureProfile(userId);

  const [{ count: receivedCount }, { count: sentCount }] = await Promise.all([
    getSupabaseAdmin()
      .from("letters")
      .select("*", { count: "exact", head: true })
      .eq("receiver_id", userId)
      .eq("is_hidden", false),
    getSupabaseAdmin()
      .from("letters")
      .select("*", { count: "exact", head: true })
      .eq("sender_id", userId)
      .eq("is_onboarding", false),
  ]);

  return {
    ...profile,
    received_count: receivedCount ?? 0,
    sent_count: sentCount ?? 0,
  };
}

export async function getPublicProfile(userIdOrSlug: string) {
  const isUuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      userIdOrSlug
    );

  let query = getSupabaseAdmin()
    .from("profiles")
    .select("id, nickname, status_message, home_slug, created_at")
    .is("deleted_at", null);

  query = isUuid
    ? query.eq("id", userIdOrSlug)
    : query.eq("home_slug", userIdOrSlug);

  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  if (!data) {
    throw new AppError(404, "NOT_FOUND", "존재하지 않는 사용자입니다.");
  }
  return data;
}

export async function updateMyProfile(
  userId: string,
  patch: { nickname?: string; status_message?: string | null }
) {
  await ensureProfile(userId);

  const updates: {
    nickname?: string;
    status_message?: string | null;
    updated_at: string;
  } = {
    updated_at: new Date().toISOString(),
  };

  if (patch.nickname !== undefined) {
    const nickname = patch.nickname.trim();
    if (!nickname || nickname.length > 10) {
      throw new AppError(400, "INVALID_NICKNAME", "한글/영문으로 10자까지만 가능해요.");
    }
    updates.nickname = nickname;
  }

  if (patch.status_message !== undefined) {
    const status = patch.status_message?.trim();
    if (!status) {
      updates.status_message = null;
    } else {
      if (status.length > 18) {
        throw new AppError(400, "STATUS_TOO_LONG", "18자까지 입력할 수 있어요.");
      }
      updates.status_message = status;
    }
  }

  const { error } = await getSupabaseAdmin()
    .from("profiles")
    .update(updates)
    .eq("id", userId);

  if (error) throw error;
  // 받은/보낸 쪽지 수를 포함해 반환 — FE 캐시가 count를 잃지 않도록
  return getMyProfile(userId);
}

export async function withdrawUser(userId: string) {
  const now = new Date().toISOString();

  const { error: profileError } = await getSupabaseAdmin()
    .from("profiles")
    .update({
      deleted_at: now,
      nickname: "탈퇴한 사용자",
      status_message: null,
      updated_at: now,
    })
    .eq("id", userId);

  if (profileError) throw profileError;

  // 소프트 삭제: auth.users 행을 남긴 채 deleted_at만 찍어 재로그인/세션을 막는다.
  // 하드 삭제하면 profiles(on delete cascade)까지 지워지면서 letters FK 제약을 위반해 실패한다.
  const { error: authError } = await getSupabaseAdmin().auth.admin.deleteUser(
    userId,
    true
  );
  if (authError) throw authError;
}
