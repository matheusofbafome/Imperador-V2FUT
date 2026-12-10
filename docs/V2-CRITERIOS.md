# Critérios recuperados do Replit

Fonte: resposta de leitura do conector Replit em 10/12/2026, projeto gerenciador-neural. Conteúdo dos 20 planos devolvido pelo agente; formatação normalizada na resposta, sem verificação de identidade binária/SHA com os arquivos originais. O painel Replit permanece a fonte de verdade de estados e dependências. Nenhuma tarefa foi marcada como concluída.

.local/tasks/v2-estudos-estaveis.md

Estudos Estáveis da V2

What & Why
Homologue o ciclo de estudos da matéria e atividade até agendamento, execução, avaliação e revisão, sem confundir exposição ao conteúdo com domínio.

Done looks like
Matéria organiza currículo/atividades sem exigir projeto; agendamento liga tarefa, calendário e Central sem registros duplicados.
Progresso parcial, replanejamento e tempo medido/manual/confirmado preservam histórico e datas originais.
FSRS é verificado em avaliações, adiamentos, limites, retenção e revisão.
Concluir tarefa vinculada não declara automaticamente domínio.

Out of scope
Trilhas, simulados e previsão acadêmica avançada (plano separado).
Adicionar biblioteca independente ou reescrever módulos sem evidência de defeito.

Steps
Verificar fluxo acadêmico — Audite contratos, domínio, persistência, API e interface; confirme lacunas reproduzíveis antes de alterar comportamento.
Fechar consistência do ciclo — Garanta vínculos entre matéria, currículo, tarefa, calendário, sessão e revisão sem duplicidade, distinguindo realização de domínio.
Homologar planejamento e FSRS — Teste progresso parcial, adiamentos, datas, estimativas e limites em relógio e banco isolados.
Expor estados úteis — Diferencie planejado, realizado, avaliado e revisado, incluindo erro e ausência de registros.

Relevant files
artifacts/imperador-cockpit/src/pages/studies.tsx
artifacts/api-server/src/v1/studies.ts
artifacts/api-server/src/v1/studies-fsrs.ts
artifacts/api-server/src/v1/studies-agenda.ts
artifacts/api-server/src/v1/studies-sessions.ts
artifacts/api-server/src/v1/studies-reviews.ts
lib/imperador-domain/src/studies.ts
lib/imperador-domain/src/study-planner.ts
lib/imperador-contracts/src/studies.ts

.local/tasks/v2-integridade-financeira.md

Integridade Financeira da V2

What & Why
Garanta que contas, categorias, obrigações, movimentações e saldos tenham semântica financeira explícita e efeitos rastreáveis antes de ampliar o módulo.

Done looks like
Valores usam representação monetária exata e moeda identificada; não há conversão/soma implícita entre moedas.
Baixas, pagamentos parciais, transferências, estornos e obrigações recorrentes geram efeitos coerentes e sem duplicação.
Importações distinguem prévia, ambiguidades, duplicatas e confirmação.
O produto não presume pagamentos nem executa transações bancárias externas.

Out of scope
Open banking, envio de pagamentos ou contabilidade regulatória.
Alterar dados financeiros reais durante homologação.

Steps
Mapear modelo atual — Verifique domínio, armazenamento, contratos, rotas e interface; identifique funções existentes e lacunas em valores, moedas e efeitos.
Fechar invariantes financeiras — Garanta precisão, moedas, transferências, obrigações, pagamentos parciais e estornos sem duplicar receita/despesa.
Rastrear baixas — Vincule obrigação e movimentação por operação idempotente e auditável, mantendo projeções de saldo coerentes.
Homologar cenários isolados — Teste moedas, falhas, repetição, ambiguidades e conciliação em base descartável.

Relevant files
artifacts/imperador-cockpit/src/pages/finance.tsx
artifacts/api-server/src/v1/finance.ts
artifacts/api-server/src/v1/finance-io.ts
lib/imperador-domain/src/finance.ts
lib/imperador-domain/src/finance-io.ts
lib/imperador-contracts/src/finance.ts
artifacts/api-server/database/016_finance.sql
artifacts/api-server/database/054_fin_linha_original.sql

.local/tasks/v2-foco-avisos.md

Foco e Avisos da V2

What & Why
Torne sessões de foco e avisos confiáveis durante interrupções e replanejamento, evitando conclusões automáticas e contagem duplicada de tempo.

Done looks like
Sessões de foco, Pomodoro, pausas, interrupções, lazer, estudo e lançamentos manuais recuperam após recarga/interrupção.
Encerrar sessão nunca conclui tarefa sem confirmação; relatórios refletem tempo sem duplicidade.
Avisos têm origem, prioridade, fuso, adiamento, dispensa, silêncio, histórico e deduplicação.
Dispensar aviso não altera tarefa/obrigação; entrega externa não é declarada sem confirmação.

