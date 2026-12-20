-- Two valid reservations can share a timestamp and subject. Never merge them.
insert into vayad_private.design_generation_attempts(subject_digest,reserved_at)
select decode(repeat('00',32),'hex'),'2025-01-02 12:34:56.123456+00'::timestamptz from generate_series(1,2);
