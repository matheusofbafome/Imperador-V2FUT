---
tipo: design_funcional
modulo: calendario
estado: especificado_nao_implementado
atualizado: 2026-11-24
---

# Calendário

[[modulos/01 Dashboard|Dashboard]] · [[modulos/03 Tarefas|Tarefas]] · [[modulos/05 Rotina e espiritualidade|Rotina]] · [[visual/Sistema visual|Sistema visual XP]]

Desenho funcional completo com protótipo parcial. O estilo XP aprovado permanece. A navegação evento→registro de origem é requisito do núcleo, com comportamento verificável; integrações externas e persistência real não são presumidas. Referências em [[fluxos/Referencias - tarefas e projetos]].

## Objetivo, entrada e saída

Ver compromissos, prazos e tempo de execução sem tratar essas três coisas como equivalentes.
Entrada: menu Calendário, data do Dashboard, tarefa com data ou aviso de prazo.
Saída: visão temporal coerente e blocos/eventos internos salvos; nenhuma publicação externa é consequência de usar esta tela.
Mês e semana são vistas principais; agenda do dia é uma lista auxiliar acessível também no celular.
Prazo de tarefa é projeção do registro original; bloco de execução e compromisso são entidades de agenda com vínculos opcionais.

## Composição desktop

1. Janela “Calendário”, título do período, Hoje, Anterior, Próximo e seletor Mês/Semana.
2. Barra compacta: âmbito e Filtros; painel recolhido contém área/projeto/tipos. Mostrar só os filtros ativos junto ao período.
3. Legenda compacta com cor e nome dos tipos; minicalendário opcional recolhido, fuso acessível no cabeçalho.
4. Mês: células por dia, datas legíveis, itens resumidos e “Mais N” abrindo lista completa do dia.
5. Semana: faixa de dia inteiro separada da grade de horários; linha de agora é orientativa e não marca execução.
6. Item mostra faixa colorida, rótulo curto de tipo, título e hora quando houver; metadados no detalhe. Prazo usa faixa de dia inteiro, sem duração inventada.
7. Clicar o item abre seu registro de origem pelo C17; controles secundários permitem prévia ou editar horário sem mudar a tarefa. Arrastar sempre possui alternativa por campos.
8. Painel do dia reúne horários, prazos e tarefas planejadas com rótulos distintos, sem repetir tarefa como obrigação adicional.

## Cor, densidade e atenção

A cor identifica **tipo**, nunca o âmbito ou a urgência ao mesmo tempo. Paleta canônica em [[visual/Sistema visual]]: azul para tarefa, roxo para marco, verde para estudo, turquesa para revisão, âmbar para finanças e rosa para rotina, preservando a paleta já implementada no protótipo. Todo item conserva rótulo textual; prazo rígido iminente sobrepõe contorno/etiqueta URGENTE em vermelho claro com texto quase preto.

Mês mostra até três linhas por dia e “Mais N”; semana conserva títulos curtos e faixa de dia inteiro separada. Legenda e filtros têm nomes; cores personalizadas não substituem a semântica. Selecionar item abre origem, selecionar espaço vazio inicia captura. Lista do dia oferece leitura completa sem depender de hover.

Os avisos globais continuam ativos enquanto se consulta qualquer período. Não gerar avisos ao clicar datas nem tratar a tela aberta como relógio de produção. Regras de prazo, silêncio e deduplicação estão em [[modulos/10 Notificacoes]].

## Composição mobile

- Mês conserva grade compacta e abre lista do dia ao tocar; não exige ler texto truncado dentro da célula.
- Semana inicia com faixa de dias e agenda do selecionado; grade completa fica disponível com navegação explícita.
- Novo evento/bloco usa formulário em tela inteira; campos de data/hora têm rótulos persistentes.
- “Mais N” e detalhes são acessíveis por toque/teclado; arrastar não é necessário para planejar.
- Aparência XP aplica barras, botões e seleções de [[visual/Sistema visual]], com densidade adaptada ao dispositivo.

## Campos e validações

