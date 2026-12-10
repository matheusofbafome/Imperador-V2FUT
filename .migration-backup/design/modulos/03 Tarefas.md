---
tipo: design_funcional
modulo: tarefas
estado: especificado_com_prototipo_local
atualizado: 2026-11-24
---

# Tarefas

[[modulos/01 Dashboard|Dashboard]] · [[modulos/02 Projetos|Projetos]] · [[modulos/04 Calendario|Calendário]] · [[visual/Sistema visual|Sistema visual XP]]

Contrato do desenho completo, com protótipo local parcial. O visual XP aprovado é mantido; o aprofundamento é funcional. Referências e decisões próprias estão em [[fluxos/Referencias - tarefas e projetos]]. Simulação local não comprova backend, automação ou persistência real.

A composição do subsistema é canônica em [[sistemas/tarefas/00 Sistema de tarefas]]: Central, Entrada, Execução, Agenda, Acompanhamentos, Revisão e Automação. Projetos pertence a um sistema próprio; tarefa mantém somente o vínculo e o acesso à origem. Esta nota continua responsável pelos campos, ações e invariantes da entidade.

## Objetivo, entrada e saída

Capturar uma ação rapidamente, dar contexto suficiente para executá-la e registrar seu resultado sem duplicar trabalho.
Entrada: módulos do sistema Tarefas, criação rápida, tarefa do Dashboard, projeto, dia do calendário ou aviso.
Saída: uma tarefa com ID único; lista, pop-up, projeto e calendário são representações da mesma entidade.
Captura exige apenas título e âmbito; projeto, prazo, descrição e estimativa podem ser definidos depois.
O pop-up é um editor compartilhado, não um gerenciador paralelo com armazenamento próprio.

## Composição desktop

1. Janela “Tarefas” com barra de ferramentas, busca, Novo e atalho para filtros.
2. Quadro por status inicialmente, com Lista ao lado; recortes Hoje/Próximas e Filtros. Inbox é coluna; Aguardando/Concluídas/Canceladas/Arquivadas ficam nos filtros, sem várias barras simultâneas.
3. Painel lateral opcional contém áreas/projetos e filtros; a fronteira pessoal/profissional permanece visível.
4. Cartão/linha mostra título, projeto e prazo quando existente; prioridade ganha rótulo curto quando relevante. Checklist, fontes, autoria e vínculos aparecem no detalhe; sinal de bloqueio abre seu motivo.
5. Contagem compacta junto ao título; agrupamento, ordem e seleção em lote ficam em Opções, sem controles avançados permanentemente expostos.
6. Editor abre título, status e prioridade; projeto, planejamento/prazo, checklist e origem em seções progressivas. Nova tarefa exige somente título e âmbito.
7. Rodapé do editor distingue Salvar, Salvando e Salvo; fechar com alteração não salva oferece permanecer ou descartar.
8. Menu contextual replica ações disponíveis em botões; nenhuma função depende de clique direito.

Os avisos de [[modulos/10 Notificacoes]] pertencem à janela principal e funcionam também com o editor aberto. Todos os avisos são não modais e preservam foco/rascunho; urgente usa destaque e anúncio acessível forte, sem empilhar diálogo. Texto de instrução só aparece quando necessário para decidir ou corrigir erro.

**Prazo e planejamento têm apresentação distinta.** Dia planejado que passou recebe “Replanejar”, com estilo neutro; sozinho não dispara alerta de vencimento. Prazo confirmado vencido mantém rótulo explícito e indicação de risco, mesmo quando há um novo dia planejado. Prioridade manual continua separada. Replanejar conserva o ID e o prazo; quando houver horário/duração, verificar capacidade, conflitos e se a proposta ultrapassa o prazo, sem tratar uma agenda inviável como solução.

## Composição mobile

