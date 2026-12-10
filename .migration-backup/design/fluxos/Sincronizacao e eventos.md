# Sincronização e eventos

Contrato funcional entre telas, persistência, agendador e IA. Complementa `agent.md`, ligado no [[00 Inicio|índice do cofre]]; o banco ainda não foi criado. [[01 Mapa do sistema.canvas]] · [[03 Fluxos e sincronizacao.canvas]]

## Uma identidade, várias vistas

Projeto, lista geral, pop-up, calendário e dashboard consultam a mesma tarefa. O registro tem `task_id`, `owner_id`, `ambito` e versão. O cliente nunca cria cópias para preencher uma tela. Fonte editorial, prazo, bloco de agenda e notificação são entidades relacionadas, não variações concorrentes do título da tarefa.

## Sequência de uma mudança

1. Usuário aciona um controle identificado na nota do módulo.
2. UI valida formato e exibe estado “salvando”. Sem conexão, não apresentar confirmação falsa.
3. Backend autentica, valida proprietário/âmbito, schema, versão e regra de domínio.
4. Transação grava alteração e evento necessário com chave idempotente.
5. Resposta confirmada atualiza o cache local; Realtime avisa outras vistas/sessões.
6. Consumidores refazem consultas por ID, recomputam contagens e invalidam lembretes obsoletos.
7. Jobs posteriores executam automações com controle de repetição. Evento recebido duas vezes tem um único efeito.
8. Ao reconectar, buscar estado confirmado e recuperar diferenças; notificação perdida de Realtime não perde dados.

## Matriz de propagação

| Evento | Origem | Efeito imediato | Efeito posterior | Nunca presumir |
|---|---|---|---|---|
| `task.created` | Dashboard, Tarefas, Projeto, rotina ou IA | Persistir ID; atualizar lista, projeto e contagem | Criar lembretes válidos; reavaliar ação sugerida | Uma tarefa sem data tem prazo |
| `task.updated` | Edição validada | Atualizar mesmas vistas; versão nova | Recalcular lembretes se campos relevantes mudaram | Mudar título autoriza nova tarefa |
| `task.completed` | Ação humana | Status concluída e data/evidência informada | Cancelar lembretes pendentes; reavaliar dependências | Projeto inteiro ou tarefa dependente concluídos |
| `task.reopened` | Desfazer/reabrir | Restaurar estado escolhido | Recalcular somente avisos futuros úteis | Repetir todos os avisos antigos |
| `task.archived` | Arquivamento | Remover das consultas ativas; preservar status | Suspender avisos da tarefa arquivada | Arquivo equivale a conclusão |
| `task.deadline_changed` | Mudança de prazo autorizada | Atualizar prazo com tipo/fonte | Invalidar programação antiga, criar nova versão | Arrastar bloco altera prazo oficial |
| `task.planned_day_changed` | Planejamento pessoal | Mover presença em Hoje | Ajustar lembrete de planejamento | Prazo externo foi prorrogado |
| `calendar.block_changed` | Calendário | Alterar bloco de execução | Atualizar lembrete do bloco | Estudo/atividade foram realizados |
| `project.dependency_changed` | Projetos | Validar ciclo e recalcular bloqueio | Atualizar próxima ação e aviso pertinente | Relação informativa bloqueia execução |
| `routine.occurrence_due` | Agendador | Criar ocorrência pela chave estável | Avisar conforme preferências | Toda atualização da página gera ocorrência |
| `source.changed` | Importação selecionada | Comparar hash, campos e versão | Preparar atualização/conflito | Nota editada pode sobrescrever escolha humana |
| `notification.read` | Central/preview | Marcar lida | Atualizar contagem de não lidas | Leitura conclui a tarefa alvo |
| `wellbeing.recorded` | Formulário voluntário | Atualizar histórico privado | Nenhuma propagação íntima padrão | Humor pode ser deduzido pela rotina |
| `study.session_recorded` | Relato de estudo | Registrar evidência separada de plano | Recalcular progresso declarado | Bloco reservado é aprendizado comprovado |
| `finance.scenario_updated` | Finanças | Recalcular projeções da hipótese | Atualizar marco do projeto se configurado | Projeção é saldo disponível/pagamento |
| `finance.item_created` | Pagar/Receber | Criar título/previsão sem alterar caixa | Calendário abre mesmo ID | Compromisso é pagamento |
| `finance.settlement_recorded` | Baixa informada | Baixa/movimento atômicos, recalcular restante | Caixa, previsão e avisos | Registro executou operação bancária |
| `finance.settlement_reversed` | Estorno | Reversão única preserva evidência | Recompor restante e saldo | Apagar origem ou repetir estorno |
| `finance.transfer_recorded` | Caixa | Duas pernas da transferência | Contas mudam; consolidado igual | Transferência é renda/despesa |
| `ai.action_applied` | Worker validado | Criar/alterar ação interna permitida | Aviso discreto e reversão | Modelo autoriza operação externa |

