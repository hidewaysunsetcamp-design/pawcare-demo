// ことぽすと for 病院：院長がスタッフを招待する（Supabase Edge Function）
// POST { email, role: 'staff' }  …呼んだ人がその病院の院長（director）でなければ 403。
// 招待メールのリンクから、スタッフは clinic/ でパスワードを決めて使い始める。
// 必要な環境変数：SUPABASE_URL・SUPABASE_ANON_KEY・SUPABASE_SERVICE_ROLE_KEY（Supabase が自動で入れる）、CLINIC_ORIGIN（例 https://kotopost.jp）
import { createClient } from 'npm:@supabase/supabase-js@2';

const ORIGIN = Deno.env.get('CLINIC_ORIGIN') ?? 'https://kotopost.jp';
const cors = {
  'Access-Control-Allow-Origin': ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) return json({ error: 'forbidden' }, 403);

  // 呼んだ人として clinic_me を呼び、院長かどうかを確かめる（病院のメンバーでなければ例外になる）
  const asCaller = createClient(url, anon, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
  const { data: me, error: meErr } = await asCaller.rpc('clinic_me');
  if (meErr || !me || me.role !== 'director') return json({ error: 'forbidden' }, 403);
  const { data: caller } = await asCaller.auth.getUser();

  let body: { email?: unknown; role?: unknown };
  try { body = await req.json(); } catch { return json({ error: 'bad request' }, 400); }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (body.role !== 'staff') return json({ error: 'only staff can be invited' }, 400);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) return json({ error: 'bad email' }, 400);

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: inv, error: invErr } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo: ORIGIN + '/clinic/' });
  if (invErr || !inv?.user) return json({ error: 'invite failed' }, 400);

  const { error: mErr } = await admin.from('clinic_members')
    .upsert({ clinic_id: me.clinic_id, user_id: inv.user.id, role: 'staff' }, { onConflict: 'clinic_id,user_id', ignoreDuplicates: true });
  if (mErr) return json({ error: 'member failed' }, 500);
  await admin.from('audit_log').insert({ clinic_id: me.clinic_id, user_id: caller?.user?.id ?? null, action: 'invite', target: email });
  return json({ ok: true });
});
