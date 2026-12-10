---
tipo: especificacao_funcional
modulo: dashboard
estado: desenhado
---

# 01 Dashboard — Central de Tarefas

## Objetivo e ponto de entrada

Ser a entrada do espaço Tarefas: responder **o que executar agora, qual prazo exige atenção e o que precisa ser organizado**. A Central usa os mesmos registros da Entrada, Execução, Agenda e Revisão. O cenário local abre nessa tela; autenticação pertence à produção futura.

Entradas: tarefas elegíveis no contexto, prazos/metas, planejamento, dependências, contexto do dia e resumo da automação. Saídas: ações sobre os mesmos registros e navegação à origem. O projeto aparece como vínculo da tarefa; gestão de objetivos permanece no espaço Projetos. Reflexão, humor e finanças não compõem painéis desta Central.

[[01 Mapa do sistema.canvas|Mapa geral]] · [[02 Dashboard.canvas|Composição da Central]] · [[sistemas/tarefas/00 Sistema de tarefas|Sistema de Tarefas]] · [[visual/Sistema visual|Sistema visual]] · [[fluxos/Sincronizacao e eventos|Sincronização]]

## Primeira utilização

1. Autenticar pelo fluxo [[modulos/12 Acesso e recuperacao]].
2. Confirmar fuso, preferência visual e disponibilidade opcional. Não exigir configurar todas as áreas para entrar.
3. Central vazia oferece **Nova tarefa** e **Abrir Entrada**. Criar projeto exige abrir o espaço Projetos; não há outro editor de projeto na Central.
4. Importar fontes do Obsidian é opção separada; não carregar automaticamente toda a cópia.
5. Na primeira tarefa salva, ela aparece na Entrada ou no estado escolhido e no projeto vinculado. Planejamento/prazo definem sua presença em Hoje e na Agenda, conforme [[modulos/03 Tarefas]].
6. Dados fictícios do protótipo nunca entram na conta real. Não cadastrar prazos exemplificativos como obrigações.

## Composição desktop, de cima para baixo

| Região | Conteúdo exato | Regra e interação |
|---|---|---|
| Barra de título da janela | Ícone próprio, “Tarefas — Central”, controles de apresentação | Aparência XP; expandir/voltar sem simular poderes do sistema operacional |
| Faixa de navegação | Voltar, início, captura rápida, busca e localização no shell | Busca no contexto selecionado; resultado abre o registro real |
| Navegação lateral | Central, Entrada, Execução, Agenda, Acompanhamentos, Revisão, Automação | Somente módulos do espaço Tarefas; nome e seleção visíveis |
| Cabeçalho | “Central de tarefas” e “Nova tarefa”; contexto no shell | Pessoal/Profissional são âmbitos; Estudos é recorte, não outro banco de tarefas |
| Resumo de atenção | Na Entrada · Para hoje · Prazos vencidos · Para replanejar | Contagens clicáveis abrem Entrada, Execução filtrada ou Revisão |
| Começar / Encerrar dia | Faixa compacta de percursos opcionais | Abrir não cria outra lista nem bloqueia o uso normal |
| Como será seu dia? | Campo opcional de contexto e Organizar meu dia | Revisão só ao salvar/enviar; prévia/execução seguem autonomia; conversa direcionada da Atena tem superfície própria |
| Próxima ação | Uma tarefa pronta, projeto/estimativa, prazo/meta e execução; Começar/Concluir e Ver detalhes | Entrada, espera e bloqueios não são sugeridos como trabalho pronto; origem no detalhe |
| Lista “Hoje” | Até cinco tarefas, prazo/meta e execução separados, projeto vinculado e Abrir | “Ver execução” abre Hoje na Execução; não cria registros próprios |
| “Prazos confirmados” | Até quatro tarefas abertas ordenadas pelo prazo | Risco de atraso permanece legível; Revisar abre a revisão responsável |
| “Agenda das tarefas” | Horários de tarefas, blocos e marcos do dia | Cada item abre sua origem; a Agenda completa integra os demais tipos de evento |
| Vínculo ao projeto | Nome do projeto na linha da tarefa ou no detalhe | Abrir leva ao espaço Projetos, sem painel de portfólio dentro da Central |
| Bloqueadas / Automação local | Contagem de impedimentos e resumo textual da política/propostas | Abrir a seção responsável; sem duplicar a fila ou o formulário de automação |
| Aviso global | Mesmo componente de [[modulos/10 Notificacoes]] presente em todos os módulos | Resumo discreto comum; prazo rígido iminente usa pop-up não modal destacado uma vez. Hoje não mantém cópia da fila |
| Barra inferior | Iniciar; Tarefas, Projetos, Financeiro, Estudos, Saúde, Rotina, Conhecimento; sino e relógio | Cada espaço restaura sua última seção por contexto; Iniciar também lista os módulos ativos |

