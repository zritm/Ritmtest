# Ритм

**Личная PWA для целей, задач, привычек и календаря.** Обычный JavaScript, без React, без runtime-загрузки внешнего кода, с офлайн-кэшем и опциональной синхронизацией через Supabase.

## Что внутри

- **Цели → подцели → задачи** с подцелями, чек-листами, приоритетом, весом и числовой метрикой. Прогресс защищён от битых данных и циклов.
- **Календарь:** день, неделя, месяц, год, повестка; личные календари; цвета; повторы; исключения; drag/resize; задачи/привычки/сроки; внешние read-only календари; импорт/экспорт `.ics`; личная read-only ссылка `.ics`.
- **Задачи:** фильтры, поиск, checklist, приоритет, напоминания, undo, soft delete.
- **Привычки:** `check`, `count`, `timer`; daily/дни недели/N в неделю; streaks; `scheduleHistory`; heatmap; привязка к целям; **напоминания привычек через общую очередь**.
- **Экран «Сегодня»:** 9 виджетов, сортировка/скрытие, safe widgets.
- **Уведомления:** локальные + Supabase Web Push для задач, событий и привычек; выход отключает push; `CRON_SECRET`, VAPID server-side.
- **Аккаунт:** гостевой режим; Supabase email/password; Google OAuth PKCE; синхронизация; резервная копия; удаление аккаунта.
- **Данные:** `localStorage` + Supabase; `dirty`; `server_ts`; soft delete; backup; atomic import; normalization; no data-loss-on-broken-JSON.
- **PWA:** offline shell; `manifest.webmanifest`; Service Worker; `_headers`; CSP; security headers; `noscript`; safe-area; reduced-motion; `maximum-scale` removed.
- **Дизайн:** собственный минималистичный «Ritm pulse», не Apple-копия; deep moss `#315F52`; paper `#F2F3F0`; surface `#FBFBF9`; dark mode; focus-visible; `forced-colors`; `prefers-contrast`; 14px radius; hairline; no glass. Новые фичи из Eva не добавлялись.

## Быстрый запуск

Никаких npm-зависимостей.

```bash
# просто открыть статический сервер из папки Ritm-main
npx serve . # или любой статический сервер
```

Или любой HTTP-сервер, не `file://`, потому что Service Worker и ES modules требуют HTTP(S). На production рекомендуется HTTPS.

## Деплой на GitHub

**Способ 1: GitHub Pages**

1. Загрузить содержимое **`Ritm-main`** в репозиторий (не папку `Ritm-main` внутри `Ritm-main`).
2. Settings → Pages → deploy from branch `main` / root `/`.
3. `_headers` уже есть для hosting providers, которые его поддерживают. **GitHub Pages может не применять `_headers`.**
4. Если нужны CSP/security headers на GitHub Pages, использовать GitHub Actions + другой hosting (Cloudflare Pages, Netlify, Vercel) или добавить `<meta>`/proxy. `frame-ancestors`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy` надежнее всего как **HTTP-заголовки сервера**, не meta.
5. `index.html` уже содержит `Content-Security-Policy` meta + `Referrer-Policy: no-referrer`.
6. PWA `scope` = `./`, `start_url` = `./#/today`; разместить в root или проверить `scope`.

**Способ 2: GitHub Actions + static hosting**

- `package.json` не требует install.
- `npm run check`, `npm test`.
- publish folder `.`.
- preserve `_headers`, `manifest.webmanifest`, `sw.js`, `icons`, `config.js`, `supabase`, `.github` as needed.
- `serviceWorker` `updateViaCache:'none'`, `registration.update`, `caches`, `skipWaiting`, `clients.claim`.

## Проверка перед push

```bash
npm run check
npm test
```

Также:

```bash
# Deno edge functions, если установлен Deno
deno check supabase/functions/calendar-subscriptions/index.ts supabase/functions/sync-calendar-subscriptions/index.ts supabase/functions/calendar-feed/index.ts supabase/functions/send-reminders/index.ts supabase/functions/delete-account/index.ts
deno test --allow-env supabase/functions/_shared/calendar-url.test.ts supabase/functions/_shared/calendar-sync.test.ts
```