Out of scope
Criar provedores externos de notificação ou módulos removidos da V1.1.
Planejamento adaptativo e automações (tarefas separadas).

Steps
Auditar sessões e avisos — Inspecione os motores existentes e identifique invariantes atendidos e defeitos reproduzíveis.
Homologar sessões — Corrija persistência/recuperação diante de suspensão, recarga e rede interrompida; evite conclusão automática e dupla contagem.
Homologar estados de aviso — Complete deduplicação, origem, horários locais, adiamento, silêncio, dispensa e histórico.
Validar relatórios e interface — Mostre estados verdadeiros e tempo registrado; teste sem alterar indevidamente entidades de origem.

Relevant files
artifacts/imperador-cockpit/src/pages/focus.tsx
artifacts/imperador-cockpit/src/pages/notices.tsx
artifacts/api-server/src/v1/focus.ts
artifacts/api-server/src/v1/notices.ts
lib/imperador-domain/src/focus.ts
lib/imperador-domain/src/notices.ts
artifacts/api-server/database/050_foc_sessao_motor.sql

.local/tasks/v2-planejamento-adaptativo.md

Planejamento Adaptativo da V2

What & Why
Evolua a Central para propor planejamento diário/semanal e replanejamento seguros, com cálculo determinístico de capacidade e decisões explicáveis.

Done looks like
O plano considera compromissos fixos, disponibilidade configurada, prioridades, dependências, estimativas, prazos, estudo, descanso e reserva.
Conflitos e itens não alocados são visíveis; não se preenche tempo artificialmente nem se presume capacidade ausente.
Replanejar após atraso reorganiza trabalho futuro e preserva compromissos, prazos externos e registros concluídos.
Mudanças são revisadas antes de persistir; IA explica, mas não substitui cálculo determinístico.

Out of scope
Aplicar comandos sem confirmação ou decidir capacidade não configurada.
Metas, revisão semanal e automações (tarefas separadas).

Steps
Definir entradas e restrições — Reuse leituras existentes para formar retrato operacional único, incluindo disponibilidade não configurada.
Calcular propostas — Aloque atividades respeitando capacidade, descanso, dependências, prioridades e compromissos fixos; explique conflitos.
Adicionar prévia e replanejamento — Permita revisar mudanças e reorganizar atividades futuras, preservando prazos externos e conclusões.
Integrar Central e comandos — Exponha próxima ação e captura rápida; interprete linguagem natural para revisão sem inventar dados.

Relevant files
artifacts/imperador-cockpit/src/pages/home.tsx
artifacts/imperador-cockpit/src/lib/v1-api.ts
artifacts/api-server/src/v1/day-plan.ts
artifacts/api-server/src/v1/planning-queries.ts
artifacts/api-server/src/v1/semantic-day-plan.ts
lib/imperador-domain/src/planner.ts
lib/imperador-domain/src/day-plan.ts
lib/imperador-contracts/src/day-plan.ts

.local/tasks/v2-metas-revisao.md

Metas e Revisão Semanal

What & Why
Ajude o usuário a avaliar progresso e escolher próximos resultados a partir dos registros existentes, sem criar uma segunda estrutura de tarefas ou penalizar descanso e ausência de dados.

Done looks like
Revisão resume planejado/realizado, projetos, adiamentos, pendências, estudos, foco, obrigações e capacidade utilizada.
Metas mensuráveis se associam a projeto, matéria, período, quantidade, horas confirmadas ou marcos.
Zero atividade e dado indisponível aparecem como situações distintas; revisão pode propor planejamento seguinte.
Metas e relatórios são rastreáveis a fontes e não duplicam tarefas.

Out of scope
Criar sistema paralelo de tarefas ou penalizar dias de descanso.
Aplicar alterações sem confirmação.

Steps
Definir métricas — Use registros existentes e diferencie valores realizados, estimados e não informados.
Construir revisão semanal — Apresente execução, bloqueios, estudo, foco, finanças e capacidade sem somar vínculos duplicados.
Adicionar metas — Associe metas a períodos e entidades existentes, com progresso baseado em evidências.
Conectar próximo planejamento — Gere proposta revisável para semana seguinte sem publicar mudanças antes da confirmação.

Relevant files
artifacts/imperador-cockpit/src/pages/activity.tsx
artifacts/imperador-cockpit/src/pages/home.tsx
artifacts/api-server/src/v1/review-revision.ts
artifacts/api-server/src/v1/planning-queries.ts
lib/imperador-domain/src/day-plan.ts
lib/imperador-domain/src/studies.ts
lib/imperador-domain/src/focus.ts

