-- 来院の記録（版）とお手紙
do $$ begin perform set_config('test.key1', repeat('K', 43), false); perform set_config('test.key2', repeat('Z', 42) || '_', false); end $$;
update clinics set verified = false where id = '10000000-0000-0000-0000-00000000000a';
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
do $$
declare pid uuid; v json; vid uuid; ok bool; g json;
begin
  pid := clinic_patient_upsert('{"owner":{"name":"佐藤","phone":"080-0000-0001"},"pet":{"name":"モモ","species":"dog"}}');
  perform clinic_link_key(pid, encode(extensions.digest(current_setting('test.key1'), 'sha256'), 'hex'), '{}');
  v := clinic_visit_save(json_build_object('patient_id', pid, 'date', '2026-12-01', 'symptom', '下痢',
        'clinic_note', '院内メモ：便検査', 'letter', 'お薬を5日分お出ししました', 
        'meds', json_build_array(json_build_object('name', '整腸剤', 'how', '1日2回', 'days', 5))));
  vid := (v->>'visit_id')::uuid;
  assert (v->>'version')::int = 1, '版1';
  v := clinic_visit_save(json_build_object('visit_id', vid, 'patient_id', pid, 'date', '2026-12-01', 'symptom', '下痢・嘔吐',
        'clinic_note', '院内メモ：便検査', 'letter', 'お薬を5日分お出ししました',
        'meds', json_build_array(json_build_object('name', '整腸剤', 'how', '1日2回', 'days', 5))));
  assert (v->>'version')::int = 2, '版2';
  g := clinic_patient_get(pid);
  assert (g->'visits'->0->>'versions')::int = 2, 'versions=2';
  assert g->'visits'->0->>'symptom' = '下痢・嘔吐', '最新が見える';

  -- 上限
  ok := false;
  begin perform clinic_visit_save(json_build_object('patient_id', pid, 'date', '2026-12-02', 'symptom', repeat('あ', 201)));
  exception when others then ok := true; end;
  assert ok, 'symptom 201文字は通らない';
  ok := false;
  begin perform clinic_visit_save(json_build_object('patient_id', pid, 'date', '2026-12-02',
         'meds', json_build_array(json_build_object('name', 'x', 'days', 0))));
  exception when others then ok := true; end;
  assert ok, 'days 0 は通らない';

  -- 未確認の病院は送れない
  ok := false;
  begin perform clinic_letter_send(vid); exception when others then ok := sqlerrm = 'clinic not verified'; end;
  assert ok, '未確認の病院は送れない';
  perform set_config('test.vid', vid::text, false);
  perform set_config('test.pid', pid::text, false);
end $$;
reset role;
update clinics set verified = true where id = '10000000-0000-0000-0000-00000000000a';
set role authenticated;
do $$
declare vid uuid := current_setting('test.vid')::uuid; pid uuid := current_setting('test.pid')::uuid; r json; ok bool := false;
begin
  r := clinic_letter_send(vid);
  assert r->>'kind' = 'letter', 'letter';
  begin perform clinic_letter_send(vid); exception when others then ok := sqlerrm = 'nothing changed'; end;
  assert ok, '同じ版の再送は例外';
  perform clinic_visit_save(json_build_object('visit_id', vid, 'patient_id', pid, 'date', '2026-12-01', 'symptom', '下痢・嘔吐',
        'clinic_note', '院内メモ：便検査', 'letter', 'お薬を7日分お出ししました',
        'meds', json_build_array(json_build_object('name', '整腸剤', 'how', '1日2回', 'days', 7))));
  r := clinic_letter_send(vid);
  assert r->>'kind' = 'correction', 'correction';
end $$;
reset role;
do $$ begin
  assert not exists (select 1 from posts where body ? 'clinic_note'), '院内メモは手紙に入らない';
end $$;

-- 飼い主のアプリ（匿名）
set role anon;
do $$
declare n int; r record;
begin
  select count(*) into n from post_fetch(current_setting('test.key1'), 0); assert n = 2, '2通: ' || n;
  select * into r from post_fetch(current_setting('test.key1'), 0) limit 1;
  assert r.kind = 'letter' and r.verified and r.body->>'clinic_name' = '外平動物病院', '1通目';
  select count(*) into n from post_fetch(current_setting('test.key1'), r.seq); assert n = 1, 'after';
  select count(*) into n from post_fetch(current_setting('test.key2'), 0); assert n = 0, '別の合鍵は0';
  select count(*) into n from post_fetch('<script>', 0); assert n = 0, '形の違う鍵は0';
  perform post_ack(current_setting('test.key1'), r.seq);
end $$;
reset role;
do $$ begin
  assert (select count(*) from posts where acked_at is not null) = 1, 'ack は1通';
end $$;

