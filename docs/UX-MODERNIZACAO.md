# Modernização de UI/UX (branch `ux/imperador-v2-modernization`)

Estado real em 11/12/2026. Apenas interface; nenhum contrato de API, migração ou fórmula foi alterado.

## Entregue

1. **Dashboard e design system**: quatro KPIs de mesma altura (gap 16, padding 20), próxima ação em destaque, inspetor, tokens e escala de 4 px em `design-system.md`.
2. **Editor de tarefa**: painel largo em duas colunas (~70/30), título inline, notas, resumo proporcional e interativo do checklist, subtarefas, dependências, histórico e propriedades compactas. O salvamento continua pelo editor transacional com versão e idempotência; a confirmação aparece após a resposta do servidor.
3. **Desenvolvimento de projetos**: cabeçalho com objetivo, percentual real, métricas e próxima ação; aba "Etapas e execução" com lista agrupada e Kanban, mesmos filtros e IDs, arraste (dnd-kit) e menu como alternativa. Mover altera só `stageId` (`task.stage`). Canceladas e arquivadas ficam fora dos indicadores; a fórmula do projeto não mudou.
4. **Etapas**: progresso, pendências e bloqueios por etapa, reordenação persistida (`stage.reorder`), criação de tarefa com etapa em uma única operação (`/api/v1/tasks/editor/create`). Etapa vazia mostra 0% e nunca é concluída automaticamente. Conclusão formal de etapa: apenas [proposta](PROPOSTA-CONCLUSAO-DE-ETAPA.md).
5. **Tratamento e Kanban**: modo foco no prontuário (anterior/próxima bloqueados com rascunho alterado; J/K e Ctrl/Cmd+K inalterados); Kanban de tarefas aceita arraste entre situações (mesmo comando do menu "Mover situação").

## Não entregue / limitações

- Redimensionamento de blocos do calendário: não implementado (a vista atual não tem grade de horário proporcional). O arraste entre dias continua com prévia e confirmação.
- Reordenação de tarefas dentro de uma coluna por arraste: não implementada.
- Atribuição a terceiros continua não suportada; acompanhamento não é delegação formal.
- Não foram feitas capturas antes/depois, verificação em navegador (desktop/tablet, zoom 200%) nem teste de foco por teclado ponta a ponta nesta sessão.
- A suíte da API tem uma falha em `v2-write-integrity` (`maps every command family in commandRequirement`: `task.create` retorna também `operationId: 'tasks.create'`). O código da API não foi alterado por este branch.
