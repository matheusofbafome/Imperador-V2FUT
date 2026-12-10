-- V2 #26: manutenção do modelo não altera instâncias já criadas.
ALTER TABLE project_templates ADD COLUMN archived_at timestamptz;
CREATE INDEX project_template_active_list ON project_templates(owner_id, scope, lower(name), id)
  WHERE deleted_at IS NULL AND archived_at IS NULL;

SELECT imperador_allow('command_receipts', 'receipt_command_type', 'command_type',
  ARRAY['projectTemplate.update', 'projectTemplate.archive', 'projectTemplate.restore']);
SELECT imperador_allow('domain_events', 'event_type_allowed', 'event_type',
  ARRAY['projectTemplate.updated', 'projectTemplate.archived', 'projectTemplate.restored']);
UPDATE schema_version SET version = 64 WHERE singleton = true;
