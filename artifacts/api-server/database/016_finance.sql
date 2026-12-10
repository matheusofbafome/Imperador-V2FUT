-- Item 4: Financeiro (livros por âmbito, centavos inteiros, fatos imutáveis). Prior data is untouched.
CREATE TABLE finance_accounts (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL,
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 60), name_key text NOT NULL,
 institution text NOT NULL CHECK(length(institution)<=60), nickname text NOT NULL CHECK(length(nickname)<=40),
 kind text NOT NULL CHECK(kind IN ('checking','savings','payment','cash')),
 currency text NOT NULL CHECK(currency IN ('EUR','BRL','USD')),
 opening_cents bigint NOT NULL CHECK(abs(opening_cents)<=999999999999),
 opening_date date NOT NULL,
 archived_at timestamptz, version integer NOT NULL DEFAULT 1 CHECK(version>0),
 source text NOT NULL CHECK(source IN ('user','atena','dot')),
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 UNIQUE(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope) REFERENCES workspace_revisions(owner_id,scope)
);
CREATE UNIQUE INDEX finance_account_identity ON finance_accounts(owner_id,scope,name_key,lower(institution),currency);
CREATE TABLE finance_categories (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL,
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 60), name_key text NOT NULL,
 nature text NOT NULL CHECK(nature IN ('expense','income')),
 archived_at timestamptz, version integer NOT NULL DEFAULT 1 CHECK(version>0),
 source text NOT NULL CHECK(source IN ('user','atena','dot')),
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 UNIQUE(owner_id,scope,id), UNIQUE(owner_id,scope,nature,name_key),
 FOREIGN KEY(owner_id,scope) REFERENCES workspace_revisions(owner_id,scope)
);
CREATE TABLE finance_series (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL,
 mode text NOT NULL CHECK(mode IN ('monthly','installments')),
 direction text NOT NULL CHECK(direction IN ('pay','receive')),
 description text NOT NULL CHECK(length(description) BETWEEN 1 AND 140),
 currency text NOT NULL CHECK(currency IN ('EUR','BRL','USD')),
 monthly_cents bigint CHECK(monthly_cents BETWEEN 1 AND 999999999999),
 total_cents bigint CHECK(total_cents BETWEEN 1 AND 999999999999),
 count integer NOT NULL CHECK(count BETWEEN 1 AND 120), first_due_date date NOT NULL,
 category_id uuid NOT NULL, project_ids uuid[] NOT NULL DEFAULT '{}',
 cancelled_from date, version integer NOT NULL DEFAULT 1 CHECK(version>0),
 source text NOT NULL CHECK(source IN ('user','atena','dot')),
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 UNIQUE(owner_id,scope,id),
 CHECK((mode='monthly' AND monthly_cents IS NOT NULL AND total_cents IS NULL) OR (mode='installments' AND total_cents IS NOT NULL AND monthly_cents IS NULL)),
 FOREIGN KEY(owner_id,scope,category_id) REFERENCES finance_categories(owner_id,scope,id)
);
CREATE TABLE finance_obligations (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL,
 direction text NOT NULL CHECK(direction IN ('pay','receive')),
 description text NOT NULL CHECK(length(description) BETWEEN 1 AND 140),
 amount_cents bigint NOT NULL CHECK(amount_cents BETWEEN 1 AND 999999999999),
 currency text NOT NULL CHECK(currency IN ('EUR','BRL','USD')),
 due_date date NOT NULL, competence text CHECK(competence ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 category_id uuid NOT NULL, project_ids uuid[] NOT NULL DEFAULT '{}',
 series_id uuid, position integer, count integer,
 cancelled_at timestamptz, cancel_reason text CHECK(length(cancel_reason)<=300),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 source text NOT NULL CHECK(source IN ('user','atena','dot')),
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 UNIQUE(owner_id,scope,id),
 CHECK((series_id IS NULL AND position IS NULL AND count IS NULL) OR (series_id IS NOT NULL AND position BETWEEN 1 AND count)),
 FOREIGN KEY(owner_id,scope,category_id) REFERENCES finance_categories(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope,series_id) REFERENCES finance_series(owner_id,scope,id)
);
CREATE UNIQUE INDEX finance_occurrence ON finance_obligations(series_id,position) WHERE series_id IS NOT NULL;
CREATE INDEX finance_obligations_due ON finance_obligations(owner_id,scope,due_date);
-- Immutable facts: a reversal is another row; nothing here is updated or deleted.
CREATE TABLE finance_movements (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('settlement','transfer','reversal')),
 account_id uuid NOT NULL, flow text NOT NULL CHECK(flow IN ('in','out')),
 amount_cents bigint NOT NULL CHECK(amount_cents BETWEEN 1 AND 999999999999),
 currency text NOT NULL CHECK(currency IN ('EUR','BRL','USD')),
 date date NOT NULL, description text NOT NULL CHECK(length(description)<=140),
 obligation_id uuid, transfer_id uuid, reverses_id uuid UNIQUE REFERENCES finance_movements(id),
 reason text CHECK(length(reason)<=300), operation_id uuid NOT NULL,
 source text NOT NULL CHECK(source IN ('user','atena','dot')), created_at timestamptz NOT NULL,
 UNIQUE(owner_id,scope,id),
 CHECK((kind='reversal') = (reverses_id IS NOT NULL AND reason IS NOT NULL)),
 CHECK(kind<>'settlement' OR obligation_id IS NOT NULL),
 CHECK(kind<>'transfer' OR transfer_id IS NOT NULL),
 FOREIGN KEY(owner_id,scope,account_id) REFERENCES finance_accounts(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope,obligation_id) REFERENCES finance_obligations(owner_id,scope,id)
);
CREATE INDEX finance_movements_account ON finance_movements(owner_id,scope,account_id,date);
CREATE TABLE finance_budgets (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL,
 category_id uuid NOT NULL, month text NOT NULL CHECK(month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 currency text NOT NULL CHECK(currency IN ('EUR','BRL','USD')),
 amount_cents bigint NOT NULL CHECK(amount_cents BETWEEN 0 AND 999999999999),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 source text NOT NULL CHECK(source IN ('user','atena','dot')),
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 UNIQUE(owner_id,scope,category_id,month,currency),
 FOREIGN KEY(owner_id,scope,category_id) REFERENCES finance_categories(owner_id,scope,id)
);
ALTER TABLE command_receipts DROP CONSTRAINT receipt_command_type;
ALTER TABLE command_receipts ADD CONSTRAINT receipt_command_type CHECK(command_type IN ('project.create','project.update','project.delete','project.reorder','task.create','task.update','task.configure','task.delete','task.reorder','task.move','task.reopen','task.progress','activity.update','activity.delete','followup.create','followup.update','followup.delete','stage.create','stage.update','stage.reorder','stage.delete','task.stage','milestone.create','milestone.update','milestone.delete','project.configure','project.complete','project.reopen','project.archive','project.restore','project.relation.create','project.relation.delete','project.structure.apply','task.state','task.details','task.archive','task.restore','checklist.create','checklist.update','checklist.delete','checklist.convert','view.create','view.update','view.delete','task.batch','task.batch.undo','project.prepare','reference.create','reference.update','reference.archive','reference.restore','reference.delete','reference.link','reference.unlink','subject.create','subject.update','subject.archive','subject.restore','subject.delete','subject.project.link','subject.project.unlink','studyProgram.create','studyProgram.update','studyProgram.state','studyProgram.archive','studyProgram.restore','studyProgram.delete','task.study','knowledge.create','knowledge.configure','knowledge.document','knowledge.review','knowledge.reading','knowledge.sync.apply','studyMaterial.create','studyMaterial.update','studyMaterial.archive','studyMaterial.restore','studyMaterial.delete','studyCurriculum.create','studyCurriculum.update','studyCurriculum.archive','studyCurriculum.restore','studyCurriculum.delete','studyCurriculum.content','studyCurriculum.replan','studyCurriculum.undo','studyActivity.report','studySession.start','studySession.record','studySession.heartbeat','studySession.pause','studySession.resume','studySession.recover','studySession.discard','studySession.confirmRecovery','studySession.finish','studySession.correct','studyEvaluation.create','studyEvaluation.update','studyEvaluation.archive','studyEvaluation.restore','studyReview.create','studyReview.update','studyReview.state','studyReview.archive','studyReview.restore','studyReview.record','schedulingPolicy.save','dayPlan.replan','dayPlan.undo','financeAccount.create','financeAccount.update','financeAccount.archive','financeAccount.restore','financeCategory.create','financeCategory.update','financeCategory.archive','financeCategory.restore','financeObligation.create','financeObligation.update','financeObligation.cancel','financeSeries.create','financeSeries.cancelFuture','financeSettlement.record','financeTransfer.record','financeMovement.reverse','financeBudget.save','financeBudget.delete'));
ALTER TABLE domain_events DROP CONSTRAINT event_type_allowed;
ALTER TABLE domain_events ADD CONSTRAINT event_type_allowed CHECK(event_type IN ('project.created','project.updated','project.deleted','project.reordered','task.created','task.updated','task.deleted','task.reordered','task.moved','task.reopened','task.progress_recorded','task.completed','activity.updated','activity.deleted','followup.created','followup.updated','followup.deleted','stage.created','stage.updated','stage.reordered','stage.deleted','milestone.created','milestone.updated','milestone.deleted','project.configured','project.completed','project.reopened','project.archived','project.restored','project.relation_created','project.relation_deleted','project.structure_applied','task.state_changed','task.details_changed','task.archived','task.restored','checklist.created','checklist.updated','checklist.deleted','checklist.converted','view.created','view.updated','view.deleted','task.batch_applied','task.batch_undone','project.prepared','reference.created','reference.updated','reference.archived','reference.restored','reference.deleted','reference.linked','reference.unlinked','subject.created','subject.updated','subject.archived','subject.restored','subject.deleted','subject.project_linked','subject.project_unlinked','studyProgram.created','studyProgram.updated','studyProgram.state_changed','studyProgram.archived','studyProgram.restored','studyProgram.deleted','task.study_linked','knowledge.created','knowledge.configured','knowledge.documented','knowledge.reviewed','knowledge.reading.saved','knowledge.synced','studyMaterial.created','studyMaterial.updated','studyMaterial.archived','studyMaterial.restored','studyMaterial.deleted','studyCurriculum.created','studyCurriculum.updated','studyCurriculum.archived','studyCurriculum.restored','studyCurriculum.deleted','studyCurriculum.content_updated','studyCurriculum.replanned','studyCurriculum.undone','studyActivity.reported','studySession.started','studySession.recorded','studySession.heartbeat','studySession.paused','studySession.resumed','studySession.recovered','studySession.recovery_confirmed','studySession.finished','studySession.discarded','studySession.corrected','studyEvaluation.created','studyEvaluation.updated','studyEvaluation.archived','studyEvaluation.restored','studyReview.created','studyReview.updated','studyReview.state_changed','studyReview.archived','studyReview.restored','studyReview.recorded','schedulingPolicy.saved','dayPlan.replanned','dayPlan.undone','financeAccount.created','financeAccount.updated','financeAccount.archived','financeAccount.restored','financeCategory.created','financeCategory.updated','financeCategory.archived','financeCategory.restored','financeObligation.created','financeObligation.updated','financeObligation.cancelled','financeSeries.created','financeSeries.future_cancelled','financeSettlement.recorded','financeTransfer.recorded','financeMovement.reversed','financeBudget.saved','financeBudget.deleted'));
ALTER TABLE mutation_audit DROP CONSTRAINT mutation_audit_target_type_check;
ALTER TABLE mutation_audit ADD CONSTRAINT mutation_audit_target_type_check CHECK(target_type IN ('project','task','activity','followup','stage','milestone','view','batch','reference','subject','studyProgram','knowledge','studies','planning','finance'));
UPDATE schema_version SET version=16 WHERE singleton=true;
