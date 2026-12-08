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
