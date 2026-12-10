---
tipo: sistema_funcional
estado: desenho_e_prototipo_local
atualizado: 2026-11-24
---

# Sistema de Projetos

[[modulos/02 Projetos|Campos e controles]] · [[sistemas/tarefas/00 Sistema de tarefas|Tarefas]] · [[sistemas/conhecimento/00 Sistema de conhecimento|Conhecimento]] · [[visual/Sistema visual|Identidade XP]]

Projetos transforma objetivos em resultados verificáveis, com etapas, marcos, ações e referências. É um espaço próprio; não é uma aba interna do sistema Tarefas.
Esta definição orienta a V1 em revisão em `frontend/`, com persistência autorizada pelo backend. A demonstração original em `design/prototipo/` permanece separada, com dados fictícios em memória. OpenAI continua desconectada.

## Módulos e navegação

| Módulo | Pergunta atendida | Operações locais |
|---|---|---|
| Portfólio | Quais projetos estão em movimento? | Buscar nome/resultado; filtrar ativos, concluídos e arquivados; criar e abrir |
| Revisão | O que precisa de uma decisão? | Identificar critério ausente, falta de próxima ação executável, dependência e marco com data passada |
| Resultado | O que este projeto deve entregar? | Editar resultado/critério/contexto/meta; ver próxima ação, conexões e estado |
| Etapas e ações | Como o trabalho se organiza? | Criar/editar etapa, criar tarefa na etapa, mover itens ao remover etapa, abrir quadro comum |
| Marcos | Como reconhecer uma entrega? | Nome, data opcional, critério, evidência e conclusão explícita |
| Relações | O que depende do quê? | Hierarquia, pré-requisito e relação informativa; remover vínculo sem apagar projetos |
| Referências | De onde vêm contexto e requisitos? | Vincular fontes existentes e abrir leitor com origem |

Portfólio e Revisão são globais. Ao abrir projeto, a navegação esquerda mostra nome, meta, seus submódulos e **Todos os projetos** para retornar; não há uma segunda faixa de abas no corpo. Barra XP conserva o projeto/submódulo ao trocar de sistema, mantendo o âmbito separado.
Revisão funciona mesmo sem projeto selecionado. “Abrir quadro em Tarefas” muda de espaço com o filtro do mesmo projeto; não clona ações nem mantém um quadro concorrente.
Os vínculos de matérias e lançamentos abrem suas entidades específicas. Valores e horas não são somados pelo número de projetos relacionados.

## Resultado e conclusão

1. Criar exige nome, resultado e área explícita. Critério e meta de data podem ser preenchidos depois; data ausente permanece ausente.
2. Estados de preparação são Planejado, Ativo e Pausado. Editar o formulário não permite concluir por troca simples de opção.
3. “Revisar conclusão” apresenta o critério e as quantidades atuais de tarefas, marcos e pré-requisitos abertos.
4. Concluir exige critério definido, declaração de verificação e evidência ou justificativa explícita.
5. Havendo pendências, o usuário precisa reconhecê-las. A confirmação registra o retrato das pendências; elas continuam abertas.
6. Mudança nos registros envolvidos invalida a confirmação já aberta. O usuário revisa novamente antes de aplicar.
7. Reabrir volta o projeto a Ativo, mantendo evidência anterior identificada e sem reabrir tarefas ou marcos.

A decisão humana pode encerrar o projeto com pendências reconhecidas. Isso não comprova ingresso, envio, pagamento, domínio de habilidade ou validade de documento.

## Etapas, tarefas e progresso

- Etapa é organização dentro do projeto; não equivale a status, dependência ou marco concluído.
- Criar tarefa usa o editor comum progressivo com projeto/etapa e A fazer preenchidos. A flag de estudos pode abrir o fluxo [[../estudos/00 Sistema de estudos|matéria → programa → prática]], mantendo o mesmo ID em lista, quadro e calendário.
- A lista do projeto preserva tarefas canceladas e arquivadas com seus estados legíveis. O usuário abre o registro para decisões sobre a tarefa.
- Canceladas, arquivadas, concluídas, aguardando e bloqueadas não são oferecidas como próxima ação executável.
- A contagem de progresso considera ações principais válidas. Subtarefas ligadas a uma ação visível não somam outra vez; canceladas/arquivadas não contam como realizadas.
- A contagem não conclui o projeto, nem comprova percentual de domínio ou cumprimento de objetivo.
- Remover etapa exige destino; suas tarefas mudam apenas de seção. IDs, status e prazos permanecem.
- O quadro completo pertence a Tarefas. Seu atalho abre o projeto filtrado, preservando os registros operacionais.

