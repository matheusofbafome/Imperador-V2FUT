# Banco do Imperador V2

Schema SQL canônico em arquivos numerados desta pasta. A versão esperada atual é **72**; `src/v1/store.ts` registra e aplica a sequência e `serverless-db.ts` verifica compatibilidade. O pacote de execução precisa conter esta pasta. Não usar esquemas de outros artefatos nem o histórico `.migration-backup` como inicializador.

O runtime preparado para Replit é uma única instância de processo contínuo com PostgreSQL e TLS verificado. Ensaios locais usam PGlite descartável. Testes comprovam reinício, idempotência e recuperação lógica em segundo banco; não certificam migração ou restauração do PostgreSQL publicado.

Migrações063–072 acrescentam falhas de agentes, modelos, portabilidade, automações, metas, Estudos avançados, tratamentos, desenvolvimento de projetos, recibos dos editores e avisos contextuais. Elas preservam entidades e suas relações. Fonte operacional por proprietário/âmbito, comandos com versão, transações e recibos continuam obrigatórios.

Antes de evoluir uma base real: confirmar identidade/backend/schema, backup consistente e restauração em banco separado. As migrações avançam a versão; rollback precisa de backup compatível. Export JSON não inclui credenciais nem anexos binários e não substitui backup integral. Não redefinir schema_version manualmente para forçar abertura.

[Operação e configuração](../../../replit.md) · [Critérios, testes e limites](../../../docs/V2-MATRIZ.md)
