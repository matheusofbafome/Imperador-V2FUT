# Função: calendário

Herdar as instruções do frontend. Responsável pelas vistas mensal/semanal e seleção de dia.

- Exibir prazos de tarefas, eventos de dia inteiro e blocos com início/fim com distinção visual e textual.
- Usar fuso configurado e datas civis para itens sem horário. Não deslocar uma entrega de dia inteiro ao converter para UTC.
- Uma tarefa pode ter prazo e bloco de execução distintos; mover o bloco não altera prazo oficial.
- Atualizar após mutação e reconexão sem criar eventos duplicados para a mesma tarefa.
- Integração Google Calendar não é consequência de ter um calendário semelhante; permanece futura e separada.
- Aceite: mês/semana, virada de dia, horário de verão, edição e tarefas concluídas mostram o estado correto.

## Origem navegável

- Fonte: `design/modulos/04 Calendario.md` na raiz; IDs C01–C21 estáveis. Manter a identidade XP aprovada.
- Clique principal, Enter e toque no evento abrem a entidade específica de origem; não apenas a página inicial do módulo ou uma prévia sem ação.
- Resolver destino por `origin_type`/`origin_id` validados e IDs auxiliares: tarefa/bloco, projeto/marco, rotina/hábito/ocorrência, estudo/plano/bloco/avaliação, finanças/título ou evento avulso.
- Rotina/hábito sem tarefa abre sua ocorrência; tarefa só é destino quando houver vínculo explícito. Nunca criar task_id artificial para navegação.
- Estudo abre o plano ou Disciplinas → disciplina → avaliação específicos. Bloco conserva plano/disciplina quando existentes; estudo realizado é outra ação.
- Título financeiro abre Pagar/Receber conforme sua direção, no mesmo ID; clique não registra baixa, altera saldo ou conclui tarefa.
- Tipos de origem permitidos: `task`, `project_milestone`, `routine_occurrence`, `study_plan`, `study_block`, `study_assessment`, `finance_title` e `calendar_event`; validar também relações, bloco/ocorrência e proprietário/âmbito.
- Não construir destino por título nem aceitar URL arbitrária vinda de conteúdo. Conferir proprietário e âmbito antes de revelar detalhes.
- Preservar vista, período, filtros, rolagem e foco ao retornar. Se o item saiu do recorte após edição, explicar e oferecer Localizar.
- Editar horário é ação secundária restrita ao bloco/evento; não modifica prazo rígido ou outro bloco da mesma tarefa.
- Tratar origem ausente/arquivada/sem acesso sem recriar registros nem abrir homônimo. A restauração pertence ao módulo responsável.
- Controles do item não propagam clique para a célula vazia; abrir evento não pode criar outro. Mobile e teclado têm as mesmas rotas funcionais.
- Aceite adicional: tarefa com dois blocos abre o escolhido; rotina sem tarefa, avaliação e título financeiro chegam ao registro correto; alteração na origem atualiza a projeção e Voltar restaura contexto sem duplicação.
- Protótipo usa editores locais sintéticos; integração externa, autenticação e persistência só podem ser anunciadas após implementação e teste próprios.