**Не коммитить:** `.env`, `SUPABASE_SERVICE_ROLE_KEY`, `CALENDAR_ENCRYPTION_KEY`, `CRON_SECRET`, `VAPID_PRIVATE_KEY`, refresh tokens, backups with secrets. Публичные `SUPABASE_ANON_KEY`/`sb_publishable`, `SUPABASE_URL`, `VAPID_PUBLIC_KEY` можно в `config.js`, но не путать с service role.

## Supabase: минимальная настройка

1. Создать Supabase project.
2. SQL Editor → выполнить `supabase/schema.sql` **целиком** на чистой базе.
3. Применить migrations по порядку:
   - `supabase/migrations/20261117_preserve_due_reminders.sql`
   - `supabase/migrations/20261120_calendar_subscriptions.sql`
   - `supabase/migrations/20261203_calendar_feed_tokens.sql`
4. `config.js`: `SUPABASE_URL`, public `SUPABASE_ANON_KEY`, `VAPID_PUBLIC_KEY`.
5. Authentication: email/password; рекомендовано **Confirm email = on**; `redirect_to` = `https://your-site/...`; Google provider + redirect; `PKCE`.
6. Проверить RLS на тестовом пользователе: own-only, no `anon`, no `service role` client. `service role` только Edge Functions.
7. Ограничить `auth.users`, `items`, `reminders`, `push_subscriptions`, `calendar_*`.

### Edge Functions

Deploy:

- `send-reminders` (`--no-verify-jwt`, `CRON_SECRET`)
- `sync-calendar-subscriptions` (`--no-verify-jwt`, `CRON_SECRET`)
- `calendar-subscriptions` (JWT, `CALENDAR_ENCRYPTION_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`, `SUPABASE_URL`)
- `calendar-feed` (JWT + public token, `CALENDAR_ENCRYPTION_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`, `SUPABASE_URL`)
- `delete-account` (JWT, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_URL`)

Secrets:

- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only)
- `CALENDAR_ENCRYPTION_KEY` (base64 32 bytes)
- `CRON_SECRET`
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`
- `CALENDAR_ENCRYPTION_KEY` for `calendar-feed`

### Reminders cron

Enable `pg_cron`, `pg_net`. Schedule `send-reminders` once/min with `x-cron-secret` = `CRON_SECRET`.  
Schedule `sync-calendar-subscriptions` every 15 min with `x-cron-secret` = `CRON_SECRET`.  
See `supabase/schema.sql` comments.

## `.ics`

- import `.ics` (10 MB, 5000 events, warnings);
- export own calendar `.ics`;
- `X-RITM-COLOR` is Ritm extension, safely escaped + whitelisted;
- external Google Calendar only read-only, `https://calendar.google.com/.../basic.ics`, `1 MB`, `15s`, no redirects, encrypted URL;
- personal feed `calendar-feed` read-only, secret token, `SHA-256`, `AES-256-GCM`, revoke/rotate, `no-store`, `nosniff`.

## PWA/Push

iOS Push usually requires **installed PWA** (`standalone`), `Notification`, `PushManager`, `ServiceWorker`, **iOS 16.4+**, HTTPS. `Notification.requestPermission` only after user action. Signing out disables local + server push. `Notification` sound is not guaranteed by web platform.

## CSP / security

`_headers` + `index.html` meta:

`default-src 'self'`, `script-src 'self'`, `connect-src self + Supabase`, `object-src 'none'`, `base-uri 'none'`, `form-action 'self'`, `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`. No `unsafe-eval`, no external `esm.sh`, no user HTML.

## Файлы

```
index.html                         PWA shell + CSP + meta
manifest.webmanifest               PWA metadata
sw.js                              offline cache + push
_headers                           security headers for supporting hosts
config.js                          public Supabase/VAPID config
package.json                       no-dependency scripts
js/data-schema.js                  data normalization
js/store.js                        local store + atomic import + safe sync
js/sync.js                         Supabase auth/sync (no external runtime)
js/push.js                         Web Push + sign-out cleanup
js/logic.js                        pure domain logic
js/calendar-ics.js                 safe ICS parser/writer
js/editors.js                      safe editors
supabase/schema.sql                DB schema + RLS + safe replace_reminders
supabase/migrations/               incremental migrations
supabase/functions/                Edge Functions
tests/logic.test.mjs               tests
```

**Версия:** `1.1.0`. Безопасность/данные/дизайн исправлены; перед production прогнать checks + RLS + тестовые уведомления на чистом Supabase/браузере.