| Campo | Regra | Feedback |
|---|---|---|
| Tipo | Compromisso, bloco, prazo de tarefa/marco, avaliação, plano de estudo, ocorrência de rotina/hábito ou vencimento financeiro | Explicar a natureza temporal e onde a informação será alterada |
| Título | Obrigatório para evento; bloco pode usar título da tarefa | Exibir vínculo quando título for derivado |
| Início/fim | Fim posterior ao início, incluindo eventos que cruzam meia-noite | Erro no intervalo, sem corrigir hora silenciosamente |
| Dia inteiro | Datas civis de início/fim; sem horário fictício | UI mostra intervalo inclusivo; representação técnica compartilhada distingue limite final |
| Fuso | Identificador IANA do evento/perfil | Avisar quando diferente do fuso de visualização |
| Tarefa/projeto | Vínculos opcionais, compatíveis com proprietário e âmbito | Selecionar registro existente; não clonar |
| Recorrência | Regra e exceções de série | Prévia de próximas datas e escolha do alcance da edição |
| Aviso | Canal, antecedência e silêncio conforme preferências | Mostrar horário efetivo do lembrete |
| Conflito de agenda | Sobreposição detectada pelo código | Aviso informativo; permitir decisão explícita quando sobreposição for intencional |
| Prazo rígido | Alterado no registro proprietário, com fonte/certeza | Mover bloco nunca o modifica |
| Origem navegável | `origin_type`, `origin_id`, proprietário/âmbito e, quando aplicáveis, IDs de bloco, ocorrência e registro-pai | Destino interno tipado; nenhum task_id artificial para entidade de outro módulo |
| Contexto de retorno | Vista, período, filtros, rolagem e item focado, mantidos na navegação | Voltar restaura o calendário; alteração de data pode retirar o item do período |

## Fluxos principais

1. C01 abre período atual no fuso configurado; entrada a partir de uma tarefa foca sua data e destaca o item.
2. C05 seleciona um dia e abre sua lista; os filtros ativos continuam visíveis no cabeçalho.
3. C06 abre criação; escolher Compromisso ou Execução antes de preencher tempo e vínculo.
4. C07 valida intervalo, mostra conflito existente e salva apenas após decisão explícita sobre eventual sobreposição.
5. C08 abre prazo no editor de tarefa/marco; voltar retorna ao mesmo período, sem recriar evento.
6. C09 move um bloco por campos ou gesto; mostra prévia e só confirma o novo horário após salvar.
7. Se um bloco passa do prazo da tarefa, exibir aviso e acesso ao prazo; não alterar a data rígida automaticamente.
8. C11 edita ocorrência/série com alcance escolhido; exceções existentes são apresentadas antes de mudar a série.
9. Excluir um bloco não exclui tarefa; excluir uma ocorrência não apaga a série inteira sem escolha expressa.

## Controles e efeitos

| ID | Controle | Ação | Estado resultante | Módulos afetados |
|---|---|---|---|---|
| C01 | Hoje | Navegar à data atual | Período atual selecionado | Calendário |
| C02 | Anterior / próximo / data | Mudar período | Consulta do novo intervalo | Calendário |
| C03 | Mês / semana / agenda | Trocar apresentação | Mesmos itens e filtros | Calendário |
| C04 | Filtros e legenda | Exibir subconjunto | Tipos/âmbitos ativos identificáveis | Calendário |
| C05 | Dia / Mais N | Abrir agenda do dia | Todos os itens do dia visíveis | Calendário, Dashboard |
| C06 | Novo compromisso / bloco | Abrir formulário | Rascunho com contexto de data | Calendário |
| C07 | Salvar intervalo | Validar e gravar | Evento/bloco confirmado | Dashboard, Tarefas, Notificações |
| C08 | Abrir prazo / tarefa | Editar entidade proprietária | Mesmo registro, período conservado | Tarefas, Projetos |
| C09 | Mover / redimensionar | Propor novo intervalo | Horário salvo ou mudança revertida | Tarefas, Dashboard, Notificações |
| C10 | Conferir conflito | Abrir itens sobrepostos | Escolha informada, sem reagendamento implícito | Calendário |
| C11 | Editar repetição | Escolher ocorrência/série | Regra ou exceção atualizada | Rotina, Notificações |
| C12 | Remover bloco / evento | Confirmar item e alcance | Agenda alterada; tarefa preservada | Dashboard, Notificações |
| C13 | Configurar aviso | Alterar lembrete vinculado | Horário/canal recalculados | Notificações |
| C14 | Alterar fuso de exibição | Selecionar fuso | Instantes iguais, representação atualizada | Configurações, Dashboard |
| C15 | Concluir tarefa vinculada | Usar ação comum de tarefa | Tarefa concluída; bloco mantém histórico factual | Tarefas, Projetos, Dashboard |
| C16 | Desfazer mudança | Reverter versão compatível | Horário anterior restaurado | Calendário, Notificações |
| C17 | Abrir item na origem | Resolver tipo/ID e abrir o editor responsável | Registro real focalizado, retorno preservado | Tarefas, Projetos, Rotina, Estudos, Finanças ou Calendário |
| C18 | Editar somente horário | Abrir o bloco/evento selecionado | Mudança restrita à agenda | Calendário, Tarefas, Notificações |
| C19 | Voltar ao calendário | Restaurar contexto de entrada | Mesmo período/vista/filtros e foco possível | Calendário |
| C20 | Localizar no calendário | Receber origem tipada de outro módulo e revelar ocorrência | Data/item selecionados sem criar evento | Tarefas, Projetos, Rotina, Estudos, Finanças |
| C21 | Ver tipo e vínculo | Abrir informações secundárias do item | Relação prazo/bloco/origem compreensível | Conhecimento, módulo de origem |