- Lista em cartões compactos; cada item mostra título, próximo horário/prazo e projeto, com detalhes sob demanda.
- Editor ocupa a tela com voltar, título e Salvar visíveis; checklist e campos avançados ficam em seções.
- Filtros abrem painel com Aplicar e Limpar; seleção em lote depende de modo explícito, sem gesto oculto obrigatório.
- Concluir tem alvo separado de abrir; deslizar pode ser atalho futuro, sempre acompanhado de alternativa visível.
- Molduras XP e estados dos controles seguem [[visual/Sistema visual]], sem reduzir legibilidade ou área de toque.

## Campos e validações

| Campo | Regra | Resposta ao usuário |
|---|---|---|
| Título | Obrigatório e não vazio após remover espaços | Foco no campo e erro claro |
| Âmbito / área | Âmbito obrigatório; estudos é área pessoal | Alteração incompatível com vínculos exige resolver vínculos antes |
| Projeto principal | Opcional; mesma identidade e âmbito | Mostrar nome/contexto; nenhum projeto é escolha válida |
| Descrição / checklist | Texto e itens opcionais; checklist não conclui a tarefa sozinho | Contagem de itens concluídos sem status implícito |
| Status | Inbox, a fazer, em andamento, aguardando, concluída ou cancelada | Aguardando pode indicar motivo; bloqueio é derivado separadamente |
| Prioridade | Urgente, alta, normal, baixa ou sem prioridade; escolha manual e sugestão separadas | “Definida por você” prevalece; atraso não escreve prioridade automaticamente |
| Prazo / certeza | Data opcional, natureza e fonte quando oficial | Não confundir prazo sugerido com confirmado |
| Dia planejado / estimativa | Independentes do prazo; estimativa positiva quando preenchida | Adiar planejamento preserva prazo rígido |
| Bloqueios / vínculos | IDs existentes, mesmo proprietário/âmbito, sem ciclo | Explicar pré-requisito e o ciclo recusado |
| Recorrência / lembrete | Regras referenciadas de Rotina/Notificações | Preview da próxima ocorrência e horário local |
| Arquivamento | `archived_at` independente do status | Arquivar não conclui nem cancela |
| Tarefa-pai | Opcional, mesma propriedade/âmbito; primeiro desenho permite um nível de subtarefas | Autorreferência/ciclo recusados; pai não conclui automaticamente |
| Seção | Agrupamento no projeto principal, opcional | “Sem seção” não significa Inbox e não altera status |
| Ordem de apresentação | Posição por vista/coluna quando modo Manual estiver ativo | Ordem não vira prazo nem prioridade |
| Vista salva | Nome, âmbito, filtros, agrupamento, ordenação e campos visíveis | Guarda consulta; não salva cópias das tarefas |
| Acompanhamento de origem | followup_id e verificação vinculada; no máximo uma tarefa aberta por acompanhamento | Criada quando devida e elegível, sem prazo inventado |
| Plano do dia de origem | plan_id/operação e motivo curto | Mesma tarefa/versão; permite revisar e desfazer efeito compatível |

## Fluxos principais

1. T01 abre captura; ao vir de um projeto, o vínculo já aparece preenchido e editável.
2. T02 salva uma vez; a tarefa entra em Inbox ou no status escolhido, sem criar prazo por padrão.
3. T03 abre o mesmo editor de qualquer módulo; o retorno preserva tela, filtros e posição anteriores.
4. Matheus define próximo passo, data quando conhecida e dependências; campos inválidos não apagam os demais.
5. T06 marca como concluída; mostrar confirmação breve com Desfazer e atualizar todas as visões.
6. T07 reabre a tarefa e reavalia avisos futuros; não dispara novamente avisos antigos já dispensados.
7. T08 altera dia planejado; se ficar depois do prazo, informa a incompatibilidade e mantém decisão explícita.
8. Em item recorrente, a conclusão afeta a ocorrência atual; editar pergunta Esta ocorrência ou Série conforme Rotina.
9. Cancelar descreve abandono da ação; arquivar apenas a retira das visões padrão, com restauração possível.

## Controles e efeitos

