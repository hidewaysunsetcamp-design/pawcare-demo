-- ことぽすと for 病院：表と権限（設計書 docs/superpowers/specs/2026-12-08-clinic-side-design.md）
-- 方針：表は直接読み書きさせない。病院の読み書きはすべて記録つきの関数（0002 以降）を通す。
create extension if not exists pgcrypto;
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
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare c uuid := app.my_clinic();
begin
  if c is null then raise exception 'not a clinic member'; end if;
  return c;
end $$;

create or replace function app.audit(c uuid, act text, tgt text) returns void
language sql security definer set search_path = public, app, pg_temp as $$
  insert into audit_log (clinic_id, user_id, action, target) values (c, auth.uid(), act, tgt)
$$;

create or replace function app.clean(t text, maxlen int) returns text
language sql immutable as $$ select nullif(left(btrim(coalesce(t, '')), maxlen), '') $$;

-- ───────── 病院の関数（ログインした病院スタッフだけ） ─────────
create or replace function clinic_me() returns json
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare c uuid := app.require_clinic(); r json;
begin
  select json_build_object('clinic_id', k.id, 'clinic_name', k.name, 'verified', k.verified,
                           'role', app.my_role(), 'free_until', k.free_until)
    into r from clinics k where k.id = c;
  return r;
end $$;

create or replace function clinic_patient_upsert(p json) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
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
      update owners set name = oname, phone = ophone, email = oemail where id = oid;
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
  perform app.audit(c, 'patient_save', pid::text);
  return pid;
end $$;

create or replace function clinic_patients(q text default '')
returns table(patient_id uuid, owner_id uuid, owner_name text, owner_phone text, pet_name text, species text,
              owner_pet_count int, last_visit date, last_symptom text, last_meds text, linked bool)
language plpgsql security definer set search_path = public, app, pg_temp as $$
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
language plpgsql security definer set search_path = public, app, pg_temp as $$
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
language plpgsql security definer set search_path = public, app, pg_temp as $$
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
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare c uuid := app.require_clinic(); r uuid;
begin
  select id into r from patients p where p.clinic_id = c and p.post_key_hash = key_hash and p.deleted_at is null limit 1;
  return r;
end $$;

revoke all on function clinic_me(), clinic_patient_upsert(json), clinic_patients(text), clinic_patient_get(uuid),
  clinic_link_key(uuid, text, json), clinic_find_by_key(text) from public, anon;
grant execute on function clinic_me(), clinic_patient_upsert(json), clinic_patients(text), clinic_patient_get(uuid),
  clinic_link_key(uuid, text, json), clinic_find_by_key(text) to authenticated;
revoke all on all functions in schema app from public;
grant execute on function app.my_clinic(), app.my_role() to authenticated;