## Clicar evento → abrir a origem

O clique principal, Enter e toque executam a mesma navegação. O usuário deve chegar ao registro específico, não apenas à página inicial do módulo. C08 permanece o atalho especializado para prazo/tarefa; C17 resolve os demais tipos usando os mesmos editores.

| Item exibido | Destino do clique principal | Ação secundária disponível |
|---|---|---|
| Prazo de tarefa/subtarefa | [[modulos/03 Tarefas]] no editor daquele task_id | Ver fonte do prazo; planejar bloco sem modificar prazo |
| Bloco ligado à tarefa | Editor da tarefa com bloco selecionado na seção Planejamento | C18 edita somente início/fim daquele bloco |
| Marco de projeto | [[modulos/02 Projetos]] no projeto e marco específicos | Ver critério/evidência ou prazo |
| Ocorrência de rotina/hábito sem tarefa | [[modulos/05 Rotina e espiritualidade]] na ocorrência e regra específicas | Marcar/adiar pelo contrato da ocorrência; não criar tarefa para navegar |
| Ocorrência explicitamente vinculada a tarefa | Editor da tarefa com ID de ocorrência/série acessível | Abrir a regra em Rotina sem duplicar check-in ou task_id |
| Bloco de estudo sem tarefa | [[modulos/07 Estudos]] no cronograma da matéria e bloco específicos | Editar planejamento; iniciar/registrar sessão é ação distinta |
| Meta datada de plano de estudo | [[modulos/07 Estudos]] no plano específico | Editar a meta pessoal no registro responsável; não alterar requisito externo |
| Avaliação de disciplina | [[modulos/07 Estudos]] em Disciplinas → disciplina → avaliação específica | Abrir fonte ou editar data/resultado informado, sem comprovar realização |
| Vencimento de título financeiro | [[modulos/08 Financas]] em Pagar ou Receber, segundo a direção do título, abrindo seu ID | Editar vencimento ou iniciar baixa informada; abrir não liquida nem movimenta caixa |
| Compromisso interno avulso | Editor de evento do próprio Calendário | Alterar horário, aviso ou vínculo |
| Futuro item externo | Detalhe local com provedor/ID e estado da integração | Abrir provedor apenas em ação identificada; não navegar por URL arbitrária |

`origin_type` identifica a entidade responsável (`task`, `project_milestone`, `routine_occurrence`, `study_plan`, `study_block`, `study_assessment`, `finance_title` ou `calendar_event`). `origin_id` aponta ao registro dessa entidade; IDs auxiliares conservam o bloco/ocorrência e o contexto de projeto, disciplina ou série. A mesma tarefa com vários blocos tem uma origem de tarefa e diferentes block_ids; um hábito sem tarefa conserva sua própria identidade. O tipo não é escolhido pelo título exibido, e o backend valida origem, relações e âmbito antes da navegação/mutação.

### Fluxo completo de navegação e retorno

1. Clicar o item conserva período, vista, filtros e foco; botão secundário não propaga clique para a célula de criar evento.
2. Resolver tipo/ID e verificar acesso; enquanto carrega, mostrar o título já permitido e estado de abertura sem trocar para outro item.
3. Abrir editor/modal do módulo responsável com trilha “Calendário → origem”; preservar o ID da ocorrência/bloco quando houver vários.
4. Editar usando as validações do módulo; salvar uma única mutação, que atualiza a projeção do calendário.
5. C19 ou Voltar retorna à mesma consulta. Se a tarefa foi concluída, mudou de dia ou deixou de atender o filtro, explicar por que não está mais visível.
6. Quando necessário, C20 leva à nova data explicitamente; não saltar o calendário de período sem escolha do usuário.
7. Se a origem foi arquivada, abrir sua apresentação de arquivada com ação de restaurar no módulo responsável; não recriar o registro.
8. Se a origem não existe ou não é autorizada, informar indisponibilidade e conservar o calendário; não procurar outra pelo mesmo nome.

## Planejar sem confundir as entidades

