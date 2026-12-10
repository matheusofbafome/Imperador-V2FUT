CREATE TABLE task_treatments (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL, task_id uuid NOT NULL,
 treatment_date date NOT NULL, status text NOT NULL CHECK(status IN ('draft','skipped','treated')),
 notes jsonb NOT NULL, reviewed_version integer NOT NULL CHECK(reviewed_version>0), version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 FOREIGN KEY(owner_id,scope,task_id) REFERENCES tasks(owner_id,scope,id),
 UNIQUE(owner_id,scope,task_id,treatment_date)
);
CREATE INDEX task_treatments_daily ON task_treatments(owner_id,scope,treatment_date,status);
SELECT imperador_allow('command_receipts','receipt_command_type','command_type',ARRAY['treatment.save']);
SELECT imperador_allow('domain_events','event_type_allowed','event_type',ARRAY['treatment.saved','treatment.skipped','treatment.finished']);
SELECT imperador_allow('mutation_audit','mutation_audit_target_type_check','target_type',ARRAY['treatment']);
UPDATE schema_version SET version=69 WHERE singleton=true;
