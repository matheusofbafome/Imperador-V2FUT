---
tipo: design_funcional
modulo: projetos
estado: desenho_e_prototipo_local
atualizado: 2026-11-24
---

# Projetos

[[modulos/01 Dashboard|Dashboard]] · [[modulos/03 Tarefas|Tarefas]] · [[visual/Sistema visual|Sistema visual XP]]

Contrato do desenho completo. O protótipo local é uma demonstração parcial com dados sintéticos; a existência de um controle nesta nota não comprova persistência, sincronização ou implementação. A identidade XP aprovada permanece; as referências funcionais estão em [[fluxos/Referencias - tarefas e projetos]].

A organização do espaço, navegação e comportamentos demonstrados estão em [[sistemas/projetos/00 Sistema de projetos]]. Projetos possui Portfólio e Revisão globais; Resultado, Etapas e ações, Marcos, Relações e Referências pertencem ao detalhe. O quadro completo abre em Tarefas filtrado pelo mesmo projeto.

## Objetivo, entrada e saída

Transformar um objetivo em resultado esperado, marcos, tarefas e relações que expliquem o que falta fazer.
Entrada: navegação principal, cartão do Dashboard, busca, vínculo em tarefa ou comando “Novo projeto”.
Saída: projeto com identidade única, próximos passos claros e referências; criar projeto não comprova execução ou decisão externa.
Dois níveis de tela: catálogo de projetos e espaço do projeto selecionado. Voltar restaura filtros e posição do catálogo.
O piloto de formação usa estas mesmas funções; requisitos de idioma, duração e datas precisam de fonte e confirmação próprias.

## Composição desktop

1. Janela de trabalho com título “Projetos”, trilha de navegação e ações principais conforme [[visual/Sistema visual]].
2. Barra de ferramentas: Novo projeto, busca e Filtros; âmbito visível, área/status e Lista/Cartões dentro do painel de opções.
3. Catálogo central: nome, status e próximo marco. Resultado, contagens e bloqueios detalhados abrem ao selecionar.
4. Painel lateral opcional mostra a prévia do item selecionado; seleção simples não altera seu estado.
5. No detalhe, cabeçalho fixo contém nome, status, âmbito, Editar e menu de outras ações.
6. Abas visíveis: Resumo, Tarefas, Marcos, Dependências e Fontes. Tarefas usa Lista/Quadro comum; Cronograma é ação “Ver no calendário”, sem segunda agenda.
7. Resumo mostra objetivo em uma frase, próxima ação e próximo marco; critérios, descrição longa e contagens ficam em seções recolhíveis.
8. Dependências usa frases “Este projeto depende de…” e ação Vincular; mapa fica para expansão, com equivalente textual.
9. Barra inferior mostra estado de salvamento e atualização; progresso distingue tarefas concluídas de objetivo atingido.

Avisos globais de [[modulos/10 Notificacoes]] permanecem ativos neste espaço. Um marco rígido iminente pode chamar atenção sem mudar a aba; motivo/fonte completos abrem no detalhe. A cor do projeto não define prioridade. No catálogo, usar cor apenas em ícone/faixa curta, preservando fundo claro.

## Composição mobile

- Catálogo em coluna única, busca no topo e filtros em painel com quantidade de filtros ativos.
- Detalhe ocupa a tela, com voltar visível e abas roláveis; ações essenciais ficam acessíveis sem menu contextual obrigatório.
- Formulários e seleção de relações abrem em tela própria; cabeçalho conserva Cancelar e Salvar.
- Relações aparecem primeiro como lista; o mapa é opcional e nunca exige arrastar para descobrir um bloqueio.
- O estilo XP utiliza moldura, barras e ícones do sistema visual, mantendo alvos de toque atuais.

## Campos e validações

| Campo | Regra funcional | Feedback |
|---|---|---|
| Nome | Obrigatório, sem texto apenas em branco; nomes iguais são permitidos com aviso contextual | Erro junto ao campo; sugestão de conferir possível duplicata |
| Descrição e resultado esperado | Texto opcional; resultado descreve uma condição verificável | Exemplo fictício de preenchimento, sem criar conteúdo automaticamente |
| Âmbito e área | Âmbito pessoal/profissional obrigatório; área pertencente ao contexto escolhido | Mudança com vínculos existentes exige revisar compatibilidade |
| Status | Planejado, ativo, pausado, concluído ou arquivado | Mostrar consequência antes de concluir ou arquivar |
| Meta de conclusão | Data pessoal opcional, distinta de prazo oficial de marco | “Sem data definida” é estado válido |
| Pai principal | Nenhum ou um projeto do mesmo proprietário/âmbito | Recusar autorreferência e ciclo; mostrar caminho conflitante |
| Relação | Relacionado a, depende de ou projeto filho | “A depende de B” significa que B é pré-requisito de A |
| Marco | Título, prazo opcional, fonte/certeza e estado | Prazo ausente permanece desconhecido; conclusão admite evidência |
| Critérios de resultado | Condições verificáveis associadas ao objetivo; edição independente da porcentagem de tarefas | Mostrar o que permite declarar o resultado alcançado |
| Seção de trabalho | Nome e posição dentro do projeto; cada tarefa principal tem no máximo uma seção | Seção organiza conteúdo; não altera status, âmbito ou prazo |
| Preferência de apresentação | Vista, filtros e projeto fixado por proprietário/âmbito | Salvar apresentação não duplica o projeto |
| Regras do projeto | Preferências declarativas e observações, nunca código executável | Explicar quais preferências são aplicadas e quais são apenas contexto |