.local/tasks/v2-automacoes-internas.md

Automações Internas da V2

What & Why
Crie automações configuráveis de gatilho, condição e ação para reduzir acompanhamento manual sem permitir loops, duplicações ou decisões irreversíveis silenciosas.

Done looks like
Cada automação tem nome, descrição, estado, condições, permissões, histórico e simulação.
Gatilhos autorizados geram avisos, sugerem check-ins/replanejamento ou propõem próxima atividade.
Ações idempotentes têm limites contra repetição e loops; regras podem ser pausadas/desativadas.
Nenhuma regra conclui atividade ficticiamente ou altera prazo externo sem autorização.

Out of scope
Executar integrações bancárias, e-mail/push ou workflows genéricos sem casos comprovados.
Aplicar regras retroativamente sem prévia e consentimento.

Steps
Definir eventos permitidos — Catalogue gatilhos, condições, ações e autorizações reutilizando o caminho seguro de mutação.
Implementar avaliação e simulação — Avalie regras deterministicamente e gere prévia dos efeitos com limites contra ciclos/duplicatas.
Registrar execuções — Persista tentativas e resultados com idempotência, correlação e controles de pausa.
Entregar gestão operacional — Permita revisar regras, falhas e efeitos sem transformar sugestões em conclusões automáticas.

Relevant files
artifacts/api-server/src/v1/cron-route.ts
artifacts/api-server/src/v1/executor.ts
artifacts/api-server/src/v1/store.ts
artifacts/api-server/src/v1/notices.ts
artifacts/api-server/src/v1/task-recurrence.ts
artifacts/api-server/src/v1/semantic-api.ts
artifacts/imperador-cockpit/src/pages/settings.tsx

.local/tasks/v2-aprendizagem-avancada.md

Aprendizagem Acadêmica Avançada

What & Why
Expanda Estudos para preparar avaliações e identificar lacunas com evidências além de aulas concluídas, mantendo o ciclo acadêmico existente como fonte de verdade.

Done looks like
Matérias organizam pré-requisitos, trilhas, programas, avaliações, simulados, questões e tópicos a reforçar.
Planejamento por prova considera conteúdo restante, prática, revisão e disponibilidade; inviabilidade gera alerta e alternativas.
Indicadores distinguem exposição, prática, avaliação, revisão e domínio estimado com evidências combinadas.
FSRS e progresso existente continuam íntegros e integrados.

Out of scope
Tratar aula concluída como domínio ou previsão como garantia.
Criar biblioteca independente ou agenda baseada em capacidade inventada.

Steps
Modelar evidências acadêmicas — Estenda contratos/domínio apenas para avaliações, práticas, questões e tópicos que não existam hoje.
Construir preparação por prova — Calcule conteúdo, prática e revisão contra disponibilidade real e mostre alternativas quando inviável.
Integrar indicadores — Combine evidências de forma explicável e mantenha domínio estimado separado de conclusão.
Validar percurso — Teste importação, cronograma, prova, sessão, avaliação e revisão sem duplicar atividades.

Relevant files
artifacts/imperador-cockpit/src/pages/studies.tsx
artifacts/api-server/src/v1/studies.ts
artifacts/api-server/src/v1/studies-import.ts
artifacts/api-server/src/v1/studies-fsrs.ts
lib/imperador-domain/src/studies.ts
lib/imperador-domain/src/study-planner.ts
lib/imperador-contracts/src/studies.ts

.local/tasks/v2-planejamento-financeiro.md

Planejamento Financeiro Avançado

What & Why
Amplie o módulo financeiro para orçamento, fluxo de caixa e importação confirmada, respeitando invariantes de precisão, moeda e auditoria da estabilização financeira.

Done looks like
Orçamentos por categoria/moeda mostram limites, consumo, disponível, compromissos e alertas.
Fluxo de caixa separa saldo inicial, previsto e realizado sem conversões implícitas.
CSV passa por prévia, mapeamento, duplicatas/divergências e confirmação.
Transferências e conciliações preservam trilha sem virar receita/despesa indevida.

Out of scope
Open banking, execução de pagamentos ou recomendações financeiras automáticas.
Somar valores entre moedas ou duplicar contabilidade regulatória.

Steps
Definir projeções — Separe valores previstos, comprometidos e realizados por conta, categoria e moeda.
Adicionar orçamento e caixa — Apresente limites, saldos e projeções com alertas claros, sem alterar lançamentos.
Criar importação revisável — Importe CSV em prévia com mapeamento e sinalização de ambiguidades/duplicatas.
Validar conciliação e exportação — Teste transferências e ajustes em conjunto descartável com rastreabilidade.

