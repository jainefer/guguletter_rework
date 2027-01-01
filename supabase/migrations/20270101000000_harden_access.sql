-- 모든 읽기/쓰기는 Next.js API(service_role)를 통한다.
-- 공개 키(anon)와 로그인 사용자의 직접 테이블 접근을 막아 API 검증 우회를 차단한다.
revoke all on public.profiles, public.letters, public.letter_links,
  public.letter_reactions, public.letter_reports from anon, authenticated;

grant select, insert, update, delete on public.profiles, public.letters,
  public.letter_links, public.letter_reactions, public.letter_reports to service_role;

-- Realtime(받은 쪽지 변경 알림)에 필요한 최소 컬럼만 허용. sender_id, content 등은 제외.
grant select (id, receiver_id, is_hidden, created_at, read_at)
  on public.letters to authenticated;

drop policy if exists "profiles_select_public" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;
drop policy if exists "letters_select_sender" on public.letters;
drop policy if exists "reactions_select_related" on public.letter_reactions;
drop policy if exists "reactions_insert_own" on public.letter_reactions;
drop policy if exists "reactions_update_own" on public.letter_reactions;
drop policy if exists "reactions_delete_own" on public.letter_reactions;
drop policy if exists "reports_insert_own" on public.letter_reports;
drop policy if exists "reports_select_own" on public.letter_reports;

-- 카카오 닉네임이 길어도 가입이 실패하지 않도록 앱 제한(10자)에 맞춰 자른다.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, nickname, home_slug)
  values (
    new.id,
    coalesce(
      nullif(btrim(left(btrim(new.raw_user_meta_data->>'nickname'), 10)), ''),
      nullif(btrim(left(btrim(new.raw_user_meta_data->>'full_name'), 10)), ''),
      nullif(btrim(left(btrim(new.raw_user_meta_data->>'name'), 10)), ''),
      '구구유저'
    ),
    substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;
