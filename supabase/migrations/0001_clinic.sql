-- ことぽすと for 病院：表と権限（設計書 docs/superpowers/specs/2026-12-08-clinic-side-design.md）
-- 方針：表は直接読み書きさせない。病院の読み書きはすべて記録つきの関数（0002 以降）を通す。
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists app;

create table clinics (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  verified boolean not null default false,          -- 運営が確かめた病院だけが手紙を出せる
  created_at timestamptz not null default now(),
  free_until date,                                   -- 無料期間（1年・延長あり）
  research_consent_at timestamptz                    -- 研究協力への病院の同意（最初の版は欄だけ）
);

create table clinic_members (
  clinic_id uuid not null references clinics(id) on delete cascade,
  user_id uuid not null,
  role text not null check (role in ('director','staff')),
  created_at timestamptz not null default now(),
  primary key (clinic_id, user_id)
);

create table owners (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id),
  name text not null,
  phone text,
  email text,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index owners_clinic_phone on owners (clinic_id, phone) where phone is not null;

create table patients (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id),
  owner_id uuid references owners(id),
  name text not null,
  species text,
  breed text,
  birthday date,
  sex text,
  post_key_hash text check (post_key_hash ~ '^[0-9a-f]{64}$'),  -- ポストの合鍵の sha256（鍵そのものは持たない）
  linked_at timestamptz,
  imported jsonb,                                    -- 飼い主のQRから取り込んだ要点
  owner_research_consent_at timestamptz,             -- 飼い主の同意（ADR-021）。記録だけ
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index patients_clinic on patients (clinic_id) where deleted_at is null;
create index patients_key on patients (post_key_hash) where post_key_hash is not null;

create table visits (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id),
  patient_id uuid not null references patients(id),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  current_version int not null default 1
);
create index visits_patient on visits (patient_id);

-- カルテの版：上書きせず、直すたびに新しい版を足す
create table visit_versions (
  visit_id uuid not null references visits(id),
  version int not null,
  data jsonb not null,   -- {date, symptom, clinic_note, letter, meds:[{name,how,days}], next_date, next_label}
  edited_by uuid not null,
  edited_at timestamptz not null default now(),
  primary key (visit_id, version)
);

-- 飼い主のポスト：合鍵のハッシュあてに届く手紙
create table posts (
  seq bigint generated always as identity primary key,
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  clinic_id uuid not null references clinics(id),
  visit_id uuid references visits(id),
  kind text not null check (kind in ('letter','correction','withdraw')),
  body jsonb not null,
  verified boolean not null,
  sent_at timestamptz not null default now(),
  acked_at timestamptz
);
create index posts_key on posts (key_hash, seq);

-- 誰が・いつ・何を見たか／書いたか
create table audit_log (
  id bigint generated always as identity primary key,
  clinic_id uuid,
  user_id uuid,
  action text not null,
  target text,
  at timestamptz not null default now()
);