Relevant files
artifacts/imperador-cockpit/src/pages/finance.tsx
artifacts/api-server/src/v1/finance.ts
artifacts/api-server/src/v1/finance-io.ts
lib/imperador-domain/src/finance.ts
lib/imperador-domain/src/finance-io.ts
lib/imperador-contracts/src/finance.ts

.local/tasks/v2-agentes-integracoes.md

Agentes e Integrações da V2

What & Why
Dê ao proprietário um painel para compreender e controlar agentes e integrações existentes, incluindo permissões e operações em lote revisáveis.

Done looks like
O painel mostra agentes, versões, permissões, âmbitos, operações recentes e falhas com dados seguros.
Consultas compactas evitam carregar o estado completo para ações simples.
Lotes permitem simulação, prévia, confirmação, execução, releitura e reversão quando suportada.
Integrações externas são opcionais, identificam fonte e deduplicam; nada é espelhado automaticamente.

Out of scope
Expor credenciais/tokens, conceder permissões por padrão ou conectar serviço externo sem consentimento.
Executar lote irreversível sem confirmação.

Steps
Inventariar agentes e capacidades — Reuse descoberta versionada e mostre integrações habilitadas, distinguindo falha de acesso de indisponibilidade.
Expor governança e histórico — Apresente grants, âmbitos, atividades e falhas com dados minimizados e trilha de auditoria.
Implementar lote seguro — Adicione simulação, prévia, confirmação, execução idempotente e releitura, informando limites de reversão.
Administrar fontes externas — Controle fontes e deduplicação de importações sem espelhar registros automaticamente.

Relevant files
artifacts/imperador-cockpit/src/pages/settings.tsx
artifacts/imperador-cockpit/src/pages/atena.tsx
artifacts/api-server/src/v1/agent-authz.ts
artifacts/api-server/src/v1/agent-credentials.ts
artifacts/api-server/src/v1/mcp.ts
artifacts/api-server/src/v1/mcp-oauth.ts
artifacts/api-server/src/v1/semantic-api.ts

.local/tasks/v2-portabilidade-dados.md

Portabilidade de Dados da V2

What & Why
Permita ao proprietário exportar e recuperar dados com relações íntegras, validar importações e restaurar itens removidos sem criar duplicatas.

Done looks like
Exportação seletiva/integral preserva IDs, versões, estados e relações necessárias à recuperação.
Importação apresenta validações, conflitos e erros antes de aplicar dados; repetição não duplica.
Exclusões recuperáveis têm lixeira/restauração e exclusões definitivas são explícitas.
Restauração só é aprovada após verificar conteúdo e relações.

Out of scope
Transmitir exportações a serviço externo automaticamente.
Alterar dados reais ou executar recuperação operacional sem autorização.

Steps
Definir formato versionado — Especifique esquema, módulos, referências e metadados para exportação integral e seletiva.
Implementar exportação verificável — Reuse exportação existente e preserve identidade, versões e relações.
Adicionar pré-validação — Apresente conflitos antes da gravação com deduplicação e idempotência.
Proteger restauração — Permita recuperar registros e verifique integridade em ambiente descartável antes do aceite.

Relevant files
artifacts/api-server/src/v1/export.ts
artifacts/api-server/src/v1/store.ts
artifacts/api-server/src/v1/executor.ts
artifacts/api-server/src/v1/app.ts
artifacts/imperador-cockpit/src/pages/settings.tsx
artifacts/api-server/database/027_g3_configuracoes_dados.sql

.local/tasks/v2-modelos-projetos.md

Modelos Reutilizáveis de Projetos

What & Why
Permita iniciar projetos recorrentes a partir de modelos adaptáveis sem copiar histórico, conclusões ou identificadores de outra instância.

Done looks like
Modelos armazenam etapas, marcos, tarefas, subtarefas, checklists, dependências, estimativas e datas relativas.
Instâncias recebem IDs independentes e podem ser editadas sem alterar modelo ou outras instâncias.
Dependências são validadas; caminho crítico aparece somente com duração e dados suficientes.

Out of scope
Copiar histórico/IDs/conclusões, marketplace ou análise baseada em duração inventada.

Steps
Definir estrutura de modelo — Reuse estruturas de projetos/tarefas sem estado operacional da instância.
Aplicar modelos isoladamente — Crie projeto e relações em operação segura, convertendo datas relativas sem herdar identidade/histórico.
Permitir manutenção — Edite, arquive e aplique modelos sem afetar projetos instanciados.
Exibir dependências calculáveis — Calcule caminho crítico só quando duração e relações sustentarem o resultado.

