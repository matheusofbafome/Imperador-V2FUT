# Proposta: estado formal de conclusão de etapa

**Status: proposta. Nada aqui foi implementado, migrado ou exposto na interface.**

## Situação atual (verificada no código)

- `project_stages` guarda nome, posição e versão. Não existe coluna, comando ou evento de conclusão de etapa.
- O progresso exibido por etapa é derivado: tarefas elegíveis (excluindo canceladas e arquivadas) concluídas sobre elegíveis. Etapa sem tarefas mostra 0% e nunca é tratada como concluída.
- O percentual do projeto mantém a fórmula vigente (`projectProgressFromTasks`). Marcos continuam exigindo critério e evidência e não concluem o projeto.

## Extensão compatível proposta

1. Colunas nulas em `project_stages`: `completed_at timestamptz`, `completion_evidence text` (padrão vazio). Linhas existentes ficam abertas, sem reescrita de dados.
2. Comandos `stage.complete` e `stage.reopen`, com `expectedVersion`, idempotência pelo executor e eventos `stage.completed` / `stage.reopened`.
3. Regras de domínio:
   - Concluir exige ao menos uma tarefa elegível e nenhuma tarefa elegível aberta, ou evidência textual explícita.
   - Etapa vazia nunca é concluída automaticamente. Concluir manualmente uma etapa vazia exige evidência.
   - Reabrir é sempre permitido e não altera tarefas.
   - Concluir etapa não altera situação, prazo ou data de nenhuma tarefa e não conclui o projeto.
4. Contratos REST e MCP passam pelo mesmo executor, com os mesmos âmbitos e permissões de `projects.update`.
5. Interface: só mostrar a ação depois que o comando existir e passar nos testes. A confirmação visual só aparece após o recibo do servidor.

## Testes necessários antes de aplicar

- Domínio: etapa vazia rejeita conclusão sem evidência; etapa com tarefa aberta rejeita conclusão; tarefas canceladas e arquivadas não contam.
- Concorrência: `expectedVersion` desatualizado retorna conflito e preserva o estado.
- Idempotência: repetir a mesma operação não duplica evento nem altera a versão duas vezes.
- Isolamento: Pessoal e Profissional não se cruzam; MCP exige permissão de projetos.
- Compatibilidade: migração só adiciona colunas anuláveis; leitura de bancos anteriores segue funcionando; a fórmula do projeto não muda.
- Interface: botão ausente enquanto o contrato não existir; mensagem de sucesso só depois da confirmação.

## Aprovação necessária

A migração (versão de esquema seguinte à atual) só deve ser escrita depois de aprovação explícita e testada primeiro em banco descartável. Nenhuma migração de produção faz parte desta entrega.
