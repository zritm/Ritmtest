-- Personal, read-only iCalendar feed tokens. The feed token is encrypted and indexed by its SHA-256 hash.
-- The table has no client policies; access is restricted to the Edge Function service role.

create table if not exists public.calendar_feed_tokens (
  user_id         uuid primary key references auth.users(id) on delete cascade,
  token_hash      text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  encrypted_token text not null,
  token_iv        text not null,
  time_zone       text not null default 'UTC' check (char_length(time_zone) between 1 and 100),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

alter table public.calendar_feed_tokens enable row level security;
revoke all on public.calendar_feed_tokens from anon, authenticated;
grant all on public.calendar_feed_tokens to service_role;