Relevant files
artifacts/imperador-cockpit/src/pages/projects.tsx
artifacts/api-server/src/v1/project-templates.ts
artifacts/api-server/src/v1/project-template-route.ts
lib/imperador-domain/src/project-templates.ts
lib/imperador-domain/src/project-structure.ts
artifacts/api-server/database/006_project_structure.sql
artifacts/api-server/database/042_pro_projetos.sql

.local/tasks/v2-experiencia-acessivel.md

Experiência Acessível da V2

What & Why
Mantenha experiência coerente entre módulos durante toda a evolução V2, reduza atrito e garanta acessibilidade nos fluxos operacionais.

Done looks like
Navegação, formulários, estados, filtros, tabelas, calendários, erros e confirmações usam padrões coerentes.
Formulários preservam dados após erros, indicam execução e só confirmam persistência após sucesso verdadeiro.
Fluxos essenciais funcionam por teclado/leitor de tela, com foco visível, contraste adequado e zoom de 200%.
Cockpit continua otimizado para PC e iPad/tablets, sem versão de celular.

Out of scope
Redesign amplo sem problema observado, componentes decorativos ou mudança de marca.

Steps
Inventariar barreiras — Revise componentes e fluxos por teclado, foco, leitor de tela, contraste e zoom; registre problemas reproduzíveis.
Uniformizar estados e controles — Corrija padrões de campos, erros, carregamento, sucesso, filtros, diálogos e ações reversíveis.
Integrar acessibilidade — Aplique rótulos, ordem, anúncios e atalhos nos fluxos de Central, projetos, tarefas, calendário, estudos e finanças.
Validar desktop e tablet — Confirme resoluções suportadas e zoom de 200% sem regressões essenciais.

Relevant files
artifacts/imperador-cockpit/src/components/kit.tsx
artifacts/imperador-cockpit/src/components/shell.tsx
artifacts/imperador-cockpit/src/index.css
artifacts/imperador-cockpit/src/App.tsx
artifacts/imperador-cockpit/src/pages/home.tsx
artifacts/imperador-cockpit/src/pages/tasks.tsx
artifacts/imperador-cockpit/src/pages/studies.tsx
lib/imperador-interface-engine/src/controls.tsx
lib/imperador-interface-engine/src/primitives.tsx

.local/tasks/v2-homologacao-integrada.md

Homologação Integrada da V2

What & Why
Comprove a V2 ponta a ponta em ambiente isolado antes de considerar o roadmap entregue. O aceite confirma persistência real, regras, permissões, vínculos e integrações de interface/API, não apenas build ou endpoint.

Done looks like
Jornada integrada de projeto, estudos, calendário, planejamento, foco, acompanhamento, obrigação, aviso e revisão completa sem duplicatas ou inconsistência.
Testes unitários, integração, interface, contratos REST/MCP, concorrência, segurança, desempenho e recuperação cobrem riscos das fases.
Dados de teste são descartáveis e nunca gravados no ambiente operacional real.
Falhas mostram mensagens seguras e preservam dados; cada etapa confirma persistência e relações.

Out of scope
Certificar canais externos não implementados ou operar/restaurar banco real.
Aceitar build verde ou contagem de registros como evidência suficiente.

Steps
Preparar ambiente isolado — Use dados descartáveis e massa representativa sem reutilizar registros operacionais.
Executar jornada completa — Valide projeto, etapas, tarefas, matéria, cronograma, aula, compromisso, plano, foco, progresso parcial, replanejamento, acompanhamento, obrigação, aviso, baixa e revisão.
Verificar invariantes e recuperação — Inspecione identidade, duplicatas, prazos, fuso, relações, auditoria e recuperação após falha/repetição.
Executar matriz de qualidade — Rode testes unitários, integração, ponta a ponta, concorrência, segurança, desempenho, recuperação, acessibilidade e contratos REST/MCP; corrija falhas críticas.

Relevant files
artifacts/api-server/src/v1/app.ts
artifacts/api-server/src/v1/semantic-api.ts
artifacts/api-server/src/v1/executor.ts
artifacts/imperador-cockpit/src/App.tsx
artifacts/imperador-cockpit/src/lib/v1-api.ts
lib/imperador-contracts/openapi.yaml
artifacts/api-server/database/README.md
package.json

.local/tasks/imperador-formularios-completos.md

Formulários Rápidos e Completos

What & Why
Recupere e amplie os formulários de projetos e tarefas, oferecendo captura rápida e edição completa sem perder dados ao alternar de modo.