## Densidade inicial e avisos

A primeira dobra prioriza **atenção, próxima ação, tarefas do dia e prazos**. Agenda e contexto diário complementam a execução. Reflexão fica em Rotina; check-in fica em Saúde; portfólio fica em Projetos. Instruções, motivos e fontes ficam no detalhe, sem ocupar a Central com painéis de outros espaços.

Avisos funcionam mesmo com Hoje fechado: sino e apresentação pertencem ao shell. “URGENTE” usa fundo vermelho claro, texto quase preto, ícone e contorno vermelhos de [[visual/Sistema visual]]. Prioridade manual e prazo crítico têm rótulos distintos; só a regra de prazo confirmado habilita o alerta temporal urgente, sempre sem roubar foco. Silêncio, adiamento e dispensa seguem [[modulos/10 Notificacoes]].

## Wireframe funcional

```text
┌ Tarefas — Central ───────────────────────────────────────────────────┐
│ ‹  Início   Captura rápida   Buscar                 [Pessoal ▾]      │
├─────────────────┬───────────────────────────────────────────────────┤
│ Central         │ Central de tarefas                [+ Nova tarefa]│
│ Entrada         │ [Começar dia] [Encerrar dia]                     │
│ Execução        │ Entrada · Hoje · Prazo vencido · Replanejar       │
│ Agenda          ├──────────────────────────────┬────────────────────┤
│ Acompanhamentos │ Próxima ação                 │ Prazos confirmados │
│ Revisão         │ tarefa · projeto · datas     │ tarefa → detalhe   │
│ Automação       │ [Começar] [Ver detalhes]     ├────────────────────┤
│                 │ Hoje                         │ Agenda das tarefas │
│                 │ tarefa → projeto / Abrir     │ horário → origem   │
│                 │ [Ver execução]               ├────────────────────┤
│                 │ Como será seu dia?           │ Bloqueadas         │
│                 │ texto / Organizar meu dia    │ Automação local    │
└─────────────────┴──────────────────────────────┴────────────────────┘
 [Iniciar] [Tarefas] [Projetos] [Financeiro] [Estudos] [Saúde] [Rotina] …
```

A data da demonstração é fictícia; o produto usará a data atual do fuso configurado. O shell também mantém Conhecimento, sino e relógio. No celular, a barra rola dentro de sua própria região. As notas do cofre não são conteúdo estático da Central.

## Ações e efeitos conectados

| ID | Controle | Passo a passo e saída | Módulos afetados |
|---|---|---|---|
| D01 | Nova tarefa | Abrir formulário → título → projeto/data opcionais → salvar → confirmar | [[modulos/03 Tarefas]], [[modulos/02 Projetos]], [[modulos/04 Calendario]] |
| D02 | Concluir | Marcar → confirmar gravação → atualizar contagens → oferecer desfazer | Todas as vistas do mesmo task_id, dependências e avisos pendentes |
| D03 | Abrir tarefa | Abrir diálogo de detalhe; manter a origem da navegação | Tarefas; edição usa contrato único |
| D04 | Adiar planejamento | Escolher dia/bloco → preservar prazo rígido → explicar atraso se existir | Tarefas e Calendário |
| D05 | Escolher próxima ação | Central sugere ação elegível; abrir outra pela Execução. Seletor de fixação personalizado é futuro | Apresentação não altera prioridade oficial por inferência |
| D06 | Contagem de prazos vencidos | Abrir Revisão no grupo Prazo vencido | Tarefas, sem criar novos registros |
| D07 | Ver agenda | Abrir dia/semana mantendo data e âmbito | Calendário |
| D08 | Abrir projeto vinculado | Usar o vínculo da tarefa → abrir resumo no espaço Projetos | [[modulos/02 Projetos]]; sem painel Projetos em foco na Central |
| D09 | Trocar frase — em Rotina | Ação deslocada à Inspiração; seguir a especificação responsável | [[modulos/05 Rotina e espiritualidade]]; não integra a Central |
| D10 | Criar ação da reflexão — em Rotina | Fluxo pertence à Rotina; implementação e fonte seguem a nota responsável | [[modulos/05 Rotina e espiritualidade]] e Tarefas; não integra a Central |
| D11 | Registrar check-in — em Saúde | Abrir espaço Saúde → Check-in → escolha voluntária → salvar | [[modulos/09 Saude e humor]]; sem painel de saúde na Central |
| D12 | Abrir aviso | Abrir alvo original; leitura não conclui tarefa | [[modulos/10 Notificacoes]] |
| D13 | Trocar âmbito | Limpar vistas/contexto anterior → consultar âmbito novo → renderizar | Todos os painéis, busca e fontes; não somente filtro visual |
| D14 | Buscar | Digitar → resultados agrupados por tipo → abrir registro | Projetos, tarefas e conhecimento autorizados |
| D15 | Personalizar Central — futuro | Configuração avançada de composição ainda não implementada; não exibir controle fictício | [[modulos/11 Configuracoes]]; não apaga dados de outros módulos |
| D16 | Iniciar | Abrir módulos do espaço ativo, sete espaços e destinos globais → escolher → fechar menu | Navegação; Escape devolve foco ao botão |

