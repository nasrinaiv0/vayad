-- Disposable rehearsal cluster only. Generated role password stays outside source.
\getenv store_password PGPASSWORD
do $$ begin
  if current_database() not in ('vayad_snapshot_rehearsal','vayad_store_rehearsal','vayad_cx13_clean') then
    raise exception 'Use the disposable store rehearsal database';
  end if;
end $$;
create role vayad_store_login login noinherit password :'store_password';
grant vayad_store_runner to vayad_store_login with admin false, inherit false, set true;
insert into auth.users (id,email,created_at)
  select ('dc000000-0000-4000-8000-00000000000'||i)::uuid,'receipt'||i||'@fixture.test',now() from generate_series(1,4) i;
