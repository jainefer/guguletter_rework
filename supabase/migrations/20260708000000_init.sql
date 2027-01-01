-- profiles, letters, letter_links, reactions, reports + RLS + auth trigger

create extension if not exists "pgcrypto";

-- profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nickname text not null default '구구유저',
  status_message text,
  home_slug text not null unique,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint nickname_length check (char_length(nickname) between 1 and 20),
  constraint status_message_length check (
    status_message is null or char_length(status_message) <= 18
  )
);

create index if not exists profiles_home_slug_idx on public.profiles (home_slug);
create index if not exists profiles_deleted_at_idx on public.profiles (deleted_at);

-- letters
create table if not exists public.letters (
  id uuid primary key default gen_random_uuid(),
  receiver_id uuid references public.profiles (id),
  sender_id uuid not null references public.profiles (id),
  sender_nickname text not null,
  receiver_nickname text,
  content text not null,
  is_anonymous boolean not null default false,
  delivery_type text not null check (delivery_type in ('direct', 'link')),
  read_at timestamptz,
  is_hidden boolean not null default false,
  is_onboarding boolean not null default false,
  created_at timestamptz not null default now(),
  constraint content_length check (char_length(content) between 1 and 2000),
  constraint sender_nickname_length check (char_length(sender_nickname) between 1 and 20),
  constraint receiver_nickname_length check (
    receiver_nickname is null
    or char_length(receiver_nickname) between 1 and 20
  )
);

create index if not exists letters_receiver_created_idx
  on public.letters (receiver_id, created_at desc)
  where is_hidden = false;

create index if not exists letters_sender_created_idx
  on public.letters (sender_id, created_at desc);

create unique index if not exists letters_onboarding_one_per_receiver_idx
  on public.letters (receiver_id)
  where is_onboarding = true and receiver_id is not null;

-- letter_links (경로 B)
create table if not exists public.letter_links (
  id uuid primary key default gen_random_uuid(),
  letter_id uuid not null unique references public.letters (id) on delete cascade,
  token text not null unique,
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists letter_links_token_idx on public.letter_links (token);

-- letter_reactions (P1)
create table if not exists public.letter_reactions (
  letter_id uuid not null references public.letters (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (letter_id, user_id)
);

-- letter_reports (P1)
create table if not exists public.letter_reports (
  id uuid primary key default gen_random_uuid(),
  letter_id uuid not null references public.letters (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (letter_id, reporter_id)
);

-- auth trigger: create profile on signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  new_slug text;
begin
  new_slug := substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);

  insert into public.profiles (id, nickname, home_slug)
  values (
    new.id,
    coalesce(
      nullif(new.raw_user_meta_data->>'nickname', ''),
      nullif(new.raw_user_meta_data->>'full_name', ''),
      nullif(new.raw_user_meta_data->>'name', ''),
      '구구유저'
    ),
    new_slug
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- RLS
alter table public.profiles enable row level security;
alter table public.letters enable row level security;
alter table public.letter_links enable row level security;
alter table public.letter_reactions enable row level security;
alter table public.letter_reports enable row level security;

-- profiles policies
drop policy if exists "profiles_select_public" on public.profiles;
create policy "profiles_select_public"
  on public.profiles for select
  using (deleted_at is null);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- letters policies (writes via service role only recommended)
drop policy if exists "letters_select_receiver" on public.letters;
create policy "letters_select_receiver"
  on public.letters for select
  using (
    auth.uid() = receiver_id
    and is_hidden = false
  );

drop policy if exists "letters_select_sender" on public.letters;
create policy "letters_select_sender"
  on public.letters for select
  using (auth.uid() = sender_id);

-- letter_reactions
drop policy if exists "reactions_select_related" on public.letter_reactions;
create policy "reactions_select_related"
  on public.letter_reactions for select
  using (
    auth.uid() = user_id
    or exists (
      select 1 from public.letters l
      where l.id = letter_id and (l.sender_id = auth.uid() or l.receiver_id = auth.uid())
    )
  );

drop policy if exists "reactions_insert_own" on public.letter_reactions;
create policy "reactions_insert_own"
  on public.letter_reactions for insert
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.letters l
      where l.id = letter_id and l.receiver_id = auth.uid() and l.is_hidden = false
    )
  );

drop policy if exists "reactions_update_own" on public.letter_reactions;
create policy "reactions_update_own"
  on public.letter_reactions for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "reactions_delete_own" on public.letter_reactions;
create policy "reactions_delete_own"
  on public.letter_reactions for delete
  using (auth.uid() = user_id);

-- letter_reports
drop policy if exists "reports_insert_own" on public.letter_reports;
create policy "reports_insert_own"
  on public.letter_reports for insert
  with check (
    auth.uid() = reporter_id
    and exists (
      select 1 from public.letters l
      where l.id = letter_id and l.receiver_id = auth.uid()
    )
  );

drop policy if exists "reports_select_own" on public.letter_reports;
create policy "reports_select_own"
  on public.letter_reports for select
  using (auth.uid() = reporter_id);

-- letter_links: no direct client access needed (service role)
revoke all on public.letter_links from anon, authenticated;
grant select, insert, update, delete on public.letter_links to service_role;
