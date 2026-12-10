-- Trilhas referenciam o currículo existente; evidência/questões continuam na avaliação canônica.
CREATE TABLE study_paths (
 id uuid PRIMARY KEY,owner_id uuid NOT NULL,scope text NOT NULL CHECK(scope='pessoal'),
 subject_id uuid NOT NULL,data jsonb NOT NULL,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),archived_at timestamptz,deleted_at timestamptz,
 created_at timestamptz NOT NULL,updated_at timestamptz NOT NULL,
 UNIQUE(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope,subject_id) REFERENCES study_subjects(owner_id,scope,id)
);
CREATE INDEX study_paths_subject ON study_paths(owner_id,scope,subject_id) WHERE deleted_at IS NULL;
-- O resumo de uma avaliação e cartões de questões diferentes têm identidades independentes.
DROP INDEX study_evaluation_open_review;
CREATE UNIQUE INDEX study_evaluation_open_review ON study_reviews(owner_id,scope,evaluation_id)
 WHERE evaluation_id IS NOT NULL AND data->>'questionId' IS NULL AND status<>'closed' AND archived_at IS NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX study_evaluation_question_review ON study_reviews(owner_id,scope,evaluation_id,(data->>'questionId'))
 WHERE evaluation_id IS NOT NULL AND data->>'questionId' IS NOT NULL AND status<>'closed' AND archived_at IS NULL AND deleted_at IS NULL;
SELECT imperador_allow('command_receipts','receipt_command_type','command_type', ARRAY['studyPath.create','studyPath.update','studyPath.archive','studyPath.restore']);
SELECT imperador_allow('domain_events','event_type_allowed','event_type', ARRAY['studyPath.created','studyPath.updated','studyPath.archived','studyPath.restored']);
UPDATE schema_version SET version=68 WHERE singleton=true;
