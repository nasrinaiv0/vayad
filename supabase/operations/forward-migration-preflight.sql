-- Metadata-only preflight. No customer rows, DDL, grants, or credentials.
with required(stage,kind,identity) as (values
 ('019','relation','vayad_private.group_collection_workflows'),
 ('019','relation','vayad_private.group_collection_versions'),
 ('019','relation','vayad_private.group_collection_approvals'),
 ('019','relation','vayad_private.group_collection_enrollments'),
 ('020','relation','vayad_private.collection_worker_state'),
 ('021','relation','vayad_private.design_provider_circuit'),
 ('022','relation','public.automation_rule_versions_approved_by_idx'),
 ('022','relation','public.payment_allocations_payment_invoice_idx'),
 ('022','relation','public.workspaces_created_by_idx'),
 ('023','function','vayad_private.record_collection_checkpoint(uuid,uuid)'),
 ('CX13-01','function','vayad_private.draft_currency_minor_units(text)'),
 ('CX13-02','relation','public.invoice_draft_snapshots'),
 ('CX13-02','function','vayad_private.require_draft_session(uuid,uuid,text)'),
 ('CX13-03','relation','vayad_private.invoice_corrections'),
 ('CX13-03','function','vayad_private.invoice_receivable(uuid,uuid)'),
 ('CX13-04','function','vayad_private.control_collection_assignment(uuid,uuid,uuid,text,text)'),
 ('CX13-05','function','vayad_private.require_collection_manager(uuid,uuid,uuid,text)'),
 ('CX13-05','function','vayad_private.approve_collection_rule(uuid,uuid,uuid,text,jsonb,text)'),
 ('CX13-06','relation','vayad_private.group_collection_discovery_exceptions'),
 ('CX13-06','function','vayad_private.claim_collection_job_before_group(uuid)'),
 ('MAIL','relation','vayad_private.mail_oauth_pending'),
 ('MAIL','relation','vayad_private.mail_credentials')
)
select stage,kind,identity,case when kind='relation' then to_regclass(identity) is not null else to_regprocedure(identity) is not null end as present
from required
order by stage,kind,identity;
