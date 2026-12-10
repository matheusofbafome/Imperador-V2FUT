-- BIB-07: avisos de gestão documental (vencimento, renovação, pendência, revisão). Aditivo e independente de ordem.
SELECT imperador_allow('notices', 'notices_kind_check', 'kind', ARRAY['document_due']);
SELECT imperador_allow('notices', 'notices_source_type_check', 'source_type', ARRAY['knowledge_reference']);
UPDATE schema_version SET version = 41 WHERE singleton = true;
