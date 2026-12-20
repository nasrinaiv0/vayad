-- Existing reservations need independent identities, even for identical timestamps.
-- Retain the original two columns and explicit-column inserts from migration 013.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';
alter table vayad_private.design_generation_attempts
  add column attempt_id bigint generated always as identity primary key;
commit;