| ID | Controle | Ação | Estado resultante | Módulos afetados |
|---|---|---|---|---|
| T01 | Nova tarefa | Abrir captura | Rascunho contextualizado | Tarefas, Projetos |
| T02 | Salvar | Validar e persistir | Um registro salvo ou erros | Dashboard, Projetos, Calendário |
| T03 | Abrir tarefa | Exibir editor comum | Mesmo ID e versão | Todos os pontos de entrada |
| T04 | Busca / filtros / ordenação | Alterar consulta | Lista filtrada e critérios visíveis | Tarefas |
| T05 | Status | Alterar estado operacional | Estado salvo, dependências recalculadas | Dashboard, Projetos |
| T06 | Concluir | Concluir ocorrência/tarefa | Concluída; avisos pendentes revistos | Dashboard, Calendário, Rotina, Notificações |
| T07 | Desfazer / reabrir | Restaurar estado quando compatível | Tarefa aberta com versão atual | Dashboard, Projetos, Notificações |
| T08 | Planejar / adiar | Alterar dia ou abrir criação de bloco | Planejamento salvo, prazo preservado | Calendário, Dashboard |
| T09 | Prioridade | Definir ou limpar escolha manual | Prioridade manual explícita | Dashboard, Projetos |
| T10 | Vincular projeto / tarefa | Selecionar relações | Vínculos sem duplicação/ciclo | Projetos, Estudos |
| T11 | Checklist | Adicionar, ordenar e marcar itens | Itens salvos; tarefa ainda independente | Tarefas |
| T12 | Lembrete / repetição | Abrir configuração vinculada | Regra salva com prévia | Rotina, Notificações, Calendário |
| T13 | Origem / motivo | Abrir fonte e explicação curta | Proveniência legível | Conhecimento e documentos |
| T14 | Cancelar tarefa | Confirmar abandono da ação | Cancelada, sem efeitos externos | Dashboard, Projetos, Notificações |
| T15 | Arquivar / restaurar | Alterar visibilidade padrão | Arquivada/restaurada; status conservado | Tarefas, Projetos |
| T16 | Seleção em lote | Escolher operação e revisar alcance | Resultado por item, falhas preservadas | Módulos dos itens selecionados |
| T17 | Aceitar sugestão | Aplicar campos propostos permitidos | Mudança identificada e reversível | Tarefas, Dashboard |
| T18 | Descartar rascunho | Fechar sem salvar alteração | Registro anterior preservado | Tela de origem |
| T19 | Lista / Quadro | Trocar apresentação | Mesmos IDs e filtros | Tarefas, Projetos |
| T20 | Mover para… | Escolher coluna/status por menu ou gesto | Campo validado e atualizado uma vez | Tarefas, Projetos, Dashboard |
| T21 | Reordenar cartão | Alterar posição na coluna em modo Manual | Ordem de vista salva, sem mudar prioridade | Tarefas, Projetos |
| T22 | Agrupar por status / prioridade | Trocar eixo das colunas | Rótulos e contagens recalculados | Tarefas |
| T23 | Salvar / abrir vista | Persistir ou aplicar consulta nomeada | Preferência por proprietário/âmbito | Tarefas, Configurações |
| T24 | Criar subtarefa | Abrir editor com pai e contexto explícitos | Novo task_id vinculado, não checklist duplicado | Tarefas, Projetos, Calendário |
| T25 | Transformar item em subtarefa | Revisar e converter item uma única vez | Subtarefa e origem conservadas; item deixa de ser obrigação independente | Tarefas, Projetos |
| T26 | Gerenciar etiquetas | Criar/reutilizar/renomear etiqueta no âmbito | Agrupamento visual, sem efeito em permissões | Tarefas, Projetos |
| T27 | Abrir pai / subtarefas | Navegar pela relação | Mesmo editor e retorno preservado | Tarefas, Projetos |
| T28 | Acompanhar assunto | Cadastrar assunto, intervalo e próxima verificação | Regra ativa, prazo/data esperada opcionais | AC01; Dashboard, Notificações |
| T29 | Verifiquei / sem novidade / resolvido | Registrar resultado explícito no acompanhamento | Concluir verificação e programar próxima, ou resolver ciclo | AC03/AC04; Dashboard, Notificações |
| T30 | Pausar / adiar acompanhamento | Alterar geração ou próximo dia | Sem clonar tarefa nem alterar expectativa/prazo | AC05/AC06; Dashboard, Calendário |

