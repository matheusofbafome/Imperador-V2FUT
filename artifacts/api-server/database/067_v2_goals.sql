CREATE TABLE goals (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES owners(id), scope text NOT NULL CHECK(scope IN ('pessoal','profissional')),
 definition jsonb NOT NULL, version integer NOT NULL DEFAULT 1 CHECK(version>0), archived_at timestamptz,
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, UNIQUE(owner_id,scope,id)
);
CREATE INDEX goals_owner_scope ON goals(owner_id,scope,created_at,id);
SELECT imperador_allow('command_receipts','receipt_command_type','command_type',ARRAY['goal.save','goal.archive']);
SELECT imperador_allow('domain_events','event_type_allowed','event_type',ARRAY['goal.saved','goal.archived','goal.restored']);
SELECT imperador_allow('mutation_audit','mutation_audit_target_type_check','target_type',ARRAY['goal']);
UPDATE schema_version SET version=67 WHERE singleton=true;
