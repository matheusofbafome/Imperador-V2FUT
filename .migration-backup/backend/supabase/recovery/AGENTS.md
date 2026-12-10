# Recuperação privada da V1

Herdar `../AGENTS.md`. Procedimento administrativo local, sem nova RPC pública.

- Exportar uma fotografia consistente somente das tabelas operacionais permitidas, com UUID explícito. Nunca exportar Auth, Vault, tokens, chaves, configurações de Cron ou autenticação.
- Preservar entidades, vínculos, razão em centavos, revisões, recibos, fila, reservas e custos de IA. Valores bigint viajam como strings decimais.
- Arquivos reais ficam exclusivamente em `private/`, fora de Git/deploy. Testes e exemplos usam dados sintéticos; nunca imprimir conteúdo ou erro SQL com valores privados.
- Restaurar somente em destino vazio com o mesmo schema, usuário previamente provisionado no mesmo UUID e allowlist inativa. IA e agendadores permanecem pausados; não copiar segredos/configuração nem zerar orçamento.
- Inserir transacionalmente preservando CHECKs, FKs e RLS. O gatilho semântico de novas edições `gn_context_entity_check` pode ficar suspenso somente na transação administrativa de restauração, sendo reativado antes da conferência final: histórico válido após mudança de meta não equivale a uma nova tarefa. Suprimir eventos de IA pela opção já prevista pelo domínio, preservando a fila original.
- Conferir hashes/contagens, projeção financeira, vínculos e acesso negado antes de considerar a restauração válida. Não usar o ensaio local como autorização ou prova de restauração cloud.
