# Sistema visual — V1 Oficial

Atualizado: 2026-12-03. Contrato vigente para a reconstrução nativa; fundação implementada e verificada localmente.

O Motor de Interface é a base de toda a aplicação, incluindo navegação, formulários, tabelas, diálogos e onboarding. Não existe camada de correção sobre CSS/runtime legado. A aprovação visual anterior orienta a linguagem; não certifica nenhuma tela da V1.

| Elemento | Regra |
|---|---|
| Paleta | Centro de comando escuro (V1.1): fundo obsidiana `#080B11`, superfícies grafite `#0F141E`, barra lateral `#0B0F17`, tinta clara `#EEF2F8` e destaque esmeralda `#10B981`; acentos semânticos por módulo ativo (ciano `#38BDF8` para Estudos/Calendário, âmbar `#FBBF24` para Financeiro/Avisos, violeta `#A78BFA` para Pomodoro e Atena). Cores definidas apenas nos tokens, inclusive estados e gráficos. |
| Tipografia | Inter geométrica para títulos e interface; JetBrains Mono com tabular-nums para KPIs, números, metadados, códigos e datas. Fontes locais. |
| Superfície | Bordas finas de alto contraste sutil, raios 6/10/14 px e pílula, elevação em camadas com destaque superior discreto para cartões e menus flutuantes. |
| Ritmo | Espaçamento em múltiplos de 4 px; densidade padrão/compacta explícita; tabelas com alinhamento numérico consistente. |
| Ícones | Lucide, traço 1,5; tamanho proporcional, rótulo acessível e sem depender só de cor. |
| Movimento | Controles 150 ms ease-out; gráficos 200 ms; sem escala no hover e com movimento reduzido. |
| Primitivos | Surface, SectionHeader, DataGrid, StatBlock, TextField, TextAreaField, SelectField, CheckboxField, SwitchField, Button, DialogModal, Skeleton e EmptyState. |
| Gráficos | ImperadorChart encapsula ECharts; dados desconhecidos não viram zero; visualização tem alternativa tabular. |
| Atena | Mesmo padrão de superfícies/controles em chat, assistência e tour; processamento e erro visíveis. |
| PC | Teclado/mouse, foco visível, janela menor e zoom; não identificar celular pela largura. |

O portal mantém a identidade de cada ambiente; abrir um ambiente mostra seus módulos e um retorno claro. Estados carregando, vazio, indisponível, erro, aguardando confirmação e salvo são distintos. Interfaces não mostram dados fictícios como se fossem informações do proprietário.

O onboarding destaca o elemento sem transformar a tela em outra aplicação. Balão/painel, progresso “Passo n de 4”, ações Pausar/Retomar e mensagens usam os mesmos tokens e componentes. As regras de ancoragem, foco e confirmação estão exclusivamente em [Onboarding Atena](<Onboarding Atena.md>).

Os primitivos aprovados estão consolidados em `v1/packages/interface-engine`, sem importar arquivos antigos. Build bloqueia cores fora dos tokens, estilos inline, classes arbitrárias e imports transitivos externos à V1. O portal e o ciclo Projeto → Tarefa → Progresso estão disponíveis localmente para avaliar ergonomia. Provas e limites em docs/V1.md e v1/README.md.

## Controles e composição obrigatórios

Os sete controles de formulário/diálogo pertencem a `packages/interface-engine/controls`. Textos usam semântica HTML interna estilizada; seleção, checkbox, switch e diálogo usam Radix. Não há prop livre de cor, estilo ou classe nesses controles. Links com apresentação de ação usam Button asChild. Labels, descrições, erros, required, disabled, leitura, foco e referências do tour permanecem explícitos.

apps/web não pode declarar controles nativos, importar diretamente Radix/cmdk/Floating para criar controles paralelos, ou escapar por createElement/injeção HTML. O build verifica isso junto dos tokens e das fronteiras. HTML oculto gerado pelas bibliotecas para formulário/acessibilidade não é uma apresentação nativa concorrente.

SelectField usa superfície off-white elevada, borda fina, Inter, ChevronDown Lucide 1,5 e destaque verde-petróleo suave. Escape fecha o menu sem alterar a seleção; teclado e foco são preservados. Diálogos contêm o foco enquanto abertos, isolam a área externa e restauram seu estado anterior ao fechar. Aguardar uma escrita bloqueia o fechamento somente durante essa confirmação.

As páginas têm contêiner de até 1160 px centralizado no workspace. Salvamento ocupa espaço reservado junto ao indicador local na barra superior. Cards em preparação usam superfície/borda recuadas e não simulam disponibilidade. Filtros de projeto/situação e ações de progresso/conclusão na linha de Tarefas usam os mesmos controles do restante do aplicativo.

## Assistência contextual e atividade — implementadas localmente

O ambiente Atena oferece orientação determinística sobre o ciclo já implementado, com entrada no portal e na paleta. Não apresenta respostas pré-escritas como conversa generativa: identifica “Orientação local” e informa que a conversa com IA ainda não está ativa. Os tópicos explicam projeto, tarefa, progresso, autoria e recuperação; não preenchem campos nem executam comandos. O guia existente conserva seus próprios recibos e retomada.

“Ajuda da Atena”, na barra superior, abre DialogModal com orientação da tela atual, sem navegar, salvar ou perder o rascunho. Fechar devolve o foco ao acionador. O conteúdo é específico de Home, criação/detalhe de Projeto/Tarefa e Atividade; instruções de progresso não presumem execução. A orientação não depende de conexão externa nem chamada paga.

Atividade é uma visão transversal, acessível na navegação e pela paleta: Surface + SectionHeader + DataGrid, filtro compacto de origem (Todas/Você/Dot/Atena), horário local e acesso ao registro existente. Apresenta somente eventos confirmados, do âmbito atual, mais recentes primeiro; paginação por revisão evita duplicação com novas escritas. Os nomes são os atuais, não uma cópia histórica. Exclusões preservam o evento mínimo, sem recuperar conteúdo apagado nem oferecer link quebrado. Operação de agente não é prova de execução humana.

Estados: carregamento discreto; vazio específico do filtro; falha inicial com nova tentativa; falha ao paginar preserva o que já foi lido; atualização explícita quando há revisão mais recente; troca de âmbito/filtro cancela leituras antigas. O feed não é fila de aprovação e não apresenta tentativas rejeitadas como fatos salvos.

Aceite verificado: leitura sem escrita, autorização/âmbito, origem de servidor, paginação concorrente, retry sem duplicação, exclusão sem conteúdo residual, resposta atrasada de outro filtro, renovação de sessão, rascunho/foco preservados na ajuda, teclado, contraste e janelas PC. O feed traz vínculo/nome atuais na mesma transação da consulta, sem depender de uma lista antiga da interface. Código, provas e limites em docs/V1.md.

## Abas e quadro de execução

TabGroup é controle fechado do motor: setas/Home/End, foco, seleção, tabpanel associado e tokens. Todas/Avulsas/De projetos representam coleções; Lista/Quadro Kanban são botões com estado pressionado. Filtros pertencem às duas visões. Quadro usa superfícies discretas, três situações e ações explícitas por cartão; não há dependência de drag-and-drop. Em janela menor de PC, as colunas podem empilhar sem alterar dados. Vazio da coleção e vazio do filtro têm mensagens próprias e ação pertinente. Rascunho do avanço rápido permanece ao alternar visão ou ocultar a tarefa por filtro durante a mesma visita.
