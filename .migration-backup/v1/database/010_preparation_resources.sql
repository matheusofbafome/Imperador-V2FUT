CREATE TABLE knowledge_references (
  id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL,
  title text NOT NULL CHECK(char_length(btrim(title)) BETWEEN 1 AND 200),
  kind text NOT NULL CHECK(kind IN ('url','text')),
  locator text NOT NULL CHECK(char_length(btrim(locator)) BETWEEN 1 AND 2000),
  excerpt text NOT NULL DEFAULT '' CHECK(char_length(excerpt)<=12000),
  provenance text NOT NULL DEFAULT '' CHECK(char_length(provenance)<=2000),
  atena_allowed boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1 CHECK(version>0), archived_at timestamptz, deleted_at timestamptz,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
  UNIQUE(owner_id,scope,id), FOREIGN KEY(owner_id,scope) REFERENCES workspace_revisions(owner_id,scope)
);
CREATE TABLE study_subjects (
  id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL CHECK(scope='pessoal'),
  name text NOT NULL CHECK(char_length(btrim(name)) BETWEEN 1 AND 100),
  normalized_name text NOT NULL CHECK(char_length(btrim(normalized_name))>0),
  objective text NOT NULL DEFAULT '' CHECK(char_length(objective)<=2000),
  version integer NOT NULL DEFAULT 1 CHECK(version>0), archived_at timestamptz, deleted_at timestamptz,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
  UNIQUE(owner_id,scope,id), FOREIGN KEY(owner_id,scope) REFERENCES workspace_revisions(owner_id,scope)
);
CREATE UNIQUE INDEX study_subject_name_active ON study_subjects(owner_id,scope,normalized_name) WHERE archived_at IS NULL AND deleted_at IS NULL;
CREATE TABLE study_subject_projects (
  owner_id uuid NOT NULL, scope text NOT NULL CHECK(scope='pessoal'), subject_id uuid NOT NULL, project_id uuid NOT NULL,
  PRIMARY KEY(owner_id,scope,subject_id,project_id),
  FOREIGN KEY(owner_id,scope,subject_id) REFERENCES study_subjects(owner_id,scope,id),
  FOREIGN KEY(owner_id,scope,project_id) REFERENCES projects(owner_id,scope,id)
);
CREATE TABLE study_programs (
  id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL CHECK(scope='pessoal'),
  subject_id uuid NOT NULL, project_id uuid NOT NULL, stage_id uuid,
  title text NOT NULL CHECK(char_length(btrim(title)) BETWEEN 1 AND 180),
  goal text NOT NULL DEFAULT '' CHECK(char_length(goal)<=2000),
  start_date date NOT NULL CHECK(start_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
  end_date date CHECK(end_date BETWEEN start_date AND DATE '9999-12-31'),
  weekdays integer[] NOT NULL CHECK(cardinality(weekdays) BETWEEN 1 AND 5 AND weekdays <@ ARRAY[1,2,3,4,5]),
  minutes integer NOT NULL CHECK(minutes BETWEEN 5 AND 240),
  time text CHECK(time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','completed')),
  next_date date, generation integer NOT NULL DEFAULT 0 CHECK(generation>=0),
  source text NOT NULL CHECK(source IN ('user','atena','dot')),
  version integer NOT NULL DEFAULT 1 CHECK(version>0), archived_at timestamptz, deleted_at timestamptz,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
  UNIQUE(owner_id,scope,id), UNIQUE(owner_id,scope,subject_id,project_id,id),
  FOREIGN KEY(owner_id,scope,subject_id) REFERENCES study_subjects(owner_id,scope,id),
  FOREIGN KEY(owner_id,scope,project_id) REFERENCES projects(owner_id,scope,id),
  FOREIGN KEY(owner_id,scope,project_id,stage_id) REFERENCES project_stages(owner_id,scope,project_id,id),
  CHECK(time IS NULL OR (split_part(time,':',1)::integer*60+split_part(time,':',2)::integer+minutes)<=1440)
);
ALTER TABLE tasks ADD COLUMN study_subject_id uuid;
ALTER TABLE tasks ADD COLUMN study_program_id uuid;
ALTER TABLE tasks ADD COLUMN study_occurrence_date date;
ALTER TABLE tasks ADD COLUMN study_occurrence integer CHECK(study_occurrence>0);
ALTER TABLE tasks ADD CONSTRAINT task_study_subject FOREIGN KEY(owner_id,scope,study_subject_id) REFERENCES study_subjects(owner_id,scope,id);
ALTER TABLE tasks ADD CONSTRAINT task_study_program FOREIGN KEY(owner_id,scope,study_subject_id,project_id,study_program_id) REFERENCES study_programs(owner_id,scope,subject_id,project_id,id);
ALTER TABLE tasks ADD CONSTRAINT task_program_integrity CHECK((study_program_id IS NULL AND study_occurrence_date IS NULL AND study_occurrence IS NULL) OR (study_program_id IS NOT NULL AND study_subject_id IS NOT NULL AND project_id IS NOT NULL AND study_occurrence_date IS NOT NULL AND study_occurrence IS NOT NULL AND followup_id IS NULL));
CREATE UNIQUE INDEX one_open_study_task ON tasks(owner_id,scope,study_program_id) WHERE study_program_id IS NOT NULL AND status NOT IN ('completed','cancelled') AND deleted_at IS NULL AND archived_at IS NULL;
CREATE UNIQUE INDEX study_task_occurrence ON tasks(owner_id,scope,study_program_id,study_occurrence) WHERE study_program_id IS NOT NULL;
CREATE UNIQUE INDEX study_task_occurrence_date ON tasks(owner_id,scope,study_program_id,study_occurrence_date) WHERE study_program_id IS NOT NULL;
ALTER TABLE project_milestones ADD CONSTRAINT milestone_scoped_id UNIQUE(owner_id,scope,id);
CREATE TABLE knowledge_reference_links (
  id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL, reference_id uuid NOT NULL,
  project_id uuid, task_id uuid, milestone_id uuid, subject_id uuid, program_id uuid,
  CHECK(num_nonnulls(project_id,task_id,milestone_id,subject_id,program_id)=1),
  FOREIGN KEY(owner_id,scope,reference_id) REFERENCES knowledge_references(owner_id,scope,id),
  FOREIGN KEY(owner_id,scope,project_id) REFERENCES projects(owner_id,scope,id),
  FOREIGN KEY(owner_id,scope,task_id) REFERENCES tasks(owner_id,scope,id),
  FOREIGN KEY(owner_id,scope,milestone_id) REFERENCES project_milestones(owner_id,scope,id),
  FOREIGN KEY(owner_id,scope,subject_id) REFERENCES study_subjects(owner_id,scope,id),
  FOREIGN KEY(owner_id,scope,program_id) REFERENCES study_programs(owner_id,scope,id)
);
CREATE UNIQUE INDEX reference_link_unique ON knowledge_reference_links(owner_id,scope,reference_id,coalesce(project_id,task_id,milestone_id,subject_id,program_id),(CASE WHEN project_id IS NOT NULL THEN 'project' WHEN task_id IS NOT NULL THEN 'task' WHEN milestone_id IS NOT NULL THEN 'milestone' WHEN subject_id IS NOT NULL THEN 'subject' ELSE 'program' END));
CREATE INDEX study_program_generation ON study_programs(owner_id,scope,next_date) WHERE deleted_at IS NULL AND archived_at IS NULL AND status='active';
UPDATE schema_version SET version=10 WHERE singleton=true;