## Contexto e plano do dia

Contrato canônico: [[fluxos/Acompanhamentos e plano do dia]]. O campo “Como será seu dia?” recebe texto opcional; não interrompe o acesso à lista nem envia cada tecla para análise. Salvar/Organizar monta ações internas e explica o resultado.

Prévia compacta mostra tarefas, blocos e ajustes de tarefas existentes com motivo, seleção e campos editáveis. Aplicar usa os mesmos IDs das vistas; Desfazer reverte o lote ainda compatível. Horário só vem de texto explícito ou encaixe dentro de uma janela declarada, sem mover prazo rígido, sessão marcada ou compromisso protegido.

Autonomia: Prévia; Criar internas; Criar + planejar flexíveis. Escolha persistente autoriza ações elegíveis sem perguntar de novo por tarefa. Contexto ambíguo e capacidade insuficiente aparecem como pendência curta, não como horário inventado. Acompanhamento devido pode fornecer a próxima ação do dia, sem clonar sua tarefa.

Protótipo: parser conservador e regras locais explicitados; simulação de outro dia mostra a referência usada. Não atribuir esses resultados à OpenAI ou a execução real em segundo plano.

| ID | Controle | Efeito | Conexão |
|---|---|---|---|
| D17 | Organizar meu dia | Salva contexto do dia e executa revisão permitida | PD01; [[fluxos/Acompanhamentos e plano do dia]] |
| D18 | Editar prévia | Ajusta operação, duração, horário ou tarefa existente | PD02/PD06; Tarefas e Calendário |
| D19 | Aplicar plano | Aplica seleção idempotente e mostra efeitos | PD03; tarefas/blocos originais |
| D20 | Desfazer plano | Reverte lote compatível sem apagar edição posterior | PD04; Tarefas, Calendário e avisos |
| D21 | Autonomia do dia | Escolhe escopo de criação/planejamento | PD05; política persistente |
| D22 | Ver acompanhamento | Abre regra, tarefa atual e próxima verificação | AC07; [[modulos/03 Tarefas]] |
| D23 | Captura rápida | Escolher tipo e campos → criar tarefa, horário de estudo ou obrigação financeira | Entidade única no módulo responsável; sem sessão realizada ou baixa implícita |
| D24 | Começar dia | Consultar prazos, próximas ações e agenda; abrir origem ou contexto diário | Mesmos registros de Central/Execução/Agenda; percurso opcional |
| D25 | Encerrar dia | Selecionar pendências flexíveis → prévia de capacidade/conflitos → aplicar lote ou sair | Planejamento preserva prazo; Desfazer protege edições posteriores |

## Ordenação, contagens e limites

