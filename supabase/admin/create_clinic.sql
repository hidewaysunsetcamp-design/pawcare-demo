-- 運営用：病院と院長を作る（Supabase の SQL Editor、または psql で実行）
-- 先に、院長のメールアドレスを Supabase の Authentication → Users → Invite user で招待しておく。
-- psql の例：
--   psql "$DATABASE_URL" -v clinic_name='外平動物病院' -v director_email='director@example.jp' -f supabase/admin/create_clinic.sql
-- SQL Editor では、下の2行の値を書きかえて実行する。
\if :{?clinic_name}
\else
  \set clinic_name '病院の名前'
\endif
\if :{?director_email}
\else
  \set director_email 'director@example.jp'
\endif

select exists (select 1 from auth.users where lower(email) = lower(:'director_email')) as director_found \gset
\if :director_found
begin;
-- 運営が確かめた病院として登録（verified）。登録から1年は無料（延長あり）
with c as (
  insert into clinics (name, verified, free_until)
  values (:'clinic_name', true, (current_date + interval '1 year')::date)
  returning id
)
insert into clinic_members (clinic_id, user_id, role)
select c.id, u.id, 'director' from c, auth.users u where lower(u.email) = lower(:'director_email');
commit;
select k.id, k.name, k.verified, k.free_until from clinics k order by k.created_at desc limit 1;
\else
\warn '院長のメールアドレスが auth.users に見つかりません。先に Authentication → Users → Invite user で招待してください。何も作っていません。'
\endif