## Fluxo principal

1. P01 abre formulário vazio; mantém apenas o âmbito explicitamente selecionado na navegação.
2. Matheus informa nome, resultado e área; campos avançados ficam disponíveis sem impedir captura simples.
3. P02 valida, salva uma vez e abre a Resumo; duplo clique não cria outro registro.
4. P05 cria uma tarefa com projeto pré-selecionado, usando o formulário de [[modulos/03 Tarefas]].
5. P06 cria um marco; fonte, prazo e meta pessoal são mostrados separadamente.
6. P07 vincula um projeto existente ou inicia outro e volta ao seletor; nunca clona o escolhido.
7. A próxima ação mostra a tarefa aberta executável mais relevante; bloqueadas conservam explicação e acesso ao pré-requisito.
8. Conclusão do projeto é ação explícita: tarefas pendentes são apresentadas para decisão, sem fechamento em cascata.

## Controles e efeitos

| ID | Controle | Ação | Estado resultante | Módulos afetados |
|---|---|---|---|---|
| P01 | Novo projeto | Abrir criação | Rascunho não salvo | Projetos |
| P02 | Salvar projeto | Validar e persistir | Projeto salvo ou erros localizados | Projetos, Dashboard |
| P03 | Busca e filtros | Filtrar catálogo | Seleção preservada quando ainda visível | Projetos |
| P04 | Abrir / voltar | Navegar entre catálogo e detalhe | Contexto de navegação restaurável | Projetos |
| P05 | Adicionar tarefa | Criar tarefa vinculada | Um ID no projeto e lista global | Tarefas, Dashboard, Calendário |
| P06 | Novo / editar marco | Salvar marco e evidência | Marco aberto ou concluído explicitamente | Projetos, Calendário, Notificações |
| P07 | Vincular projeto | Escolher tipo e destino | Relação válida, sem ciclo | Projetos, Estudos, Finanças |
| P08 | Remover vínculo | Mostrar impacto e desvincular | Projetos preservados | Projetos, Dashboard |
| P09 | Pausar / retomar | Trocar status | Sem novas sugestões diárias deste projeto enquanto pausado | Projetos, Rotina, Dashboard |
| P10 | Concluir projeto | Revisar pendências e confirmar estado | Projeto concluído; tarefas mantidas | Projetos, Dashboard |
| P11 | Arquivar / restaurar | Ocultar das visões padrão ou restaurar | Dados e vínculos preservados | Projetos, Dashboard |
| P12 | Vincular fonte | Selecionar referência existente | Origem acessível no detalhe | Conhecimento e documentos |
| P13 | Por que está bloqueado? | Abrir cadeia de dependências | Explicação e atalho ao pré-requisito | Projetos, Tarefas |
| P14 | Editar objetivo | Alterar campos com versão atual | Atualização salva ou conflito | Projetos, IA em segundo plano |
| P15 | Lista / cartões / mapa | Trocar apresentação | Mesmos registros e filtros | Projetos |
| P16 | Fixar / desafixar projeto | Alterar preferência de destaque | Projeto visível no Dashboard conforme limite de painéis | Dashboard, Configurações |
| P17 | Criar / editar / ordenar seção | Organizar grupos de trabalho | Seções estáveis, sem status implícito | Projetos, Tarefas |
| P18 | Mover tarefa de seção | Alterar agrupamento no projeto principal | Mesmo task_id, status e datas preservados | Projetos, Tarefas |
| P19 | Tarefas: Lista / Quadro | Abrir vistas comuns filtradas por projeto | Mesma consulta e mesmas tarefas | Tarefas |
| P20 | Abrir cronograma / calendário | Ver marcos, prazos e blocos do projeto | Agenda filtrada, com retorno ao projeto | Calendário |
| P21 | Critério / evidência do marco | Registrar condição e referência de resultado | Marco explícito, sem concluir tarefas por inferência | Conhecimento, Calendário |
| P22 | Revisar impedimentos | Abrir atrasos, bloqueios e lacunas | Lista acionável com origem de cada item | Dashboard, Tarefas |
| P23 | Criar a partir de estrutura | Revisar modelo e escolher itens | Novo projeto/IDs; nenhum prazo real herdado implicitamente | Projetos, Tarefas |
| P24 | Revisão do portfólio | Enumerar critérios ausentes, próximas ações indisponíveis e dependências | Regras locais, acesso ao projeto responsável | Projetos, Tarefas |
| P25 | Confirmar conclusão com pendências | Verificar critério, registrar evidência e reconhecer pendências atuais | Projeto concluído; tarefas, marcos e dependências conservam estados | Projetos |
| P26 | Abrir quadro em Tarefas | Navegar com filtro do projeto | Mesmos IDs, sem segunda fonte operacional | Tarefas |

