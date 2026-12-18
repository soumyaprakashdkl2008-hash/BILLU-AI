-- Run this SQL in your Supabase Dashboard -> SQL Editor
-- to enable persistent cloud profiles and chat history for BILLU AI.

create table if not exists public.billu_profiles (
  user_id text primary key,
  profile jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.billu_profiles enable row level security;

drop policy if exists "Users can read own billu profile" on public.billu_profiles;
create policy "Users can read own billu profile"
  on public.billu_profiles for select
  using (auth.uid()::text = user_id);

drop policy if exists "Users can upsert own billu profile" on public.billu_profiles;
create policy "Users can upsert own billu profile"
  on public.billu_profiles for insert
  with check (auth.uid()::text = user_id);

drop policy if exists "Users can update own billu profile" on public.billu_profiles;
create policy "Users can update own billu profile"
  on public.billu_profiles for update
  using (auth.uid()::text = user_id);

create table if not exists public.billu_messages (
  id bigint generated always as identity primary key,
  user_id text not null,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_billu_messages_user_time
  on public.billu_messages (user_id, created_at desc);

alter table public.billu_messages enable row level security;

drop policy if exists "Users can read own billu messages" on public.billu_messages;
create policy "Users can read own billu messages"
  on public.billu_messages for select
  using (auth.uid()::text = user_id);

drop policy if exists "Users can insert own billu messages" on public.billu_messages;
create policy "Users can insert own billu messages"
  on public.billu_messages for insert
  with check (auth.uid()::text = user_id);

drop policy if exists "Users can delete own billu messages" on public.billu_messages;
create policy "Users can delete own billu messages"
  on public.billu_messages for delete
  using (auth.uid()::text = user_id);
