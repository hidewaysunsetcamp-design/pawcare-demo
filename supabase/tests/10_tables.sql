-- 表の権限：病院のスタッフでも、表を直接は読み書きできない（読み書きは関数だけ）
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@example.com'),
  ('00000000-0000-0000-0000-0000000000b1', 'b@example.com');
insert into clinics (id, name, verified) values
  ('10000000-0000-0000-0000-00000000000a', '外平動物病院', true),
  ('10000000-0000-0000-0000-00000000000b', 'B動物病院', false);
insert into clinic_members (clinic_id, user_id, role) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a1', 'director'),
  ('10000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000b1', 'director');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
do $$
declare n int; denied bool;
begin
  assert app.my_clinic() = '10000000-0000-0000-0000-00000000000a', 'my_clinic は A';
  assert app.my_role() = 'director', 'my_role は director';
  -- 直接 SELECT すると権限エラー
  denied := false;
  begin select count(*) into n from patients; exception when insufficient_privilege then denied := true; end;
  assert denied, 'patients は直接見えてはいけない';
  denied := false;
  begin select count(*) into n from posts; exception when insufficient_privilege then denied := true; end;
  assert denied, 'posts は直接見えてはいけない';
  -- 直接 INSERT はできない
  denied := false;
  begin insert into owners (clinic_id, name) values ('10000000-0000-0000-0000-00000000000a', 'x');
  exception when insufficient_privilege then denied := true; end;
  assert denied, 'owners へ直接 insert できてはいけない';
end $$;
set request.jwt.claim.sub = '';
do $$ begin assert app.my_clinic() is null, 'ログインしていなければ病院なし'; end $$;
reset role;
-- 匿名（飼い主のアプリ）
set role anon;
do $$ declare n int; denied bool := false;
begin
  begin select count(*) into n from posts; exception when insufficient_privilege then denied := true; end;
  assert denied, 'anon は posts を直接見られない';
end $$;
reset role;
