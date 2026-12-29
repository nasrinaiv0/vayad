-- Presence is not version evidence for replaced functions such as 023.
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
 ('MAIL','relation','vayad_private.mail_credentials'),
 ('MAIL','function','vayad_private.list_mail_connections(uuid,uuid,uuid,text)'),
 ('SUBSCRIPTION','relation','vayad_private.subscription_entitlements'),
 ('SUBSCRIPTION','function','public.verify_workspace_access(text)'),
 ('SUBSCRIPTION','function','vayad_private.create_workspace_for_subscriber(text,text)'),
 ('ARCHIVE','relation','public.invoice_draft_archive'),
 ('PLAN','function','vayad_private.collection_plan_active(uuid)'),
 ('COLLECTION','function','public.preview_collection_matches(uuid,date,boolean,uuid[],boolean,uuid[],uuid[],uuid,integer)'),
 ('COLLECTION','function','vayad_private.read_group_collection_history(uuid,uuid,uuid,text,bigint,integer,boolean)'),
 ('COLLECTION','function','vayad_private.read_group_collection_approval(uuid,uuid,uuid,text,uuid)'),
 ('QUOTA','relation','vayad_private.design_generation_attempts_pkey'),
 ('SETTINGS','function','vayad_private.stamp_business_profile()'),
 ('PRIVACY','function','public.export_personal_records()'),
 ('EXPORT','function','vayad_private.export_verified_personal_records()'),
 ('PRIVACY','function','vayad_private.export_personal_page(uuid,uuid,text,text,uuid)'),
 ('DELETION','relation','vayad_private.privacy_cases'),
 ('DELETION','function','vayad_private.erase_account(uuid,boolean)'),
 ('OWNER_RELEASE','relation','vayad_private.release_notices'),
 ('OWNER_RELEASE','column','vayad_private.subscription_entitlements.console_grant'),
 ('OWNER_RELEASE','function','public.console_access()'),
 ('OWNER_RELEASE','function','public.console_read(text)'),
 ('OWNER_RELEASE','function','public.console_set_access(uuid,text,timestamptz)'),
 ('OWNER_RELEASE','function','public.console_publish(text,text,text,text,integer)'),
 ('OWNER_RELEASE','function','vayad_private.console_publish(text,text,text,text,integer)'),
 ('OWNER_RELEASE','function','public.release_notice(text,text)'),
 ('OWNER_RELEASE','function','vayad_private.release_notice(text,text)'),
 ('RECOVERY','column','auth.sessions.created_at'),
 ('RECOVERY','column','vayad_private.privacy_cases.delete_at'),
 ('RECOVERY','column','vayad_private.privacy_cases.retry_at'),
 ('RECOVERY','column','vayad_private.privacy_cases.lease'),
 ('RECOVERY','relation','vayad_private.deletion_worker_state'),
 ('RECOVERY','relation','vayad_private.privacy_cases_due_deletion'),
 ('RECOVERY','role','vayad_deletion_runner'),
 ('RECOVERY','function','public.account_deletion_status()'),
 ('RECOVERY','function','public.schedule_account_deletion()'),
 ('RECOVERY','function','public.reactivate_account(uuid)'),
 ('RECOVERY','function','vayad_private.claim_due_deletion()'),
 ('RECOVERY','function','vayad_private.due_apple_grant(uuid,uuid)'),
 ('RECOVERY','function','vayad_private.due_mailboxes(uuid,uuid)'),
 ('RECOVERY','function','vayad_private.due_message_accounts(uuid,uuid)'),
 ('RECOVERY','function','vayad_private.fail_due_deletion(uuid,uuid)'),
 ('RECOVERY','function','vayad_private.finish_due_deletion(uuid,uuid,bytea)'),
 ('HOME','function','vayad_private.read_personal_summary(uuid,uuid,text,integer)'),
 ('PORTAL','relation','vayad_private.portal_lookup_limits'),
 ('PORTAL','function','vayad_private.lookup_invoice_portal_link(text)'),
 ('SETTLEMENT','relation','vayad_private.group_sandbox_checkouts')
)
select stage,kind,identity,case kind
  when 'relation' then to_regclass(identity) is not null
  when 'role' then to_regrole(identity) is not null
  when 'column' then exists (select from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass(split_part(identity,'.',1) || '.' || split_part(identity,'.',2))
      and a.attname = split_part(identity,'.',3) and not a.attisdropped)
  when 'function' then to_regprocedure(identity) is not null
  else false
end as present
from required
order by stage,kind,identity;
