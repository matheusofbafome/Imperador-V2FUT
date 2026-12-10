CREATE TABLE project_notes (
 id uuid PRIMARY KEY,owner_id uuid NOT NULL,scope text NOT NULL,project_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('idea','hypothesis','research','decision','mcp')),title text NOT NULL,body text NOT NULL,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),archived_at timestamptz,source text NOT NULL CHECK(source IN ('user','dot','atena')),
 converted_type text CHECK(converted_type IN ('task','stage','milestone')),converted_id uuid,
 created_at timestamptz NOT NULL,updated_at timestamptz NOT NULL,
 CHECK((converted_type IS NULL)=(converted_id IS NULL)),
 FOREIGN KEY(owner_id,scope,project_id) REFERENCES projects(owner_id,scope,id),UNIQUE(owner_id,scope,project_id,id)
);
CREATE INDEX project_notes_workspace ON project_notes(owner_id,scope,project_id,created_at,id);
CREATE TABLE project_development_access (
 owner_id uuid NOT NULL,scope text NOT NULL,project_id uuid NOT NULL,
 can_read boolean NOT NULL DEFAULT false,can_write boolean NOT NULL DEFAULT false,version integer NOT NULL CHECK(version>0),updated_at timestamptz NOT NULL,
 CHECK(NOT can_write OR can_read),PRIMARY KEY(owner_id,scope,project_id),
 FOREIGN KEY(owner_id,scope,project_id) REFERENCES projects(owner_id,scope,id)
);
SELECT imperador_allow('command_receipts','receipt_command_type','command_type',ARRAY['projectNote.save','projectNote.archive','projectNote.convert','projectDevelopment.access']);
SELECT imperador_allow('domain_events','event_type_allowed','event_type',ARRAY['projectNote.saved','projectNote.archived','projectNote.restored','projectNote.converted','projectDevelopment.access_changed']);
SELECT imperador_allow('mutation_audit','mutation_audit_target_type_check','target_type',ARRAY['projectNote']);
UPDATE schema_version SET version=70 WHERE singleton=true;