## Espaço do projeto: funções detalhadas

| Submódulo | Conteúdo e ação principal | Fonte responsável |
|---|---|---|
| Resumo | Resultado curto, próxima ação e próximo marco; critérios/impedimentos por expansão | Projeto e consultas dos registros vinculados |
| Tarefas | Lista/Quadro, criação rápida e filtros recolhidos; seções e detalhe abrem sob demanda | [[modulos/03 Tarefas]] |
| Marcos e entregáveis | Data quando conhecida, critério de aceitação, tarefas de apoio e evidências | Registro de marco; evidências por ID de fonte |
| Dependências | Pai/filhos, depende de e relacionado a; direção legível e origem do bloqueio | Relações validadas pelo backend |
| Cronograma | Blocos de execução, prazos e marcos; tarefas sem data em grupo lateral próprio | [[modulos/04 Calendario]], sem segunda agenda |
| Fontes | Documentos e trechos relevantes, estado documental, atualização e vínculos | [[modulos/06 Conhecimento e documentos]] |

### Criar e organizar o trabalho

1. Abrir P01; definir nome, âmbito e resultado; datas e evidências continuam opcionais enquanto desconhecidas.
2. Salvar P02; o projeto vazio apresenta Criar tarefa, Criar marco e Vincular projeto como entradas independentes.
3. P17 cria seções como “Preparação” e “Entrega” em um exemplo fictício; seções não são colunas de status.
4. P05 adiciona tarefa à seção escolhida e ao projeto; status inicial é explícito e todos os demais campos usam o contrato comum.
5. P19 alterna Lista/Quadro sem reiniciar filtros; mover cartão muda o campo do agrupamento, nunca cria nova tarefa.
6. P18 move uma tarefa entre seções; ao excluir uma seção, revisar transferência para outra ou para “Sem seção”, sem apagar tarefas.
7. Tarefas apenas relacionadas a este projeto aparecem no grupo “Vinculadas”; mudar seu projeto principal exige ação própria no editor.
8. P16 fixa o projeto no Dashboard; não altera sua prioridade, status nem a ordem de dependências.

### Conduzir um marco e concluir o projeto

1. P06 cria marco com título e condição de resultado; prazo e fonte são preenchidos quando existentes.
2. P21 vincula tarefas de apoio e evidência; o mesmo documento continua sendo uma fonte única.
3. Abrir marco mostra pendências, critério e prazo; todas as tarefas concluídas não comprovam automaticamente o entregável.
4. Concluir marco é decisão explícita; se faltar evidência, o estado distingue conclusão relatada de comprovada.
5. P22 lista motivos concretos de atenção: prazo vencido, pré-requisito aberto, ausência de próxima ação ou dado necessário desconhecido.
6. Abrir cada impedimento leva ao registro que pode resolvê-lo; o projeto não recebe um “risco de IA” opaco.
7. P10 mostra critérios e tarefas ainda abertas antes de concluir; confirmar não cancela nem conclui essas tarefas.
8. Ao arquivar/restaurar, conservar o status anterior aplicável e mostrar o efeito de visibilidade; prazos das tarefas não somem em cascata.

### Cronograma e relações

- P20 usa os blocos já planejados e os prazos confirmados; ausência de datas aparece como lacuna, sem barras de duração inventada.
- Selecionar um marco abre seu detalhe no projeto; selecionar tarefa ou bloco segue o destino definido em [[modulos/04 Calendario]].
- Dependências são exibidas com frase completa e direção; a ordem visual de uma seção não cria pré-requisito.
- Adicionar relação passa por prévia de impacto e validação de ciclo; se o alvo mudar durante a edição, recarregar a relação antes de salvar.
- Replanejar um bloco não muda automaticamente datas rígidas nem desloca todos os dependentes; mostrar conflitos e decidir cada mudança.
- Um caminho crítico calculado só será oferecido com contratos de duração/dependência completos; a tela inicial mostra bloqueios verificáveis.

### Modelos e progresso

