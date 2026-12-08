-- 患者の登録・一覧・QRの合鍵（10_tables.sql の病院A・Bとスタッフを使う）
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
do $$
declare p1 uuid; p2 uuid; r record; n int; me json;
begin
  me := clinic_me();
  assert me->>'clinic_name' = '外平動物病院' and (me->>'verified')::bool and me->>'role' = 'director', 'clinic_me: ' || me::text;

  p1 := clinic_patient_upsert('{"owner":{"name":"山田花子","phone":"090-1111-2222"},"pet":{"name":"ポチ","species":"dog"}}');
  p2 := clinic_patient_upsert('{"owner":{"name":"山田花子","phone":"09011112222"},"pet":{"name":"タマ","species":"cat"}}');
  assert p1 <> p2, '別のペット';
  select count(*) into n from clinic_patients('');
  assert n = 2, '2行: ' || n;
  for r in select * from clinic_patients('') loop
    assert r.owner_pet_count = 2, '同じ飼い主に2匹: ' || r.owner_pet_count;
    assert r.owner_phone = '09011112222', '電話は数字だけで保存';
  end loop;
  select count(*) into n from clinic_patients('ぽち');
  assert n = 1, 'ひらがなでカタカナの名前に当たる: ' || n;
  select count(*) into n from clinic_patients('1111');
  assert n = 2, '電話の部分一致';
  select count(*) into n from clinic_patients('山田');
  assert n = 2, '飼い主名';

  -- 更新
  perform clinic_patient_upsert(json_build_object('patient_id', p1, 'owner', json_build_object('name','山田花子','phone','090-1111-2222'), 'pet', json_build_object('name','ポチ丸','species','dog')));
  select count(*) into n from clinic_patients('ポチ丸'); assert n = 1, '更新された';

  -- 合鍵のないQR：要点だけ取り込む（imported）
  perform clinic_patient_upsert(json_build_object('patient_id', p2, 'owner', json_build_object('name','山田花子','phone','090-1111-2222'), 'pet', json_build_object('name','タマ','species','cat'), 'imported', json_build_object('memo','食欲がない')));
  assert clinic_patient_get(p2)->'patient'->'imported'->>'memo' = '食欲がない', 'imported を保存';
  assert (clinic_patient_get(p2)->'patient'->>'linked_at') is null, '合鍵なしではつながらない';
  -- 修正（レビュー6）：電話のなかった2匹目に、家族の電話を足す → 同じ飼い主にまとめる（一意の決まりで落ちない）
  declare p3 uuid; c int; begin
    p3 := clinic_patient_upsert('{"owner":{"name":"山田花子"},"pet":{"name":"クロ","species":"cat"}}');
    perform clinic_patient_upsert(json_build_object('patient_id', p3, 'owner', json_build_object('name','山田花子','phone','090-1111-2222'), 'pet', json_build_object('name','クロ')));
    select owner_pet_count into c from clinic_patients('クロ'); assert c = 3, '家族の電話でまとまる: ' || c;
    select owner_pet_count into c from clinic_patients('ポチ丸'); assert c = 3, 'ポチ丸の飼い主も3頭';
  end;
  -- 名前が空
  begin perform clinic_patient_upsert('{"owner":{"name":"x"},"pet":{"name":"  "}}'); assert false, '空の名前は通らない';
  exception when others then if sqlerrm like '空の名前%' then raise; end if; end;

  -- 合鍵
  begin perform clinic_link_key(p1, 'xyz', '{}'); assert false, 'xyz は通らない';
  exception when others then if sqlerrm like 'xyz%' then raise; end if; end;
  perform clinic_link_key(p1, repeat('a', 64), '{"rs":true,"name":"ポチ"}');
  assert clinic_find_by_key(repeat('a', 64)) = p1, 'find_by_key';
  assert (clinic_patient_get(p1)->'patient'->>'linked_at') is not null, 'linked_at';
  perform clinic_link_key(p2, repeat('a', 64), '{}');
  assert clinic_find_by_key(repeat('a', 64)) = p2, '新しいほうへ付け替え';
  perform set_config('test.p1', p1::text, false);
  perform set_config('test.p2', p2::text, false);
end $$;

-- 病院Bのスタッフは A の患者を見られない
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
do $$
declare ok bool := false; n int;
begin
  begin perform clinic_patient_get(current_setting('test.p1')::uuid);
  exception when others then ok := true; end;
  assert ok, '他院の患者は見られない';
  select count(*) into n from clinic_patients(''); assert n = 0, 'Bの一覧は空';
  assert clinic_find_by_key(repeat('a', 64)) is null, 'Bでは合鍵が見つからない';
end $$;

-- 病院に属さない人
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ff';
do $$ declare ok bool := false; begin
  begin perform clinic_me(); exception when others then ok := sqlerrm = 'not a clinic member'; end;
  assert ok, '病院のメンバーでなければ例外';
end $$;
reset role;
-- 匿名は関数を呼べない
set role anon;
do $$ declare ok bool := false; begin
  begin perform clinic_patients(''); exception when insufficient_privilege then ok := true; end;
  assert ok, 'anon は病院の関数を呼べない';
end $$;
reset role;

do $$
declare n int;
begin
  assert (select post_key_hash from patients where id = current_setting('test.p1')::uuid) is null, '前のペットの合鍵は外れる';
  assert (select owner_research_consent_at from patients where id = current_setting('test.p1')::uuid) is not null, 'rs=true で同意を記録';
  assert (select owner_research_consent_at from patients where id = current_setting('test.p2')::uuid) is null, 'rs なしは null';
  select count(*) into n from owners where deleted_at is null and exists (select 1 from patients p where p.owner_id = owners.id); assert n = 1, '飼い主は1人: ' || n;
  assert exists (select 1 from audit_log where action = 'view'), 'audit view';
  assert exists (select 1 from audit_log where action = 'list'), 'audit list';
  assert exists (select 1 from audit_log where action = 'link'), 'audit link';
  assert exists (select 1 from audit_log where action = 'patient_save'), 'audit save';
end $$;