- Atrasada: tarefa aberta, não arquivada, com prazo confirmado já vencido no fuso correto. Dia planejado passado não transforma automaticamente uma tarefa em “prazo perdido”.
- Para hoje: tarefas com dia planejado de hoje ou prazo de hoje, união por ID. Item que satisfaz ambos aparece uma vez.
- Prazos confirmados: painel compacto de tarefas abertas ordenadas pelo prazo, incluindo vencidos; o detalhe informa o registro completo. Janelas personalizadas ficam para evolução futura.
- Bloqueadas permanecem visíveis em grupo próprio com dependência; não são sugeridas como executáveis.
- Ordenar primeiro o que exige atenção por prazo; depois prioridades manuais e planejamento escolhido. A IA pode melhorar a proposta, sem inventar tempo disponível ou apagar escolhas.
- “Próxima ação” usa regras quando a IA falha. Se não houver ação executável, oferecer revisar o bloqueio, descansar ou escolher uma nova tarefa, sem culpa.
- Não somar saúde, religião, finanças e volume de tarefas em uma nota de valor pessoal. Não mostrar pontuação moral ou promessa de desempenho.
- Saúde, reflexão, caixa e portfólio têm espaços próprios. Não aparecem como cards ocultos à espera de ativação na Central atual.

## Fluxos de uso diário

**Começar:** abrir Central → verificar prazo real → escolher uma ação viável → abrir detalhes ou reservar bloco. Informar “Como será seu dia?” é opcional; quando usado, o plano considera contexto/capacidade e a autonomia escolhida. Não exigir responder questionário antes de ver tarefas.

**Executar:** iniciar tarefa → editar se necessário → concluir → receber confirmação discreta → próxima ação fica disponível. Sessão de estudo planejada não vira estudo realizado por passagem do horário.

**Replanejar:** abrir tarefa atrasada → distinguir prazo externo de plano pessoal → ajustar plano sem falsificar prazo → manter indicação de risco → avisos futuros são recalculados.

**Encerrar:** revisar abertas → mover somente dias planejados escolhidos → dispensar avisos irrelevantes → sair. Não transferir tudo automaticamente para amanhã.

## Refinamentos de uso — protótipo para avaliação

Captura estruturada, abertura/encerramento opcionais e distinção das datas têm interação local em memória. A Central foi reorganizada dentro do [[sistemas/tarefas/00 Sistema de tarefas]], preservando a identidade XP. Isso não implementa serviços de produção, compreensão livre por IA ou as propostas de expansão.

1. **Clareza entre prazo e dia planejado.** Requisito já existente, a reforçar consistentemente: plano passado recebe “Replanejar”, sem alarme por esse motivo; prazo confirmado conserva risco e destaque próprios. O fluxo permanece na mesma tarefa, conforme [[modulos/03 Tarefas]].
2. **Captura rápida entre módulos.** Botão global abre tipo de registro e campos específicos. Ctrl/Cmd+K atua com a página em foco, fora de campos de edição e sem substituir um diálogo aberto. O protótipo usa preenchimento estruturado: tarefa opcionalmente planejada, sessão de estudo planejada com matéria explícita ou obrigação a pagar/receber; a conta financeira será escolhida na baixa. Não interpreta livremente “pagar 45 amanhã”, inicia cronômetro ou registra execução por inferência. A futura interpretação semântica permanece subordinada a campos, ambiguidades e autonomia salva.
3. **Abertura e encerramento opcionais.** Percurso curto reutilizando prazos, próximas ações, agenda e acesso ao contexto do dia; pode ser ignorado sem bloquear uso. Ao encerrar, selecionar pendências explicitamente flexíveis e visualizar capacidade/conflitos antes de mover datas planejadas em lote. Preservar prazos e compromissos fixos, permitir desfazer e deixar explícito o que não coube. Não criar uma segunda lista de tarefas nem transferir tudo para amanhã. Saúde/humor continuam voluntários e fora da IA; reflexão guiada adicional permanece proposta.

Responsividade e explicação das ações já são requisitos: manter uma janela legível no celular e motivo/origem/desfazer acessíveis por toque e teclado. A barra XP por espaços foi solicitada e implementada nesta rodada. Encaixe de múltiplas janelas, modo foco e celebrações sonoras/táteis permanecem propostas secundárias. Se modo foco for adotado, não esconder erros de gravação, estado do cronômetro ou riscos existentes; som e eventual exceção urgente respeitam as preferências explícitas.

## Estados e recuperação

Estados operacionais são requisitos do produto. O protótipo demonstra cenário local e bloqueio de mutações offline; sessão real, sincronização e falhas remotas dependem da implementação futura.

