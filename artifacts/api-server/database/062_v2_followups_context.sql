-- V2: contexto operacional de acompanhamentos (responsável, contato e próximo passo).
-- Aditiva e idempotente.
ALTER TABLE followups ADD COLUMN IF NOT EXISTS responsible text NOT NULL DEFAULT '';
ALTER TABLE followups DROP CONSTRAINT IF EXISTS followup_responsible_len;
ALTER TABLE followups ADD CONSTRAINT followup_responsible_len CHECK (char_length(responsible) <= 180);

ALTER TABLE followups ADD COLUMN IF NOT EXISTS contact text NOT NULL DEFAULT '';
ALTER TABLE followups DROP CONSTRAINT IF EXISTS followup_contact_len;
ALTER TABLE followups ADD CONSTRAINT followup_contact_len CHECK (char_length(contact) <= 180);

ALTER TABLE followups ADD COLUMN IF NOT EXISTS next_step text NOT NULL DEFAULT '';
ALTER TABLE followups DROP CONSTRAINT IF EXISTS followup_next_step_len;
ALTER TABLE followups ADD CONSTRAINT followup_next_step_len CHECK (char_length(next_step) <= 500);

UPDATE schema_version SET version = 62 WHERE singleton = true;
