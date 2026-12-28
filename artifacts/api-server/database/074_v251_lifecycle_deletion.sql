-- v2.5.1: exclusão de aula/atividade de estudo e purga permanente na Lixeira.
SELECT imperador_allow('command_receipts','receipt_command_type','command_type', ARRAY['studyActivity.delete','portability.purge','portability.purgeAll']);
SELECT imperador_allow('domain_events','event_type_allowed','event_type', ARRAY['studyActivity.deleted','portability.purged','portability.purged_all']);
UPDATE schema_version SET version=74 WHERE singleton=true;
