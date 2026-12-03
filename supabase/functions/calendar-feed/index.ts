import { createClient } from 'npm:@supabase/supabase-js@2';
import { encryptCalendarSecret, decryptCalendarSecret } from '../_shared/calendar-sync.ts';
import { buildRitmCalendarFeed } from '../_shared/ritm-ics.ts';

const env = (key: string) => Deno.env.get(key) ?? '';
const encoder = new TextEncoder();
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

function errorText(error: unknown) {
  return error instanceof Error ? error.message.slice(0, 300) : 'Не удалось обработать запрос.';
}

function base64Url(bytes: Uint8Array) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

async function hashToken(token: string) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(token)));
  return [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function clients() {
  const url = env('SUPABASE_URL');
  const anon = env('SUPABASE_ANON_KEY');
  const service = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anon || !service) throw new Error('Сервер трансляции календаря не настроен.');
  return {
    url,
    auth: createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } }),
    admin: createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } }),
  };
}

async function authenticate(req: Request) {
  const authorization = req.headers.get('Authorization') || '';
  const token = authorization.replace(/^Bearer\s+/i, '').trim();
  if (!token) throw new Response('Войдите в аккаунт Ritm.', { status: 401 });
  const { auth, admin } = clients();
  const { data: { user }, error } = await auth.auth.getUser(token);
  if (error || !user) throw new Response('Сессия Ritm недействительна. Войдите снова.', { status: 401 });
  return { userId: user.id, admin };
}

function feedUrl(token: string) {
  const base = env('SUPABASE_URL').replace(/\/$/, '');
  return base + '/functions/v1/calendar-feed?token=' + encodeURIComponent(token);
}

function safeTimeZone(value: unknown) {
  const candidate = String(value || 'UTC').trim();
  if (!/^[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)*$/.test(candidate)) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return 'UTC';
  }
}

async function manage(req: Request) {
  const { userId, admin } = await authenticate(req);
  const bodyText = await req.text();
  if (bodyText.length > 8000) return json({ error: 'Слишком большой запрос.' }, 413);
  let body: Record<string, unknown>;
  try { body = JSON.parse(bodyText || '{}'); }
  catch { return json({ error: 'Некорректный запрос.' }, 400); }

  const action = String(body.action || '');
  if (!['status', 'create', 'revoke'].includes(action)) {
    return json({ error: 'Неизвестная операция.' }, 400);
  }

  if (action === 'revoke') {
    const { error } = await admin.from('calendar_feed_tokens').delete().eq('user_id', userId);
    if (error) throw new Error('Не удалось отключить трансляцию календаря.');
    return json({ active: false });
  }

  if (action === 'create') {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const token = base64Url(bytes);
    const encrypted = await encryptCalendarSecret(token);
    const tokenHash = await hashToken(token);
    const timeZone = safeTimeZone(body.timeZone);
    const { error } = await admin.from('calendar_feed_tokens').upsert({
      user_id: userId,
      token_hash: tokenHash,
      encrypted_token: encrypted.encryptedValue,
      token_iv: encrypted.iv,
      time_zone: timeZone,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    if (error) throw new Error('Не удалось создать ссылку календаря.');
    return json({ active: true, feedUrl: feedUrl(token), timeZone });
  }

  const { data, error } = await admin.from('calendar_feed_tokens')
    .select('encrypted_token, token_iv, time_zone').eq('user_id', userId).maybeSingle();
  if (error) throw new Error('Не удалось проверить состояние трансляции.');
  if (!data) return json({ active: false });
  const token = await decryptCalendarSecret(data.encrypted_token, data.token_iv);
  return json({ active: true, feedUrl: feedUrl(token), timeZone: data.time_zone || 'UTC' });
}

async function serveFeed(req: Request) {
  const token = new URL(req.url).searchParams.get('token') || '';
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) {
    return new Response('Календарь не найден.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  }
  const { admin } = clients();
  const tokenHash = await hashToken(token);
  const { data: feed, error: feedError } = await admin.from('calendar_feed_tokens')
    .select('user_id, time_zone').eq('token_hash', tokenHash).maybeSingle();
  if (feedError) throw new Error('Не удалось загрузить календарь.');
  if (!feed) {
    return new Response('Календарь не найден или ссылка отключена.', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  const rows: Array<{ kind: string; id: string; data: any }> = [];
  const pageSize = 500;
  for (let offset = 0; offset < 10000; offset += pageSize) {
    const { data, error } = await admin.from('items')
      .select('kind, id, data')
      .eq('user_id', feed.user_id)
      .in('kind', ['events', 'tasks'])
      .order('kind', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error('Не удалось прочитать данные календаря.');
    rows.push(...(data || []));
    if (!data || data.length < pageSize) break;
    if (offset + pageSize >= 10000) throw new Error('В календаре слишком много записей для одной трансляции.');
  }

  const calendar = buildRitmCalendarFeed(rows, feed.time_zone || 'UTC');
  const etagBytes = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(calendar)));
  const etag = '"' + [...etagBytes].map((byte) => byte.toString(16).padStart(2, '0')).join('') + '"';
  const headers = {
    'Content-Type': 'text/calendar; charset=utf-8',
    'Content-Disposition': 'inline; filename="ritm-calendar.ics"',
    'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    'ETag': etag,
    'X-Content-Type-Options': 'nosniff',
  };
  if (req.headers.get('If-None-Match') === etag) return new Response(null, { status: 304, headers });
  return new Response(req.method === 'HEAD' ? null : calendar, { status: 200, headers });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    if (req.method === 'GET' || req.method === 'HEAD') return await serveFeed(req);
    if (req.method === 'POST') return await manage(req);
    return json({ error: 'Метод не поддерживается.' }, 405);
  } catch (error) {
    if (error instanceof Response) return json({ error: await error.text() }, error.status);
    return json({ error: errorText(error) }, 500);
  }
});