- C18 deixa explícito “Editar bloco” e mostra o prazo da tarefa apenas como referência; salvar horário não edita o prazo.
- Ao selecionar espaço vazio, perguntar Compromisso ou Tempo para tarefa; a criação de tarefa pode abrir o formulário comum, sem criação silenciosa.
- Uma tarefa sem prazo pode receber um bloco; uma tarefa com prazo pode ter nenhum, um ou vários blocos. Cada item de calendário exibe seu tipo.
- Um dia cheio abre lista acessível por “Mais N”; cada item conserva sua navegação de origem, não uma prévia sem ação.
- Filtro por projeto inclui os registros vinculados e explica o recorte; itens profissionais nunca aparecem em calendário pessoal por compartilharem título.
- No celular, título é acionável e menu de horário fica separado; nenhuma função depende de hover ou duplo clique.
- No protótipo, o destino pode ser um editor local com dados fictícios; rotas e mutações de produção permanecem apenas previstas até validação.

## Sincronização e automação

- Datas civis permanecem no mesmo dia ao mudar fuso; instantes são convertidos para apresentação, mantendo identidade.
- Horário inexistente ou ambíguo na transição de verão exige escolha informada, nunca correção silenciosa.
- Concluir tarefa altera sua apresentação; um evento passado não comprova comparecimento e um bloco não comprova estudo.
- Regras calculam horários, conflitos e recorrências; OpenAI pode sugerir um bloco, sem escolher disponibilidade inexistente.
- Sugestões internas aparecem como propostas até a política permitir aplicação; compromissos manuais não são movidos pela IA por padrão.
- OpenAI permanece dentro do orçamento global de US$ 15/mês; falha do modelo não interfere na navegação ou nos alarmes determinísticos.
- Criar/alterar horário, prazo ou conflito relevante pode alimentar revisão contextual agrupada após salvar; trocar período, clicar item e atualizar relógio não chamam IA.
- Integração Google Calendar é expansão separada; importação/exportação exigem IDs de origem e prevenção de eventos duplicados.

## Estados e recuperação

| Estado | Comportamento |
|---|---|
| Carregando | Grade permanece; indicador no período, sem confundir dias carregando com agenda vazia |
| Vazio | Período sem itens difere de todos ocultos por filtro; disponibilidade não é inferida |
| Erro | Conservar período e última leitura com indicação; oferecer recarregar o intervalo |
| Offline | Dados já carregados em consulta; mover/criar desabilitados no MVP e sem promessa de notificações remotas |
| Conflito de versão | Mostrar intervalo salvo e proposta local; escolher antes de reaplicar |
| Salvamento falho após gesto | Reverter item visual ao horário persistido e preservar proposta no editor |
| Origem carregando | Manter contexto de entrada; impedir aberturas duplicadas do mesmo item |
| Origem ausente / sem acesso | Mensagem neutra e retorno; não revelar metadados adicionais nem criar substituto |
| Item fora do recorte após edição | Explicar novo estado/data e oferecer Localizar; não manter evento fantasma |

## Aceitação e sequência

- A mesma tarefa pode ter prazo e dois blocos sem duplicar tarefa; mover um bloco preserva o prazo e o outro bloco.
- Mês, semana e agenda concordam em fuso, dia inteiro, eventos noturnos e transições de horário de verão.
- Remoção/edição de série exige alcance explícito; nenhum evento externo é criado por navegação ou por salvar item interno.
- Clicar prazo abre a tarefa exata; clicar marco abre o marco/projeto exatos; clicar um segundo bloco da mesma tarefa preserva qual bloco foi escolhido.
- Clicar título financeiro abre Pagar/Receber no ID correto; avaliação e plano de estudo abrem seus respectivos detalhes; rotina sem tarefa abre a ocorrência sem fabricar task_id.
- Registrar baixa, realização de estudo ou check-in exige ação própria no módulo responsável; navegar pelo calendário não altera esses estados.
- Editar/concluir na origem reflete no calendário sem duplicação; Voltar conserva período e filtros; origem ausente não abre outro registro por nome.
- Menu/checkbox do item não cria evento na célula de fundo; toque e Enter chegam ao mesmo destino do clique.
- MVP: mês/semana/agenda, cores por tipo com rótulos, abertura/retorno à origem, edição por campos, filtros recolhidos e avisos internos globais.
- Verificar sem cores: tipos e urgência continuam identificáveis. Timer do protótipo só demonstra avisos com página ativa; aba suspensa/fechada e canal externo não têm entrega garantida.
- Expansão: arrastar/redimensionar, disponibilidade avançada e integração externa; teclado e formulário continuam completos.
