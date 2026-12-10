CREATE TABLE automation_rules (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES owners(id), scope text NOT NULL CHECK(scope IN ('pessoal','profissional')),
 definition jsonb NOT NULL, enabled boolean NOT NULL DEFAULT false, version integer NOT NULL DEFAULT 1 CHECK(version>0),
 activated_at timestamptz, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 UNIQUE(owner_id,scope,id)
);
CREATE TABLE automation_runs (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL, rule_id uuid NOT NULL, rule_version integer NOT NULL,
 source_id uuid NOT NULL, source_key text NOT NULL, run_date date NOT NULL, notice_id uuid NOT NULL,
 mode text NOT NULL CHECK(mode IN ('scheduled','confirmed')), occurred_at timestamptz NOT NULL,
 FOREIGN KEY(owner_id,scope,rule_id) REFERENCES automation_rules(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope,notice_id) REFERENCES notices(owner_id,scope,id),
 UNIQUE(owner_id,scope,rule_id,rule_version,source_key)
);
CREATE INDEX automation_runs_daily ON automation_runs(owner_id,scope,rule_id,run_date);
CREATE TABLE automation_failures (
 id uuid PRIMARY KEY,owner_id uuid NOT NULL,scope text NOT NULL,rule_id uuid NOT NULL,
 error_code text NOT NULL,operation_id uuid,occurred_at timestamptz NOT NULL,
 FOREIGN KEY(owner_id,scope,rule_id) REFERENCES automation_rules(owner_id,scope,id)
);
CREATE INDEX automation_failures_recent ON automation_failures(owner_id,scope,occurred_at DESC);
SELECT imperador_allow('notices','notices_kind_check','kind',ARRAY['automation']);
SELECT imperador_allow('command_receipts','receipt_command_type','command_type',ARRAY['automation.save','automation.setEnabled','automation.run']);
SELECT imperador_allow('domain_events','event_type_allowed','event_type',ARRAY['automation.saved','automation.enabled','automation.paused','automation.ran']);
SELECT imperador_allow('mutation_audit','mutation_audit_target_type_check','target_type',ARRAY['automation']);
UPDATE schema_version SET version=66 WHERE singleton=true;
