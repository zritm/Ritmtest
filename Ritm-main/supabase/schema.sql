-- «Ритм»: схема для синхронизации и push-напоминаний.
-- Выполните целиком в Supabase → SQL Editor.

-- ---------------------------------------------------------------- данные приложения
create table if not exists public.items (
  user_id    uuid   not null default auth.uid() references auth.users(id) on delete cascade,
  kind       text   not null,               -- goals | tasks | events | eventPresets | habits | logs | calendars | settings
  constraint items_kind_check check (kind in ('goals','tasks','events','eventPresets','habits','logs','calendars','settings')),
  id         text   not null,
  data       jsonb  not null,
  constraint items_id_check check (char_length(id) between 1 and 128),
  updated_at bigint not null,               -- время правки на устройстве (мс)
  server_ts  bigint not null default 0,     -- время записи на сервере (мкс), по нему идёт синхронизация
  primary key (user_id, kind, id)
);
create index if not exists items_cursor on public.items (user_id, server_ts);

create or replace function public.items_touch() returns trigger language plpgsql
set search_path = pg_catalog, public
as $$
begin
  new.server_ts := (extract(epoch from clock_timestamp()) * 1000000)::bigint;
  return new;
end $$;
drop trigger if exists items_touch on public.items;
create trigger items_touch before insert or update on public.items
  for each row execute function public.items_touch();

alter table public.items enable row level security;
drop policy if exists "own items" on public.items;
create policy "own items" on public.items for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------------------------------------------------------------- Realtime: события об изменениях для мгновенной синхронизации
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'items'
  ) then
    alter publication supabase_realtime add table public.items;
  end if;
end $$;

-- ---------------------------------------------------------------- push-подписки устройств
create table if not exists public.push_subscriptions (
  user_id  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null check (endpoint like 'https://%' and char_length(endpoint) <= 2048 and endpoint !~* 'localhost|127\\.0\\.0\\.1|0\\.0\\.0\\.0|169\\.254\\.|::1|@'),
  p256dh   text not null check (char_length(p256dh) between 1 and 256),
  auth     text not null check (char_length(auth) between 1 and 256),
  created_at timestamptz not null default now(),
  primary key (user_id, endpoint)
);
alter table public.push_subscriptions enable row level security;
drop policy if exists "own subs" on public.push_subscriptions;
create policy "own subs" on public.push_subscriptions for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------------------------------------------------------------- расписание напоминаний
create table if not exists public.reminders (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id      text not null check (char_length(id) between 1 and 256),
  fire_at timestamptz not null,
  title   text not null check (char_length(title) <= 500),
  body    text check (body is null or char_length(body) <= 4000),
  tag     text check (tag is null or char_length(tag) <= 256),
  url     text check (url is null or (char_length(url) <= 512 and url like '#/%')),
  sent    boolean not null default false,
  primary key (user_id, id)
);
create index if not exists reminders_due on public.reminders (fire_at) where sent = false;
alter table public.reminders enable row level security;
drop policy if exists "own reminders" on public.reminders;
create policy "own reminders" on public.reminders for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Приложение пересобирает список на ближайшие дни:
-- 1) будущие неотправленные напоминания заменяются актуальным расписанием;
-- 2) уже наступившие неотправленные напоминания сохраняются в очереди до отправки
--    или закрытия сервером по сроку давности (сейчас 6 часов).
create or replace function public.replace_reminders(items jsonb) returns void
language plpgsql security invoker
set search_path = pg_catalog, public
as $$
begin
  if items is null then items := '[]'::jsonb; end if;
  if jsonb_typeof(items) <> 'array' then raise exception 'items must be an array'; end if;
  if jsonb_array_length(items) > 5000 then raise exception 'too many reminders'; end if;

  delete from public.reminders
  where user_id = auth.uid()
    and sent = false
    and fire_at > now();

  delete from public.reminders
  where user_id = auth.uid()
    and sent = true
    and fire_at < now() - interval '3 days';

  insert into public.reminders (user_id, id, fire_at, title, body, tag, url)
  select auth.uid(),
    left(x->>'id', 256),
    (x->>'fireAt')::timestamptz,
    left(coalesce(x->>'title',''), 500),
    left(x->>'body', 4000),
    left(x->>'tag', 256),
    case when x->>'url' like '#/%' then left(x->>'url',512) else null end
  from jsonb_array_elements(items) x
  where nullif(x->>'id','') is not null
    and nullif(x->>'fireAt','') is not null
    and left(x->>'id',256) <> ''
  on conflict (user_id, id) do nothing;
end $$;

-- ---------------------------------------------------------------- отправка раз в минуту
-- 1) Включите расширения: Database → Extensions → pg_cron и pg_net.
-- 2) Задеплойте функцию send-reminders (см. README), затем выполните, подставив свои значения:
--
-- select cron.schedule('send-reminders', '* * * * *', $$
--   select net.http_post(
--     url     := 'https://<PROJECT_REF>.supabase.co/functions/v1/send-reminders',
--     headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', '<CRON_SECRET>'),
--     body    := '{}'::jsonb
--   );
-- $$);

-- ---------------------------------------------------------------- внешние iCalendar-подписки (этап 1)
-- URL источника хранится только в зашифрованном виде и доступен Edge Functions через service_role.
create table if not exists public.calendar_subscriptions (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  name           text not null check (char_length(name) between 1 and 60),
  color          text not null default 'blue'
                 check (color in ('blue','indigo','purple','pink','red','orange','yellow','green','mint','teal')),
  visible        boolean not null default true,
  enabled        boolean not null default true,
  encrypted_url  text not null,
  url_iv         text not null,
  ics_content    text,
  etag           text,
  last_modified  text,
  last_sync_at   timestamptz,
  last_status    text not null default 'pending'
                 check (last_status in ('pending','ok','error')),
  last_error     text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (user_id, id)
);
create index if not exists calendar_subscriptions_due
  on public.calendar_subscriptions (enabled, last_sync_at)
  where enabled = true;
create index if not exists calendar_subscriptions_user
  on public.calendar_subscriptions (user_id, created_at);
alter table public.calendar_subscriptions enable row level security;
revoke all on public.calendar_subscriptions from anon, authenticated;
grant all on public.calendar_subscriptions to service_role;

-- После развёртывания sync-calendar-subscriptions создайте расписание в pg_cron.
-- Инструкция и готовый запрос находятся в README.md.

-- ---------------------------------------------------------------- персональная трансляция календаря Ritm (iCalendar)
-- У каждой учётной записи одна ссылка. Токен зашифрован и проверяется по SHA-256-хешу.
-- Клиентские роли не имеют доступа к таблице; операции выполняет calendar-feed Edge Function.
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