## Marcos e relações

Marco tem título, data opcional, critério e evidência. Marcar concluído exige critério e evidência; passar da data não conclui nem reprova a entrega.
O calendário continua projetando o marco existente. Abrir o evento usa o editor do mesmo marco e respeita o estado do projeto.
Hierarquia `parent_of` organiza projetos. Dependência `depends_on` determina um pré-requisito. Relação `related_to` apenas informa conexão.
Auto-relação, ciclos na hierarquia/dependência e relação informativa inversa duplicada são recusados. Relações nunca atravessam o limite pessoal/profissional.
Estudos e projetos pessoais podem se relacionar no âmbito pessoal; abrir uma conexão pessoal a partir do filtro Estudos ajusta o filtro, mantendo esse âmbito.

## Arquivo e restauração

Arquivar pede confirmação do impacto e mantém o estado anterior do projeto. Tarefas, marcos, avisos, fontes, títulos e sessões conservam seus próprios estados.
Projeto arquivado continua consultável no filtro específico. Edição estrutural e novos marcos/etapas pelo espaço do projeto exigem restauração.
Marcos existentes continuam no calendário; arquivar não altera datas nem suspende implicitamente avisos de tarefas abertas.
Restaurar reutiliza o mesmo objeto e ID, incluindo referências e estado anterior. Não recria entidades vinculadas.

## Revisão e inteligência

A revisão local enumera lacunas por regras visíveis e abre o projeto responsável. Ausência de data não recebe prazo inventado; prioridade humana permanece intacta.
A Assistência local de Tarefas pode propor uma próxima ação com projeto como referência, mas não administra resultados, critérios ou progresso aqui.
Atena usa exclusivamente OpenAI, sob permissões por contexto e teto compartilhado de US$ 15/mês. O desenho inclui sugestões de preenchimento, próximos passos e conversa direcionada opcional conforme [[../../fluxos/Preenchimento assistido]]. A revisão do protótipo não usa modelo nem interpreta semanticamente documentos; isso não comprova implementação ou ativação de produção.

## Estados e limites

- Vazio: catálogo sem projetos difere de busca sem correspondência; critério e próxima ação ausentes aparecem como lacunas.
- Offline: consulta dos dados já carregados; handlers e formulários bloqueiam mutação, conservando rascunho.
- Conflito na V1: versão desatualizada é recusada; o gateway restaura o estado confirmado e informa a revisão necessária.
- Sem acesso: o projeto incompatível não é exibido nem editado. Isso é isolamento local; não comprova segurança de produção.
- Carregando/erro: conservar moldura e rascunho; sucesso de gravação depende do recibo do backend.

## Aceite local e produção

Testes locais cobrem formulário de criação, versões, confirmação com pendências, arquivo/restauro, próximo passo, progresso, etapas, marcos, ciclos, referências, escopo, offline e escape de texto.
O teste automático não substitui verificação de navegação e responsividade em navegador; a cobertura observada fica em [[visual/Cobertura do desenho]].
A V1 preserva calendário e vínculos por ID com autorização e gravação transacional no backend; a avaliação em prévia antecede a promoção da versão.
Modelos reutilizáveis e mapa gráfico de relações continuam desenho futuro. Não são controles ativos ou capacidades já entregues pelo protótipo.

## Meta com precisão e exceções

A meta aceita ausência, dia, mês ou ano. Escolher setembro de um ano conserva o mês; não transforma isso silenciosamente em um prazo oficial no último dia. A comparação usa o limite desse período apenas para revisão.

Alterar a data ou o projeto da tarefa, a data do marco ou o fim do programa para além da meta abre aviso imediato no próprio formulário, antes de salvar e sem apagar o rascunho. É possível ajustar as datas ou confirmar a exceção com motivo. O motivo e a confirmação acompanham o registro; mudar as datas/meta exige nova confirmação, enquanto editar só o título não a invalida.

Mudar a meta do projeto não exige aprovar todos os registros antigos para conseguir salvar. O painel de revisão apresenta os itens afetados e abre cada origem. Datas passadas e ações abertas sinalizam necessidade de decisão, sem afirmar que o objetivo se tornou inviável. Vencimentos financeiros conservam sua semântica própria.
