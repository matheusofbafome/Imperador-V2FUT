<!-- imperador-v1-handoff:start -->
> **Passagem vigente — 04/12/2026.** Codex pausado a pedido de Matheus para continuidade por outra IA. Área ativa da V1 Oficial. Código contém evoluções até 14; principal verificado até 11. Ensaio em cópia e restauração antes de iniciar API atual no diretório principal. Ler [estado real, retomada e critérios de publicação](../../docs/V1.md#passagem-para-outra-ia) antes de agir; essa fonte prevalece sobre estados anteriores.
<!-- imperador-v1-handoff:end -->

# Banco da V1 Oficial

Herdar ../AGENTS.md. Implementação do schema novo para execução local autorizada; modelo responsável em design/v1/Arquitetura.md.

Schema novo e banco dedicado, sem compartilhar tabelas, RLS, credenciais, replicação ou migrações da V3. Dados novos por operações autenticadas e atribuídas; nenhum reset do banco existente. Projeto/Tarefa/atividade, recibos e onboarding têm integridade e acesso por proprietário/âmbito. As evoluções da V1 preservam seus dados; a base foi verificada até 11. Evoluções 12/13/14 de Conhecimento, Estudos e integração existem em fonte e aguardam prova em cópia antes da abertura do principal. Prazo obrigatório em novas tarefas; nulos anteriores exigem regularização humana. Índices garantem uma checagem aberta e uma identidade por ocorrência. Progresso referencia a identidade da tarefa, com projeto atual derivado e isolamento obrigatório mesmo com vínculo nulo; segredo nunca entra no banco. Provisionamento depende de decisão futura e quotas verificadas. Evoluções pertencem somente ao schema V1, não à cadeia V3/V4.
