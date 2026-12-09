-- Run only on the disposable 019 baseline, immediately before installing the circuit.
update vayad_private.design_generation_budget set daily_attempt_limit = 2;
set role vayad_design_api;
select vayad_private.reserve_design_attempt('a2000000-0000-4000-8000-000000000001');
reset role;