| Estado | O que aparece | Ação disponível |
|---|---|---|
| Carregando | Estrutura estável e indicadores discretos; não mostrar zeros como resposta temporária | Aguardar sem salto do layout |
| Vazio | Mensagem específica por painel; uma ação de entrada | Nova tarefa ou Abrir Entrada; Projetos está em espaço próprio |
| Erro parcial | Só o painel afetado mostra falha e última atualização, quando conhecida | Tentar novamente; demais módulos funcionam |
| Sem conexão | Aviso claro; dados já disponíveis marcados como consulta | Não prometer gravação; edição offline fica fora do núcleo |
| Salvando | Controle correspondente ocupado, sem envio duplicado | Aguardar ou sair mantendo proteção contra perda |
| Conflito de edição | Comparar estado atual e alteração pretendida | Reaplicar campos escolhidos; nunca sobrescrever silenciosamente |
| Sessão expirada | Conteúdo privado oculto e formulário preservado apenas em memória segura | Autenticar novamente; salvar requer nova confirmação |
| IA indisponível | Sem bloqueio global; propostas por regras | Gerenciar manualmente; detalhe em preferências |
| Orçamento esgotado | Rotina normal; explicação discreta no painel de automação | Esperar ciclo ou ajustar política, sem compra automática |

## Design e movimento

Usar [[visual/Sistema visual]]: barra Luna azul, corpo creme, painéis claros e ícones coloridos com nomes. A Central pertence à mesma janela XP; navegar entre espaços não instancia outro aplicativo.

No desktop, duas colunas de conteúdo e navegação lateral dos sete módulos de Tarefas. Em telas estreitas: cabeçalho → abertura/encerramento → atenção → próxima ação → Hoje → contexto diário → prazos/agenda → revisão/automação. A faixa de módulos e o Iniciar mantêm a navegação acessível; barra inferior não cobre conteúdo nem teclado.

Hover revela possibilidade, foco mantém contorno, conclusão troca estado sem remover o contexto bruscamente. O diálogo de detalhe usa o movimento discreto do sistema visual; reduzir movimento remove deslocamento. Som de lembrete somente se ativado e testado por gesto explícito nas preferências; sem som decorativo, papel de parede animado, confete ou brilho permanente. Textos e controles continuam utilizáveis a 200% de zoom.

## Critérios de aceitação

1. Criar pelo D01 e concluir pelo D02 altera o mesmo item em Central, Execução, Projetos e Agenda, sem duplicação.
2. Na produção, reconectar consulta a fonte operacional; nenhum painel mostra “sincronizado” antes da confirmação real. No protótipo, recarregar reinicia os dados fictícios.
3. D04 não modifica prazo oficial. D13 não carrega religião, saúde ou finanças pessoais no âmbito profissional.
4. Datas de dia inteiro não mudam na conversão de fuso; tarefa em dois critérios é contada uma vez.
5. Central permanece utilizável sem IA e sem dados iniciais; recuperação de falhas remotas é requisito de produção.
6. Teclado alcança todos os controles em ordem, Escape fecha overlays e o foco retorna à origem.
7. Conteúdo cabe em celular sem sobreposição da barra inferior; animações respeitam movimento reduzido.
8. Prazo iminente aparece também fora da Central; trocar módulo não repete pop-up nem perde um rascunho. Conteúdo adicional só aparece quando solicitado.
9. D08 abre o espaço Projetos; D09/D10 pertencem à Rotina e D11 à Saúde. A Central não expõe painéis desses espaços, e seus vínculos preservam o âmbito.

## Núcleo e expansão

**Núcleo da Central:** captura, contagens compactas, tarefas do dia, próxima ação por regras, prazos confirmados, contexto/plano do dia, agenda de tarefas, links à revisão/automação e avisos globais. Projetos, Rotina e Saúde continuam no núcleo solicitado, em seus próprios espaços. **Evolução da Central:** personalização avançada, seletor de fixação e widgets adicionais. OpenAI depende da implementação de produção, com contrato em [[fluxos/Motor de IA]].
 
A revisão funcional inclui: plano não duplica tarefas ao aplicar duas vezes; ajustes preservam prazo e sessões marcadas; acompanhamento mantém um task_id aberto; texto ambíguo não vira compromisso. Cobertura efetiva deve ser conferida no protótipo, separada da implementação de produção.
