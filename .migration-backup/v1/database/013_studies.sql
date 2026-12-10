-- Native studies. Historical evidence and planning have independent identities.
CREATE TABLE study_materials (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL CHECK(scope='pessoal'),
 subject_id uuid NOT NULL, reference_id uuid NOT NULL, data jsonb NOT NULL,
 version integer NOT NULL DEFAULT 1 CHECK(version>0), archived_at timestamptz, deleted_at timestamptz,
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 UNIQUE(owner_id,scope,id), FOREIGN KEY(owner_id,scope,subject_id) REFERENCES study_subjects(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope,reference_id) REFERENCES knowledge_references(owner_id,scope,id)
);
CREATE UNIQUE INDEX study_material_unique ON study_materials(owner_id,scope,subject_id,reference_id) WHERE deleted_at IS NULL;
CREATE TABLE study_curricula (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL CHECK(scope='pessoal'),
 subject_id uuid NOT NULL, project_id uuid, reference_id uuid, data jsonb NOT NULL,
 version integer NOT NULL DEFAULT 1 CHECK(version>0), archived_at timestamptz, deleted_at timestamptz,
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 UNIQUE(owner_id,scope,id), FOREIGN KEY(owner_id,scope,subject_id) REFERENCES study_subjects(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope,project_id) REFERENCES projects(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope,reference_id) REFERENCES knowledge_references(owner_id,scope,id)
);
CREATE TABLE study_activities (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL CHECK(scope='pessoal'),
 curriculum_id uuid NOT NULL, position integer NOT NULL CHECK(position>=0),
 status text NOT NULL CHECK(status IN ('unknown','not_done','partial','done')), data jsonb NOT NULL,
 version integer NOT NULL DEFAULT 1 CHECK(version>0), archived_at timestamptz, deleted_at timestamptz,
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 UNIQUE(owner_id,scope,id), UNIQUE(owner_id,scope,curriculum_id,id),
 FOREIGN KEY(owner_id,scope,curriculum_id) REFERENCES study_curricula(owner_id,scope,id)
);
CREATE INDEX study_activity_order ON study_activities(owner_id,scope,curriculum_id,position,id) WHERE deleted_at IS NULL;
CREATE TABLE study_activity_references (
 owner_id uuid NOT NULL, scope text NOT NULL CHECK(scope='pessoal'), activity_id uuid NOT NULL, reference_id uuid NOT NULL,
 PRIMARY KEY(owner_id,scope,activity_id,reference_id),
 FOREIGN KEY(owner_id,scope,activity_id) REFERENCES study_activities(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope,reference_id) REFERENCES knowledge_references(owner_id,scope,id)
);
CREATE TABLE study_blocks (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL CHECK(scope='pessoal'),
 curriculum_id uuid NOT NULL, subject_id uuid NOT NULL, task_id uuid,
 date date NOT NULL CHECK(date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
 status text NOT NULL CHECK(status IN ('planned','cancelled')), data jsonb NOT NULL,
 version integer NOT NULL DEFAULT 1 CHECK(version>0), archived_at timestamptz, deleted_at timestamptz,
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 UNIQUE(owner_id,scope,id), UNIQUE(owner_id,scope,curriculum_id,id),
 FOREIGN KEY(owner_id,scope,curriculum_id) REFERENCES study_curricula(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope,subject_id) REFERENCES study_subjects(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope,task_id) REFERENCES tasks(owner_id,scope,id)
);
CREATE TABLE study_block_activities (
 owner_id uuid NOT NULL, scope text NOT NULL CHECK(scope='pessoal'), curriculum_id uuid NOT NULL,
 block_id uuid NOT NULL, activity_id uuid NOT NULL,
 PRIMARY KEY(owner_id,scope,activity_id),
 FOREIGN KEY(owner_id,scope,curriculum_id,block_id) REFERENCES study_blocks(owner_id,scope,curriculum_id,id),
 FOREIGN KEY(owner_id,scope,curriculum_id,activity_id) REFERENCES study_activities(owner_id,scope,curriculum_id,id)
);
CREATE INDEX study_block_date ON study_blocks(owner_id,scope,date,id) WHERE status='planned' AND deleted_at IS NULL;
CREATE TABLE study_reports (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL CHECK(scope='pessoal'),
 curriculum_id uuid NOT NULL, data jsonb NOT NULL, created_at timestamptz NOT NULL,
 FOREIGN KEY(owner_id,scope,curriculum_id) REFERENCES study_curricula(owner_id,scope,id)
);
CREATE TABLE study_sessions (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL CHECK(scope='pessoal'),
 subject_id uuid NOT NULL, task_id uuid, block_id uuid, reference_id uuid,
 status text NOT NULL CHECK(status IN ('active','paused','recovery_required','completed','discarded')),
 date date NOT NULL, data jsonb NOT NULL,
 version integer NOT NULL DEFAULT 1 CHECK(version>0), archived_at timestamptz, deleted_at timestamptz,
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 UNIQUE(owner_id,scope,id), FOREIGN KEY(owner_id,scope,subject_id) REFERENCES study_subjects(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope,task_id) REFERENCES tasks(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope,block_id) REFERENCES study_blocks(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope,reference_id) REFERENCES knowledge_references(owner_id,scope,id)
);
CREATE UNIQUE INDEX study_one_execution ON study_sessions(owner_id) WHERE status IN ('active','paused','recovery_required') AND deleted_at IS NULL;
CREATE INDEX study_session_history ON study_sessions(owner_id,scope,date,id);
CREATE TABLE study_session_corrections (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL CHECK(scope='pessoal'),
 session_id uuid NOT NULL, data jsonb NOT NULL, created_at timestamptz NOT NULL,
 FOREIGN KEY(owner_id,scope,session_id) REFERENCES study_sessions(owner_id,scope,id)
);
CREATE TABLE study_evaluations (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL CHECK(scope='pessoal'),
 subject_id uuid NOT NULL, curriculum_id uuid, reference_id uuid, data jsonb NOT NULL,
 version integer NOT NULL DEFAULT 1 CHECK(version>0), archived_at timestamptz, deleted_at timestamptz,
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 UNIQUE(owner_id,scope,id), FOREIGN KEY(owner_id,scope,subject_id) REFERENCES study_subjects(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope,curriculum_id) REFERENCES study_curricula(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope,reference_id) REFERENCES knowledge_references(owner_id,scope,id)
);
CREATE TABLE study_reviews (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL CHECK(scope='pessoal'),
 subject_id uuid NOT NULL, reference_id uuid, session_id uuid, evaluation_id uuid,
 status text NOT NULL CHECK(status IN ('active','suspended','closed')), planned_date date NOT NULL, data jsonb NOT NULL,
 version integer NOT NULL DEFAULT 1 CHECK(version>0), archived_at timestamptz, deleted_at timestamptz,
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 UNIQUE(owner_id,scope,id), FOREIGN KEY(owner_id,scope,subject_id) REFERENCES study_subjects(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope,reference_id) REFERENCES knowledge_references(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope,session_id) REFERENCES study_sessions(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope,evaluation_id) REFERENCES study_evaluations(owner_id,scope,id)
);
CREATE UNIQUE INDEX study_evaluation_open_review ON study_reviews(owner_id,scope,evaluation_id) WHERE evaluation_id IS NOT NULL AND status<>'closed' AND archived_at IS NULL AND deleted_at IS NULL;
CREATE INDEX study_review_due ON study_reviews(owner_id,scope,planned_date,id) WHERE status='active' AND archived_at IS NULL AND deleted_at IS NULL;
CREATE TABLE study_review_logs (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL CHECK(scope='pessoal'),
 review_id uuid NOT NULL, data jsonb NOT NULL, created_at timestamptz NOT NULL,
 FOREIGN KEY(owner_id,scope,review_id) REFERENCES study_reviews(owner_id,scope,id)
);
CREATE TABLE study_replans (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL CHECK(scope='pessoal'),
 curriculum_id uuid NOT NULL, data jsonb NOT NULL, version integer NOT NULL DEFAULT 1 CHECK(version>0),
 created_at timestamptz NOT NULL, undone_at timestamptz,
 FOREIGN KEY(owner_id,scope,curriculum_id) REFERENCES study_curricula(owner_id,scope,id)
);
CREATE INDEX study_material_reference ON study_materials(owner_id,scope,reference_id) WHERE deleted_at IS NULL;
CREATE INDEX study_curriculum_reference ON study_curricula(owner_id,scope,reference_id) WHERE reference_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX study_session_reference ON study_sessions(owner_id,scope,reference_id) WHERE reference_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX study_evaluation_reference ON study_evaluations(owner_id,scope,reference_id) WHERE reference_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX study_review_reference ON study_reviews(owner_id,scope,reference_id) WHERE reference_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX study_activity_reference_reverse ON study_activity_references(owner_id,scope,reference_id,activity_id);
UPDATE schema_version SET version=13 WHERE singleton=true;
