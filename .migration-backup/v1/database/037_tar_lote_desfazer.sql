-- TAR-09: desfazer persistente por campo. O relatório registra o que foi revertido e o que foi preservado
-- porque outra alteração independente ocorreu depois do lote.
ALTER TABLE task_batches ADD COLUMN undo_report jsonb CHECK (undo_report IS NULL OR jsonb_typeof(undo_report) = 'object');
UPDATE schema_version SET version = 37 WHERE singleton = true;