## Fronteiras de contexto

Âmbito pessoal/profissional pertence ao registro e ao controle de acesso. Área (estudos, saúde, finanças etc.) organiza dentro do âmbito. Trocar um filtro não pode apenas esconder HTML de dados já vazados; a consulta e o contexto do modelo também mudam.

Vínculos entre âmbitos não herdam acesso nem propagam conteúdo. Padrão do núcleo: impedir vínculos cruzados. Se futuramente necessário, criar referência mínima explícita, com política própria e sem compartilhar anexos, descrição ou contexto íntimo.

## Concorrência e reconciliação

- Edição envia versão conhecida. Se divergir, apresentar campos alterados na origem e na proposta; salvar novamente só após escolha.
- Operações destrutivas não são automáticas por importação. Ausência de arquivo vira fonte ausente, não exclusão de tarefa.
- Jobs usam chave por usuário, ação, alvo e ocorrência. Retentativa conserva a chave e não repete efeitos já aplicados.
- Notificação tem dimensões separadas: programação (agendada/pronta/adiada/cancelada), entrega por tentativa/canal (não tentada/tentada/entregue quando verificável/falhou) e atenção do usuário (não lida/lida/dispensada). Pode estar entregue e não lida. Canal interno não comprova entrega em dispositivo externo.
- Se a tarefa-alvo for arquivada/cancelada, seus avisos pendentes precisam ser invalidados antes do próximo envio. Arquivar apenas o projeto não arquiva suas tarefas nem cancela os avisos delas; mostrar o impacto e preservar ações independentes.
- Reversão confere versão: não apagar edições humanas que aconteceram depois da ação automática.

## Datas, tempo e indisponibilidade

Instantes com hora em UTC e fuso IANA; prazos de dia inteiro em data civil. Configuração muda apresentação e regras futuras declaradas, nunca reinterpreta silenciosamente prazos oficiais já registrados.

Em horário de verão, uma recorrência local mantém a intenção (por exemplo, manhã local). Horário inexistente/ambíguo segue política documentada e visível; não criar duas ocorrências iguais. Avisos vencidos após pausa são agrupados e reavaliados; tarefa já concluída não recebe lembrete atrasado.

Versão inicial: sem gravação offline. Consultar dados já disponíveis com aviso; ao recuperar conexão, recarregar antes de editar. Não manter cache persistente de saúde/religião sem decisão de privacidade.

## Critérios que provam integração

1. Criar uma tarefa num projeto, abrir Hoje, lista e calendário: um único ID e mesmo status.
2. Repetir evento/job: uma única ocorrência, um único aviso válido e nenhuma chamada de IA desnecessária.
3. Alterar plano pessoal mantém prazo oficial. Concluir remove aviso pendente sem excluir fonte.
4. Duas abas editam o mesmo registro: conflito é tratado, sem sobrescrita silenciosa.
5. Trocar para profissional limpa contexto pessoal em busca, widgets, sugestões e prompts.
6. Reabrir após pausa reconsulta banco e processa somente pendências pertinentes.
7. Nenhuma tela declara “enviado”, “estudado”, “pago” ou “concluído” com base somente em planejamento.
8. Evento de tarefa, estudo, rotina, marco ou título financeiro abre módulo/submódulo e ID responsáveis; voltar mantém período do calendário.
9. Baixa parcial e estorno reconciliam título/caixa sem duplicação. Transferência não altera consolidado.
