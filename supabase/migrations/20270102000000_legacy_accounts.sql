-- 이전 서비스에서 옮겨온 계정을 카카오가 인증한 이메일로 이어준다.
-- 이메일 원문 대신 sha256(소문자 이메일)만 보관하고, 연결이 끝나면 행이 지워진다.
create table public.legacy_accounts (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  email_hash text not null unique
);
alter table public.legacy_accounts enable row level security;
revoke all on public.legacy_accounts from public, anon, authenticated;
grant select, insert, delete on public.legacy_accounts to service_role;

-- p_old의 쪽지·반응·신고·프로필을 p_new로 옮기고 p_old를 지운다.
create function public.merge_account(p_old uuid, p_new uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_profile public.profiles;
begin
  if p_old = p_new then
    raise exception 'same account';
  end if;
  perform 1 from public.profiles where id in (p_old, p_new) order by id for update;
  select * into old_profile from public.profiles where id = p_old and deleted_at is null;
  if not found or not exists (
    select 1 from public.profiles where id = p_new and deleted_at is null
  ) then
    raise exception 'account not available';
  end if;

  -- 환영 쪽지는 한 사람당 1건만 허용되므로 예전 것을 남긴다
  delete from public.letters n
  where n.receiver_id = p_new and n.is_onboarding
    and exists (select 1 from public.letters o where o.receiver_id = p_old and o.is_onboarding);
  update public.letters set receiver_id = p_new where receiver_id = p_old;
  update public.letters set sender_id = p_new where sender_id = p_old;

  delete from public.letter_reactions n
  where n.user_id = p_new
    and exists (select 1 from public.letter_reactions o where o.user_id = p_old and o.letter_id = n.letter_id);
  update public.letter_reactions set user_id = p_new where user_id = p_old;

  delete from public.letter_reports n
  where n.reporter_id = p_new
    and exists (select 1 from public.letter_reports o where o.reporter_id = p_old and o.letter_id = n.letter_id);
  update public.letter_reports set reporter_id = p_new where reporter_id = p_old;

  -- profiles, legacy_accounts는 cascade로 함께 지워진다
  delete from auth.users where id = p_old;
  update public.profiles
  set nickname = old_profile.nickname,
      status_message = old_profile.status_message,
      home_slug = old_profile.home_slug,
      created_at = old_profile.created_at,
      updated_at = now()
  where id = p_new;
end;
$$;

-- 카카오가 "인증됨"으로 알려준 이메일이 일치할 때만 합친다.
create function public.claim_legacy_account(p_user uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  legacy_id uuid;
begin
  select l.user_id into legacy_id
  from auth.identities i
  join public.legacy_accounts l
    on l.email_hash = encode(sha256(convert_to(lower(btrim(i.identity_data->>'email')), 'UTF8')), 'hex')
  where i.user_id = p_user
    and i.provider = 'kakao'
    and i.identity_data->>'email_verified' = 'true'
    and l.user_id <> p_user
  limit 1
  for update of l;
  if legacy_id is null then
    return false;
  end if;
  perform public.merge_account(legacy_id, p_user);
  return true;
end;
$$;

revoke all on function public.merge_account(uuid, uuid) from public, anon, authenticated;
revoke all on function public.claim_legacy_account(uuid) from public, anon, authenticated;
grant execute on function public.claim_legacy_account(uuid) to service_role;