- P23 copia somente a estrutura selecionada: nomes de seções, critérios e modelos de tarefas; novos IDs e status abertos são explícitos.
- Datas oficiais, conclusões, evidências pessoais, automações e vínculos externos não são herdados como fatos; a prévia mostra o que será reaproveitado.
- Progresso operacional = tarefas concluídas dividido pelas tarefas não canceladas/não arquivadas do recorte, com números visíveis.
- Subtarefas aparecem uma vez no cálculo; o usuário pode alternar recorte de tarefas principais/todas, sempre com denominador rotulado.
- Progresso de marcos é separado; resultado do projeto é confirmado pelos critérios, sem inferência por porcentagem.
- Seção vazia, projeto sem datas e marco sem documento são estados válidos; cada qual oferece uma ação específica sem criar obrigações artificiais.

## Sincronização e automação

- Relações guardam IDs; alterar nome ou status não exige recriar cartões, tarefas ou vínculos.
- Progresso mostra contagem com denominador explícito; não mistura tarefas canceladas/arquivadas com trabalho realizado.
- Arquivar ou pausar não remove prazos rígidos de tarefas; o impacto aparece no diálogo e avisos relevantes continuam acessíveis.
- Fontes e cenários pertencem a [[modulos/06 Conhecimento e documentos]], [[modulos/07 Estudos]] e [[modulos/08 Financas]]; aqui aparecem referências, não cópias editáveis.
- OpenAI pode sugerir uma próxima ação ou relação, com motivo e origem; não confirma ingresso, inventa requisitos nem altera meta manual silenciosamente.
- Sugestões respeitam o teto compartilhado de US$ 15/mês e as permissões de [[modulos/11 Configuracoes]]. Indisponibilidade da Atena suspende novas automações; listas, marcos, edição manual e avisos existentes permanecem acessíveis.
- Só mudanças relevantes persistidas (prazo, estado, dependência ou fonte autorizada) alimentam a revisão contextual agrupada. Abrir aba, digitar rascunho e navegar não enviam contexto à OpenAI.

## Estados e recuperação

| Estado | Comportamento da tela |
|---|---|
| Carregando | Moldura estável, placeholders de linhas e cabeçalho; não mostrar zero antes da resposta |
| Vazio | Diferenciar nenhum projeto de nenhum resultado dos filtros; oferecer Criar ou Limpar filtros |
| Erro | Conservar rascunho em memória e filtros; explicar ação falha e oferecer Tentar novamente |
| Offline | Mostrar apenas dados já carregados com indicador; bloquear gravação com explicação, sem alegar sincronização |
| Conflito | Comparar versão atual e rascunho por campo; escolher reaplicar ou descartar, sem sobrescrever silenciosamente |
| Sem acesso / removido | Fechar detalhes sensíveis, explicar indisponibilidade e voltar ao catálogo |

## Aceitação e sequência

- Criar projeto, adicionar tarefa, vincular pré-requisito e voltar ao Dashboard conserva os mesmos registros e efeitos.
- Tentativa de ciclo é recusada sem perder formulário; concluir pré-requisito desbloqueia, sem concluir o dependente.
- Arquivar preserva tarefas/fontes; restaurar devolve o projeto sem duplicação; ações funcionam por teclado e toque.
- P17/P18 não mudam status ou prazo; apagar seção transfere seus itens após revisão, sem apagá-los.
- Lista e Quadro do projeto concordam com Tarefas; filtros/ordenação são apresentação, e nenhum vínculo duplica contagens.
- Concluir marco/projeto mantém pendências explícitas; P20 abre a origem correta de cada item e permite voltar ao contexto anterior.
- P25 não é uma troca simples de status: exige critério/evidência e reconhecimento de pendências. Versão desatualizada invalida a confirmação; não há cascata sobre tarefas, marcos, finanças ou estudos.
- No protótipo, arquivo/restauro conserva o estado do projeto e marcos continuam no calendário; edição estrutural exige restaurar. P24 usa regras determinísticas, sem OpenAI.
- Núcleo de produção: catálogo compacto, Resumo, Tarefas em Lista/Quadro, marcos, dependências textuais, fontes e alertas globais. Seções/critério continuam disponíveis no detalhe, sem poluir o resumo; implementação/testes ainda necessários.
- Expansão de produção: mapa interativo, modelos reutilizáveis e planejamento temporal avançado. O protótipo deve identificar quais dessas interações demonstra em dados sintéticos.

## Contexto e datas na V1 em revisão

A navegação contextual e a meta com precisão mês/dia/ano estão definidas em [[../sistemas/projetos/00 Sistema de projetos]]. O detalhe usa uma única navegação à esquerda, preservada entre espaços. Criar tarefa na etapa abre o editor progressivo; estudos recorrentes seguem [[../sistemas/estudos/00 Sistema de estudos#Da etapa à prática recorrente]], com entidades únicas. Exceções de meta exigem motivo e permanecem vinculadas às datas revisadas.
