import "server-only";
import { getSupabaseAdmin } from "./supabase-admin";

/** 대시보드에 쓸 전체 합계. 개인을 알 수 있는 값은 담지 않는다. */
async function getDbStats() {
  const db = getSupabaseAdmin();
  const profiles = () =>
    db.from("profiles").select("id", { count: "exact", head: true });
  const letters = () =>
    db
      .from("letters")
      .select("id", { count: "exact", head: true })
      .eq("is_onboarding", false);

  const queries = {
    members_total: profiles(),
    members_active: profiles().is("deleted_at", null),
    letters_total: letters(),
    letters_opened: letters().not("read_at", "is", null),
    link_letters_total: letters().eq("delivery_type", "link"),
    link_letters_opened: letters()
      .eq("delivery_type", "link")
      .not("read_at", "is", null),
  };

  const entries = await Promise.all(
    Object.entries(queries).map(async ([name, query]) => {
      const { count, error } = await query;
      if (error) throw error;
      if (count === null) throw new Error(`count missing: ${name}`);
      return [name, count] as const;
    })
  );
  return Object.fromEntries(entries);
}

/** 합계를 PostHog에 db_stats 이벤트로 보낸다. 키가 없으면 아무것도 하지 않는다. */
export async function sendDbStats() {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key) return null;
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://us.i.posthog.com";

  const stats = await getDbStats();
  const res = await fetch(`${host}/i/v0/e/`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      api_key: key,
      event: "db_stats",
      distinct_id: "db-stats",
      properties: { ...stats, $process_person_profile: false },
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`PostHog responded ${res.status}`);
  return stats;
}
