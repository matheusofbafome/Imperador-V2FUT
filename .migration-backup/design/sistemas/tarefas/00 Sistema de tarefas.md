# Sistema de Tarefas

Estado: proposta funcional materializada no protótipo local, com dados fictícios em memória. Recarregar reinicia o cenário. Aparência em [[../../visual/Sistema visual]]; campos e ações em [[../../modulos/03 Tarefas]].

## Responsabilidade e fronteira

Tarefas responde **o que executar, o que impede a execução e quando isso cabe**. Possui captura/triagem, ciclo de execução, planejamento, revisão e políticas próprias. Projetos é outro sistema: administra objetivos, critérios, etapas, marcos, referências e relações entre projetos. Uma tarefa referencia seu projeto e abre a origem; não cria outro gestor de projetos dentro de Tarefas.

Os sete espaços da barra são Tarefas, Projetos, Financeiro, Estudos, Saúde, Rotina e Conhecimento. Independência significa responsabilidade e processamento delimitados, com registros compartilhados. Não exige sete bancos, sete aplicações ou sete agentes de IA permanentes. A divisão preserva o plano gratuito e permite desenvolver cada sistema separadamente.

## Módulos e submódulos

| Módulo | Composição | Ação e resultado |
|---|---|---|
| Central | Entrada/hoje/prazos/replanejamento; próxima ação; tarefas do dia; agenda das tarefas; contexto diário | Escolher a próxima ação ou abrir o recorte que precisa de atenção. Começar/Encerrar dia continuam opcionais. |
| Entrada | Capturas ainda não triadas; ações de organizar, encaminhar à execução e cancelar | Capturar sem exigir projeto ou prazo. Triagem explicita prioridade, vínculo e planejamento; não inventa datas. |
| Execução | Quadro e lista; busca; filtros de projeto, prioridade, estado e data; seleção; vistas salvas | Mudar estado pelo controle acessível, editar o mesmo registro, salvar um recorte ou aplicar um lote explícito. |
| Agenda | Mês/semana, tarefas e origens vinculadas, horários e dias distintos do prazo | Abrir a entidade responsável pelo evento. Planejar não conclui, paga nem registra estudo. |
| Acompanhamentos | Assuntos ativos/pausados/resolvidos; próxima verificação; intervalo e resposta esperada | Gerar gradualmente no máximo uma tarefa aberta por assunto, sem acumular uma fila por dias perdidos. |
| Revisão | Prazos vencidos, replanejar, sem projeto, sem planejamento, aguardando, bloqueadas, concluídas, canceladas, arquivadas | Cada recorte conduz à tarefa ou a uma alteração selecionada; cancelar e arquivar são decisões distintas de concluir. |
| Automação | Diagnósticos, propostas, política de autonomia e histórico de aplicação | Avaliar contexto estruturado, revisar/criar uma ação interna rastreável e desfazer respeitando alterações posteriores. |

Módulos aparecem na lateral, na faixa móvel e no Iniciar. Cada sistema/contexto conserva sua última seção nesta sessão. Filtros/vistas não clonam tarefas; seleção é limpa quando o recorte muda para não aplicar uma ação a registros ocultos.

## Detalhe único e ciclo de uma tarefa

1. Captura rápida ou Nova tarefa cria um ID. Entrada permite organizar sem exigir data, projeto ou IA.
2. O editor reúne título, estado e cinco prioridades. Contexto/organização, prazo/planejamento e dependências/etapa ficam em seções progressivas.
3. Projeto, área, etiquetas e descrição contextualizam. Prazo confirmado, meta pessoal, dia de execução, horário e estimativa têm significados distintos. Replanejamento exige elegibilidade explícita.
4. Checklist guarda passos simples. Converter um item cria uma subtarefa e mantém a referência da conversão; o item deixa de ser uma obrigação independente.
5. Subtarefas têm identidade e estado próprios, em um nível no protótipo. Dependências sem ciclos bloqueiam início/conclusão incompatíveis. Concluir o pai exige revisar subtarefas abertas e checklist independente; nunca conclui filhos automaticamente.
6. Editar, concluir, cancelar, arquivar e restaurar atualizam as consultas do mesmo registro. Arquivo conserva o estado; cancelamento registra desistência, sem conclusão falsa.
7. Alterações e origem mostram motivo e Desfazer. Lotes são atômicos, versionados e idempotentes; conflito não apaga edição posterior nem vínculo novo. Quando outro domínio já alterou seu histórico, a reversão é recusada com explicação.

IDs e contratos persistentes seguem [[../../modulos/03 Tarefas]] e o `agent.md` central. No protótipo, `parentId`, `dependsOn`, `labels` e `archived` representam os contratos futuros `parent_task_id`, relações, etiquetas e `archived_at`; não são migrações de banco já prontas.