Done looks like
Criar projeto e tarefa oferece captura rápida e editor completo, com alternância que preserva os campos já preenchidos.
O editor completo permite revisar relações, observações, critérios, dependências, prazos, planejamento, checklists e configurações disponíveis.
Erros de validação preservam os dados; sucesso só é apresentado após confirmar persistência.
A comparação com o código original recupera apenas comportamentos úteis e verificáveis, sem trazer lógica obsoleta indiscriminadamente.

Out of scope
Criar uma segunda fonte de verdade para tarefas ou projetos.
Importar código antigo sem validar contratos, regras e segurança atuais.

Steps
Comparar formulários existentes — Identifique campos e comportamentos ausentes na implementação atual e compare com a fonte original importada quando disponível.
Criar captura rápida — Permita registrar o essencial com poucos campos e sem tornar ideias em obrigações automaticamente.
Criar editor completo — Exponha os campos e relações pertinentes a cada entidade, preservando os valores ao trocar de modo.
Validar persistência e erros — Teste sucesso, validação, cancelamento e reabertura em dados isolados.

Relevant files
artifacts/imperador-cockpit/src/pages/projects.tsx
artifacts/imperador-cockpit/src/pages/tasks.tsx
artifacts/imperador-cockpit/src/lib/v1-api.ts
artifacts/api-server/src/v1/semantic-api.ts
artifacts/api-server/src/v1/executor.ts
lib/imperador-domain/src/tasks.ts
lib/imperador-domain/src/project-structure.ts

.local/tasks/imperador-calendario-interativo.md

Calendário Interativo

What & Why
Transforme o calendário em uma área operacional para criar e ajustar compromissos e blocos, conectando as mudanças aos registros originais.

Done looks like
Há visualizações diária, semanal, mensal e em agenda, com criação por data e horário.
Tarefas e blocos flexíveis podem ser movidos e redimensionados; isso atualiza o planejamento, não o prazo externo da tarefa.
Compromissos fixos são protegidos contra movimentação indevida e conflitos ficam visíveis antes da confirmação.
Detalhes permitem abrir prontuário, iniciar tratamento, sessão de foco ou atividade de estudo.
Filtros distinguem âmbito, projeto, matéria e tipo de atividade; alterações aparecem após confirmação de persistência.

Out of scope
Duplicar tarefas, blocos de estudo ou compromissos em registros paralelos.
Mover prazos externos quando o usuário altera o planejamento no calendário.

Steps
Revisar fontes do calendário — Unifique tarefas, eventos, estudos e recorrências mantendo a identidade e origem de cada item.
Adicionar operações visuais — Implemente criação por horário, edição, movimentação e redimensionamento com confirmação e tratamento de conflitos.
Conectar ações relacionadas — Abra tarefas, tratamentos, foco e estudos a partir dos detalhes do evento.
Validar visualizações e integridade — Teste fuso, conflitos, eventos fixos, filtros e persistência em ambiente isolado.

Relevant files
artifacts/imperador-cockpit/src/pages/calendar.tsx
artifacts/imperador-cockpit/src/pages/tasks.tsx
artifacts/imperador-cockpit/src/pages/studies.tsx
artifacts/api-server/src/v1/calendar-events.ts
artifacts/api-server/src/v1/calendar-sources.ts
artifacts/api-server/src/v1/study-calendar.ts
lib/imperador-domain/src/calendar-events.ts
lib/imperador-domain/src/task-calendar.ts
lib/imperador-domain/src/rest-calendar.ts

.local/tasks/imperador-modo-geral.md

Modo Geral

What & Why
Adicione uma visão consolidada dos âmbitos pessoal e profissional sem criar um terceiro âmbito de armazenamento nem ocultar a origem dos registros.

Done looks like
O seletor permite alternar entre Pessoal, Profissional e Geral.
Geral reúne projetos, tarefas, fila de tratamento, compromissos, acompanhamentos, avisos, indicadores e sessões de foco.
Cada item identifica seu âmbito de origem; criar registro em Geral exige escolher Pessoal ou Profissional.
Estudos continuam no âmbito pessoal e a visão financeira respeita moedas e âmbitos sem somas implícitas.
A troca de visão não altera a classificação nem duplica registros.

Out of scope
Criar um terceiro âmbito persistido ou fundir dados pessoais e profissionais.
Somar valores financeiros de moedas diferentes ou alterar registros ao apenas visualizar.

Steps
Definir a visão consolidada — Reuse as fontes atuais e preserve a identificação de origem em toda lista e indicador.
Adicionar seletor e filtros — Inclua Geral sem remover os modos Pessoal e Profissional.
Proteger novas criações — Exija a escolha do âmbito antes de gravar qualquer registro criado na visão Geral.
Validar separação e resultados — Compare contagens, origens e valores em dados de teste com mais de um âmbito e moeda.

