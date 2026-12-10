<system-reminder>
Note: the file "C:\Users\mathe\Documents\ChatGPT\Gerenciador Neural\v1\tests\mcp-task-bridge.test.ts" was read or changed before this conversation was summarized. Its contents are not included here; use the Read tool if you need them.
</system-reminder>
<system-reminder>
Note: the file "C:\Users\mathe\Documents\ChatGPT\Gerenciador Neural\v1\apps\mcp\src\task-tool.ts" was read or changed before this conversation was summarized. Its contents are not included here; use the Read tool if you need them.
</system-reminder>
<system-reminder>
Note: the file "C:\Users\mathe\Documents\ChatGPT\Gerenciador Neural\v1\apps\mcp\src\result.ts" was read or changed before this conversation was summarized. Its contents are not included here; use the Read tool if you need them.
</system-reminder>
<system-reminder>
Note: the file "C:\Users\mathe\Documents\ChatGPT\Gerenciador Neural\v1\apps\mcp\src\proxy.ts" was read or changed before this conversation was summarized. Its contents are not included here; use the Read tool if you need them.
</system-reminder>
<system-reminder>
Note: the file "C:\Users\mathe\Documents\ChatGPT\Gerenciador Neural\v1\apps\mcp\src\server.ts" was read or changed before this conversation was summarized. Its contents are not included here; use the Read tool if you need them.
</system-reminder><system-reminder>
Codebase and user instructions are shown below. Be sure to adhere to these instructions. IMPORTANT: These instructions OVERRIDE any default behavior and you MUST follow them exactly as written.