-- 合鍵の付け替え → 古い合鍵には届かない
set role authenticated;
do $$
declare vid uuid := current_setting('test.vid')::uuid; pid uuid := current_setting('test.pid')::uuid; r json; n int;
begin
  perform clinic_link_key(pid, encode(extensions.digest(current_setting('test.key2'), 'sha256'), 'hex'), '{}');
  perform clinic_visit_save(json_build_object('visit_id', vid, 'patient_id', pid, 'date', '2026-12-01', 'symptom', '下痢・嘔吐',
        'letter', 'お薬を10日分お出ししました',
        'meds', json_build_array(json_build_object('name', '整腸剤', 'how', '1日2回', 'days', 10))));
  r := clinic_letter_send(vid);
  r := clinic_letter_withdraw(vid);
  assert r->>'kind' = 'withdraw', 'withdraw';
  -- 削除しても版は残る
  select count(*) into n from clinic_patients('モモ') where last_visit is not null; assert n = 1, '削除前は最新あり';
  perform clinic_visit_delete(vid);
  select count(*) into n from clinic_patients('モモ') where last_visit is not null; assert n = 0, '削除後は last_* なし';
end $$;
reset role;
set role anon;
do $$ declare n int; begin
  select count(*) into n from post_fetch(current_setting('test.key1'), 0); assert n = 2, '古い合鍵は増えない: ' || n;
  select count(*) into n from post_fetch(current_setting('test.key2'), 0); assert n = 2, '新しい合鍵に訂正と取り消し: ' || n;
end $$;
reset role;
do $$ begin
  assert (select count(*) from visit_versions where visit_id = current_setting('test.vid')::uuid) = 4, '版は消えない';
  assert exists (select 1 from audit_log where action = 'delete'), 'audit delete';
  assert exists (select 1 from audit_log where action = 'send'), 'audit send';
end $$;

-- 直した履歴（版の一覧）：新しい順。他の病院からは見えない
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
do $$
declare r json; ok bool := false;
begin
  r := clinic_visit_versions(current_setting('test.vid')::uuid);
  assert json_array_length(r) = 4, '版は4つ: ' || json_array_length(r);
  assert (r->0->>'version')::int = 4 and (r->3->>'version')::int = 1, '新しい順';
  assert r->3->'data'->>'letter' = 'お薬を5日分お出ししました', '最初の版の中身';
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
do $$ declare ok bool := false; begin
  begin perform clinic_visit_versions(current_setting('test.vid')::uuid); exception when others then ok := true; end;
  assert ok, '他院の版は見られない';
end $$;
reset role;
do $$ begin assert exists (select 1 from audit_log where action = 'view_versions'), 'audit view_versions'; end $$;

-- 飼い主が合鍵を作り直したとき：古い合鍵を無効にすると、病院の側でもつながりが外れ、送れなくなる
set role anon;
do $$ begin perform post_revoke(current_setting('test.key2')); perform post_revoke('<script>'); end $$;
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
do $$
declare g json; ok bool := false; vid uuid;
begin
  g := clinic_patient_get(current_setting('test.pid')::uuid);
  assert (g->'patient'->>'linked_at') is null, '作り直したらつながりが外れる';
  vid := (clinic_visit_save(json_build_object('patient_id', current_setting('test.pid'), 'date', '2026-12-08', 'symptom', '再診'))->>'visit_id')::uuid;
  begin perform clinic_letter_send(vid); exception when others then ok := sqlerrm = 'not linked'; end;
  assert ok, 'つながりが外れたら送れない';
end $$;
reset role;

-- 修正（レビュー4）：つながりが外れていたら取り消しも送れない（届かないのに「送った」にしない）
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
do $$
declare pid uuid; vid uuid; ok bool := false; k text := repeat('W', 43);
begin
  pid := clinic_patient_upsert('{"owner":{"name":"中村","phone":"080-9999-0000"},"pet":{"name":"ソラ"}}');
  perform clinic_link_key(pid, encode(extensions.digest(k, 'sha256'), 'hex'), '{}');
  vid := (clinic_visit_save(json_build_object('patient_id', pid, 'date', '2026-12-08', 'letter', 'テスト'))->>'visit_id')::uuid;
  perform clinic_letter_send(vid);
  perform set_config('test.k3', k, false);
  perform set_config('test.vid3', vid::text, false);
end $$;
reset role;
set role anon;
do $$ begin perform post_revoke(current_setting('test.k3')); end $$;
reset role;
set role authenticated;
do $$ declare ok bool := false; begin
  begin perform clinic_letter_withdraw(current_setting('test.vid3')::uuid); exception when others then ok := sqlerrm = 'not linked'; end;
  assert ok, 'つながりが外れたら取り消しは not linked';
end $$;
reset role;