Relevant files
artifacts/imperador-cockpit/src/components/shell.tsx
artifacts/imperador-cockpit/src/pages/home.tsx
artifacts/imperador-cockpit/src/lib/v1-context.tsx
artifacts/imperador-cockpit/src/pages/finance.tsx
artifacts/api-server/src/v1/semantic-api.ts
lib/imperador-domain/src/tasks.ts

.local/tasks/imperador-espaco-projetos.md

Espaço de Desenvolvimento de Projetos

What & Why
Crie um ambiente próprio por projeto que acompanhe concepção, decisões, pendências e progresso até a conclusão.

Done looks like
Cada projeto apresenta visão geral de objetivo, situação, etapas, marcos, próximas ações, prazos, riscos, critérios e indicadores.
Ideias, hipóteses, pesquisas e decisões ficam em uma área separada; convertê-las em tarefa, etapa ou marco exige confirmação.
Notas técnicas de MCP ficam separadas das ideias gerais e podem ser consultadas/atualizadas por agentes apenas pelos acessos autorizados.
Notas MCP não executam ações automaticamente e não armazenam senhas, tokens ou outras credenciais.
Pendências e progresso consultam entidades originais, sem duplicar tarefas, marcos, tempo, evidências ou bloqueios.

Out of scope
Executar instruções de notas MCP sem autorização explícita para cada ação.
Duplicar tarefas, acompanhamentos ou eventos para montar uma segunda visão.
Incluir credenciais nas notas ou expô-las a agentes.

Steps
Organizar o espaço do projeto — Estruture visão geral, ideias e desenvolvimento, contexto técnico MCP, pendências e progresso.
Conectar decisões às entidades — Permita propor a criação de tarefa, etapa ou marco e grave somente após confirmação.
Integrar agentes com autorização — Reuse permissões MCP existentes e restrinja acesso por projeto e operação autorizada.
Exibir evolução com evidências — Mostre etapas, marcos, tarefas, tempo confirmado, histórico, bloqueios e próximos resultados sem estimativas inventadas.
Validar integridade e privacidade — Teste escopos, relações, auditoria e não duplicação em dados isolados.

Relevant files
artifacts/imperador-cockpit/src/pages/projects.tsx
artifacts/api-server/src/v1/project-structure.ts
artifacts/api-server/src/v1/project-preparation.ts
artifacts/api-server/src/v1/mcp.ts
artifacts/api-server/src/v1/agent-authz.ts
lib/imperador-domain/src/project-structure.ts
lib/imperador-domain/src/project-preparation.ts
lib/imperador-domain/src/project-execution.ts

.local/tasks/imperador-central-tratamento.md

Central de Tratamento de Tarefas

What & Why
Adicione um fluxo diário de avaliação e evolução das tarefas, distinguindo acompanhar uma tarefa de executá-la ou concluí-la.

Done looks like
A fila diária reúne tarefas ativas vencidas, futuras, sem prazo, em andamento, aguardando terceiros, bloqueadas e não organizadas; concluídas, canceladas e arquivadas ficam fora por padrão.
A ordem considera urgência, prioridade, prazo, dependências e situação; total, tratadas, restantes e cobertura diária são visíveis.
A fila pode ser interrompida e retomada; novos itens entram e ações repetidas não criam tratamentos duplicados.
Cada prontuário mostra identificação, estado, histórico, observações, bloqueios, decisões, evidências, dependências, checklist e próximos passos.
Tratamento direto preserva estado e prazo; evolução registra mudanças; “tratado” não conclui a tarefa; “iniciar agora” conecta foco e pede resultado ao final.
Tarefas de estudo mantêm seus vínculos acadêmicos e o tempo possui uma única fonte.

Out of scope
Concluir tarefa automaticamente por tratamento, cronômetro ou atividade de estudo.
Criar tarefas duplicadas para representar revisões ou evoluções.
Marcar automaticamente como tratada uma tarefa que não foi revisada.

Steps
Modelar tratamentos diários — Registre avaliação, resultado, data, retomada e histórico sem alterar o ciclo de vida da tarefa.
Montar fila priorizada — Inclua todas as tarefas ativas e apresente cobertura, andamento, pendências e retomada.
Criar prontuário e ações — Implemente tratamento direto, registro de evolução, finalização do tratamento, pulo temporário e início de execução.
Integrar foco e estudos — Preserve vínculos existentes, registre resultado confirmado e impeça dupla contagem de tempo.
Validar continuidade — Teste recarga, falhas de rede, repetição idempotente, tarefas futuras e dados isolados.

