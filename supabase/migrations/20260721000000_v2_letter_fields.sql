-- v2: To 닉네임 저장 + 온보딩 쪽지 플래그
alter table public.letters
  add column if not exists receiver_nickname text;

alter table public.letters
  add column if not exists is_onboarding boolean not null default false;

alter table public.letters
  drop constraint if exists receiver_nickname_length;

alter table public.letters
  add constraint receiver_nickname_length
  check (
    receiver_nickname is null
    or char_length(receiver_nickname) between 1 and 20
  );

-- 온보딩 쪽지 본문이 200자를 넘을 수 있어 상한을 완화 (일반 작성은 API에서 200자 제한)
alter table public.letters
  drop constraint if exists content_length;

alter table public.letters
  add constraint content_length
  check (char_length(content) between 1 and 2000);

-- 온보딩 쪽지는 유저당 최대 1건
create unique index if not exists letters_onboarding_one_per_receiver_idx
  on public.letters (receiver_id)
  where is_onboarding = true and receiver_id is not null;

-- 쪽지 리스트 실시간 반영용
do $$
begin
  alter publication supabase_realtime add table public.letters;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;
