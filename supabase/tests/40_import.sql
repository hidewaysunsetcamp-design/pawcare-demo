-- エクセル（CSV）からの取り込み
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';  -- 病院B（まだ患者なし）
do $$
declare n int; ok bool := false; big json;
begin
  n := clinic_import('[{"owner_name":"田中","owner_phone":"03-1234-5678","pet_name":"コロ","species":"dog","note":"2019年から通院"},
                       {"owner_name":"田中","owner_phone":"0312345678","pet_name":"ミケ","species":"cat"},
                       {"owner_name":"伊藤","pet_name":"ピー","species":"bird","birthday":"2020-04-01"}]');
  assert n = 3, '3頭: ' || n;
  select count(*) into n from clinic_patients('田中'); assert n = 2, '田中さんの2頭';
  assert (select owner_pet_count from clinic_patients('コロ') limit 1) = 2, '同じ電話はまとめる';
  assert (select last_symptom from clinic_patients('コロ') limit 1) = '取り込み', 'メモは来院の記録（取り込み）に';
  select json_agg(json_build_object('owner_name', 'x' || g, 'pet_name', 'p' || g)) into big from generate_series(1, 1001) g;
  begin perform clinic_import(big); exception when others then ok := sqlerrm = 'too many rows'; end;
  assert ok, '1001行は例外';
  ok := false;
  begin perform clinic_import('[{"owner_name":"山本","pet_name":"ジロ"},{"owner_name":"山本","pet_name":" "}]');
  exception when others then ok := true; end;
  assert ok, '名前が空の行は例外';
  select count(*) into n from clinic_patients('山本'); assert n = 0, '1行も入らない';
end $$;
reset role;
do $$ begin
  assert (select count(*) from owners where clinic_id = '10000000-0000-0000-0000-00000000000b') = 2, '飼い主は2人';
  assert exists (select 1 from audit_log where action = 'import' and target = '3'), 'audit import';
end $$;