Relevant files
artifacts/imperador-cockpit/src/pages/tasks.tsx
artifacts/imperador-cockpit/src/pages/home.tsx
artifacts/imperador-cockpit/src/pages/focus.tsx
artifacts/imperador-cockpit/src/pages/studies.tsx
artifacts/api-server/src/v1/task-planning.ts
artifacts/api-server/src/v1/task-depth.ts
artifacts/api-server/src/v1/executor.ts
artifacts/api-server/src/v1/semantic-api.ts
lib/imperador-domain/src/tasks.ts
lib/imperador-domain/src/task-planning.ts

.local/tasks/imperador-notificacoes-inteligentes.md

Notificações Inteligentes e Acionáveis

What & Why
Priorize avisos por contexto e ofereça ações que levem ao registro responsável, reduzindo urgência falsa e notificações repetidas.

Done looks like
Avisos cobrem prazos, tratamentos pendentes, bloqueios, acompanhamentos, compromissos, estudos, revisões, obrigações financeiras, conflitos e mudanças relevantes.
A prioridade considera urgência, importância, prazo, estado, último tratamento, bloqueios, dependências, alterações e preferências.
Cada aviso oferece ações apropriadas, como abrir prontuário, iniciar tratamento, consultar conflito, reagendar, abrir projeto, iniciar foco ou dispensar.
Avisos são deduplicados e recalculados quando a situação de origem muda; dispensar aviso não altera a tarefa ou obrigação.
Janelas de silêncio e resumos respeitam preferências; canais externos só aparecem se estiverem de fato disponíveis.

Out of scope
Declarar que e-mail ou push foi entregue sem integração real e confirmação.
Criar alertas urgentes para tarefa distante apenas por estar na fila diária.
Executar alterações irreversíveis automaticamente.

Steps
Definir regras explicáveis — Combine sinais de contexto sem tratar falta de dados como risco ou urgência.
Criar ações ligadas à origem — Direcione cada aviso ao prontuário, projeto, calendário, foco ou obrigação responsável.
Deduplicar e recalcular — Atualize avisos diante de conclusão, adiamento, mudança de prazo ou resolução de bloqueio.
Adicionar controles de entrega — Implemente prioridade, silêncio e resumo dentro dos canais realmente disponíveis.
Validar comportamento — Teste fuso, repetição, dispensas, alterações de origem e ausência de canais externos em ambiente isolado.

Relevant files
artifacts/imperador-cockpit/src/pages/notices.tsx
artifacts/imperador-cockpit/src/pages/tasks.tsx
artifacts/api-server/src/v1/notices.ts
artifacts/api-server/src/v1/semantic-notices.ts
artifacts/api-server/src/v1/task-planning.ts
lib/imperador-domain/src/notices.ts
lib/imperador-domain/src/tasks.ts

.local/tasks/imperador-homologacao-expansao.md

Homologação da Expansão Operacional

What & Why
Valide em conjunto as novas experiências do Imperador após a homologação da base V2, comprovando vínculos e recuperação sem tocar dados operacionais.

Done looks like
A jornada integrada cobre formulários, Modo Geral, projeto, ideias, notas MCP, fila diária, prontuário, calendário e avisos.
Tarefas e eventos mantêm identidade, âmbito, prazo, planejamento, histórico e relações sem duplicatas.
Ideias não viram obrigações sem confirmação; agente MCP não executa ações sem permissão explícita.
Tratamento diário permanece independente da execução e da conclusão; foco e estudo não duplicam tempo.
Cenários de recarga, repetição, conflito e falha recuperam sem perda de dados.

Out of scope
Publicar automaticamente ou testar com dados pessoais e financeiros reais.
Certificar canais externos ainda não implementados.

Steps
Preparar dados descartáveis — Use apenas contas e registros isolados, com cenários de âmbito pessoal e profissional.
Executar os fluxos expandidos — Percorra os seis módulos adicionados e suas integrações, incluindo autorização e confirmação.
Verificar invariantes — Inspecione origem, IDs, duplicidade, prazos, horários, permissões, histórico e recuperação.
Executar matriz de qualidade — Valide interface, contratos, MCP, concorrência, segurança, acessibilidade e desempenho; corrija bloqueios antes do aceite.

Relevant files
artifacts/api-server/src/v1/app.ts
artifacts/api-server/src/v1/semantic-api.ts
artifacts/api-server/src/v1/executor.ts
artifacts/api-server/src/v1/mcp.ts
artifacts/imperador-cockpit/src/App.tsx
artifacts/imperador-cockpit/src/lib/v1-api.ts
artifacts/imperador-cockpit/src/pages/projects.tsx
artifacts/imperador-cockpit/src/pages/tasks.tsx
artifacts/imperador-cockpit/src/pages/calendar.tsx
artifacts/imperador-cockpit/src/pages/notices.tsx
package.json