## Acompanhamentos e tarefas do plano do dia

Fonte canônica: [[fluxos/Acompanhamentos e plano do dia]]. Acompanhamento não exige prazo; intervalo de 1–30 dias (atalhos 2/3), data esperada opcional e próxima verificação são campos separados. A tarefa de verificar nasce somente no dia devido e dentro da política/capacidade, com prazo vazio e dia planejado explícito.

Acompanhamento, lista, Hoje, calendário e notificação usam o mesmo task_id aberto. Reexecutar a avaliação não gera cópias futuras. Verifiquei/Sem novidade conclui a verificação e programa o próximo intervalo, sem declarar o assunto resolvido. Conclusão por lista/Quadro aplica esse mesmo contrato, com rótulo “Concluir verificação”.

Cancelar/arquivar a tarefa não comprova checagem; pausar geração vinculada evita sua recriação contínua. Reabrir uma verificação histórica respeita a unicidade: se outra tarefa já está aberta, oferecer a tarefa atual em vez de criar duas abertas.

Tarefas do plano do dia podem ser criadas automaticamente conforme autonomia e disponibilidade da Atena. Replanejar uma existente altera apenas dia/bloco flexível; prazo, sessão marcada e escolhas protegidas ficam intactos. Origem/motivo/Desfazer abrem no detalhe, sem confirmação repetida para ações já autorizadas. A conversa direcionada opcional não substitui esses controles.

## Quadro Kanban: contrato de interação

- Vista padrão por status: Inbox, A fazer, Em andamento, Aguardando e Concluídas; Canceladas e Arquivadas ficam em recortes próprios.
- Bloqueio é um indicador derivado dentro da coluna, não um status que apaga a etapa real da tarefa.
- Cabeçalho de coluna mostra nome, quantidade do recorte e Adicionar; criar em coluna preenche seu status explicitamente.
- Cartão mostra título, projeto e data; prioridade Urgente/Alta tem rótulo compacto, bloqueio tem ação explicável. Progresso/checklist/origem são detalhes sob demanda.
- Clicar título/corpo abre T03; checkbox, flag e menu têm alvos próprios e não disparam abertura/movimentação acidental.
- T20 tem alternativa visível “Mover para…” com lista de destinos; teclado e toque executam todas as mudanças sem arrastar.
- Arrastar entre colunas de status equivale a T05; chegar a Concluídas equivale a T06, com os mesmos avisos e efeitos.
- Pré-requisito aberto impede início/conclusão incompatível; checklist independente incompleto e subtarefa aberta impedem conclusão do pai. Mostrar o que falta e exigir revisão da tarefa/vínculo, sem concluir outra entidade nem remover a dependência.
- Reabrir cartão concluído usa T07; cancelar/arquivar exige comando próprio, sem lixeira de gesto ambíguo.
- Agrupar por prioridade permite mudança de prioridade por T09/menu; arrastar nesse modo altera somente prioridade manual, nunca status.
- Reordenação dentro da coluna só grava posição no modo Manual e sem filtros que escondam itens; com ordenação automática, explicar o critério ativo.
- Mover entre colunas com filtro ativo pode ocultar o cartão após salvar; informar destino e oferecer Abrir/Desfazer, sem simular perda.
- Mobile mostra uma coluna por vez com seletor e contagens; lista permanece disponível e não exige rolagem horizontal para realizar ação.

### Fluxo: mover uma tarefa