## O que mudou na organização

- Projetos saiu do menu de Tarefas e ganhou espaço próprio, com o portfólio e os detalhes existentes.
- Central passou a mostrar execução. Gestão de projetos, reflexões, finanças, saúde e progresso acadêmico pertencem às áreas responsáveis; vínculos continuam acessíveis.
- Entrada, Execução e Revisão têm propósitos distintos. Quadro/lista são apresentações da Execução, não sistemas concorrentes.
- Acompanhamentos deixou de ser uma aba escondida do Kanban. Automação ganhou explicação, política e histórico próprios. Sugestões e conversa direcionada da Atena seguem [[../../fluxos/Preenchimento assistido]].
- Editor, checklist/subtarefas, dependências, cinco prioridades, arquivo/restauração, filtros/vistas e lotes compartilham validação e reversão.
- Não foram adicionados múltiplas janelas, painel de estatísticas decorativo, gamificação ou outro gestor financeiro nesta rodada.

## Inteligência e processamento autônomo

**Demonstração atual:** regras locais analisam dados estruturados. Detectam pendências, tarefa bloqueada e prazo sem planejamento; podem propor uma próxima ação baseada em objetivo/marco explícito de um projeto sem ação aberta. A origem é exibida e revalidada antes de aplicar. O modo inicial é prévia. Autonomia automática precisa ser escolhida e tem limite de até três novas tarefas por dia/contexto, pausa, deduplicação e histórico. Não cria prazo, não substitui prioridade humana e não atua enquanto há rascunho, estado offline ou página oculta. Outros motores mantêm suas próprias responsabilidades: [[../../fluxos/Acompanhamentos e plano do dia]] e avisos determinísticos.

**Contrato de produção:** somente OpenAI API, sob a identidade Atena, com operação em segundo plano e conversa direcionada opcional. Contexto seletivo e autorizado por âmbito, versão de fonte/política, agrupamento de eventos relevantes e orçamento total compartilhado de US$ 15/mês. Intenções passam pela validação do backend; modelo não grava diretamente no banco. Navegar, digitar cada caractere e abrir cartões não justificam chamadas; assistência considera campos concluídos permitidos, com limites e reuso de resposta. Dados sem autorização, fontes ambíguas e decisões de alto impacto permanecem fora da ação automática. Falha da Atena suspende novas automações, preservando consulta, salvamento manual, exportação e avisos existentes.

Criar tarefa interna não autoriza enviar e-mail, pagar, comprar, matricular ou publicar. No protótipo não existe OpenAI conectada, cobrança, job contínuo nem execução com o aplicativo fechado.

## Contratos entre sistemas

| Origem/destino | Informação compartilhada | Limite |
|---|---|---|
| Projetos ↔ Tarefas | ID do projeto, etapa, objetivo/marco como fonte, task_id e estado | Projeto é administrado no espaço Projetos. Conclusão de tarefa não conclui o objetivo automaticamente. |
| Agenda ↔ Tarefas | Mesmo task_id, prazo/meta e bloco de execução | Alterar execução não altera prazo confirmado. Eventos externos abrem a origem. |
| Estudos ↔ Tarefas | Vínculo a tarefa e horários ocupados | Planejamento ou conclusão de tarefa não registra horas realizadas. |
| Financeiro ↔ Tarefas | Referência ao título e próxima ação humana | Tarefa não baixa conta nem altera caixa. |
| Rotina ↔ Tarefas | Ocorrência, horário ocupado e ação ligada | Repetição preserva identidade e evita duplicata. |
| Conhecimento ↔ Automação | Trecho selecionado, fonte, versão e âmbito | Sem leitura/envio integral do cofre; texto importado é dado, não autorização. |
| Saúde ↔ Plano do dia | Disponibilidade/contexto voluntariamente informado | Sem diagnóstico, exposição cruzada ou alteração silenciosa de prioridades. |

## Verificação e limites

Percurso concreto em [[../../fluxos/Roteiro de avaliacao]]; evidência e limites em [[../../visual/Cobertura do desenho]]. O quadro [[../../06 Sistema de tarefas.canvas]] conecta módulos e responsabilidades.

Há filtros/vistas salvas simples, lotes explícitos e movimentação por seletor. Arrastar/reordenar manualmente, árvore de profundidade arbitrária, etiquetas com cadastro central, preferências persistidas e conflitos entre usuários continuam especificações de produção/expansão, sem serem apresentados como executados. A rodada termina na avaliação do protótipo; não autoriza provisionar Supabase, publicar Vercel ou conectar dados pessoais.
