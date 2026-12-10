-- Contexto recalculável de avisos; nenhuma alteração da entidade de origem.
SELECT imperador_allow('notices','notices_kind_check','kind', ARRAY['treatment_pending','task_blocked','source_changed','followup_due','event_due','study_due','calendar_conflict']);
SELECT imperador_allow('notices','notices_source_type_check','source_type', ARRAY['followup','calendar_event','study_block','calendar_conflict']);
SELECT imperador_allow('notices','notices_status_check','status', ARRAY['resolved']);
ALTER TABLE notices ADD COLUMN context jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(context)='object');
ALTER TABLE notices ADD COLUMN resolved_at timestamptz;
ALTER TABLE notices ADD CONSTRAINT notice_resolution CHECK((status='resolved')=(resolved_at IS NOT NULL));
ALTER TABLE notice_settings ADD COLUMN delivery_mode text NOT NULL DEFAULT 'individual' CHECK(delivery_mode IN ('individual','daily_digest'));
ALTER TABLE notice_settings ADD COLUMN digest_time text NOT NULL DEFAULT '08:00' CHECK(digest_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
UPDATE schema_version SET version=72 WHERE singleton=true;