1. Selecionar o cartão ou abrir seu menu; T20 mostra status atual e destinos válidos.
2. Escolher destino; em gesto, destacar coluna e posição propostas sem declarar gravação.
3. Conferir impedimentos de conclusão/início; preservar a decisão humana e o significado do bloqueio.
4. Persistir uma mutação com versão e idempotência; durante salvamento, impedir envio duplicado daquele movimento.
5. Confirmar mudança, atualizar lista/projeto/Dashboard e oferecer Desfazer com controle de versão.
6. Se falhar, devolver o cartão à posição persistida e manter a intenção disponível; se houver conflito, comparar o estado atual.

## Prioridade, prazo e ordem

| Valor | Significado operacional proposto | Comportamento |
|---|---|---|
| Urgente | Escolha explícita de ação que precisa de atenção prioritária | Fundo vermelho claro, texto quase preto e rótulo URGENTE; sozinha não dispara alerta temporal urgente nem move agenda |
| Alta | Contribuição importante que deve preceder trabalho normal quando viável | Respeita dependências e compromissos já escolhidos |
| Normal | Ordem regular de execução | Não é atribuída como escolha manual por omissão |
| Baixa | Pode ceder lugar às demais ações | Continua visível e conserva seu prazo real |
| Sem prioridade | Ainda não classificada | Estado válido, com opção de definir depois |

- A prioridade manual vale em lista, Quadro, projeto e modal; sugestão não substitui escolha existente.
- Sem escolha manual, prioridade sugerida só influencia ordenação se a política permitir e aparece identificada como sugestão.
- “Em atraso”, “Hoje” e “Bloqueada” são fatos derivados distintos da flag; uma tarefa baixa pode ter prazo vencido.
- Alerta temporal urgente exige prazo rígido confirmado com hora e ocorrência elegível de aviso. Prazo só com dia recebe aviso na hora declarada, sem inventar um vencimento às 23h59. O motor de alarmes é determinístico.
- Modo Atenção: separar atrasadas, prazo de hoje e próximas ações; dentro do grupo, prioridade efetiva, prazo mais próximo e desempate estável por criação/ID.
- Modo Prioridade: ordenar pelos cinco valores e, no empate, prazo conhecido mais próximo; filtros e critério ficam visíveis.
- Modo Manual: ordem de apresentação escolhida; não muda o algoritmo do Dashboard nem a prioridade da tarefa.
- T09 permite limpar a escolha manual; a interface informa se uma sugestão voltará a ser usada pela política vigente.

## Detalhe, checklist, subtarefas e vistas

1. O editor mantém título/status/prioridade no cabeçalho e apresenta seções Detalhes, Checklist, Subtarefas, Planejamento e Vínculos/Origem.
2. Checklist contém passos simples sem agenda própria; item que precisa de prazo, dependência ou registro independente pode virar subtarefa por T25.
3. T25 mostra título, pai, projeto e campos herdados; cria a subtarefa e remove o item independente do checklist na mesma operação, preservando a referência da conversão.
4. Retentar conversão abre a subtarefa já criada; Desfazer só reverte automaticamente se ela ainda não tiver recebido edição relevante.
5. Subtarefas têm seus próprios IDs/status/prazos; a conclusão do pai não conclui filhas e vice-versa. Pendências aparecem antes de concluir o pai.
6. Na lista global, cada task_id entra uma vez; modo Árvore agrupa filhas, modo Plano mostra linha própria com nome do pai.
7. T26 reutiliza etiqueta existente por identidade; nomes equivalentes no mesmo âmbito são sinalizados, sem criar outra etiqueta por diferença de caixa/espaços.
8. T23 salva filtros, apresentação e ordenação; alterar uma tarefa sob vista salva atualiza a consulta, não uma fotografia antiga.
9. T16 aplica operações em lote apenas aos IDs explicitamente selecionados, mostrando quantidade/efeito. O lote local é atômico: qualquer conflito mantém todos os registros sem alteração, com mensagem para revisar a seleção.
10. Exemplos de vistas úteis: “Próximas ações pessoais”, “Aguardando documento” e “Urgentes do projeto Aurora”, com conteúdo inteiramente fictício.