-- 直接の読み書きを閉じる：RLS を有効にしてポリシーは作らない＋権限も外す
do $$
declare t text;
begin
  foreach t in array array['clinics','clinic_members','owners','patients','visits','visit_versions','posts','audit_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
revoke all on all sequences in schema public from anon, authenticated;

-- ヘルパー：いまログインしている人の病院と役割
create or replace function app.my_clinic() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select clinic_id from clinic_members where user_id = auth.uid() order by created_at, clinic_id limit 1
$$;
create or replace function app.my_role() returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select role from clinic_members where clinic_id = app.my_clinic() and user_id = auth.uid()
$$;
revoke all on schema app from public;
grant usage on schema app to authenticated;
revoke all on all functions in schema app from public;
grant execute on function app.my_clinic(), app.my_role() to authenticated;

-- ───────── 共通の小道具 ─────────
-- 検索用：カタカナ→ひらがな、英字は小文字に（「ぽち」で「ポチ」に当たる）
create or replace function app.fold(t text) returns text
language sql immutable as $$
  select translate(lower(coalesce(t, '')),
    'ァアィイゥウェエォオカガキギクグケゲコゴサザシジスズセゼソゾタダチヂッツヅテデトドナニヌネノハバパヒビピフブプヘベペホボポマミムメモャヤュユョヨラリルレロヮワヰヱヲンヴヵヶ',
    'ぁあぃいぅうぇえぉおかがきぎくぐけげこごさざしじすずせぜそぞただちぢっつづてでとどなにぬねのはばぱひびぴふぶぷへべぺほぼぽまみむめもゃやゅゆょよらりるれろゎわゐゑをんゔゕゖ')
$$;
-- 電話は数字だけにする（空なら null）
create or replace function app.digits(t text) returns text
language sql immutable as $$ select nullif(regexp_replace(coalesce(t, ''), '[^0-9]', '', 'g'), '') $$;

create or replace function app.require_clinic() returns uuid
language plpgsql stable security definer set search_path = public, app, extensions, pg_temp as $$
declare c uuid := app.my_clinic();
begin
  if c is null then raise exception 'not a clinic member'; end if;
  return c;
end $$;

create or replace function app.audit(c uuid, act text, tgt text) returns void
language sql security definer set search_path = public, app, extensions, pg_temp as $$
  insert into audit_log (clinic_id, user_id, action, target) values (c, auth.uid(), act, tgt)
$$;

create or replace function app.clean(t text, maxlen int) returns text
language sql immutable as $$ select nullif(left(btrim(coalesce(t, '')), maxlen), '') $$;

-- ───────── 病院の関数（ログインした病院スタッフだけ） ─────────
create or replace function clinic_me() returns json
language plpgsql security definer set search_path = public, app, extensions, pg_temp as $$
declare c uuid := app.require_clinic(); r json;
begin
  select json_build_object('clinic_id', k.id, 'clinic_name', k.name, 'verified', k.verified,
                           'role', app.my_role(), 'free_until', k.free_until)
    into r from clinics k where k.id = c;
  return r;
end $$;

create or replace function clinic_patient_upsert(p json) returns uuid
language plpgsql security definer set search_path = public, app, extensions, pg_temp as $$
declare
  c uuid := app.require_clinic();
  pid uuid := nullif(p->>'patient_id', '')::uuid;
  oname text := app.clean(p->'owner'->>'name', 60);
  ophone text := app.digits(p->'owner'->>'phone');
  oemail text := app.clean(p->'owner'->>'email', 120);
  pname text := app.clean(p->'pet'->>'name', 40);
  oid uuid;
begin
  if pname is null then raise exception 'pet name required'; end if;
  if oname is null then raise exception 'owner name required'; end if;
  if pid is not null then
    select owner_id into oid from patients where id = pid and clinic_id = c and deleted_at is null;
    if not found then raise exception 'patient not found'; end if;
    if oid is not null then
      -- 電話が同じ病院の別の飼い主と同じなら、その飼い主のペットとしてまとめる（一意の決まりで落とさない）
      if ophone is not null and exists (select 1 from owners where clinic_id = c and phone = ophone and id <> oid and deleted_at is null) then
        select id into oid from owners where clinic_id = c and phone = ophone and id <> oid and deleted_at is null;
      else
        update owners set name = oname, phone = ophone, email = oemail where id = oid;
      end if;
    end if;
  end if;
  if oid is null and ophone is not null then
    select id into oid from owners where clinic_id = c and phone = ophone and deleted_at is null;
  end if;
  if oid is null then
    insert into owners (clinic_id, name, phone, email) values (c, oname, ophone, oemail) returning id into oid;
  end if;
  if pid is null then
    insert into patients (clinic_id, owner_id, name, species, breed, birthday, sex)
    values (c, oid, pname, app.clean(p->'pet'->>'species', 20), app.clean(p->'pet'->>'breed', 40),
            nullif(p->'pet'->>'birthday', '')::date, app.clean(p->'pet'->>'sex', 10))
    returning id into pid;
  else
    update patients set owner_id = oid, name = pname,
      species = app.clean(p->'pet'->>'species', 20), breed = app.clean(p->'pet'->>'breed', 40),
      birthday = nullif(p->'pet'->>'birthday', '')::date, sex = app.clean(p->'pet'->>'sex', 10)
    where id = pid;
  end if;
  -- 合鍵のないQRから取り込んだ要点（あれば。64KB まで）
  if json_typeof(p->'imported') = 'object' and octet_length((p->'imported')::text) <= 65536 then
    update patients set imported = (p->'imported')::jsonb where id = pid;
  end if;
  perform app.audit(c, 'patient_save', pid::text);
  return pid;
end $$;

create or replace function clinic_patients(q text default '')
returns table(patient_id uuid, owner_id uuid, owner_name text, owner_phone text, pet_name text, species text,
              owner_pet_count int, last_visit date, last_symptom text, last_meds text, linked bool)
language plpgsql security definer set search_path = public, app, extensions, pg_temp as $$
declare c uuid := app.require_clinic(); fq text := app.fold(btrim(coalesce(q, ''))); dq text := app.digits(q);
begin
  perform app.audit(c, 'list', left(coalesce(q, ''), 60));
  return query
  select pt.id, o.id, o.name, o.phone, pt.name, pt.species,
         (select count(*)::int from patients x where x.owner_id = pt.owner_id and x.deleted_at is null),
         nullif(lv.data->>'date', '')::date, lv.data->>'symptom',
         (select string_agg(m->>'name', '、') from jsonb_array_elements(coalesce(lv.data->'meds', '[]'::jsonb)) m),
         pt.post_key_hash is not null
  from patients pt
  left join owners o on o.id = pt.owner_id
  left join lateral (
    select vv.data from visits v join visit_versions vv on vv.visit_id = v.id and vv.version = v.current_version
    where v.patient_id = pt.id and v.deleted_at is null
    order by vv.data->>'date' desc nulls last, v.created_at desc limit 1
  ) lv on true
  where pt.clinic_id = c and pt.deleted_at is null
    and (fq = '' or app.fold(pt.name) like '%' || fq || '%' or app.fold(o.name) like '%' || fq || '%'
         or (dq is not null and o.phone like '%' || dq || '%'))
  order by last_visit desc nulls last, pt.created_at desc
  limit 500;
end $$;

create or replace function clinic_patient_get(pid uuid) returns json
language plpgsql security definer set search_path = public, app, extensions, pg_temp as $$
declare c uuid := app.require_clinic(); r json;
begin
  if not exists (select 1 from patients where id = pid and clinic_id = c and deleted_at is null) then
    raise exception 'patient not found';
  end if;
  perform app.audit(c, 'view', pid::text);
  select json_build_object(
    'patient', (select json_build_object('id', pt.id, 'name', pt.name, 'species', pt.species, 'breed', pt.breed,
                  'birthday', pt.birthday, 'sex', pt.sex, 'linked_at', pt.linked_at, 'imported', pt.imported)
                from patients pt where pt.id = pid),
    'owner', (select json_build_object('id', o.id, 'name', o.name, 'phone', o.phone, 'email', o.email)
              from patients pt join owners o on o.id = pt.owner_id where pt.id = pid),
    'visits', coalesce((select json_agg(x order by x_date desc nulls last, x_created desc) from (
       select json_build_object('visit_id', v.id, 'version', v.current_version,
         'date', vv.data->>'date', 'symptom', vv.data->>'symptom', 'clinic_note', vv.data->>'clinic_note',
         'letter', vv.data->>'letter', 'meds', coalesce(vv.data->'meds', '[]'::jsonb),
         'next_date', vv.data->>'next_date', 'next_label', vv.data->>'next_label',
         'sent', (select json_build_object('kind', ps.kind, 'sent_at', ps.sent_at, 'version', (ps.body->>'version')::int)
                  from posts ps where ps.visit_id = v.id order by ps.seq desc limit 1),
         'versions', (select count(*) from visit_versions z where z.visit_id = v.id)) as x,
         vv.data->>'date' as x_date, v.created_at as x_created
       from visits v join visit_versions vv on vv.visit_id = v.id and vv.version = v.current_version
       where v.patient_id = pid and v.deleted_at is null) s), '[]'::json)
  ) into r;
  return r;
end $$;

create or replace function clinic_link_key(pid uuid, key_hash text, summary json) returns void
language plpgsql security definer set search_path = public, app, extensions, pg_temp as $$
declare c uuid := app.require_clinic();
begin
  if key_hash is null or key_hash !~ '^[0-9a-f]{64}$' then raise exception 'bad key'; end if;
  if not exists (select 1 from patients where id = pid and clinic_id = c and deleted_at is null) then
    raise exception 'patient not found';
  end if;
  update patients set post_key_hash = null, linked_at = null
    where clinic_id = c and post_key_hash = key_hash and id <> pid;
  update patients set post_key_hash = key_hash, linked_at = now(), imported = summary::jsonb,
    owner_research_consent_at = case when summary->>'rs' = 'true' then now() else null end
    where id = pid;
  perform app.audit(c, 'link', pid::text);
end $$;

create or replace function clinic_find_by_key(key_hash text) returns uuid
language plpgsql stable security definer set search_path = public, app, extensions, pg_temp as $$
declare c uuid := app.require_clinic(); r uuid;
begin
  select id into r from patients p where p.clinic_id = c and p.post_key_hash = key_hash and p.deleted_at is null limit 1;
  return r;
end $$;

-- ───────── 来院の記録（版を残す）とお手紙 ─────────
-- 入力をそろえて、上限を確かめた data を返す
create or replace function app.visit_data(v json) returns jsonb
language plpgsql immutable as $$
declare meds jsonb := '[]'::jsonb; m json; d int; nm text;
begin
  if char_length(coalesce(v->>'symptom', '')) > 200 then raise exception 'symptom too long'; end if;
  if char_length(coalesce(v->>'clinic_note', '')) > 4000 then raise exception 'clinic_note too long'; end if;
  if char_length(coalesce(v->>'letter', '')) > 4000 then raise exception 'letter too long'; end if;
  if char_length(coalesce(v->>'next_label', '')) > 60 then raise exception 'next_label too long'; end if;
  if json_typeof(v->'meds') = 'array' then
    if json_array_length(v->'meds') > 20 then raise exception 'too many meds'; end if;
    for m in select * from json_array_elements(v->'meds') loop
      nm := app.clean(m->>'name', 1000);
      if nm is null then continue; end if;
      if char_length(nm) > 60 then raise exception 'med name too long'; end if;
      if char_length(coalesce(m->>'how', '')) > 100 then raise exception 'med how too long'; end if;
      d := nullif(m->>'days', '')::int;
      if d is not null and (d < 1 or d > 365) then raise exception 'med days out of range'; end if;
      meds := meds || jsonb_build_array(jsonb_build_object('name', nm, 'how', coalesce(btrim(m->>'how'), ''), 'days', d));
    end loop;
  end if;
  return jsonb_build_object(
    'date', (v->>'date')::date::text,
    'symptom', coalesce(btrim(v->>'symptom'), ''),
    'clinic_note', coalesce(v->>'clinic_note', ''),
    'letter', coalesce(v->>'letter', ''),
    'meds', meds,
    'next_date', nullif(v->>'next_date', '')::date::text,
    'next_label', coalesce(btrim(v->>'next_label'), ''));
end $$;

create or replace function clinic_visit_save(v json) returns json
language plpgsql security definer set search_path = public, app, extensions, pg_temp as $$
declare
  c uuid := app.require_clinic();
  pid uuid := (v->>'patient_id')::uuid;
  vid uuid := nullif(v->>'visit_id', '')::uuid;
  d jsonb;
  ver int;
begin
  if v->>'date' is null or v->>'date' = '' then raise exception 'date required'; end if;
  d := app.visit_data(v);
  if not exists (select 1 from patients where id = pid and clinic_id = c and deleted_at is null) then
    raise exception 'patient not found';
  end if;
  if vid is null then
    insert into visits (clinic_id, patient_id) values (c, pid) returning id into vid;
    ver := 1;
  else
    update visits set current_version = current_version + 1
      where id = vid and clinic_id = c and patient_id = pid and deleted_at is null
      returning current_version into ver;
    if ver is null then raise exception 'visit not found'; end if;
  end if;
  insert into visit_versions (visit_id, version, data, edited_by) values (vid, ver, d, auth.uid());
  perform app.audit(c, 'visit_save', vid::text);
  return json_build_object('visit_id', vid, 'version', ver);
end $$;

create or replace function clinic_visit_delete(visit_id uuid) returns void
language plpgsql security definer set search_path = public, app, extensions, pg_temp as $$
declare c uuid := app.require_clinic();
begin
  update visits v set deleted_at = now() where v.id = clinic_visit_delete.visit_id and v.clinic_id = c and v.deleted_at is null;
  if not found then raise exception 'visit not found'; end if;
  perform app.audit(c, 'delete', visit_id::text);
end $$;

create or replace function clinic_letter_send(visit_id uuid) returns json
language plpgsql security definer set search_path = public, app, extensions, pg_temp as $$
declare
  c uuid := app.require_clinic();
  k record; vi record; d jsonb; kh text; last_ver int; knd text; s bigint;
begin
  select * into k from clinics where id = c;
  if not k.verified then raise exception 'clinic not verified'; end if;
  select v.id, v.current_version, v.patient_id into vi from visits v
    where v.id = clinic_letter_send.visit_id and v.clinic_id = c and v.deleted_at is null;
  if vi.id is null then raise exception 'visit not found'; end if;
  select post_key_hash into kh from patients where id = vi.patient_id;
  if kh is null then raise exception 'not linked'; end if;
  select data into d from visit_versions where visit_versions.visit_id = vi.id and version = vi.current_version;
  select (body->>'version')::int into last_ver from posts p
    where p.visit_id = vi.id and p.kind in ('letter','correction') order by seq desc limit 1;
  if last_ver is null then knd := 'letter';
  elsif last_ver = vi.current_version then raise exception 'nothing changed';
  else knd := 'correction';
  end if;
  insert into posts (key_hash, clinic_id, visit_id, kind, body, verified)
  values (kh, c, vi.id, knd, jsonb_build_object(
      'visit_ref', vi.id, 'version', vi.current_version, 'clinic_name', k.name,
      'date', d->'date', 'symptom', d->'symptom', 'letter', d->'letter', 'meds', d->'meds',
      'next_date', d->'next_date', 'next_label', d->'next_label'), k.verified)
  returning seq into s;
  perform app.audit(c, 'send', vi.id::text);
  return json_build_object('seq', s, 'kind', knd);
end $$;

create or replace function clinic_letter_withdraw(visit_id uuid) returns json
language plpgsql security definer set search_path = public, app, extensions, pg_temp as $$
declare c uuid := app.require_clinic(); k record; kh text; pid uuid; s bigint;
begin
  select * into k from clinics where id = c;
  select v.patient_id into pid from visits v where v.id = clinic_letter_withdraw.visit_id and v.clinic_id = c;
  if pid is null then raise exception 'visit not found'; end if;
  if not exists (select 1 from posts p where p.visit_id = clinic_letter_withdraw.visit_id and p.kind in ('letter','correction')) then
    raise exception 'not sent';
  end if;
  select post_key_hash into kh from patients where id = pid;
  -- つながりが外れていたら（飼い主が合鍵を作り直した等）届かないので送らない。病院の画面で電話を案内する
  if kh is null then raise exception 'not linked'; end if;
  insert into posts (key_hash, clinic_id, visit_id, kind, body, verified)
  values (kh, c, clinic_letter_withdraw.visit_id, 'withdraw',
          jsonb_build_object('visit_ref', clinic_letter_withdraw.visit_id, 'clinic_name', k.name), k.verified)
  returning seq into s;
  perform app.audit(c, 'withdraw', visit_id::text);
  return json_build_object('seq', s, 'kind', 'withdraw');
end $$;

-- 直した履歴（版の一覧、新しい順）。見たことを記録する
create or replace function clinic_visit_versions(visit_id uuid) returns json
language plpgsql security definer set search_path = public, app, extensions, pg_temp as $$
declare c uuid := app.require_clinic(); r json;
begin
  if not exists (select 1 from visits v where v.id = clinic_visit_versions.visit_id and v.clinic_id = c) then
    raise exception 'visit not found';
  end if;
  perform app.audit(c, 'view_versions', visit_id::text);
  select coalesce(json_agg(json_build_object('version', vv.version, 'edited_at', vv.edited_at, 'edited_by', vv.edited_by, 'data', vv.data) order by vv.version desc), '[]'::json)
    into r from visit_versions vv where vv.visit_id = clinic_visit_versions.visit_id;
  return r;
end $$;
revoke all on function clinic_visit_versions(uuid) from public, anon;
grant execute on function clinic_visit_versions(uuid) to authenticated;

-- エクセル（CSV）からの取り込み。1回1000行まで。1行でもおかしければ1行も入れない
create or replace function clinic_import(rows json) returns int
language plpgsql security definer set search_path = public, app, extensions, pg_temp as $$
declare c uuid := app.require_clinic(); r json; pid uuid; n int := 0; vid uuid;
begin
  if json_typeof(rows) <> 'array' then raise exception 'bad rows'; end if;
  if json_array_length(rows) > 1000 then raise exception 'too many rows'; end if;
  for r in select * from json_array_elements(rows) loop
    pid := clinic_patient_upsert(json_build_object(
      'owner', json_build_object('name', r->>'owner_name', 'phone', r->>'owner_phone'),
      'pet', json_build_object('name', r->>'pet_name', 'species', r->>'species', 'birthday', r->>'birthday')));
    if app.clean(r->>'note', 4000) is not null then
      insert into visits (clinic_id, patient_id) values (c, pid) returning id into vid;
      insert into visit_versions (visit_id, version, data, edited_by)
      values (vid, 1, jsonb_build_object('date', current_date::text, 'symptom', '取り込み', 'clinic_note', left(r->>'note', 4000),
              'letter', '', 'meds', '[]'::jsonb, 'next_date', null, 'next_label', ''), auth.uid());
    end if;
    n := n + 1;
  end loop;
  perform app.audit(c, 'import', n::text);
  return n;
end $$;
revoke all on function clinic_import(json) from public, anon;
grant execute on function clinic_import(json) to authenticated;

-- ───────── 飼い主のポスト（匿名。合鍵を知っている人だけが読める） ─────────
create or replace function post_fetch(key text, after bigint default 0)
returns table(seq bigint, kind text, verified bool, sent_at timestamptz, body jsonb)
language plpgsql stable security definer set search_path = public, app, extensions, pg_temp as $$
begin
  if key is null or key !~ '^[A-Za-z0-9_-]{43}$' then return; end if;
  return query select p.seq, p.kind, p.verified, p.sent_at, p.body from posts p
    where p.key_hash = encode(digest(key, 'sha256'), 'hex') and p.seq > coalesce(after, 0)
    order by p.seq limit 100;
end $$;

create or replace function post_ack(key text, upto bigint) returns void
language plpgsql security definer set search_path = public, app, extensions, pg_temp as $$
begin
  if key is null or key !~ '^[A-Za-z0-9_-]{43}$' then return; end if;
  update posts p set acked_at = now()
    where p.key_hash = encode(digest(key, 'sha256'), 'hex') and p.seq <= upto and p.acked_at is null;
end $$;

-- 飼い主が合鍵を作り直したとき、古い合鍵でのつながりを外す（合鍵を知っている人だけができる）
create or replace function post_revoke(key text) returns void
language plpgsql security definer set search_path = public, app, extensions, pg_temp as $$
declare h text;
begin
  if key is null or key !~ '^[A-Za-z0-9_-]{43}$' then return; end if;
  h := encode(digest(key, 'sha256'), 'hex');
  insert into audit_log (clinic_id, user_id, action, target)
    select clinic_id, null, 'owner_revoke', id::text from patients where post_key_hash = h;
  update patients set post_key_hash = null, linked_at = null where post_key_hash = h;
end $$;
revoke all on function post_revoke(text) from public;
grant execute on function post_revoke(text) to anon, authenticated;

revoke all on function clinic_visit_save(json), clinic_visit_delete(uuid), clinic_letter_send(uuid),
  clinic_letter_withdraw(uuid), post_fetch(text, bigint), post_ack(text, bigint) from public;
grant execute on function clinic_visit_save(json), clinic_visit_delete(uuid), clinic_letter_send(uuid),
  clinic_letter_withdraw(uuid) to authenticated;
grant execute on function post_fetch(text, bigint), post_ack(text, bigint) to anon, authenticated;

revoke all on function clinic_me(), clinic_patient_upsert(json), clinic_patients(text), clinic_patient_get(uuid),
  clinic_link_key(uuid, text, json), clinic_find_by_key(text) from public, anon;
grant execute on function clinic_me(), clinic_patient_upsert(json), clinic_patients(text), clinic_patient_get(uuid),
  clinic_link_key(uuid, text, json), clinic_find_by_key(text) to authenticated;
revoke all on all functions in schema app from public;
grant execute on function app.my_clinic(), app.my_role() to authenticated;
