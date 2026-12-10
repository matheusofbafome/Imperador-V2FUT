---
tipo: referencia_de_design
estado: decisoes_funcionais_para_implementacao
atualizado: 2026-11-24
---

# Referências — tarefas e projetos

Leituras oficiais usadas para [[modulos/01 Dashboard]], [[modulos/02 Projetos]], [[modulos/03 Tarefas]], [[modulos/04 Calendario]] e [[modulos/10 Notificacoes]]. A identidade Windows XP já aprovada permanece em [[visual/Sistema visual]]. As referências orientam comportamento; as regras abaixo são decisões próprias para o Gerenciador Neural.

## Fontes consultadas

| Fonte oficial | Fato observado na documentação | Aplicação selecionada |
|---|---|---|
| [Trello — mover cartões e listas](https://support.atlassian.com/trello/docs/moving-cards-or-lists/) | Cartões podem mudar de posição/lista por arraste e por comando de menu. Há seleção de vários cartões e ações sobre a seleção. | Quadro com alternativa “Mover para…”, posições visíveis e operações selecionadas, sem exigir gesto. |
| [ClickUp — prioridades de tarefas](https://help.clickup.com/hc/en-us/articles/6304483666199-Set-task-Priorities) | Quatro níveis de prioridade, edição por modal/lista/quadro e agrupamento/ordenação por prioridade. | Mesma prioridade editável em todas as vistas; adicionar estado explícito Sem prioridade e preservar autoria manual. |
| [Asana — planejamento com prazo](https://help.asana.com/s/article/plan-and-execute-projects-with-timeline) | Vistas temporais mostram tarefas, dependências e marcos; mudanças em uma vista atualizam os detalhes comuns. Calendário mostra prazos; itens sem datas não aparecem na linha temporal. | Projeções do mesmo registro, dependências legíveis, marcos com evidência e grupo próprio para trabalho ainda sem data. |

### Revisão de foco, calendário e avisos — 24/11/2026

| Fonte oficial | Fato verificado | Decisão própria para a primeira versão |
|---|---|---|
| [Google Calendar — cores e densidade](https://support.google.com/calendar/answer/15619910?hl=en) | Oferece conjuntos com texto branco ou preto e densidade responsiva/confortável/compacta no computador. | Fundos claros com texto escuro, cor por tipo e rótulo; detalhe abre sob demanda. Não copiar paleta/produto integralmente. |
| [Todoist — visão Hoje](https://www.todoist.com/help/todoist/get-started/plan-your-day-with-the-today-view-UVUXaiSs) | Reúne tarefas datadas do dia entre projetos, com priorização e blocos de tempo. | Hoje concentra próxima ação, tarefas e agenda; limite de cinco linhas é decisão nossa, com acesso ao restante. |
| [Todoist — Próximas](https://www.todoist.com/help/todoist/get-started/plan-your-week-with-the-upcoming-view-OKOg1mR8) | Organiza tarefas futuras por período e permite replanejar; alguns layouts dependem de plano pago no produto de referência. | Separar olhar diário e planejamento futuro; nenhum pagamento/integração Todoist é necessário para nosso desenho. |
| [MDN — Notifications API](https://developer.mozilla.org/en-US/docs/Web/API/Notifications_API) | Notificação do sistema depende de permissão, contexto seguro e suporte; pedido deve decorrer de gesto. Há notificações persistentes via service worker. | Aviso interno global primeiro; não solicitar permissão automaticamente nem prometer entrega com app fechado. |
| [MDN — autoplay](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay) | Áudio programático está sujeito a políticas de autoplay; reprodução pode ser recusada. | Som opt-in com controle/teste por gesto; falha preserva alerta visual e não dispara tentativas em loop. |
| [MDN — visibilidade da página](https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API) | Navegadores limitam timers em abas inativas; visibilidade pode ser observada por eventos. | Timer de foreground no protótipo e revisão ao voltar; agendamento de produção no backend persistente. |
| [WAI-ARIA — alert](https://www.w3.org/WAI/ARIA/apg/patterns/alert/) | Alerta importante pode ser anunciado sem mudar foco; repetição excessiva e desaparecimento automático prejudicam uso. | Urgente não modal e persistente até recolher/agir, com dedup; role alert no anúncio, controles acessíveis ao lado. |

As referências foram consultadas em 24/11/2026. Esta nota não infere disponibilidade comercial, preços ou licenças a partir das funcionalidades mostradas. A aplicação será própria; dados, identidade visual e permissões seguem seus contratos locais.

## Decisões derivadas para este produto

| ID | Decisão | Justificativa funcional | Controle responsável |
|---|---|---|---|
| REF01 | Lista e Quadro compartilham IDs, filtros e editor | Evitar versões divergentes da mesma tarefa | T03, T19; P19 |
| REF02 | Coluna padrão representa status; prioridade e bloqueio permanecem independentes | Mover cartão precisa ter um efeito claro e verificável | T20–T22 |
| REF03 | Prioridade manual explícita vence a sugestão da IA | Preservar decisão humana e explicar ordenação | T09, T17 |
| REF04 | Gesto tem alternativa por menu/teclado/toque e recuperação de erro | A ação deve funcionar sem depender de precisão de arraste | T20, T21; C09 |
| REF05 | Seções de projeto organizam trabalho, sem criar outro status | Permitir fases/assuntos com tarefas em etapas diferentes | P17, P18 |
| REF06 | Checklist simples pode virar subtarefa idempotente | Ação que ganha prazo/dependência precisa de identidade própria | T24, T25 |
| REF07 | Marco exige critério e conclusão explícita | Contagem de tarefas não comprova entrega ou resultado | P06, P21 |
| REF08 | Cronograma usa prazos/blocos existentes; duração desconhecida permanece desconhecida | Evitar desenho de tempo sem evidência | P20; C07, C18 |
| REF09 | Clique no calendário abre entidade de origem, com retorno ao recorte | Resolver o que o usuário viu sem procurar o item novamente | C17–C20 |
| REF10 | Modelo duplica estrutura escolhida, com novos IDs e sem fatos herdados | Reutilizar organização sem transformar exemplos em obrigações reais | P23 |
| REF11 | Hoje exibe próxima ação, tarefas e agenda; informação secundária abre no detalhe | Reduzir leitura obrigatória antes de agir | D01–D08; sistema visual |
| REF12 | Calendário usa cor de tipo + rótulo; urgente usa vermelho claro e texto quase preto | Leitura rápida sem depender só de cor ou confundir tipo com prioridade | C04, C17; N10–N11 |
| REF13 | Aviso global determinístico, todos não modais e urgente destacado uma vez | Alertar em qualquer módulo sem interromper continuamente | N01–N11 |
| REF14 | Som por gesto, silêncio e dedup; sistema operacional é canal separado | Respeitar controles e limites reais do navegador | G11, G12; N08 |
| REF15 | IA diária/eventos relevantes após salvar, contexto mínimo e agrupado | Dar contexto útil sem vigilância ou chamada por clique | IA01–IA07 |

REF01–REF15 são adaptações deliberadas, não afirmações de equivalência integral com os produtos consultados. Prioridade não altera prazo; posição não altera importância; concluir uma tarefa não conclui o projeto automaticamente.

A janela de iminência de 60 minutos, o agrupamento de eventos de IA em 60 segundos e o limite visual de cinco tarefas são propostas deste produto, não recomendações atribuídas às fontes. Ajustar por uso observado, sem acrescentar controles desnecessários. URGENTE manual destaca a tarefa; só prazo rígido confirmado gera alerta temporal urgente.

## Contratos adicionais a consolidar na implementação

- Tarefa: pai opcional, relação de subtarefa, seção do projeto principal e prioridade com origem manual/sugerida.
- Apresentação: vista salva por proprietário/âmbito, filtros, agrupamento, ordenação e posição manual por vista/coluna.
- Projeto: seções ordenadas, critérios do resultado, tarefas de apoio ao marco e estado anterior necessário à restauração.
- Calendário: origem tipada/ID e ocorrência/bloco selecionado, além de contexto transitório de retorno; navegação não confere permissão.
- Modelos: estrutura selecionada e mapa de novos IDs, sem reutilizar identidade operacional dos exemplos.
- Aviso: leitura, apresentação e entrega independentes; chave lógica/versão para dedup, silêncio, adiamento e retorno de foco. IA não é o relógio do aviso.

Esses detalhes pertencem aos módulos responsáveis e aos contratos centrais. A existência desta referência não demonstra cobertura no runtime ou no backend. Esta pesquisa não altera contas, integrações externas ou consumo de API.

## Critérios para implementação completa

Alguns passos abaixo permanecem apenas desenhados. Para experimentar somente controles ativos da simulação, seguir [[Roteiro de avaliacao]].

1. Criar tarefa sintética no projeto Órbita; abrir a mesma tarefa na lista e no Quadro.
2. Definir prioridade Alta, mover para Em andamento e conferir os mesmos campos no editor.
3. Criar checklist e converter um item em subtarefa; verificar ausência de obrigação duplicada.
4. Criar um bloco e um prazo diferentes; clicar cada um no calendário e conferir registro/bloco de origem.
5. Editar na origem, voltar ao mesmo período e observar atualização; comparar com um item sem origem disponível.
6. Criar seção/marco, vincular tarefas e conferir que seu status não é concluído por inferência.
7. Enquanto outro módulo/rascunho está aberto, verificar aviso comum sem foco e urgente elegível sem tomar foco ou perder conteúdo; trocar tela não duplica.
8. Adiar conserva prazo; dispensar conserva tarefa; silêncio e falha de som mantêm central; voltar de aba oculta reconfere o estado atual.
9. Classificar resultados como Demonstrado no protótipo, Apenas desenhado ou Falhou; simulação não é prova de persistência, permissões, OpenAI, jobs reais ou entrega remota.

O protótipo de design permanece local e fictício. A V1 persistente em `frontend/` exige validação própria; consultar [[../../docs/PRIMEIRA_VERSAO]] para o estado de liberação. Os percursos desta nota são critérios, não declarações de implementação.

## Núcleo revisto: captura, projeto e meta

| Fonte oficial reconferida | Comportamento observado | Adaptação própria |
|---|---|---|
| [Todoist — data e hora](https://www.todoist.com/help/todoist/features/schedule-a-date-and-time-for-your-todoist-tasks-q7VobO) | Data de execução e deadline são distintos; uma recorrência pode manter limite final separado. | Plano flexível, prazo confirmado e meta do projeto continuam campos diferentes. |
| [Todoist — recorrências](https://www.todoist.com/help/todoist/features/introduction-to-recurring-dates-YUYVJJAV) | Frequência e período reduzem cadastro manual. | Programa de estudo gera ocorrências identificáveis e conserva histórico. |
| [OpenProject — espaço do projeto](https://www.openproject.org/docs/user-guide/projects/project-home/) | Projeto reúne atributos, visão geral, status e painéis no próprio contexto. | Navegação interna persistente, separada da troca global de subsistemas. |
| [OpenProject — relações/hierarquias](https://www.openproject.org/docs/user-guide/work-packages/work-package-relations-hierarchies/) | Distingue relações, bloqueios, predecessores e filhos; permite criar filho no contexto do pai. | Criar tarefa na etapa já preenche projeto/etapa; relação informativa não bloqueia. |
| [OpenProject — Gantt](https://www.openproject.org/docs/user-guide/gantt-chart/) | Programação manual sinaliza filhos fora da janela do pai; programação automática tem regras diferentes. | Sinalizar divergência de meta sem deslocar prazos silenciosamente; não exigir Gantt completo. |

Três prioridades de **Tarefas**: captura curta com opções progressivas; datas com significado explícito; registro único entre quadro/lista/projeto/agenda. Três de **Projetos**: espaço contextual reconhecível; etapa → tarefa sem redigitar vínculos; meta com precisão e aviso no momento da mudança.

| ID | Critério mínimo verificável |
|---|---|
| REF16 | Projeto mostra seu nome e submódulos durante a navegação. Voltar ao portfólio é explícito; trocar subsistema não mistura menus. |
| REF17 | Na etapa “Idioma”, Nova tarefa já traz projeto/etapa; revisar o vínculo antes de salvar não cria outro registro. |
| REF18 | Captura começa por título/contexto. Flags Estudos, acompanhamento ou planejamento revelam só campos pertinentes e preservam rascunho. |
| REF19 | Meta aceita dia, mês ou ano. Setembro/2027 é mês, não prazo inventado em 30/09; comparação usa o intervalo da precisão escolhida. |
| REF20 | Data após a meta mostra motivo antes de salvar, com Replanejar/Continuar. Continuar vale para aquela mudança; não altera prazo nem esconde riscos futuros. |
| REF21 | Sem dados suficientes: Sem data/A revisar. Não estimar sucesso, proficiência ou atraso somente por quantidade de tarefas. |
| REF22 | Flag Estudos mantém a tarefa e vincula programa/matéria; execução recorrente tem identidade própria. Concluir tarefa não inventa sessão nem certifica meta. |

Aviso por meta é contextual. Urgência temporal continua reservada a prazo rígido confirmado elegível; plano antigo pede replanejamento. Para recorrência, consultar [[Referencias - estudos e cotidiano]]. Avaliação: projeto sintético com meta mensal → etapa → tarefa → data posterior → aviso → continuar/ajustar → mesmo registro no quadro/calendário. Repetir sem flag Estudos: a tarefa simples deve continuar curta.

## Repositórios indicados por Matheus

Verificação em 24/11/2026: arquivos de licença, manifests, política de segurança, árvore pública e metadados da API GitHub. Data abaixo é último push observado, não prova de release, qualidade ou atendimento a vulnerabilidades. Nenhum repositório foi instalado ou executado.

| Repositório oficial | Licença/atividade observadas | Stack conferida e decisão |
|---|---|---|
| [Plane](https://github.com/makeplane/plane) | AGPLv3; push 24/11/2026; política de divulgação privada. | React/React Router; API Python/Django, Postgres, Redis e Celery. Referência para projeto, módulos e vistas; não é um esqueleto Supabase intercambiável. |
| [Super Productivity](https://github.com/super-productivity/super-productivity) | MIT; push 24/11/2026; política de segurança explícita sem garantia. O endereço johannesjo redireciona para esta organização. | Angular/NgRx, Electron/Capacitor. Melhor referência pessoal para dia/tarefas/tempo; considerar algoritmos isolados com licença, não importar a aplicação inteira. |
| [Vikunja](https://github.com/go-vikunja/vikunja) | AGPLv3; push 24/11/2026; política descreve autenticação, permissões e ameaças. | API Go e frontend Vue. Referência de captura, vistas, relações e recorrência; requer arquitetura própria, não plug-in do nosso backend. |
| [Focalboard](https://github.com/mattermost-community/focalboard) | README declara sem manutenção; push 18/05/2026, embora não arquivado. Licenciamento misto, detalhado abaixo. | React 17 e servidor Go. Usar somente referência funcional de quadros/propriedades; não escolher como base de produção. |
| [qhoncheh/supabase-task-manager](https://github.com/qhoncheh/supabase-task-manager) | Sem licença identificada na árvore consultada/API; push 01/06/2026. | Next 16, React 19, Supabase JS 2, Tailwind 4. Exemplo pequeno de CRUD/Auth; não cobre nosso domínio. |
| [Hauh4444/task-management](https://github.com/Hauh4444/task-management) | Sem licença identificada na árvore consultada/API; push 28/10/2025. | Vite 5, React 18, Supabase JS 2, Radix/shadcn/Tailwind. Referência de formulário/filtros, não base aprovada. |
| [joangavelan/donet](https://github.com/joangavelan/donet) | Sem licença identificada na árvore consultada/API; push 06/01/2023. | Vite 4, React 18, Chakra, React Query e Supabase JS 2. Observar fluxo/validação; dependências e manutenção exigiriam trabalho próprio. |

### Evidência técnica e limites da avaliação

- Plane: [licença](https://github.com/makeplane/plane/blob/preview/LICENSE.txt), [web manifest](https://github.com/makeplane/plane/blob/preview/apps/web/package.json), [API manifest](https://github.com/makeplane/plane/blob/preview/apps/api/pyproject.toml), [segurança](https://github.com/makeplane/plane/blob/preview/SECURITY.md).
- Super Productivity: [MIT](https://github.com/super-productivity/super-productivity/blob/master/LICENSE), [manifest](https://github.com/super-productivity/super-productivity/blob/master/package.json), [segurança](https://github.com/super-productivity/super-productivity/blob/master/SECURITY.md). Offline é capacidade declarada desse produto; não comprova recuperação offline no Neural.
- Vikunja: [licença](https://github.com/go-vikunja/vikunja/blob/main/LICENSE), [Go manifest](https://github.com/go-vikunja/vikunja/blob/main/go.mod), [modelo de segurança](https://github.com/go-vikunja/vikunja/blob/main/SECURITY.md).
- Focalboard: [README sem manutenção](https://github.com/mattermost-community/focalboard/blob/main/README.md), [licença](https://github.com/mattermost-community/focalboard/blob/main/LICENSE.txt), [web manifest](https://github.com/mattermost-community/focalboard/blob/main/webapp/package.json). Fonte é AGPLv3/comercial com exceções Apache; a licença MIT de compilados Mattermost não torna toda fonte MIT. Política antiga de segurança não comprova manutenção atual.
- qhoncheh: [manifest](https://github.com/qhoncheh/supabase-task-manager/blob/master/package.json) e [migração](https://github.com/qhoncheh/supabase-task-manager/blob/master/supabase/migrations/20260601073623_create_tasks.sql) realmente contêm RLS por `auth.uid() = user_id`; isso foi lido no SQL, não apenas no README.
- Hauh: [manifest](https://github.com/Hauh4444/task-management/blob/main/package.json) e [schema](https://github.com/Hauh4444/task-management/blob/main/supabase-schema.sql) contêm RLS CRUD por proprietário e restrições básicas de status/prioridade.
- Donet: [manifest](https://github.com/joangavelan/donet/blob/main/package.json) confirma a stack. Não foi encontrado SQL de políticas na árvore consultada; não afirmar ausência de RLS no serviço remoto nem afirmar segurança verificada.

Nenhum dos três exemplos Supabase foi executado com usuários adversariais. Ler políticas não prova isolamento de toda aplicação, escopo pessoal/profissional, idempotência, concorrência, restauração ou operações financeiras. Sem licença identificada, não incorporar o código; referência pública não equivale a permissão de reutilização. Não foram feitos scan de vulnerabilidades ou avaliação de todos os arquivos; atividade e política de reporte não são selo de segurança.

### O que aproveitar concretamente

| Padrão com fonte | Decisão no Neural | Aceitação prática |
|---|---|---|
| [Plane: módulos, vistas e itens](https://github.com/makeplane/plane#-features) | Etapa organiza parte do projeto; contexto permanece fixo; vistas filtram registros existentes. | Criar tarefa dentro da etapa, voltar ao portfólio e reabrir sem perder etapa/filtro. |
| [Super Productivity: planner e timeboxing](https://github.com/super-productivity/super-productivity#-features) | Planejar dia e medir trabalho são ações distintas; próxima ação abre contexto e timer. | Mover bloco conserva prazo; pausar não aumenta tempo realizado; finalizar grava uma vez. |
| [Vikunja: captura, vistas e relações](https://vikunja.io/features/) | Captura curta, mesma tarefa em lista/quadro, subtarefa e bloqueio explícitos. | Criar sem opções; acrescentar relação depois; impedir ciclo; concluir não clona tarefa. |
| Focalboard: cartão com propriedades | Detalhe progressivo em janela XP, com campos relevantes à ação. | Simples continua simples; flags revelam campos sem sobrescrever dados escondidos. |
| Exemplos Supabase: CRUD/Auth | Comparar separação sessão/consulta/validação, sem trocar nosso contrato operacional. | Usuário não autorizado é negado; comando repetido não duplica; recarregar conserva IDs. |

Recomendação: aproveitar padrões de Plane/Vikunja e o foco pessoal do Super Productivity; manter a base XP/Vite/Supabase já construída. Uma reutilização futura de código deve registrar arquivo, commit, licença e adaptação concreta, com testes de fronteira. Não assumir que portar framework/modelo de dados inteiro reduz trabalho.

[OpenProject declara GPLv3](https://github.com/opf/openproject/blob/dev/COPYRIGHT). Todoist, Trello, ClickUp e Asana permanecem referências funcionais, sem código ou assets incorporados. Os outros subsistemas estão em [[Referencias - financas]], [[Referencias - estudos e cotidiano]] e [[Referencias - conhecimento]]; não criar uma segunda matriz concorrente para eles.