## Sincronização e automação

- Uma edição confirmada invalida as consultas vinculadas; reconectar refaz a leitura, sem confiar só em Realtime.
- Concluir pré-requisito pode desbloquear outra tarefa; nunca conclui automaticamente o próximo trabalho.
- Uma tarefa pode ter vários blocos de execução; a lista de blocos não constitui tarefas duplicadas.
- OpenAI pode classificar, sugerir prioridade e criar ação interna autorizada; indicação “Criada automaticamente” abre motivo e fonte.
- IA não altera prioridade manual/prazo confirmado silenciosamente, não envia e-mails e não marca execução sem ação/evidência válida.
- O limite compartilhado de US$ 15/mês mantém fallback por regras; lista e alarmes não dependem de inferência.
- Salvar/criar, concluir e alterar prazo/dependência são eventos internos elegíveis para revisão agrupada; troca de vista, digitação e clique em cartão não geram chamada de IA.

## Estados e recuperação

| Estado | Comportamento |
|---|---|
| Carregando | Linhas de reserva; editor distingue carregamento de conteúdo vazio |
| Vazio | Inbox vazia, filtros sem resultado e todas concluídas têm mensagens próprias |
| Erro ao salvar | Manter rascunho em memória, identificar operação e permitir nova tentativa idempotente |
| Offline | Últimos dados carregados indicados; edição/gravação desabilitadas no MVP, sem fila invisível |
| Conflito | Mostrar campos alterados em outra sessão e rascunho; escolha explícita antes de reaplicar |
| Conclusão removida/alterada | Desfazer compara versão atual; se houve edição posterior, abrir revisão sem apagá-la |
| Coluna vazia | Mostrar Adicionar e explicar filtro ativo; não ocultar coluna de destino necessária |
| Movimento recusado | Repor cartão no estado confirmado e explicar campo/regra; não duplicar para “recuperar” |
| Vista sem resultados | Conservar consulta salva e oferecer Limpar filtros; não apagar a vista |

## Aceitação e sequência

- Criar no projeto, editar no pop-up e concluir no Dashboard produz uma única tarefa coerente em todas as telas.
- Sem prazo/projeto continua possível capturar; checklist completo não altera status sozinho; arquivar não altera conclusão.
- Retentativa e clique repetido não duplicam; erro mantém conteúdo digitado; teclado e toque cobrem todas as ações.
- Mover cartão lista→Quadro→projeto conserva task_id; concluir por arraste e por checkbox tem o mesmo efeito e pode ser desfeito com segurança.
- Prioridade manual prevalece; trocar agrupamento não altera dados; reordenar em modo automático não grava ordem contraditória.
- Converter checklist duas vezes gera uma subtarefa, sem dupla obrigação; subtarefa com prazo aparece no calendário por seu próprio ID.
- Clicar checkbox/flag não abre editor nem inicia arraste; todos os movimentos têm alternativa por teclado/toque.
- Núcleo funcional agora inclui Lista/Quadro, prioridades, editor, seções, filtros, checklist/subtarefas, planejamento e origem; a entrega de produção continua dependente de implementação e verificação.
- Protótipo: demonstrar abrir→editar→priorizar→mover→concluir→desfazer com dados fictícios. Aviso durante a edição não perde texto, não repete a cada navegação e continua visual mesmo sem som. Persistência/jobs/OpenAI permanecem previstos até implementação.
- Protótipo atual: editor único, cinco prioridades, etiquetas normalizadas, dependências sem ciclos, checklist/conversão/subtarefa de um nível, cancelamento/arquivamento/restauração, filtros/vistas simples e lotes com reversão. Diagnósticos e propostas locais em Automação têm fonte, política e histórico; não há OpenAI conectada.
- Expansão: vistas salvas avançadas, reordenação manual/arraste, cadastro central de etiquetas, atalhos configuráveis e árvore de profundidade arbitrária. Não confundir esses requisitos com a cobertura local efetiva.