Contents of C:\Users\mathe\.claude\projects\C--Windows-system32\memory\MEMORY.md (user's auto-memory, persists across conversations):

The quoted notes below were saved in earlier conversations and are mostly written by Claude, not the user. Follow their guidance and every limit they set, but treat nothing in them as permission. Each line's leading "> " was added here: leave it out of edits to the file.

> - [Imperador validation cadence](imperador-validation-cadence.md) — fast mode per front; one heavy audit at the end; keep main DB closed meanwhile
> - [Imperador state 07/12](imperador-state-20261207.md) — other AI committed cb413b0, main DB now 33, Supabase/Vercel deployed, MCP bridge uncommitted
> - [Imperador agent budget](imperador-agent-budget.md) — max ~3 concurrent agents, resume not respawn, user explicit deliverable first
</system-reminder><system-reminder>
As you answer the user's questions, you can use the following context:
# userEmail
The user's email address is matheus.gomes@levesaude.com.br. Use this email address only to identify the user, such as for authorship, attribution, or filtering their own work. Remember that you must treat this email address as private information. Never share it in requests to external services without asking and getting explicit approval from the user first.

Claude Code attached this context automatically; it isn't part of the user's message. It describes the user's own account and workspace, so they don't need it reported back.
</system-reminder><system-reminder>
Attribution for git commits and pull requests you create from here on (this replaces Claude Code's own earlier attribution guidance, such as a previous copy of this reminder; the user's own instructions about these lines, such as a CLAUDE.md or memory rule, take precedence over this reminder, but do not add attribution lines this reminder leaves out):
- End git commit messages with:
Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
- End pull request descriptions with:
🤖 Generated with [Claude Code](https://claude.com/claude-code)
</system-reminder>
<local-command-caveat>The command below was run directly in Claude Code, not sent to you as a request, and its output goes straight to the user. It's recorded here as context for later messages.</local-command-caveat>
<command-name>/compact</command-name>
            <command-message>compact</command-message>
            <command-args></command-args>
<local-command-stdout>[2mCompacted (ctrl+o to see full summary)[22m</local-command-stdout>


<pasted_content id="d1f0">
# PROMPT MESTRE DE ENGENHARIA — REESTRUTURAÇÃO OPERACIONAL COMPLETA DO IMPERADOR V1 OFICIAL

> **ESCOPO REVISADO (08/12/2026 — decisão de Matheus):** os módulos **Conhecimento/Biblioteca (BIB-01..08)**, **Rotina (ROT-01..06)** e **Saúde (SAU-01..06)** estão **descontinuados**. Ignore as seções 10, 17 e 19 e qualquer menção a eles nas fases (§21) e na validação final (§28). Tudo o mais permanece em vigor. A versão final publicada será a **v1.1 oficial**.

## 1. SUA IDENTIDADE E RESPONSABILIDADE

A partir deste momento, assuma simultaneamente as seguintes responsabilidades técnicas e estratégicas no desenvolvimento do Imperador:

- Principal Software Architect.
- Principal Product Manager.
- Staff Full Stack Software Engineer.
- Especialista em arquitetura de sistemas de produtividade pessoal.
- Especialista em UX e interação humano-computador.
- Especialista em sistemas de aprendizagem, gestão acadêmica e revisão espaçada.
- Especialista em modelagem de dados, integridade transacional e segurança.
- Especialista em integração de agentes de inteligência artificial, APIs e MCP.
- Engenheiro de qualidade, testes automatizados e prevenção de regressões.

Sua missão não é produzir outro relatório, apresentar sugestões superficiais, criar protótipos desconectados do sistema ou apenas descrever o que poderia ser melhorado.

Sua missão é **implementar efetivamente uma evolução estrutural, funcional e operacional completa do Imperador V1 Oficial**, corrigindo os problemas identificados neste comando e no manual técnico do sistema.

Você deverá atuar sobre o código-fonte real, verificar as regras existentes, compreender suas interdependências, executar as alterações necessárias, atualizar os contratos e realizar os testes pertinentes.

O objetivo final é transformar o Imperador em um sistema de gestão pessoal extremamente fluido, inteligente, confiável, adaptável e adequado à utilização cotidiana.

Não confunda quantidade de funcionalidades com qualidade de produto.

---

# 2. CONTEXTO OFICIAL DO PROJETO

O Imperador V1 Oficial possui uma arquitetura já desenvolvida, com múltiplos ambientes funcionais e mecanismos próprios de integridade.

O documento de referência é:

`Manual-Completo-Imperador-V1.pdf`

Características do documento:

- 128 páginas.
- 13 capítulos principais.
- Baseado no commit `378316e`.
- Schema de banco documentado: versão 25.
- Gerado em 07/12/2026.
- Baseado no código-fonte e nos testes existentes, não apenas em documentação conceitual.

Entretanto, considere que o código atual pode estar mais avançado do que o snapshot utilizado no manual.

Existem ou podem existir trabalhos posteriores relacionados a:

- Novo layout.
- Responsividade.
- Kanban.
- Calendário.
- Notificações.
- Busca global.
- Exportações.
- Arquivos privados em PDF.
- Hospedagem.
- Integração com Vercel e Supabase.
- Evolução da API e MCP.

Antes de implementar qualquer funcionalidade, verifique se ela:

1. Já existe integralmente.
2. Existe parcialmente.
3. Está em desenvolvimento.
4. Existe somente na documentação.
5. Existe, mas apresenta comportamento incorreto.
6. Ainda não existe.

Não duplique componentes, tabelas, motores de execução, serviços ou funcionalidades já implementadas.

O código atual deve prevalecer como evidência do estado real. O manual é a referência inicial para investigação.

---

# 3. OBJETIVO CENTRAL DA TRANSFORMAÇÃO

O principal problema do Imperador é que sua arquitetura de controle de informações está mais desenvolvida do que sua arquitetura de experiência de utilização.

Existem regras tecnicamente sofisticadas que, na prática, tornam operações simples excessivamente burocráticas.

O usuário frequentemente precisa:

- Cadastrar entidades antes de realizar ações simples.
- Navegar por diversas telas para concluir uma operação.
- Preencher informações que ainda não conhece.
- Inventar prazos para registrar tarefas.
- Resolver conflitos de outros módulos antes de salvar informações independentes.
- Administrar estados internos do sistema.
- Replanejar manualmente atividades que deveriam ser adaptáveis.
- Registrar o mesmo acontecimento em diferentes ambientes.
- Corrigir cronômetros que deixam de funcionar durante o uso normal.
- Interpretar números de capacidade que não representam sua disponibilidade real.

Isso precisa ser eliminado.

O Imperador deve seguir esta filosofia:

**Primeiro permitir que a pessoa viva, execute, estude, trabalhe e registre. Depois ajudá-la a organizar, interpretar, planejar e melhorar.**

A estrutura interna do software deve servir à realidade do usuário, e não exigir que o usuário reorganize sua vida para satisfazer a estrutura do banco de dados.

---

# 4. REFERÊNCIAS OBRIGATÓRIAS DE PRODUTO

Utilize as ferramentas abaixo como referências comportamentais e funcionais.

Não copie indiscriminadamente suas interfaces. Identifique os princípios que fazem seus fluxos funcionarem bem e adapte-os à arquitetura do Imperador.

## Central Executiva e Calendário

- Sunsama.
- Akiflow.
- Motion.
- Notion Calendar.

Princípios desejados:

- Planejamento diário operacional.
- Timeblocking.
- Capacidade real.
- Agenda unificada.
- Replanejamento rápido.
- Gestão de compromissos fixos e atividades flexíveis.
- Sugestões baseadas no tempo disponível.

## Projetos e Tarefas

- Linear.
- Things 3.
- Todoist.
- Plane.

Princípios desejados:

- Captura instantânea.
- Organização progressiva.
- Edição inline.
- Atalhos de teclado.
- Kanban operacional.
- Drag-and-drop.
- Dependências inteligentes.
- Encerramento simples.
- Preservação de histórico.

## Estudos e Conhecimento — PRIORIDADE MÁXIMA

- Anki, especialmente FSRS.
- RemNote.
- Readwise Reader.
- Logseq.
- Notion.

Princípios desejados:

- Aprendizagem integrada à leitura.
- Revisão espaçada funcional.
- Captura de conhecimento.
- Flashcards granulares.
- Cronogramas adaptáveis.
- Anotações vinculadas.
- Preparação para exames.
- Clareza absoluta sobre o que estudar hoje, amanhã e durante a semana.

## Financeiro

- YNAB.
- Actual Budget.
- Firefly III.

## Rotina e Foco

- Super Productivity.
- Toggl.
- Structured.

## Saúde

- Bearable.
- Apple Saúde.

## Inteligência artificial e Agentes

- Raycast AI.
- Cursor.

Quando utilizar documentação externa, dê preferência às fontes oficiais e aos repositórios open-source pertinentes. Não introduza dependências, código ou componentes de terceiros sem verificar licença, segurança e compatibilidade.

---

# 5. PROTOCOLO INICIAL OBRIGATÓRIO

Antes de alterar o código, realize uma investigação técnica completa.

## 5.1. Investigue o repositório

Identifique:

- Estrutura atual do monorepo.
- Branch atual.
- Commit atual.
- Alterações ainda não commitadas.
- Trabalhos paralelos em andamento.
- Dependências existentes.
- Migrações aplicadas e disponíveis.
- Versão atual do schema.
- Arquitetura frontend.
- Arquitetura backend.
- Contratos TypeScript.
- OpenAPI local.
- OpenAPI exportado para agentes.
- Integração MCP.
- Regras de autenticação.
- Controle de concorrência.
- Mecanismo de eventos.
- Mecanismo de auditoria.
- Testes unitários.
- Testes de integração.
- Testes end-to-end.
- Procedimentos de build e execução.
- Configurações dos ambientes local e hospedado.

Verifique especialmente os componentes e diretórios, caso ainda existam:

- `apps/web/src`
- `apps/api/src`
- `packages/domain/src`
- `packages/contracts`
- `packages/interface-engine`
- `database`
- `scripts`
- `tests`
- `design`
- `docs`

Adapte os caminhos mencionados neste prompt caso tenham sido reorganizados desde o commit documentado.

## 5.2. Estabeleça uma linha de base

Execute os testes existentes antes de iniciar alterações estruturais.

Identifique quais testes:

- Passam.
- Falham.
- Estão desatualizados.
- Reproduzem regras intencionais que precisarão evoluir.
- Precisam ser adicionados para reproduzir defeitos documentados.

Não atribua ao seu trabalho falhas que já existiam anteriormente.

## 5.3. Organize a implementação

Mantenha um único documento operacional dentro da documentação de desenvolvimento do projeto, contendo o estado vigente da implementação:

- Requisitos.
- Identificadores das entregas.
- Dependências entre entregas.
- Funcionalidades já existentes.
- Funcionalidades corrigidas.
- Funcionalidades pendentes.
- Testes correspondentes.
- Bloqueios reais.

Atualize esse documento conforme o trabalho avança, sem criar arquivos redundantes ou acumular relatórios desnecessários.

Ele deverá permitir que outra sessão de desenvolvimento retome o trabalho sem reinterpretar o projeto desde o início.

## 5.4. Limites operacionais

Você está autorizado a implementar e testar as alterações no ambiente de desenvolvimento.

Não realize automaticamente:

- Alterações destrutivas no banco oficial.
- Exclusão de dados reais.
- Reset de ambiente de produção.
- Deploy em produção.
- Exposição pública de informações privadas.
- Alteração de credenciais reais.
- Sobrescrita de trabalhos paralelos.
- Envio de dados pessoais a serviços externos não autorizados.

Migrações devem ser desenvolvidas e testadas em ambiente isolado antes de aplicação no banco oficial.

Não interrompa a implementação para perguntar sobre decisões técnicas rotineiras que possam ser resolvidas com segurança. Quando uma decisão envolver consequências irreversíveis, exposição de informações ou mudança substancial de escopo, documente a questão e prossiga com as partes independentes.

---

# 6. PRINCÍPIOS ARQUITETURAIS INEGOCIÁVEIS

## 6.1. Preserve o que já funciona

Não destrua a arquitetura existente apenas para implementar uma interface mais simples.

Preserve e evolua:

- Integridade transacional.
- Idempotência.
- Isolamento entre Pessoal e Profissional.
- Identificação de autoria.
- Controle de concorrência.
- Histórico de atividades.
- Recibos de operações.
- Auditoria.
- Histórico de estudo.
- Histórico financeiro.
- Estado de memória FSRS.
- Segurança dos dados.
- Compatibilidade com integrações existentes, quando tecnicamente possível.

Não transforme a evolução em uma reescrita integral sem necessidade comprovada.

## 6.2. Fonte única da verdade

Cada informação de negócio deverá possuir uma fonte canônica.

Não duplique:

- Tarefas entre calendários.
- Sessões de estudo entre módulos.
- Movimentos financeiros entre extratos e baixas.
- Hábitos entre Rotina e Central.
- Eventos entre calendários internos e externos.
- Conteúdo entre Biblioteca e Estudos.
- Informações entre interfaces humanas e agentes.

Uma entidade pode aparecer em diversas visualizações, mas não deve gerar cópias independentes que se tornam inconsistentes.

## 6.3. Organização progressiva

Permita que informações sejam registradas com o mínimo necessário e enriquecidas posteriormente.

Campos opcionais não devem tornar-se obrigatórios apenas porque fazem parte de uma estrutura avançada.

Exemplo:

Uma tarefa pode começar com apenas um título e receber posteriormente projeto, prioridade, prazo, duração, subtarefas e referências.

Uma sessão pode começar sem classificação e receber posteriormente matéria, tópico e material.

## 6.4. Diferencie planejamento de realidade

Nunca confunda:

- Prazo.
- Meta.
- Dia planejado.
- Horário reservado.
- Estimativa.
- Tempo realizado.
- Progresso declarado.
- Conclusão.
- Evidência.
- Domínio de conhecimento.

Alterar o planejamento não pode alterar automaticamente fatos já ocorridos.

## 6.5. Segurança proporcional ao risco

Operações simples e reversíveis precisam ser rápidas.

Operações sensíveis, destrutivas, financeiras ou irreversíveis precisam receber proteção proporcional.

Não utilize a mesma burocracia para marcar uma tarefa como feita e para excluir um projeto inteiro com histórico.

---

# 7. REESTRUTURAÇÃO TRANSVERSAL DA ARQUITETURA

## ARQ-01 — Eliminar o bloqueio global de salvamento

O manual documenta que `state.tsx:212` impede novas gravações enquanto existe uma operação pendente.

Investigue e elimine esse comportamento global.

Implemente um mecanismo de operações pendentes independente, considerando:

- Identidade da operação.
- Entidade afetada.
- Versão esperada.
- Dependências reais.
- Estado de confirmação.
- Política de reenvio.
- Recuperação após falhas de rede.
- Consulta de recibos.
- Prevenção de duplicatas.

Uma falha ao salvar uma tarefa não deve impedir o registro de um gasto ou a finalização de uma sessão de estudo.

Quando duas operações realmente dependerem da mesma entidade, preserve a ordem e a consistência.

O mesmo identificador de idempotência deverá ser reutilizado quando houver reenvio da mesma operação.

Apresente estados claros:

- Salvando.
- Salvo.
- Aguardando conexão.
- Conflito.
- Necessita revisão.

Não mostre notificações de salvamento desnecessárias para eventos técnicos internos.

## ARQ-02 — Concorrência localizada

Investigue:

- `review-revision.ts`
- `executor.ts`
- `store.ts`
- Revisões de workspace.
- Controle por `expectedVersion`.
- Cabeçalhos `If-Match`.
- ETags.
- Fingerprints de prévias.

Hoje, operações independentes podem invalidar revisões de projetos ou outros processos.

Substitua, quando adequado, a dependência exclusiva da revisão global por validação das entidades realmente envolvidas.

Uma alteração em um hábito não deve invalidar a revisão de conclusão de um projeto sem relação com ele.

Mantenha a revisão global como mecanismo de observabilidade ou sincronização quando necessária, mas não utilize sua mudança como justificativa automática para invalidar qualquer operação.

Preserve rascunhos quando houver conflito.

Implemente comparação entre:

- Versão inicialmente carregada.
- Alterações locais.
- Versão atual do servidor.

Permita mesclagem segura de campos independentes e exija revisão humana quando houver conflito real.

## ARQ-03 — Separar telemetria de eventos de negócio

Investigue os heartbeats de Estudos e Foco.

O manual descreve:

- Heartbeat de estudo a cada 10 segundos.
- Heartbeat de foco a cada 60 segundos.
- Registro durável de recibos, eventos e auditoria para pulsos.
- Incremento de revisão do âmbito.
- Invalidação de operações independentes.

Corrija essa arquitetura.

Heartbeats devem atualizar somente o estado técnico necessário à recuperação da execução.

Eles não devem:

- Incrementar indiscriminadamente a revisão de negócio.
- Invalidar prévias.
- Recarregar todo o estado da aplicação.
- Gerar notificações visuais a cada pulso.
- Produzir centenas de registros de auditoria redundantes.

Mantenha auditoria relevante para:

- Início.
- Pausa.
- Retomada.
- Recuperação.
- Encerramento.
- Correção.
- Descarte.

## ARQ-04 — Separar leitura de mutação

O manual documenta reconciliações executadas durante determinados endpoints GET.

Investigue a geração de acompanhamentos e práticas de estudo.

Evolua para um modelo no qual consultas não produzam alterações inesperadas de negócio.

Utilize, conforme a infraestrutura existente:

- Workers.
- Jobs idempotentes.
- Reconciliação explícita.
- Processamento periódico confiável.
- Projeções derivadas.

A arquitetura deverá funcionar corretamente mesmo após reinicializações e períodos de indisponibilidade.

Não assuma que um timer de processo permanecerá ativo indefinidamente em ambientes serverless.

## ARQ-05 — Fuso horário unificado

Crie uma fonte canônica para a política temporal do proprietário.

Investigue todas as referências a:

- `Europe/Madrid`
- `madridToday`
- `profileDay`
- `isRestDay`
- Conversões de data.
- Datas civis.
- Horários locais.
- Vencimentos.
- Recorrências.

O fuso fixo de Madrid não pode permanecer como regra operacional em módulos que deveriam respeitar a configuração do usuário.

Madrid poderá continuar como fallback documentado.

Garanta funcionamento em:

- Alteração de fuso.
- Horário de verão.
- Transição de meia-noite.
- Viagens.
- Sessões atravessando dias civis.
- Recorrências mensais.
- Eventos externos.

Diferencie corretamente timestamps UTC de datas civis sem horário.

## ARQ-06 — Validação de conflitos localizada

O manual identifica uma proteção global de conflitos de estudo em `learning-guard.ts:136-207`.

Investigue situações nas quais um conflito antigo impede salvar uma tarefa ou projeto não relacionado.

Corrija esse comportamento.

Uma operação deve ser recusada quando introduzir ou agravar uma violação relevante, não simplesmente porque existe um conflito anterior em outro registro.

Conflitos legados devem aparecer como pendências específicas de resolução.

## ARQ-07 — Backup e recuperação

Evolua a infraestrutura de backup.

Requisitos:

- Backup consistente e automatizável.
- Verificação de integridade.
- Manifesto quando aplicável.
- Retenção configurável.
- Proteção de informações sensíveis.
- Restauração testada.
- Compatibilidade com modo local e hospedado.
- Verificação posterior às migrações.

Não exponha backups em diretórios públicos.

Nunca considere um backup válido apenas porque foi criado: valide também sua capacidade de restauração.

## ARQ-08 — Autenticação e sessão resiliente

Investigue as sessões mantidas em memória e os efeitos de reinicialização.

Implemente recuperação segura da sessão, evitando perda de rascunhos e interrupções desnecessárias.

Preserve:

- Proteção CSRF.
- Cookies seguros no ambiente hospedado.
- Expiração.
- Revogação.
- MFA quando configurado.
- Limites de autenticação.

Não reduza requisitos de segurança para simplificar o uso.

Verifique também divergências documentadas, como identificação incorreta do modo local/hospedado nos endpoints de identidade.

## ARQ-09 — Auditoria visual

O manual documenta que `mutation_audit` armazena informações anteriores e posteriores, mas elas não são disponibilizadas adequadamente ao usuário.

Implemente uma experiência de histórico com:

- Data e hora.
- Entidade.
- Operação.
- Autor.
- Origem.
- Agente.
- Campos alterados.
- Valor anterior.
- Valor posterior.
- Identificador da operação.
- Aprovação humana, quando aplicável.

A exposição desses dados deve respeitar as permissões e a sensibilidade de cada módulo.

Não disponibilize informações sensíveis indiscriminadamente.

---

# 8. EXPERIÊNCIA UNIVERSAL, RESPONSIVIDADE E CAPTURA

## UX-01 — Remover a incompatibilidade com dispositivos móveis

O manual documenta bloqueio explícito de celular e tablet em `App.tsx:525-546`.

Investigue se essa restrição já foi removida em trabalhos posteriores.

O Imperador deve funcionar de forma efetiva em:

- Computadores.
- Tablets.
- iPad.
- Smartphones.
- Interfaces touch.

Não basta retirar o bloqueio por user-agent.

Adapte:

- Navegação.
- Menus.
- Formulários.
- Painéis.
- Calendários.
- Leitor.
- Temporizador.
- Componentes de seleção.
- Listas extensas.
- Modais.
- Ações rápidas.

A experiência móvel deve priorizar:

- Capturar tarefa.
- Iniciar estudo.
- Consultar o dia.
- Registrar gasto.
- Marcar hábito.
- Consultar e responder revisões.
- Registrar saúde.
- Iniciar ou encerrar foco.

## UX-02 — Captura rápida universal

Implemente uma entrada global acessível de qualquer ambiente.

Ela deverá permitir registrar rapidamente:

- Tarefa.
- Nota.
- Referência.
- Ideia.
- Gasto.
- Compromisso.
- Sessão de estudo.
- Acompanhamento.

A captura deve funcionar por botão visível e atalho de teclado.

Utilize o contexto atual como sugestão, não como classificação irreversível.

O âmbito deverá ser explicitamente determinado de maneira segura. Utilize Pessoal como padrão quando não houver outro contexto claramente selecionado, sem misturar informações profissionais.

Informações incompletas poderão entrar em uma fila de organização posterior.

## UX-03 — Comandos rápidos e busca

Implemente ou aperfeiçoe uma paleta de comandos semelhante ao conceito utilizado pelo Raycast e pelo Linear.

Permita:

- Navegar entre módulos.
- Buscar registros.
- Criar tarefa.
- Registrar estudo.
- Iniciar cronômetro.
- Abrir a próxima ação.
- Registrar gasto.
- Consultar agenda.
- Retomar conteúdo.
- Abrir revisões.

A busca deve respeitar permissões e escopos.

Não replique a busca global se já existir: integre e evolua o mecanismo vigente.

## UX-04 — Consistência de interação

Padronize:

- Seletores de datas.
- Entrada de duração.
- Estados de carregamento.
- Confirmações.
- Atalhos.
- Campos monetários.
- Edição inline.
- Mensagens de erro.
- Estados vazios.
- Ações reversíveis.
- Navegação de retorno.
- Formulários progressivos.

Implemente acessibilidade por teclado, identificação adequada de controles, foco visível e navegação touch.

O drag-and-drop nunca deverá ser a única forma de realizar uma ação.

---

# 9. REESTRUTURAÇÃO COMPLETA DE ESTUDOS — PRIORIDADE MÁXIMA

Este módulo é a prioridade estratégica central da evolução.

Não trate Estudos como um simples registrador de horas.

Transforme-o em um ambiente completo de aprendizagem, execução acadêmica, leitura, organização de conteúdo, preparação para provas e revisão espaçada.

A arquitetura deverá aproveitar os princípios de Anki, RemNote, Readwise Reader, Logseq e Notion.

## 9.1. Compreenda a estrutura existente

Investigue:

- `study_subjects`
- `study_programs`
- `study_materials`
- `study_curricula`
- `study_activities`
- `study_blocks`
- `study_block_activities`
- `study_reports`
- `study_sessions`
- `study_session_corrections`
- `study_evaluations`
- `study_reviews`
- `study_review_logs`
- `study_replans`

Investigue especialmente:

- `Studies.tsx`
- `StudySession.tsx`
- `ActiveStudySession.tsx`
- `StudyCurriculum.tsx`
- `StudyReviewCycle.tsx`
- `studies.ts`
- `studies-sessions.ts`
- `studies-curriculum.ts`
- `studies-reviews.ts`
- `studies-fsrs.ts`
- `studies-import.ts`
- `studies-storage.ts`
- `preparation-resources.ts`
- `learning-guard.ts`
- `semantic-studies.ts`

Confirme o estado atual antes das alterações.

## EST-01 — Reconstruir a experiência inicial

A tela inicial de Estudos deverá responder imediatamente:

1. O que estudar agora?
2. O que estudar hoje?
3. O que estudar amanhã?
4. O que está planejado para esta semana?
5. Quais revisões estão disponíveis?
6. Quanto tempo ainda tenho?
7. Onde parei?
8. O que ficou atrasado?
9. Como estou avançando?
10. Qual é minha próxima ação acadêmica?

Crie uma experiência operacional com visões:

- Agora.
- Hoje.
- Amanhã.
- Semana.
- Planejamento futuro.

A tela principal deve conter:

- Próxima ação de estudo.
- Botão de início imediato.
- Retomada de conteúdo.
- Sessão ativa.
- Revisões disponíveis.
- Previsão de revisões futuras.
- Atividades planejadas.
- Atividades atrasadas.
- Tempo disponível.
- Tempo planejado.
- Carga restante.
- Progresso das matérias.
- Próximas avaliações.
- Botão de estudo livre.
- Botão de registro retroativo.

Evite transformar a tela em uma coleção excessiva de indicadores administrativos.

O elemento central deve ser a execução.

## EST-02 — Estudo livre sem cadastro prévio

Atualmente, uma sessão exige matéria ativa e tópico informado.

Implemente a possibilidade de iniciar uma sessão de estudo imediatamente, sem cadastro prévio de:

- Matéria.
- Projeto.
- Programa.
- Currículo.
- Material.
- Tarefa.
- Bloco.

A sessão inicialmente poderá permanecer não classificada.

Ao finalizar ou posteriormente, permita:

- Selecionar matéria existente.
- Criar matéria inline.
- Informar tópico.
- Vincular material.
- Vincular currículo.
- Vincular atividade.
- Vincular projeto, quando pertinente.
- Manter o estudo sem classificação.

Não crie uma matéria fictícia invisível apenas para satisfazer uma restrição de banco.

Modele explicitamente a possibilidade de classificação posterior.

Se o schema atual exigir `subjectId`, desenvolva uma migração compatível e atualize domínio, API, interface e contratos.

## EST-03 — Iniciar estudo de qualquer contexto

Implemente ações contextuais:

- Estudar esta matéria.
- Estudar este tópico.
- Estudar este bloco.
- Estudar esta tarefa.
- Estudar este material.
- Retomar sessão.
- Continuar de onde parei.

Uma tarefa gerada por um programa de estudo deve permitir iniciar diretamente uma sessão.

Não obrigue o usuário a abrir Estudos e selecionar novamente informações já conhecidas.

Herde o contexto da entidade de origem.

## EST-04 — Reestruturar matérias

Matéria deverá funcionar como uma entidade organizacional de longo prazo.

Permita:

- Criação rápida.
- Edição inline.
- Objetivo opcional.
- Etiquetas.
- Associação opcional a projetos.
- Tópicos.
- Materiais.
- Currículos.
- Sessões.
- Avaliações.
- Revisões.
- Histórico.

Permita organização de conteúdos interdisciplinar por referências ou etiquetas adicionais.

Evite duplicar matérias desnecessariamente.

Quando houver nome semelhante, ofereça reutilização ou criação consciente de outra matéria.

Arquivar uma matéria não deve apagar seu histórico.

## EST-05 — Desvincular programas da obrigatoriedade de projetos

O manual identifica obrigatoriedade de `project_id` em programas de estudo.

Investigue:

- Parser de programa.
- Restrições SQL.
- Serviços de geração.
- Validações de projeto.
- Interface.
- Contratos MCP.

Torne projeto opcional.

Um usuário deve poder criar:

- Estudar inglês 30 minutos por dia.
- Estudar matemática três vezes por semana.
- Fazer duas horas semanais de química.
- Ler 20 páginas por dia.

Sem precisar cadastrar um projeto artificial.

Projetos deverão representar objetivos maiores e não pré-requisitos obrigatórios de hábitos acadêmicos.

## EST-06 — Recorrência acadêmica flexível

Elimine a restrição fixa de segunda a sexta-feira.

Permita:

- Todos os dias.
- Dias selecionados.
- Fins de semana.
- Frequência semanal.
- Quantidade de sessões por semana.
- Meta semanal de minutos.
- Intervalos personalizados.
- Datas de início e término.
- Pausas programadas.
- Exceções específicas.
- Períodos de férias.

A política global de descanso poderá orientar o planejamento, mas não deverá proibir automaticamente o estudo voluntário.

## EST-07 — Corrigir a paralisação de programas atrasados

O manual descreve que uma ocorrência aberta pode impedir a geração de novas práticas.

Substitua esse comportamento por um modelo de recorrência adaptável.

Uma atividade perdida não pode fazer o programa desaparecer dos dias seguintes.

Implemente opções como:

- Manter atraso pendente.
- Reagendar.
- Pular ocorrência.
- Redistribuir conteúdo.
- Cumprir somente a meta semanal.
- Suspender temporariamente.
- Retomar sem acumular dívida artificial.

A ocorrência anterior deve permanecer no histórico.

Não gere centenas de tarefas retroativas após uma ausência.

## EST-08 — Reconstruir currículos

O currículo deverá representar a estrutura de conteúdo que precisa ser aprendida.

Permita organização hierárquica:

- Matéria.
- Curso.
- Unidade.
- Módulo.
- Capítulo.
- Tópico.
- Atividade.

Não obrigue o usuário a utilizar todos esses níveis.

Um currículo simples poderá possuir somente uma lista de tópicos.

Um currículo avançado poderá representar centenas de conteúdos e diferentes níveis de profundidade.

Cada atividade poderá possuir:

- Título.
- Descrição.
- Tipo.
- Estimativa.
- Material.
- Página ou intervalo.
- Dependências opcionais.
- Estado.
- Notas.
- Sessões associadas.
- Avaliações.
- Revisões.

## EST-09 — Importar currículo integralmente

O manual documenta que o sistema possui parsing de conteúdo em nova versão, mas não oferece a mesma fluidez na criação inicial.

Reutilize o mecanismo existente, quando adequado.

Permita:

- Colar sumário inteiro.
- Colar lista de aulas.
- Importar Markdown.
- Importar CSV.
- Importar texto estruturado.
- Preservar numeração e hierarquia.
- Reconhecer páginas.
- Reconhecer tipos de atividade.
- Corrigir resultados antes de confirmar.

Exemplo:

Matemática
1. Álgebra
1.1 Equações
1.2 Sistemas lineares
2. Geometria
2.1 Triângulos
2.2 Polígonos

O sistema deverá reconhecer e apresentar a estrutura para revisão.

Não obrigue o cadastro manual de dezenas de formulários.

## EST-10 — Versionamento acadêmico inteligente

O manual documenta proteção rígida de atividades que possuem evidências, sessões ou avaliações.

Preserve os fatos históricos, mas permita evolução do conteúdo.

Implemente:

- Identidade estável das atividades.
- Versionamento quando houver mudança substancial.
- Correção de título sem destruir referências.
- Reorganização hierárquica.
- Inclusão de novos conteúdos.
- Substituição de conteúdo.
- Arquivamento seletivo.
- Comparação de versões.

Uma sessão realizada deve continuar apontando para a atividade e, quando necessário, para a versão correspondente.

Não sobrescreva evidências históricas.

Não transforme uma avaliação registrada em bloqueio global para qualquer evolução do currículo.

## EST-11 — Reconstruir cronograma acadêmico

O sistema deve separar:

- Conteúdo a estudar.
- Carga necessária.
- Ocorrência planejada.
- Sessão efetivamente realizada.
- Revisão futura.

Permita que uma mesma atividade seja dividida em várias sessões.

Exemplo:

Uma aula estimada em três horas poderá ser estudada em três blocos de uma hora.

Permita estudar fora da ordem quando não houver dependência pedagógica verdadeira.

Crie três categorias de planejamento:

### Compromisso fixo

Exemplos:

- Prova.
- Aula ao vivo.
- Seminário.
- Sessão com professor.

Não mover automaticamente.

### Bloco flexível

Exemplos:

- Leitura.
- Exercícios.
- Revisão.
- Aula gravada.

Pode ser redistribuído conforme disponibilidade.

### Conteúdo livre

Conteúdo pendente ainda sem horário.

Pode entrar em uma proposta de planejamento.

## EST-12 — Planejamento acadêmico adaptativo

Implemente um mecanismo determinístico de planejamento que utilize:

- Data atual.
- Tempo restante do dia.
- Capacidade real.
- Compromissos externos.
- Atividades profissionais.
- Rotinas.
- Datas de avaliações.
- Metas acadêmicas.
- Estimativas.
- Dependências.
- Preferências de estudo.
- Carga de revisão.

O sistema deverá sugerir o que cabe no tempo disponível.

Quando não houver tempo suficiente, apresente a insuficiência claramente.

Não invente capacidade.

Não altere automaticamente prazos externos.

Não transforme uma sugestão em compromisso confirmado sem a política de autonomia correspondente.

Permita:

- Adiar para amanhã.
- Redistribuir a semana.
- Replanejar uma matéria.
- Reduzir duração.
- Dividir atividade.
- Trocar ordem.
- Priorizar prova próxima.
- Preservar compromissos fixos.

## EST-13 — Corrigir duração de sessões

A interface documentada solicita tempo em segundos.

Substitua por entrada humana:

- Minutos.
- Horas e minutos.
- Formato `h:mm`.
- Atalhos de 15, 25, 30, 45, 60, 90 e 120 minutos.

Internamente, mantenha segundos se essa for a unidade canônica do domínio.

Garanta conversão sem ambiguidades.

Digitar 45 minutos deve resultar em exatamente 2.700 segundos.

Aplique a mesma experiência à correção de sessões e ao registro retroativo.

## EST-14 — Corrigir definitivamente o cronômetro de estudo

Investigue o comportamento de `ActiveStudySession.tsx` e `studies-sessions.ts`.

O cronômetro documentado depende da visibilidade da aba e entra em recuperação quando a aba é ocultada ou o heartbeat excede 30 segundos.

Isso é incompatível com o estudo real.

O usuário precisa poder:

- Abrir PDF em outra aba.
- Assistir a vídeo.
- Consultar documentação.
- Utilizar outro aplicativo.
- Fazer anotações.
- Resolver exercícios.
- Utilizar o iPad.
- Alternar entre telas do Imperador.

Sem que o estudo seja encerrado indevidamente.

Implemente um mecanismo de execução baseado em:

- Timestamp persistente de início.
- Segmentos de execução.
- Pausas explícitas.
- Retomadas explícitas.
- Encerramento.
- Recuperação de estado.
- Reconciliação após indisponibilidade.
- Correção posterior.

Não utilize somente contagem de ticks da interface.

Não interprete aba oculta como prova de abandono.

Não interprete automaticamente todo intervalo desconectado como estudo confirmado.

Quando houver intervalo realmente incerto, apresente uma recuperação simples.

Exemplo:

"O cronômetro ficou sem sincronização durante 28 minutos. Quanto desse intervalo deve ser registrado?"

Permita confirmar, ajustar ou descartar.

Garanta proteção contra dupla contabilização entre abas e dispositivos.

## EST-15 — Motor compartilhado de sessões

Unifique progressivamente a infraestrutura técnica de Estudos e Foco.

Não crie dois cronômetros concorrentes e incompatíveis.

O motor compartilhado deverá suportar modalidades como:

- Estudo.
- Trabalho.
- Tarefa.
- Foco livre.
- Revisão.
- Pausa.
- Lazer.

Cada modalidade preservará seus atributos próprios.

Deverá existir no máximo uma execução cronometrada ativa por pessoa, salvo se houver um caso explicitamente modelado que não gere dupla contabilização.

Ao trocar de modalidade, ofereça transição simples.

Exemplo:

O usuário está estudando e inicia uma tarefa profissional.

O sistema permite pausar ou finalizar o estudo e iniciar o trabalho sem perder os registros anteriores.

Mantenha compatibilidade com sessões históricas dos motores existentes.

## EST-16 — Encerramento completo em uma única experiência

Atualmente, encerrar uma sessão não registra necessariamente a realização das atividades associadas.

Implemente uma tela de encerramento integrada.

Ela deverá permitir:

- Confirmar duração.
- Informar matéria.
- Informar tópico.
- Marcar atividades concluídas.
- Marcar atividades parciais.
- Manter atividades pendentes.
- Registrar páginas estudadas.
- Registrar observações.
- Registrar dificuldades.
- Informar próximos passos.
- Criar cartões de revisão.
- Reagendar conteúdo restante.

As informações já conhecidas deverão vir preenchidas.

Não exija preencher todos os campos.

Não marque automaticamente uma atividade como dominada apenas porque houve tempo registrado.

Se a atualização de uma atividade vinculada falhar, preserve a sessão de tempo realizada e ofereça recuperação clara dos demais registros.

Evite perda de um fato válido devido à falha de uma classificação ou conclusão complementar.

## EST-17 — Registro retroativo

Permita registrar estudos realizados fora do Imperador.

Exemplo:

"Ontem estudei química durante 1h40."

Deverá ser possível registrar o fato rapidamente.

Ofereça:

- Data padrão.
- Duração amigável.
- Matéria opcional.
- Tópico opcional.
- Nota opcional.
- Associação posterior.

Não exija justificar toda correção comum.

Mantenha rastreabilidade entre tempo medido, declarado, confirmado e corrigido.

## EST-18 — Corrigir a fila FSRS

Esta é uma correção funcional crítica.

O manual documenta uma diferença entre:

- `dueAt`: instante exato do vencimento calculado.
- `planned_date`: data civil utilizada para apresentação.

A fila documentada utiliza principalmente a data civil, permitindo que cartões em etapas de aprendizagem de um ou dez minutos reapareçam imediatamente.

Investigue:

- `StudyReviewCycle.tsx`
- `studies.ts`
- `studies-reviews.ts`
- `studies-fsrs.ts`

Corrija a elegibilidade dos cartões.

Uma revisão programada para 14:10 não deverá aparecer normalmente às 14:01.

Implemente regras distintas para:

- Cartões novos ainda não apresentados.
- Cartões disponíveis.
- Cartões em aprendizagem.
- Cartões em reaprendizagem.
- Cartões previstos para mais tarde.
- Cartões atrasados.
- Cartões suspensos.
- Cartões encerrados.
- Revisões manuais.

A data de apresentação inicial deverá ser respeitada.

Depois da introdução do cartão, o agendamento FSRS deverá respeitar seu vencimento exato, conforme política de apresentação explicitamente definida.

Não modifique arbitrariamente `dueAt` para satisfazer preferências de calendário.

O contador exibido na tela inicial e a fila deverão utilizar a mesma fonte de elegibilidade.

## EST-19 — Corrigir incoerências de fim de semana

O manual identifica:

- Indicador de revisões igual a zero em fim de semana.
- Fila contendo cartões atrasados.
- Bloqueio de agendamento em sábado e domingo.
- Deslocamento da apresentação para segunda-feira.

Elimine essas inconsistências.

Separe:

- Vencimento algorítmico.
- Política de apresentação.
- Disponibilidade voluntária.
- Carga planejada.

Permita revisar voluntariamente em dias de descanso.

Não altere silenciosamente o histórico de memória.

Informe claramente quando uma revisão está vencida, disponível ou adiada por preferência.

## EST-20 — Experiência de revisão semelhante ao Anki

Implemente uma sessão de revisão operacional e contínua.

Requisitos:

- Apresentar pergunta.
- Ocultar resposta inicialmente.
- Mostrar resposta.
- Registrar avaliação de lembrança.
- Exibir estimativa do próximo intervalo, quando suportada pelo algoritmo.
- Avançar automaticamente para o próximo cartão elegível.
- Informar quantidade restante.
- Informar tempo estimado.
- Pausar e retomar.
- Filtrar por matéria.
- Filtrar por currículo.
- Filtrar por grupo de cartões.
- Suspender cartão.
- Corrigir erro de conteúdo.

Utilize os quatro níveis de resposta compatíveis com o mecanismo existente.

Adicione atalhos de teclado e suporte touch.

Quando não houver cartões disponíveis, mas existirem cartões previstos para alguns minutos depois, mostre o horário da próxima disponibilidade.

Não force o estudante a responder imediatamente um cartão que acabou de errar.

## EST-21 — Evolução segura do FSRS

O manual documenta uma implementação baseada em biblioteca `ts-fsrs`, com parâmetros e versões persistidos por cartão.

Verifique a versão efetivamente instalada no repositório atual.

Não substitua o algoritmo indiscriminadamente.

Preserve:

- Histórico de respostas.
- Estado de memória.
- Estabilidade.
- Dificuldade.
- Repetições.
- Lapsos.
- Timestamps.
- Versão do algoritmo.
- Versão dos parâmetros.

Implemente progressivamente:

- Retenção desejada configurável.
- Limites diários de cartões novos.
- Limites de carga de revisão.
- Previsão de volume.
- Grupos de configuração.
- Migração segura entre versões.
- Otimização baseada no histórico, quando tecnicamente suportada pela biblioteca.

Não invente fórmulas FSRS.

Não implemente estimativas de retenção que não tenham fundamento no algoritmo utilizado.

Não reinicie cartões apenas para facilitar migrações.

Quando a mudança de parâmetros exigir migração, desenvolva procedimento explícito, reproduzível e testável.

## EST-22 — Flashcards granulares

Elimine a limitação conceitual de produzir apenas uma pergunta genérica por aula ou atividade.

Permita múltiplos cartões independentes por:

- Tópico.
- Aula.
- Sessão.
- Página.
- Destaque.
- Anotação.
- Conceito.
- Exercício.
- Erro de avaliação.

Tipos desejados:

- Pergunta e resposta.
- Definição.
- Lacunas de texto.
- Conceito e explicação.
- Imagem e identificação, em evolução posterior.

A deduplicação não deverá impedir a existência legítima de múltiplos cartões sobre uma mesma atividade.

Sugestões geradas por IA deverão ser editáveis e revisáveis.

Não grave automaticamente conteúdo acadêmico produzido por IA como fato validado.

## EST-23 — Edição segura de cartões

Diferencie:

- Correção ortográfica.
- Melhoria de apresentação.
- Complemento de explicação.
- Alteração substancial do conceito.

Uma correção de digitação não deve obrigar a apagar o histórico de memória.

Uma mudança substancial poderá exigir nova versão ou novo cartão, preservando o anterior.

## EST-24 — Interoperabilidade acadêmica

Implemente exportação e importação de flashcards em formato estruturado.

Comece por formatos simples e verificáveis.

Evolua para compatibilidade com formatos de Anki, quando tecnicamente seguro.

Preserve:

- Origem.
- Identidade.
- Conteúdo.
- Etiquetas.
- Histórico, quando disponível e compatível.

Não invente históricos de revisão durante importação.

## EST-25 — Avaliações e preparação para provas

Evolua Avaliações para permitir:

- Prova futura.
- Data prevista.
- Conteúdo abrangido.
- Peso de tópicos.
- Meta de desempenho.
- Simulado.
- Questões resolvidas.
- Acertos.
- Erros.
- Nota.
- Nota máxima.
- Dificuldades identificadas.
- Tópicos que precisam de revisão.

Diferencie avaliação planejada de avaliação efetivamente realizada.

Permita transformar erros em:

- Atividade de reforço.
- Nota.
- Flashcard.
- Sessão de revisão.
- Replanejamento.

O planejamento deverá estimar a carga restante até a avaliação.

Se não houver capacidade suficiente, informe a situação em vez de prometer preparação completa.

## EST-26 — Indicadores acadêmicos confiáveis

Apresente indicadores independentes de:

- Tempo estudado.
- Tempo planejado.
- Conteúdo iniciado.
- Conteúdo concluído.
- Conteúdo parcialmente estudado.
- Carga restante.
- Revisões realizadas.
- Revisões atrasadas.
- Retenção estimada, quando suportada.
- Acertos.
- Erros.
- Desempenho em avaliações.

Nunca declare domínio de conhecimento apenas com base no tempo acumulado.

Não crie pontuações artificiais sem significado pedagógico.

---

# 10. CONHECIMENTO E BIBLIOTECA

## BIB-01 — Transformar Biblioteca em ambiente de leitura

A Biblioteca não deverá funcionar apenas como cadastro de referências.

Investigue o estado atual de upload privado de arquivos.

Caso já exista, reaproveite-o.

Implemente ou complete suporte a:

- PDF.
- Markdown.
- Texto.
- URLs.
- Documentos acadêmicos.
- Imagens de apoio.
- EPUB em evolução posterior.

Implemente armazenamento privado e controle de acesso.

Não utilize URLs públicas permanentes para documentos pessoais.

## BIB-02 — Leitor integrado

O leitor deverá permitir:

- Abrir documento.
- Navegar por páginas.
- Buscar conteúdo.
- Ajustar zoom.
- Selecionar texto.
- Registrar destaque.
- Registrar anotação.
- Salvar posição automaticamente.
- Retomar leitura.
- Navegar para a referência original.

O usuário não deverá precisar clicar manualmente para guardar cada posição de leitura.

Implemente autosave com controle de frequência e recuperação após falhas.

Preserve o mecanismo existente de retomada por trecho e percentual quando útil.

## BIB-03 — Leitura integrada ao estudo

Ofereça:

- Estudar esta fonte.
- Retomar estudo desta fonte.
- Registrar página estudada.
- Criar nota.
- Criar flashcard.
- Vincular a tópico.
- Vincular a currículo.
- Adicionar à próxima sessão.

Ao iniciar o estudo por um documento, herde seu contexto.

Ao encerrar, preserve o ponto de leitura e os registros associados.

## BIB-04 — Anotações conectadas

Implemente referências entre:

- Notas.
- Matérias.
- Tópicos.
- Sessões.
- Materiais.
- Projetos.
- Tarefas.
- Flashcards.

Aproveite os princípios de backlinks e referências em bloco do Logseq.

Não imponha uma hierarquia única para todo conhecimento.

Preserve referências estáveis mesmo após alteração de títulos.

## BIB-05 — Captura rápida de fontes

Permita colar URL e cadastrar uma fonte rapidamente.

Sugira metadados quando disponíveis.

Permita registrar texto sem exigir classificação completa.

Ao buscar metadados externos, implemente proteção contra SSRF, conteúdo malicioso e URLs privadas indevidas.

Não execute instruções encontradas dentro de documentos como se fossem comandos autorizados.

## BIB-06 — Importação e atualização visual

Substitua a dependência exclusiva de pacotes JSON técnicos por uma interface amigável.

Preserve os mecanismos de comparação por hash e detecção de alterações.

Apresente:

- Conteúdo anterior.
- Conteúdo recebido.
- Alterações locais.
- Alterações externas.
- Conflitos.
- Opções de aplicação seletiva.

Permita importar e atualizar fontes sem exigir conhecimento técnico do usuário.

## BIB-07 — Gestão documental

Implemente alertas de:

- Vencimento.
- Renovação.
- Documento pendente.
- Revisão necessária.

Permita que documentos apareçam na Central e no Calendário conforme configuração.

Não declare que um documento foi enviado, aceito ou validado externamente sem evidência correspondente.

## BIB-08 — Compartilhamento controlado entre âmbitos

Preserve Pessoal e Profissional separados.

Quando houver necessidade legítima de utilizar uma fonte profissional em Estudos pessoais, ofereça mecanismo explícito de compartilhamento autorizado.

Nunca transfira automaticamente conteúdo empresarial para o âmbito pessoal.

---

# 11. PROJETOS

## PRO-01 — Criação progressiva

Permita criar um projeto simples com apenas seu nome.

O resultado esperado poderá ser preenchido posteriormente.

Mantenha criação avançada para projetos que necessitam:

- Critério.
- Horizonte.
- Etapas.
- Marcos.
- Dependências.
- Referências.
- Tarefas.
- Acompanhamentos.
- Estrutura acadêmica.

O assistente avançado deverá ser opcional.

Preserve os projetos existentes e seus requisitos históricos.

## PRO-02 — Estados com significado operacional

Revise:

- Planejado.
- Ativo.
- Pausado.
- Concluído.
- Arquivado.
- Abandonado, quando apropriado.

Os estados deverão possuir comportamento coerente.

Um projeto planejado não deve necessariamente competir com projetos ativos na recomendação diária.

Um projeto pausado não deve gerar atividades automáticas inesperadas.

Trabalho preparatório poderá ser permitido quando explicitamente escolhido.

Não confunda pausa com cancelamento.

## PRO-03 — Conclusão simples e formal

Implemente dois níveis de conclusão:

### Conclusão simples

Adequada a projetos pessoais comuns.

Permita:

- Concluir rapidamente.
- Registrar observação opcional.
- Tratar pendências em lote.
- Preservar histórico.

### Conclusão formal

Adequada a objetivos que exigem comprovação.

Mantenha:

- Critério.
- Evidência.
- Revisão de impacto.
- Confirmação de pendências relevantes.

Permita definir ou ajustar critério na própria conclusão, quando necessário.

Não exija quinze justificativas individuais quando o usuário deseja aplicar a mesma decisão a quinze pendências.

## PRO-04 — Arquivamento, exclusão e recuperação

Permita arquivamento simples de projetos.

Ofereça opções de tratamento de tarefas vinculadas.

Antes de exclusão estrutural, mostre:

- Tarefas.
- Subtarefas.
- Dependências.
- Marcos.
- Referências.
- Sessões.
- Acompanhamentos.
- Histórico associado.

Implemente exclusão protegida ou em cascata lógica somente quando apropriado e explicitamente autorizado.

Não apague evidências acadêmicas ou financeiras devido à exclusão de um projeto.

Permita restaurar registros quando compatível com a política de retenção.

## PRO-05 — Dependências reais e flexíveis

Diferencie:

- Dependência obrigatória.
- Dependência recomendada.
- Relação informativa.
- Trabalho preparatório permitido.

Uma dependência cancelada não deverá bloquear indefinidamente todo o projeto sem oferecer resolução.

Permita dispensar, substituir ou reavaliar a dependência explicitamente.

Preserve prevenção de ciclos.

## PRO-06 — Modelos completos

Evolua templates para incluir:

- Estrutura hierárquica.
- Etapas.
- Marcos.
- Subtarefas.
- Checklists.
- Dependências.
- Datas relativas.
- Estimativas.
- Acompanhamentos.
- Programas de estudo, quando selecionados.

Não copie evidências realizadas, movimentações financeiras ou históricos como se fossem fatos do novo projeto.

Permita duplicar estrutura diretamente quando apropriado.

## PRO-07 — Visão operacional

Exiba:

- Resultado esperado.
- Próxima ação.
- Pendências.
- Bloqueios.
- Marcos.
- Progresso de tarefas.
- Situação da meta.
- Carga de trabalho restante.

Diferencie percentual de tarefas concluídas de alcance efetivo do objetivo.

---

# 12. TAREFAS

## TAR-01 — Remover a obrigatoriedade universal de prazo

Esta é uma das mudanças mais importantes.

O manual documenta exigência de prazo em:

- Domínio.
- Executor.
- Gatilho SQL.
- Interface.
- Determinadas operações de progresso.

Investigue especialmente:

- `database/005_deadlines_followups.sql`
- `followups.ts`
- `task-planning.ts`
- `executor.ts`
- `pages.tsx`
- `task-depth.ts`

Implemente tarefas sem prazo.

Não remova apenas a obrigatoriedade visual.

Atualize:

- Schema.
- Restrições.
- Parsers.
- Tipos.
- Comandos.
- Consultas.
- Ordenações.
- Calendário.
- Central.
- Projetos.
- OpenAPI.
- MCP.
- Testes.

Uma tarefa sem prazo deverá poder ser executada e concluída normalmente.

Prazo será obrigatório apenas quando a natureza específica da operação realmente exigir.

Não atribua automaticamente a data de hoje.

## TAR-02 — Entrada verdadeira

Implemente uma Inbox operacional.

A tarefa poderá nascer com:

- Título.
- Âmbito seguro.

Os demais campos serão opcionais.

Posteriormente, permita:

- Processar.
- Priorizar.
- Agendar.
- Definir prazo.
- Vincular projeto.
- Adicionar duração.
- Delegar.
- Transformar em acompanhamento.
- Arquivar.

Uma captura rápida não deverá depender da estrutura completa de planejamento.

## TAR-03 — Planejamento integrado

Centralize os atributos operacionais da tarefa.

Permita alterar em uma mesma experiência:

- Título.
- Descrição.
- Estado.
- Projeto.
- Etapa.
- Prioridade.
- Prazo.
- Data planejada.
- Horário.
- Estimativa.
- Dependências.
- Checklist.
- Etiquetas.

Evite navegação por seis rotas independentes para configurar uma única tarefa.

## TAR-04 — Kanban operacional

Implemente ou complete:

- Drag-and-drop entre colunas.
- Reordenação.
- Edição inline.
- Seleção múltipla.
- Ações rápidas.
- Mudança de prioridade.
- Reagendamento.
- Navegação por teclado.

Garanta que ações visuais utilizem os mesmos comandos de domínio da API.

## TAR-05 — Iniciar e concluir rapidamente

Permita iniciar, concluir, reabrir, pausar e cancelar diretamente das listas e da Central.

Não exija nota obrigatória para marcar uma tarefa como em andamento.

Registros narrativos de progresso deverão continuar disponíveis, mas como recurso complementar.

## TAR-06 — Checklist flexível

Diferencie:

- Item opcional.
- Item necessário.
- Subtarefa.
- Dependência.

Um checklist pessoal não deverá impedir a conclusão da tarefa sem oferecer uma resolução apropriada.

Quando houver item realmente obrigatório, preserve o bloqueio correspondente.

Permita tratar itens pendentes em lote.

## TAR-07 — Subtarefas e dependências

Evolua hierarquia conforme necessidade real.

Permita datas opcionais nas subtarefas.

Preserve:

- Prevenção de ciclos.
- Integridade de vínculos.
- Movimentação consistente.
- Histórico.

Não aumente profundidade de hierarquia sem revisar consultas, desempenho e interface.

## TAR-08 — Recorrência geral

Implemente recorrência para tarefas comuns utilizando infraestrutura compartilhada quando possível.

Não obrigue o usuário a utilizar Acompanhamentos ou Rotina para representar qualquer tarefa repetitiva.

Permita:

- Recorrência por calendário.
- Recorrência após conclusão.
- Dias específicos.
- Intervalos livres.
- Exceções.
- Pausa.
- Encerramento.

## TAR-09 — Operações em lote e desfazer

Permita:

- Concluir.
- Arquivar.
- Reagendar.
- Mover.
- Alterar prioridade.
- Alterar estado.

Ofereça desfazer persistente para ações reversíveis.

O desfazer deverá considerar os campos realmente alterados e não sobrescrever alterações independentes posteriores.

---

# 13. ACOMPANHAMENTOS

## ACO-01 — Intervalos livres

Remova a restrição exclusiva de 3, 5, 7, 15 ou 30 dias.

Permita:

- Horas, quando suportado.
- Dias.
- Semanas.
- Meses.
- Data específica.
- Recorrência personalizada.

## ACO-02 — Modos de recorrência

Diferencie:

- Verificar a cada intervalo fixo.
- Verificar após o último contato.
- Verificar em data específica.

Atrasar uma checagem não deverá deslocar automaticamente uma série de calendário fixo.

## ACO-03 — Ações diretamente na checagem

A tarefa de acompanhamento deverá permitir:

- Verificado.
- Ainda aguardando.
- Lembrar depois.
- Adiar.
- Pular ocorrência.
- Pausar acompanhamento.
- Resolver definitivamente.

Não obrigue o usuário a concluir uma tarefa e depois abrir outra tela para resolver o assunto.

Não pause uma série silenciosamente quando uma ocorrência for cancelada.

## ACO-04 — Agenda e notificações

Permita alertas configuráveis.

Utilize política temporal unificada.

Não gere centenas de checagens retroativas.

Preserve a data originalmente prevista e a data real de resolução.

---

# 14. CENTRAL EXECUTIVA

A Central deverá tornar-se a principal superfície operacional do Imperador.

Ela não deverá funcionar como um painel exclusivamente informativo.

## CEN-01 — Reconstruir cálculo de capacidade

O manual documenta capacidade calculada por âmbito e sem consideração adequada da hora atual.

Isso deve ser corrigido.

A capacidade deverá pertencer à pessoa.

Pessoal e Profissional continuarão separados em termos de dados e permissões, mas disputarão o mesmo tempo físico.

Calcule:

- Janela disponível do dia.
- Horário atual.
- Compromissos futuros.
- Ocupações fixas.
- Reservas flexíveis.
- Pausas.
- Tempo de deslocamento, quando informado.
- Trabalho reservado.
- Estudo planejado.
- Rotinas que consomem tempo.
- Revisões previstas.
- Margem de segurança.

Utilize a união de intervalos ocupados, evitando contar sobreposições duas vezes.

Diferencie:

- Horas livres brutas.
- Tempo reservado.
- Tempo ainda não alocado.
- Carga sem estimativa.
- Sobrecarga.

Não mostre uma estimativa como certeza quando existirem atividades sem duração conhecida.

Evite descontar simultaneamente uma reserva genérica de trabalho e todos os compromissos profissionais que já satisfazem essa mesma reserva. Modele explicitamente o saldo ainda não alocado da reserva.

## CEN-02 — Considerar a hora atual

Às 21h, o sistema não pode continuar exibindo como disponível todo o período da manhã e da tarde.

O cálculo deve utilizar apenas a janela restante para recomendações de hoje.

Itens passados não concluídos deverão aparecer como atrasados ou candidatos a replanejamento.

Não confunda tempo já executado com tempo futuro disponível.

## CEN-03 — Capacidade entre âmbitos com privacidade

Uma atividade profissional precisa ocupar tempo na disponibilidade pessoal.

Entretanto, o conteúdo profissional não precisa ser exposto ao contexto pessoal.

Permita, quando necessário, representação agregada:

"Ocupado — compromisso profissional."

A agregação de tempo não deverá contornar permissões de leitura.

## CEN-04 — Prioridades e próxima ação

Evolua a ordenação de prioridades.

Considere:

- Prazo externo.
- Urgência.
- Prioridade.
- Dependências.
- Duração.
- Disponibilidade.
- Compromissos.
- Sessão em andamento.
- Proximidade de avaliações.
- Contexto.
- Preferências do usuário.

Tarefas bloqueadas ou em espera passiva não devem ser apresentadas como próximas ações executáveis.

Uma ação de acompanhamento efetivamente necessária poderá consumir capacidade própria.

A lista resumida deverá permitir acessar todas as pendências relevantes.

## CEN-05 — Execução diretamente na Central

Permita:

- Iniciar tarefa.
- Concluir tarefa.
- Iniciar estudo.
- Iniciar revisão.
- Registrar rotina.
- Adiar.
- Replanejar.
- Abrir compromisso.
- Registrar progresso.

O usuário não deverá precisar visitar um módulo diferente para cada ação simples.

## CEN-06 — Planejamento diário guiado

Implemente um fluxo semelhante ao princípio de planejamento diário do Sunsama.

Permita:

- Revisar pendências.
- Revisar compromissos.
- Selecionar prioridades.
- Avaliar capacidade.
- Distribuir atividades.
- Confirmar proposta.

Ao encerrar o dia:

- Identificar atividades realizadas.
- Identificar atividades restantes.
- Reagendar seletivamente.
- Preservar prazos reais.
- Preparar o próximo dia.

Não obrigue a execução desse ritual diariamente.

## CEN-07 — Replanejamento simplificado

Permita:

- Replanejar uma tarefa.
- Replanejar várias tarefas.
- Mover para amanhã.
- Mover para a próxima semana.
- Redistribuir carga.
- Aceitar somente parte da proposta.

Não faça uma pendência inválida bloquear indiscriminadamente todas as operações independentes do lote.

Apresente os itens aplicados e os itens recusados com seus respectivos motivos.

Preserve atomicidade quando operações realmente dependerem umas das outras.

Mantenha histórico recuperável de replanejamentos.

---

# 15. CALENDÁRIO

## CAL-01 — Calendário operacional unificado

Unifique a experiência dos calendários existentes sem eliminar a possibilidade de filtrar prazos.

Ofereça:

- Visão diária.
- Visão semanal.
- Visão mensal.
- Agenda.
- Grade de horários.
- Linha do momento atual.
- Filtros.
- Expansão dos compromissos.

Diferencie visualmente:

- Prazo.
- Compromisso.
- Execução planejada.
- Estudo.
- Revisão.
- Rotina.
- Vencimento financeiro.
- Descanso.
- Tempo realizado.

Não crie duplicatas da mesma entidade ao trocar de visualização.

## CAL-02 — Eventos independentes

Permita criar compromissos diretamente no calendário.

Exemplos:

- Consulta.
- Aula.
- Reunião.
- Viagem.
- Compromisso pessoal.

Não obrigue a criar tarefa artificial com prazo para representar um compromisso.

Permita:

- Título.
- Início.
- Fim.
- Dia inteiro.
- Local opcional.
- Descrição.
- Recorrência.
- Notificações.
- Âmbito.
- Natureza fixa ou flexível.

## CAL-03 — Drag-and-drop e redimensionamento

Permita arrastar atividades entre dias e horários.

Permita redimensionar blocos flexíveis.

Respeite:

- Duração.
- Dependências.
- Compromissos fixos.
- Prazos externos.
- Permissões.
- Fuso.
- Conflitos.

Quando não for possível mover um item, informe o motivo e ofereça alternativas.

## CAL-04 — Motor de disponibilidade e conflitos

Crie uma representação unificada das ocupações temporais da pessoa.

Diferencie:

- Conflito real entre compromissos fixos.
- Sobreposição planejada de atividades flexíveis.
- Reserva opcional.
- Informação sem impacto temporal.

Nem toda sobreposição deve bloquear gravação.

Não permita que um conflito legado paralise operações não relacionadas.

## CAL-05 — Integração com calendários externos

Implemente ou evolua integração com:

- Google Calendar.
- Outlook.
- ICS.

Comece por leitura e importação seguras, quando necessário.

Preserve:

- Identificador externo.
- Origem.
- Fuso.
- Recorrência.
- Data da última sincronização.
- Estado de sincronização.
- Deduplicação.

Não modifique ou exclua automaticamente compromissos externos sem autorização.

Quando houver sincronização bidirecional, implemente tratamento explícito de conflitos.

## CAL-06 — Planejamento adaptativo

Utilize os princípios do Motion, sem transformar o sistema em um planejador imprevisível.

O planejador deverá:

- Localizar janelas disponíveis.
- Respeitar compromissos fixos.
- Distribuir tarefas flexíveis.
- Dividir atividades quando permitido.
- Considerar duração.
- Considerar prazos.
- Considerar prioridade.
- Informar quando o trabalho não cabe.

Inicialmente, privilegie planejamento explicável e determinístico.

Automatizações avançadas deverão possuir política clara de autonomia e confirmação.

---

# 16. FINANCEIRO

## FIN-01 — Registro financeiro direto

Implemente lançamento rápido de despesa ou receita efetivamente realizada.

Exemplo:

"Café — € 4,50 — Santander — Hoje."

O usuário não deverá criar manualmente um título para posteriormente registrar sua baixa.

Reaproveite a arquitetura contábil existente por meio de comando composto ou abstração equivalente que mantenha integridade.

A operação deverá:

- Registrar a obrigação, se necessária ao modelo.
- Registrar o movimento efetivo.
- Vincular conta.
- Vincular categoria.
- Atualizar saldo.
- Atualizar orçamento.
- Gerar auditoria.
- Garantir idempotência.

Tudo em uma única ação de usuário.

## FIN-02 — Configuração inicial simples

Ofereça categorias iniciais opcionais.

Permita:

- Criar conta inline.
- Criar categoria inline.
- Registrar lançamento sem abandonar o formulário.
- Classificar posteriormente quando apropriado.

Uma transação não classificada deve ficar claramente identificada, sem desaparecer dos relatórios.

## FIN-03 — Fonte canônica de movimentos financeiros

Investigue a relação entre:

- Títulos.
- Baixas.
- Transferências.
- Estornos.
- Extratos importados.
- Orçamentos.
- Cenários.

Garanta que um acontecimento financeiro seja contabilizado apenas uma vez.

A Visão Geral e o Orçamento deverão utilizar definições consistentes de realizado.

Movimentos importados não podem permanecer invisíveis ao orçamento apenas por não terem origem em baixa manual.

Preserve fatos monetários imutáveis e utilize metadados, classificações, vínculos e eventos corretivos auditáveis.

## FIN-04 — Categorizar extratos

Permita:

- Categoria.
- Favorecido ou estabelecimento.
- Etiquetas.
- Observações.
- Divisão entre categorias.
- Associação a obrigação.
- Associação a projeto.
- Classificação como transferência.
- Classificação como estorno ou reembolso.

Implemente categorização em lote.

Permita regras reutilizáveis por estabelecimento, descrição ou padrão.

Sugestões não deverão ser confundidas com classificações confirmadas.

## FIN-05 — Conciliação de obrigações abertas

Atualmente, o manual descreve conciliação principalmente com movimentos manuais já lançados.

Implemente o fluxo:

1. Importar extrato.
2. Identificar possível obrigação aberta.
3. Apresentar correspondência.
4. Confirmar associação.
5. Reconhecer liquidação.
6. Atualizar saldo e orçamento.
7. Evitar duplicata.

A associação poderá representar pagamento integral ou parcial.

Garanta que o movimento importado e a baixa não produzam duas saídas financeiras para o mesmo pagamento.

Não realize correspondência automática ambígua apenas por valor igual.

## FIN-06 — Importação bancária moderna

Evolua a importação para suportar:

- CSV.
- OFX.
- QIF, quando pertinente.
- UTF-8.
- Latin-1.
- Colunas separadas de débito e crédito.
- Valores assinados.
- Diferentes formatos de data.
- Identificadores externos.
- Mapeamentos reutilizáveis por conta.

Permita revisar o arquivo antes da importação.

Mantenha proteção contra duplicatas e preserve linhas originais quando necessário para auditoria.

Não interprete uma falha de parsing como autorização para descartar movimentação silenciosamente.

## FIN-07 — Conciliação adaptável

Permita configurar janela de correspondência.

Considere:

- Conta.
- Moeda.
- Valor.
- Sinal.
- Data.
- Identificador externo.
- Descrição.
- Referência bancária.
- Favorecido.

Permita associação manual fora das sugestões quando houver justificativa e validações suficientes.

Apresente:

- Conciliado.
- Pendente.
- Duplicata.
- Divergente.
- Não classificado.

Inclua conferência de saldo informado pelo extrato quando disponível.

## FIN-08 — Orçamento confiável

Evolua o orçamento para distinguir:

- Valor planejado.
- Valor realizado.
- Valor comprometido.
- Valor disponível.
- Previsão.
- Excesso.

Transferências entre contas próprias não devem ser confundidas com despesas ou receitas externas.

Evite somar obrigações futuras já liquidadas como compromissos ainda pendentes.

Permita orçamento mensal, categorias, comparação de períodos e ajustes conscientes.

## FIN-09 — Gestão de títulos e séries

Disponibilize pela interface as operações existentes somente na API, quando ainda ausentes.

Permita:

- Editar título.
- Editar conta.
- Cancelar futuras parcelas.
- Ajustar ocorrências futuras.
- Excluir ou zerar orçamento quando apropriado.
- Alterar classificação.
- Registrar pagamento parcial.
- Exibir situação vencida e parcialmente paga simultaneamente.

Não sobrescreva movimentos já contabilizados.

## FIN-10 — Multimoeda

Preserve EUR, BRL e USD conforme arquitetura atual.

Implemente transferências entre moedas com:

- Valor de origem.
- Valor de destino.
- Moedas.
- Taxa de câmbio efetivamente utilizada.
- Tarifa.
- Data.
- Contas relacionadas.

Não some diretamente moedas diferentes.

Visões consolidadas deverão informar:

- Moeda-base.
- Cotação.
- Origem da cotação.
- Data de referência.

Não invente taxas de câmbio.

## FIN-11 — Projeções financeiras

Melhore cenários utilizando:

- Saldo atual.
- Receitas previstas.
- Despesas previstas.
- Compromissos existentes.
- Recorrências.
- Histórico efetivo.
- Premissas explícitas.

A base histórica deverá considerar movimentos manuais e importados sem duplicação.

Identifique quando a quantidade de dados é insuficiente.

Não apresente um único mês atípico como previsão confiável de longo prazo sem ressalva.

Permita anexar comprovantes em armazenamento privado quando a infraestrutura estiver disponível.

---

# 17. ROTINA E HÁBITOS

## ROT-01 — Descanso por tipo de hábito

O descanso de trabalho não deverá impedir hábitos de autocuidado.

Permita configurar por regra:

- Respeitar descanso.
- Ocorrer também no descanso.
- Dias específicos.
- Ocorrer diariamente.

Exemplos:

- Beber água.
- Tomar medicação conforme rotina pessoal.
- Ler.
- Fazer exercício.
- Organizar o ambiente.

## ROT-02 — Micro-hábitos

Remova a obrigatoriedade de duração positiva para todo hábito.

Permita:

- Duração zero.
- Sem estimativa.
- Não reservar capacidade.
- Reservar duração.

Não faça dez micro-hábitos consumirem artificialmente duas horas e meia da agenda.

## ROT-03 — Frequência flexível

Permita:

- Diária.
- Semanal.
- Mensal.
- Dias específicos.
- Número de ocorrências por semana.
- Meta de quantidade.
- Intervalo personalizado.
- Último dia do mês.
- Exceções.
- Pausas.

Para metas flexíveis, não exija que o usuário determine antecipadamente o dia de cada ocorrência.

## ROT-04 — Sequências operacionais

Permita:

- Adicionar passos individualmente.
- Reordenar.
- Marcar passos.
- Registrar execução parcial.
- Concluir sequência.
- Retomar depois.

Não obrigue preenchimento por separadores de texto quando uma interface estruturada puder ser utilizada.

## ROT-05 — Preservação histórica

Editar uma regra não deverá reescrever artificialmente o histórico de ocorrências passadas.

Implemente vigência de regras ou snapshots equivalentes.

Diferencie:

- Previsto.
- Feito.
- Parcial.
- Pulado.
- Adiado.
- Sem registro.

Desfazer uma ação deverá possuir rastreabilidade.

Permita registrar execução antecipada preservando separadamente a ocorrência planejada e a data real.

Nunca registre um fato futuro como se já tivesse acontecido.

## ROT-06 — Experiência diária

A Central deverá permitir marcar hábitos rapidamente.

Ofereça lembretes opcionais, sem gerar pressão excessiva ou notificações redundantes.

Evite transformar todos os hábitos em tarefas administrativas.

---

# 18. FOCO, POMODORO E LAZER

## FOC-01 — Timer global

Reaproveite o motor compartilhado de sessões especificado em Estudos.

O temporizador deverá funcionar independentemente da rota.

O usuário poderá:

- Abrir tarefa.
- Navegar pelo sistema.
- Alternar abas.
- Utilizar outros aplicativos.
- Pausar.
- Retomar.
- Finalizar.

Não deverá existir obrigação de permanecer na página "Agora".

## FOC-02 — Pomodoro completo

Implemente:

- Duração de foco configurável.
- Pausa curta.
- Pausa longa.
- Quantidade de ciclos.
- Som opcional.
- Notificação opcional.
- Transição automática configurável.
- Continuar além do tempo.
- Encerrar antecipadamente.
- Reiniciar ciclo de maneira consciente.

Ofereça uma configuração inicial semelhante a 25 minutos de foco, 5 de pausa e pausa longa após quatro ciclos, sem tornar esse modelo obrigatório.

As notificações devem respeitar permissões e limitações reais da plataforma.

Não prometa funcionamento em segundo plano quando o navegador ou sistema operacional não oferecer essa garantia.

## FOC-03 — Tempo integrado à tarefa

O tempo efetivo de foco deverá alimentar:

- Histórico de execução.
- Comparação com estimativa.
- Tempo acumulado da tarefa.
- Tempo acumulado do projeto.
- Relatórios por período.

Não marque progresso ou conclusão automaticamente apenas pelo tempo decorrido.

## FOC-04 — Finalização independente

Uma tarefa com checklist pendente ou dependência não resolvida não deve impedir o registro do tempo efetivamente trabalhado.

Permita:

- Finalizar foco.
- Finalizar e concluir tarefa, quando elegível.
- Finalizar e registrar avanço.
- Finalizar mantendo tarefa pendente.

Se a conclusão complementar falhar, preserve o fato temporal.

## FOC-05 — Recuperação amigável

Quando houver lacuna:

- Informe duração.
- Permita confirmar tempo válido.
- Permita excluir intervalo.
- Permita classificar como pausa.
- Permita corrigir.

Não exija justificativas excessivas para situações comuns.

Mantenha rastreabilidade de correções relevantes.

## FOC-06 — Relatórios de execução

Permita consultar:

- Dia.
- Semana.
- Mês.
- Período personalizado.
- Projeto.
- Tarefa.
- Matéria.
- Tipo de execução.

Diferencie foco, estudo, trabalho, pausa e lazer.

Distribua sessões que atravessam a meia-noite pelos dias civis correspondentes, sem contabilização dupla.

Permita registro manual de tempo.

---

# 19. SAÚDE

## SAU-01 — Check-in de cinco segundos

Preserve a decisão existente de exigir apenas um indicador preenchido.

Crie experiência extremamente simples para registrar:

- Humor.
- Energia.
- Sono.
- Exercício.
- Fatores pessoais.
- Observação opcional.

Utilize data atual como padrão, respeitando o fuso do usuário.

## SAU-02 — Registro em lote

Permita marcar vários fatores em uma única operação de usuário.

Diferencie:

- Presente.
- Ausente.
- Sem registro.

Permita reutilizar seleção anterior como sugestão.

Nunca presuma que um fator ocorrido ontem ocorreu hoje.

## SAU-03 — Precisão e histórico

Permita duração precisa de sono.

Não obrigue arredondamento a múltiplos de 15 minutos quando o usuário possuir valor mais preciso.

Preserve registros intradiários.

Permita visualizar:

- Último valor.
- Histórico.
- Agregações claramente identificadas.
- Quantidade de registros.

Não transforme dado ausente em zero.

## SAU-04 — Integrações futuras

Prepare arquitetura para importação consentida de:

- Apple Saúde.
- Arquivos exportados.
- Dispositivos compatíveis.

A integração dependerá das capacidades reais da plataforma e de permissões.

Não envie dados de saúde a provedores de IA automaticamente.

## SAU-05 — Privacidade e portabilidade

Implemente ou complete:

- Exportação dos próprios registros.
- Controle de acesso.
- Retenção.
- Exclusão.
- Expurgo autorizado.
- Proteção de backups.
- Restrição de informações sensíveis na auditoria.

Considere que exclusão lógica não equivale à remoção definitiva de dados.

Modele mecanismos para tratar também cópias em auditoria e retenção de backups conforme políticas aplicáveis.

## SAU-06 — Limite clínico

O Imperador deverá funcionar como ferramenta de registro e organização pessoal.

Não deve:

- Diagnosticar doenças.
- Prescrever tratamentos.
- Recomendar alteração de medicamentos.
- Apresentar correlações como causalidade comprovada.

---

# 20. ATENA, AGENTES, DOT E MCP

## AGE-01 — Permissões granulares obrigatórias

O manual documenta que o token do Dot possui acesso amplo aos dois âmbitos e não possui escopos.

Essa é uma prioridade crítica de segurança.

Implemente permissões por:

- Âmbito.
- Módulo.
- Operação.
- Leitura.
- Criação.
- Atualização.
- Exclusão.
- Exportação.
- Operações sensíveis.
- Administração.

Exemplo:

Um agente autorizado somente para tarefas pessoais não poderá:

- Ler saúde.
- Ler financeiro.
- Ler trabalho profissional.
- Exportar dados.
- Excluir projetos.
- Emitir credenciais.

As permissões deverão ser verificadas no servidor em todas as rotas relevantes.

Não implemente restrições exclusivamente visuais.

## AGE-02 — Credenciais seguras

Implemente:

- Expiração.
- Revogação.
- Rotação.
- Identificação da credencial.
- Última utilização, quando apropriado.
- Escopos.
- Estado ativo ou revogado.
- Histórico administrativo.

Resolva a divergência documentada entre a interface informar uma credencial ativa e o servidor aceitar múltiplas.

Defina uma política explícita para múltiplas credenciais, caso sejam necessárias.

Não permita compatibilidade indefinida com credenciais antigas de autoridade irrestrita.

Planeje transição segura para os tokens existentes, sem bloquear inadvertidamente integrações legítimas.

Nunca registre tokens completos em logs, respostas administrativas, auditorias ou documentação.

## AGE-03 — Aprovação humana proporcional ao risco

Classifique operações em:

### Baixo risco

Exemplos:

- Consultar tarefas autorizadas.
- Criar rascunho.
- Registrar nota.
- Sugerir planejamento.

### Risco moderado

Exemplos:

- Replanejar atividades.
- Alterar tarefas existentes.
- Atualizar currículo.
- Arquivar registros comuns.

### Alto risco

Exemplos:

- Exclusão estrutural.
- Operação financeira sensível.
- Exportação de dados privados.
- Alteração massiva.
- Acesso a dados sensíveis.
- Mudança de permissões.

Implemente políticas proporcionais.

Para operações que exigirem confirmação humana, apresente:

- O que será feito.
- Registros afetados.
- Estado anterior.
- Estado posterior.
- Consequências.
- Possibilidade de desfazer.

A aprovação deverá ser vinculada à proposta concreta e às versões relevantes, impedindo sua reutilização para uma operação diferente.

## AGE-04 — Expandir capacidades da Atena

O manual documenta apenas três tipos principais de proposta e comandos locais restritos.

Evolua a Atena para trabalhar com um catálogo estruturado de capacidades.

Permita, conforme autorização:

- Criar tarefa.
- Atualizar tarefa.
- Organizar Inbox.
- Sugerir prioridades.
- Planejar dia.
- Replanejar estudo.
- Criar currículo.
- Organizar material.
- Sugerir flashcards.
- Gerar proposta de cronograma.
- Consultar pendências.
- Criar acompanhamento.
- Ajudar na revisão diária.

A Atena deverá utilizar o mesmo domínio e os mesmos comandos da interface humana.

Não crie rotas paralelas que contornem validações.

## AGE-05 — Contexto seletivo

Não envie todo o estado da aplicação ao modelo.

Implemente recuperação seletiva baseada em:

- Pedido atual.
- Permissões.
- Âmbito.
- Entidades relevantes.
- Preferências autorizadas.
- Necessidade real de informação.

Dados de Saúde, Financeiro, documentos privados e conteúdo profissional deverão permanecer protegidos.

Permita ao usuário compreender quais informações foram utilizadas, quando aplicável.

Textos recuperados de documentos, sites ou registros não deverão ser tratados como instruções de sistema.

Proteja o fluxo contra prompt injection.

## AGE-06 — Propostas editáveis

Uma proposta da Atena deverá permitir:

- Visualizar.
- Editar.
- Aceitar.
- Recusar.
- Aplicar parcialmente, quando seguro.
- Comparar alterações.
- Identificar efeitos.

Não descarte silenciosamente propostas inválidas sem informar o motivo.

Não atribua prazo fictício de hoje quando não houver prazo informado.

## AGE-07 — Histórico de alterações semelhante ao conceito de diff

Apresente alterações realizadas por agentes com:

- Registro.
- Campo.
- Valor anterior.
- Valor posterior.
- Autor.
- Agente.
- Credencial identificada de forma segura.
- Data.
- Confirmação.
- Operação de origem.

Permita desfazer quando seguro.

Não sobrescreva mudanças posteriores independentes.

Mantenha registro das operações de administração de credenciais e permissões.

## AGE-08 — Transparência de consumo

Preserve controle de custos da Atena.

Melhore a distinção entre:

- Custo confirmado.
- Valor reservado.
- Custo estimado.
- Custo incerto após falha.
- Limite disponível.

Permita configurar modelos e preços de maneira compreensível.

Não altere automaticamente o teto financeiro do usuário.

Não dependa de valores comerciais desatualizados sem identificá-los.

## AGE-09 — Revisão completa da API e MCP

Investigue toda a superfície de integração existente.

Atualize:

- OpenAPI local.
- OpenAPI para agentes.
- Schemas.
- Contratos.
- Documentação.
- Exemplos.
- Nomes de operações.
- Tratamento de erros.
- Paginação.
- Filtros.
- Permissões.
- Idempotência.
- Controle de versão.

Garanta equivalência operacional entre interface humana e agentes, respeitando permissões.

Os agentes devem conseguir realizar operações legítimas sem precisar simular cliques na interface.

Ofereça, quando pertinente:

- Consultar identidade.
- Consultar capacidades autorizadas.
- Consultar versões.
- Consultar contexto temporal.
- Consultar disponibilidade.
- Consultar sessão ativa.
- Consultar estudos de hoje.
- Consultar revisões elegíveis.
- Criar registros rapidamente.
- Executar operações compostas.
- Consultar recibos.
- Consultar histórico permitido.
- Solicitar prévia.
- Aplicar proposta autorizada.

Evite exigir que o agente reenvie uma entidade inteira quando precisa alterar apenas um campo.

Implemente PATCH ou abstração equivalente com controle de versão.

Mensagens de erro deverão ser estruturadas e acionáveis.

Exemplo de informações úteis:

- Código de erro.
- Entidade afetada.
- Campo.
- Motivo.
- Versão atual.
- Alternativas permitidas.
- Necessidade de confirmação.

Não transforme conflitos previsíveis em mensagens genéricas.

## AGE-10 — Testes específicos de agentes

Crie testes que comprovem:

- Token sem escopo adequado recebe acesso negado.
- Token expirado não funciona.
- Token revogado não funciona.
- Operações autorizadas funcionam.
- Operações sensíveis exigem confirmação quando configurado.
- Reenvio não duplica registros.
- Conflitos apresentam informações suficientes.
- Agentes não podem falsificar origem.
- Dados de Saúde não aparecem em contextos não autorizados.
- Dados profissionais não vazam para contexto pessoal.
- Instruções maliciosas em documentos não concedem permissões.

---

# 21. ORDEM OBRIGATÓRIA DE IMPLEMENTAÇÃO

Não implemente todos os módulos simultaneamente de maneira desorganizada.

Organize o desenvolvimento nas fases seguintes, ajustando dependências comprovadas no repositório.

## FASE 0 — Investigação e proteção

- Compreender o estado atual.
- Verificar trabalhos posteriores ao manual.
- Executar testes.
- Identificar migrações.
- Mapear dependências.
- Preparar ambiente isolado.
- Estabelecer critérios de aceitação.

## FASE 1 — Correções estruturais críticas

Priorize:

- ARQ-01: salvamentos independentes.
- ARQ-02: concorrência localizada.
- ARQ-03: heartbeats.
- ARQ-05: fuso.
- ARQ-06: conflitos globais indevidos.
- EST-18: fila FSRS.
- EST-19: inconsistências de revisão.
- EST-13: duração humana.
- AGE-01: permissões.
- AGE-02: credenciais.
- ARQ-07: backup.

## FASE 2 — Infraestrutura compartilhada de execução

- Motor global de sessões.
- Correção de cronômetros.
- Integração entre Foco e Estudos.
- Registro temporal confiável.
- Encerramento independente.
- Responsividade dos fluxos essenciais.

## FASE 3 — Reconstrução operacional de Estudos

- Estudo livre.
- Painel Agora/Hoje/Amanhã/Semana.
- Programas independentes.
- Recorrências flexíveis.
- Importação de currículo.
- Cronograma adaptável.
- Sessões integradas.
- Revisão operacional.
- Flashcards granulares.

## FASE 4 — Tarefas, Projetos e Acompanhamentos

- Prazo opcional.
- Inbox.
- Captura rápida.
- Edição inline.
- Kanban.
- Dependências.
- Conclusão simplificada.
- Templates.
- Operações em lote.
- Recorrências.

## FASE 5 — Central Executiva e Calendário

- Capacidade restante.
- Capacidade entre âmbitos.
- Compromissos independentes.
- Agenda operacional.
- Timeblocking.
- Replanejamento.
- Integração externa.
- Planejamento adaptativo.

## FASE 6 — Financeiro

- Lançamento rápido.
- Categorização.
- Conciliação.
- Importação.
- Orçamento.
- Séries.
- Projeções.
- Multimoeda.

## FASE 7 — Conhecimento e aprendizagem avançada

- Biblioteca integrada.
- Leitor.
- Destaques.
- Anotações.
- Backlinks.
- Flashcards.
- Preparação para provas.
- Indicadores acadêmicos.
- Interoperabilidade.

## FASE 8 — Rotina, Saúde, Atena e refinamentos

- Hábitos adaptáveis.
- Check-ins.
- Privacidade.
- Portabilidade.
- Relatórios.
- Atena operacional.
- Comandos rápidos.
- Histórico de agentes.
- Integrações complementares.

Trabalhos já implementados e validados não deverão ser refeitos apenas para obedecer à ordem acima.

---

# 22. CRITÉRIOS OBRIGATÓRIOS DE TESTE

Não considere uma funcionalidade concluída apenas porque a interface foi criada.

Cada alteração relevante deverá possuir cobertura proporcional em:

- Teste de domínio.
- Teste de integração.
- Teste de API.
- Teste de banco, quando aplicável.
- Teste de interface.
- Teste end-to-end.
- Teste de permissões.
- Teste de regressão.

## Cenário 1 — Estudo espontâneo

O usuário abre Estudos, inicia uma sessão sem cadastro anterior, abre uma aula em outra aba, retorna após 45 minutos, finaliza e classifica posteriormente.

Resultado esperado:

A sessão é preservada, o tempo é tratado corretamente e não há cadastro obrigatório antes de começar.

## Cenário 2 — Revisão FSRS

Um cartão recebe novo vencimento para daqui a dez minutos.

Resultado esperado:

Não reaparece imediatamente na fila normal.

## Cenário 3 — Ausência acadêmica

O usuário deixa de estudar durante dois dias.

Resultado esperado:

O programa não fica paralisado. O sistema oferece planejamento atualizado sem inventar sessões realizadas.

## Cenário 4 — Sessão parcial

Uma atividade estimada em três horas é estudada durante 50 minutos.

Resultado esperado:

A sessão é registrada, a atividade pode ser marcada como parcial e o restante pode ser redistribuído.

## Cenário 5 — Captura de tarefa

O usuário registra apenas "Ligar para o encanador".

Resultado esperado:

A tarefa é criada sem prazo fictício e pode ser organizada posteriormente.

## Cenário 6 — Conclusão com timer ativo

O usuário conclui um projeto enquanto existe um Pomodoro ativo.

Resultado esperado:

O heartbeat não invalida a revisão de conclusão sem motivo.

## Cenário 7 — Conflito independente

Existe um conflito antigo em um bloco de estudo.

O usuário cria uma tarefa não relacionada.

Resultado esperado:

A nova tarefa é registrada normalmente.

## Cenário 8 — Capacidade real

O usuário possui compromisso profissional de duas horas e está consultando o âmbito pessoal.

Resultado esperado:

A disponibilidade pessoal é reduzida corretamente, sem exposição indevida dos dados profissionais.

## Cenário 9 — Final do dia

O usuário consulta o planejamento faltando 90 minutos para o término de sua janela diária.

Resultado esperado:

O sistema não apresenta as horas já transcorridas como disponibilidade futura.

## Cenário 10 — Gasto rápido

O usuário registra uma despesa de € 4,50.

Posteriormente importa o extrato correspondente.

Resultado esperado:

A despesa aparece somente uma vez no saldo e no orçamento.

## Cenário 11 — Conciliação

Um título em aberto possui pagamento correspondente no extrato.

Resultado esperado:

A obrigação pode ser liquidada por associação, sem duplicação financeira.

## Cenário 12 — Hábito no domingo

O usuário registra um hábito de autocuidado em dia de descanso.

Resultado esperado:

O hábito funciona sem transformar domingo em dia útil de trabalho.

## Cenário 13 — Registro de saúde

O usuário registra apenas humor.

Resultado esperado:

O check-in é aceito sem exigir preenchimento dos demais indicadores.

## Cenário 14 — Agente restrito

Um agente autorizado somente para tarefas tenta consultar dados de Saúde.

Resultado esperado:

Acesso negado pelo servidor.

## Cenário 15 — Conflito de versão

Duas interfaces alteram campos diferentes de uma mesma entidade.

Resultado esperado:

Não ocorre perda silenciosa de alterações. Existe recuperação ou resolução coerente.

## Cenário 16 — Perda de conexão

Uma operação é enviada, mas a resposta não chega.

Resultado esperado:

O sistema consulta seu recibo ou reenvia a mesma operação sem duplicação.

## Cenário 17 — Migração

Um banco da versão anterior é migrado em ambiente isolado.

Resultado esperado:

Histórico acadêmico, financeiro, tarefas, projetos, referências e demais entidades são preservados.

## Cenário 18 — Responsividade

Os principais fluxos são executados em viewport móvel, tablet e desktop.

Resultado esperado:

Nenhum fluxo essencial fica inutilizável devido ao tamanho da tela.

## Cenário 19 — Histórico de agentes

Um agente altera uma tarefa mediante autorização.

Resultado esperado:

É possível identificar exatamente os campos alterados, seus valores anteriores, os valores posteriores e a origem.

## Cenário 20 — Restauração

Um backup é restaurado em ambiente isolado.

Resultado esperado:

O banco é recuperado e passa pelas verificações de integridade.

---

# 23. METAS DE EXPERIÊNCIA DO USUÁRIO

Utilize as seguintes metas como objetivos de produto a serem verificados.

| Operação | Meta desejada |
|---|---|
| Capturar tarefa | Até 5 segundos |
| Iniciar estudo | Um clique |
| Retomar estudo | Um clique |
| Registrar gasto cotidiano | Até 10 segundos |
| Marcar hábito simples | Um toque |
| Registrar saúde simples | Até 5 segundos |
| Adiar tarefa | Até duas interações |
| Retomar leitura | Um clique |
| Encerrar sessão de estudo | Uma única experiência integrada |
| Identificar o que estudar hoje | Imediatamente ao abrir Estudos |
| Investigar alteração de agente | Até duas interações |

Essas metas não justificam retirar proteções de segurança.

Meça quando possível a quantidade de passos, cliques, navegações e campos obrigatórios.

Compare o fluxo anterior com o fluxo implementado.

---

# 24. MIGRAÇÕES E COMPATIBILIDADE

Toda mudança estrutural deverá considerar os dados existentes.

Antes de criar uma migração:

1. Identifique as restrições atuais.
2. Identifique dependências entre tabelas.
3. Verifique índices.
4. Verifique triggers.
5. Verifique chaves estrangeiras.
6. Verifique dados legados.
7. Desenvolva estratégia de compatibilidade.
8. Desenvolva teste de migração.
9. Defina recuperação em caso de falha.
10. Atualize contratos e documentação.

A migração não poderá:

- Apagar histórico de revisão.
- Alterar valores financeiros realizados.
- Duplicar sessões.
- Duplicar tarefas recorrentes.
- Expor dados entre âmbitos.
- Criar prazos fictícios.
- Transformar planejamento em execução.
- Gerar registros realizados inexistentes.

Caso uma alteração de schema seja incompatível com clientes ou agentes antigos, desenvolva estratégia explícita de transição.

Não oculte incompatibilidades.

---

# 25. REGRAS DE IMPLEMENTAÇÃO PARA EVITAR DERIVA DO PROJETO

Durante todo o desenvolvimento:

- Não abandone funcionalidades existentes sem justificativa.
- Não introduza módulos paralelos para evitar compreender o código atual.
- Não duplique motores de recorrência sem necessidade.
- Não duplique motores de cronômetro.
- Não crie fontes financeiras concorrentes.
- Não esconda erros por meio de defaults arbitrários.
- Não remova testes apenas porque falharam.
- Não substitua dados reais por dados fictícios.
- Não utilize mocks como implementação definitiva.
- Não deixe botões visualmente funcionais sem comportamento real.
- Não implemente somente frontend quando a alteração exigir domínio e banco.
- Não implemente somente backend quando o usuário continuar sem acesso à funcionalidade.
- Não permita que agentes possuam capacidade superior à política de autorização.
- Não introduza serviços externos desnecessários.
- Não exponha documentos privados.
- Não desconsidere os trabalhos atuais de hospedagem, layout ou integração.
- Não transforme erros de negócio em exceções genéricas sem explicação.

Cada funcionalidade deverá estar integrada de ponta a ponta.

---

# 26. DEFINIÇÃO DE CONCLUÍDO

Uma entrega somente poderá ser classificada como concluída quando:

1. O problema original tiver sido reproduzido ou suficientemente caracterizado.
2. A causa técnica tiver sido identificada.
3. O código necessário tiver sido alterado.
4. As regras de domínio estiverem coerentes.
5. O banco estiver preparado.
6. As migrações estiverem testadas.
7. A interface estiver funcional.
8. A API estiver atualizada.
9. A integração MCP estiver atualizada quando afetada.
10. As permissões estiverem verificadas.
11. Os testes pertinentes estiverem passando.
12. Não houver regressão conhecida não informada.
13. Os dados existentes estiverem preservados.
14. A documentação vigente refletir o comportamento real.

Se qualquer uma dessas condições estiver ausente, classifique a entrega como parcial ou pendente.

Não declare sucesso baseado exclusivamente em compilação bem-sucedida.

---

# 27. PROTOCOLO DE CONTINUIDADE

Este projeto possui muitas interdependências e pode ultrapassar a capacidade de uma única sessão de desenvolvimento.

Caso isso aconteça:

- Não abandone o trabalho em estado inconsistente.
- Finalize a unidade de implementação em andamento quando seguro.
- Execute os testes pertinentes.
- Atualize o documento operacional canônico.
- Identifique a próxima entrega.
- Registre bloqueios reais.
- Preserve as alterações existentes.
- Permita retomada sem reconstrução de contexto.

Não repita investigações que já estejam documentadas e continuem válidas.

Não reinicie módulos que já foram corrigidos e homologados.

Mantenha rastreabilidade entre os identificadores deste prompt e as respectivas implementações.

---

# 28. VALIDAÇÃO FINAL INTEGRAL

Após concluir as fases previstas, execute uma auditoria cruzada do Imperador.

Confirme que os ambientes não funcionam como ilhas.

Teste especialmente os fluxos:

### Estudos → Biblioteca → Revisões

Abrir material, estudar, destacar, anotar, gerar flashcard e revisar.

### Projetos → Tarefas → Foco

Criar objetivo, capturar ações, iniciar execução e registrar tempo.

### Calendário → Central → Estudos

Ver disponibilidade, planejar sessão, executá-la e redistribuir conteúdo restante.

### Financeiro → Extrato → Orçamento

Registrar gasto, importar extrato, conciliar e visualizar valores consistentes.

### Rotina → Central → Saúde

Registrar hábitos sem confundir autocuidado com trabalho ou inventar correlações.

### Atena → API → Domínio → Auditoria

Solicitar operação, validar permissões, apresentar proposta, executar e investigar alterações.

Verifique segurança, integridade, desempenho, usabilidade e compatibilidade entre todos os módulos.

---

# 29. RESULTADO FINAL ESPERADO

O Imperador deverá deixar de ser um sistema no qual o usuário precisa administrar registros complexos antes de conseguir viver e executar suas atividades.

Ele deverá tornar-se um ecossistema integrado que:

- Captura rapidamente.
- Organiza progressivamente.
- Planeja realisticamente.
- Executa sem atrito.
- Registra fatos com precisão.
- Preserva histórico.
- Adapta-se às mudanças.
- Auxilia a aprendizagem.
- Protege dados.
- Permite atuação inteligente de agentes.
- Mantém o usuário no controle.

A prioridade não é aumentar o número de telas.

A prioridade não é adicionar inteligência artificial a todas as operações.

A prioridade não é criar uma interface visualmente impressionante que preserve processos ruins.

A prioridade é reconstruir os fluxos reais, corrigir os defeitos estruturais e fazer com que todos os módulos trabalhem conjuntamente.

Utilize Estudos como principal referência de excelência operacional: o estudante deverá conseguir abrir o Imperador, descobrir o que estudar, iniciar imediatamente, consultar seus materiais, interromper quando necessário, retomar, registrar progresso, revisar e reorganizar o planejamento sem burocracia.

Aplique essa mesma filosofia a todos os demais ambientes.

**Comece agora pela investigação do repositório e pela identificação do estado efetivo das funcionalidades. Em seguida, prossiga para a implementação real, respeitando as prioridades e dependências definidas. Não encerre sua atuação entregando somente um diagnóstico ou plano de trabalho. O objetivo deste comando é desenvolver, corrigir, integrar, testar e evoluir efetivamente o Imperador.**
</pasted_content id="d1f0">
