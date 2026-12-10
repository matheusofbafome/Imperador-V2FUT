-- TAR-01: tarefa pode existir sem prazo. Nunca inventar uma data: as linhas existentes ficam como estão.
-- O gatilho 005 exigia due_date em todo INSERT e impedia limpar o prazo; o prazo passa a ser opcional.
DROP TRIGGER IF EXISTS task_due_required ON tasks;
DROP FUNCTION IF EXISTS enforce_task_due_date();
UPDATE schema_version SET version = 34 WHERE singleton = true;
