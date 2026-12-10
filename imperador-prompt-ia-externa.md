# Prompt para concluir as tarefas restantes do Imperador

Você é uma IA de engenharia de software encarregada de concluir o trabalho pendente do projeto Imperador neste repositório. Trabalhe no código existente, preservando sua arquitetura, os dados e as restrições deste documento. Faça as tarefas em sequência conforme as dependências, valide cada entrega e não publique o app.

## 1. Contexto e estado verificado

- Produto: Imperador V1.1/V2, cockpit web pessoal e profissional.
- Artefato web que permanece: `artifacts/imperador-cockpit`, servido na raiz `/`.
- API: `artifacts/api-server`.
- Monorepo pnpm com Node.js 24 e TypeScript.
- O cockpit deve continuar otimizado para PC e iPad/tablets. Não criar versão para celular.
- O app publicado deve continuar **Privado**.
- O proprietário informa que a V1 publicada usa o PostgreSQL gerenciado do Replit como armazenamento oficial. Confirme essa configuração no ambiente publicado antes de qualquer mudança: o código também tem PGlite local como padrão de desenvolvimento/preview, e os logs recentes deste workspace mostram `PGlite local`. Não trate o banco local do preview como prova do armazenamento de produção nem migre/copiem dados para outro banco sem autorização explícita.
- A configuração do projeto aceita `DATABASE_URL` para PostgreSQL gerenciado; o modo hospedado exige TLS verificado. O preview/local remove intencionalmente `DATABASE_URL` e pode usar PGlite. Diferencie esses ambientes em testes e diagnóstico.
- A URL de banco compartilhada pelo proprietário no chat não é fonte confiável: além de expor credenciais, seu modo TLS declarado conflita com a validação do código para conexões hospedadas. Não a use nem a copie; confirme a conexão efetiva pelo ambiente seguro e ajuste apenas com autorização e configuração oficial do Replit.
- Obtenha `DATABASE_URL` e `SESSION_SECRET` somente do mecanismo seguro de Secrets/variáveis do próprio ambiente. Nunca peça, copie ou grave seus valores neste prompt, em outro serviço de IA, código, logs, commits ou relatórios. Não use a URL ou o segredo que tenham sido compartilhados fora do cofre seguro.
- Tarefas já marcadas como concluídas/mescladas pelo painel: #1, #2, #3, #4, #8, #9, #13, #14 e #15. Não as reabra nem as repita sem evidência concreta de uma lacuna.
- Tarefa #16 (Estabilizar Fluxos de Estudos) está em andamento. Revise seu código e critérios antes de continuar; não presuma que o trabalho separado do agente já está nesta cópia do repositório.
- Há 20 tarefas abertas no registro do projeto: #16–#28 e #31–#37. Seus critérios completos estão nos arquivos `.local/tasks/` listados abaixo. Este prompt os resume para continuar mesmo sem acesso ao painel do Replit.
- O sistema de tarefas do Replit é a fonte de verdade dos estados e das dependências. Não marque tarefas como concluídas no painel. Deixe um relatório claro para o proprietário atualizar os estados depois de confirmar os resultados.
- Os artefatos antigos `artifacts/imperador-v1` e seus workflows foram removidos. Não os recrie nem publique um segundo Cockpit.

## 2. Regras inegociáveis

1. **Preserve os dados.** Não apague, substitua, migre destrutivamente nem “limpe” os dados operacionais. Antes de alterações de schema, inspecione as migrações e identifique impacto. Use bancos e dados descartáveis para testes.
2. **Não altere a publicação para pública.** Não remova autenticação, não reduza proteções de acesso, não use `SESSION_SECRET` como token ou segredo OAuth e não solicite credenciais no chat.
3. **Não publique.** Não inicie publicação nem altere a configuração de visibilidade. A publicação final depende de decisão explícita do proprietário após revisar todos os resultados.
4. **Não exponha segredos.** Nunca imprima, copie para logs, commits, documentação, prompts externos ou relatórios valores de variáveis secretas, tokens, cookies, credenciais de banco ou chaves. Se valores ativos já foram expostos, pare antes de operar com eles e peça ao proprietário que os rotacione pelo fluxo seguro do Replit; a troca de `SESSION_SECRET` invalida sessões existentes e exige reiniciar o serviço com o novo segredo.
5. **Não invente dados nem sucesso.** Ausência de dado é diferente de zero. Não invente capacidade, tempo, domínio acadêmico, entrega de notificações ou pagamentos.
6. **Confirmação humana para efeitos.** Ideias não viram tarefas automaticamente; tarefa tratada não significa concluída; timer encerrado não conclui tarefa; nenhuma alteração irreversível ou externa ocorre sem prévia e confirmação.
7. **Use fontes únicas.** Uma tarefa, evento, pagamento, sessão ou marco mantém identidade única. Não crie registros paralelos para alimentar telas ou relatórios.
8. **Proteja âmbitos.** Pessoal e Profissional seguem separados. O modo Geral será apenas uma visão consolidada, não um terceiro âmbito de armazenamento.
9. **Respeite os planos e dependências.** Leia `replit.md` e todos os planos `.local/tasks/` citados na seção 3 antes de editar. Confira o painel de tarefas, se disponível, porque o estado pode ter mudado desde este snapshot.
10. **Não contorne erros de armazenamento.** Se o API workflow falhar por lock do PGlite, confirme que o PID dono está realmente morto antes de remover qualquer lock. Não remova arquivos de dados para “destravar”.

## 3. Planos e arquivos que são fonte de verdade

Leia os planos completos antes de implementar. Este prompt resume os critérios; não substitui os planos:

- #16 — `.local/tasks/v2-estudos-estaveis.md`
- #17 — `.local/tasks/v2-integridade-financeira.md`
- #18 — `.local/tasks/v2-foco-avisos.md`
- #19 — `.local/tasks/v2-planejamento-adaptativo.md`
- #20 — `.local/tasks/v2-metas-revisao.md`
- #21 — `.local/tasks/v2-automacoes-internas.md`
- #22 — `.local/tasks/v2-aprendizagem-avancada.md`
- #23 — `.local/tasks/v2-planejamento-financeiro.md`
- #24 — `.local/tasks/v2-agentes-integracoes.md`
- #25 — `.local/tasks/v2-portabilidade-dados.md`
- #26 — `.local/tasks/v2-modelos-projetos.md`
- #27 — `.local/tasks/v2-experiencia-acessivel.md`
- #28 — `.local/tasks/v2-homologacao-integrada.md`
- #31 — `.local/tasks/imperador-formularios-completos.md`
- #32 — `.local/tasks/imperador-calendario-interativo.md`
- #33 — `.local/tasks/imperador-modo-geral.md`
- #34 — `.local/tasks/imperador-espaco-projetos.md`
- #35 — `.local/tasks/imperador-central-tratamento.md`
- #36 — `.local/tasks/imperador-notificacoes-inteligentes.md`
- #37 — `.local/tasks/imperador-homologacao-expansao.md`

## 4. Ordem de execução e critérios por tarefa

Siga a ordem topológica abaixo. Quando várias tarefas estiverem liberadas, ainda faça alterações em etapas pequenas e valide antes de avançar. Uma tarefa que esteja bloqueada por outra não deve ser tratada como concluída por conveniência.

### Fase A — concluir trabalho já iniciado

#### #16 — Estabilizar Fluxos de Estudos (em andamento)

- Verifique matéria, currículo/atividades, tarefa, calendário, sessão, avaliação, FSRS e revisão como um ciclo conectado; uma matéria não pode exigir projeto.
- Preserve progresso parcial, histórico, prazos originais, adiamentos, limites de revisão e estimativas.
- Diferencie planejado, realizado, avaliado, revisado e domínio. Concluir uma aula ou tarefa não significa domínio.
- Evite duplicar tarefas, sessões e tempo entre Estudos e Pomodoro.
- Teste regras FSRS e persistência com relógio/banco isolados.
- Plano completo: `.local/tasks/v2-estudos-estaveis.md`.

### Fase B — bases independentes após a fundação (#13, #14 e #15 já mescladas)

#### #17 — Garantir Integridade Financeira

- Representação monetária exata, moeda explícita e nenhuma soma/conversão implícita entre moedas.
- Contas, categorias, obrigações, movimentações, saldos, pagamentos parciais, transferências, estornos e recorrências precisam de semântica e efeitos rastreáveis, idempotentes e sem duplicação.
- Importação deve ter prévia, mapeamento, ambiguidades, duplicatas e confirmação.
- Não executar pagamentos bancários, presumir baixas nem testar em dados financeiros reais.
- Plano: `.local/tasks/v2-integridade-financeira.md`.

#### #18 — Homologar Foco e Avisos

- Sessões, Pomodoro, pausas, interrupções, lazer, estudo e tempo manual recuperam após recarga e falhas sem dupla contagem.
- Encerrar sessão não conclui tarefa sem confirmação.
- Avisos precisam de origem, prioridade, fuso, adiamento, dispensa, silêncio, histórico e deduplicação.
- Dispensar aviso não altera tarefa nem obrigação; não declare entrega externa sem integração real.
- Plano: `.local/tasks/v2-foco-avisos.md`.

#### #24 — Administrar Agentes e Integrações

- Painel de agentes e integrações mostra versões, permissões, âmbitos, operações recentes e falhas sem revelar credenciais.
- Consultas compactas; lotes com simulação, prévia, confirmação, execução idempotente, releitura e reversão quando suportada.
- Integrações externas são opcionais, consentidas e deduplicadas; nada é espelhado automaticamente.
- Plano: `.local/tasks/v2-agentes-integracoes.md`.

#### #25 — Entregar Portabilidade de Dados

- Exportação integral/seletiva preserva IDs, versões, estados e relações necessárias à recuperação.
- Importação valida formato e conflitos antes de gravar; repetição não duplica.
- Exclusões recuperáveis têm lixeira/restauração; exclusões definitivas são explícitas.
- Restauração só é aprovada depois de conferir conteúdo e relações. Não operar em dados reais.
- Plano: `.local/tasks/v2-portabilidade-dados.md`.

#### #26 — Adicionar Modelos de Projetos

- Modelos podem conter etapas, marcos, tarefas, subtarefas, checklists, dependências, estimativas e datas relativas.
- Instâncias têm IDs independentes; aplicar/editar um modelo não copia histórico, conclusões ou IDs, nem altera outras instâncias.
- Dependências são validadas; caminho crítico só é exibido com dados de duração suficientes.
- Plano: `.local/tasks/v2-modelos-projetos.md`.

#### #27 — Uniformizar Experiência e Acessibilidade

- Padronize navegação, formulários, estados, filtros, tabelas, calendários, erros e confirmações.
- Formulários preservam dados após falhas e só confirmam persistência depois de sucesso real.
- Fluxos essenciais funcionam por teclado e leitor de tela, com foco visível, rótulos, anúncios, contraste e zoom de 200%.
- Validar desktop e iPad/tablet; não criar versão de celular nem redesign sem evidência.
- Plano: `.local/tasks/v2-experiencia-acessivel.md`.

### Fase C — capacidades dependentes das bases

#### #19 — Criar Planejamento Adaptativo

- Propostas diárias/semanais determinísticas consideram compromissos fixos, disponibilidade configurada, prioridades, dependências, estimativas, prazos, estudos, descanso e reserva.
- Exiba conflitos e itens não alocados; nunca invente disponibilidade.
- Replanejamento reorganiza trabalho futuro e mantém compromissos fixos, prazos externos e itens concluídos.
- Mudanças são pré-visualizadas e confirmadas antes de persistir. IA explica; não substitui o cálculo.
- Plano: `.local/tasks/v2-planejamento-adaptativo.md`.

#### #20 — Adicionar Metas e Revisão Semanal

- Revisão resume planejado/realizado, projetos, adiamentos, pendências, estudos, foco, obrigações e capacidade sem dupla contagem.
- Metas mensuráveis ligam-se a projetos, matérias, períodos, quantidades, horas confirmadas ou marcos.
- Diferencie zero atividade de dado indisponível; não penalize descanso nem crie estrutura paralela de tarefas.
- Próximo plano é uma proposta, nunca uma gravação sem confirmação.
- Plano: `.local/tasks/v2-metas-revisao.md`.

#### #21 — Adicionar Automações Internas

- Regras configuráveis têm gatilho, condições, ações, permissões, estado, simulação e histórico.
- Ações idempotentes e protegidas contra loops; podem ser pausadas/desativadas.
- Automações podem sugerir avisos, check-ins, replanejamento ou atividade; não concluem atividades ficticiamente nem alteram prazo externo sem autorização.
- Não conectar e-mail, push, bancos ou workflows genéricos sem caso aprovado; não executar retroatividade sem prévia.
- Plano: `.local/tasks/v2-automacoes-internas.md`.

#### #22 — Expandir Planejamento Acadêmico

- Evidências acadêmicas incluem pré-requisitos, trilhas, programas, avaliações, simulados, questões e tópicos de reforço quando ausentes.
- Preparação para prova considera conteúdo restante, prática, revisão e disponibilidade real; mostre inviabilidade e alternativas.
- Diferencie exposição, prática, avaliação, revisão e domínio estimado, mantendo FSRS íntegro.
- Não trate aula concluída como domínio nem previsão como garantia.
- Plano: `.local/tasks/v2-aprendizagem-avancada.md`.

#### #23 — Expandir Planejamento Financeiro

- Orçamentos por categoria/moeda mostram limites, consumo, disponível, compromissos e alertas.
- Fluxo de caixa separa saldo inicial, previsto e realizado, por moeda, sem conversões implícitas.
- CSV passa por prévia, mapeamento, detecção de duplicatas/divergências e confirmação.
- Transferências e conciliações têm trilha e não viram receita/despesa indevida. Sem open banking, pagamento ou recomendação automática.
- Plano: `.local/tasks/v2-planejamento-financeiro.md`.

### Fase D — homologação da base V2

#### #28 — Homologar Jornada Integrada da V2

- Dados de teste são descartáveis; nenhuma operação usa registros operacionais.
- Valide projeto, etapas, tarefas, matéria, cronograma, aula, compromisso, plano, foco, progresso parcial, replanejamento, acompanhamento, obrigação, aviso, baixa e revisão sem duplicatas.
- Verifique identidade, relações, prazos, fuso, auditoria, concorrência, repetição e recuperação após falha.
- Execute testes unitários, integração, interface, REST/MCP, segurança, desempenho e acessibilidade; corrigir falhas críticas.
- Build verde ou número de registros não é evidência suficiente.
- Plano: `.local/tasks/v2-homologacao-integrada.md`.

### Fase E — expansão funcional já registrada no plano

#### #31 — Recuperar Formulários Rápidos e Completos

- Ofereça captura rápida e editor completo para projeto/tarefa; alternância preserva campos.
- Editor completo contempla relações, observações, critérios, dependências, prazos, planejamento, checklists e configurações aplicáveis.
- Erros preservam conteúdo; sucesso só após persistência confirmada.
- Compare com a fonte importada disponível e recupere somente comportamento útil e validado.
- Plano: `.local/tasks/imperador-formularios-completos.md`.

#### #32 — Construir Calendário Interativo

- Visualizações diária, semanal, mensal e agenda; criar por data/horário.
- Mover/redimensionar tarefas e blocos altera planejamento, não prazo externo. Proteja compromissos fixos e revele conflitos antes de confirmar.
- Detalhes abrem prontuário, tratamento, foco ou atividade de estudo.
- Filtros por âmbito, projeto, matéria e tipo; persistência confirmada.
- Plano: `.local/tasks/imperador-calendario-interativo.md`.

#### #33 — Adicionar Modo Geral

- Seletor Pessoal | Profissional | Geral; Geral agrega projetos, tarefas, tratamento, compromissos, acompanhamentos, avisos, indicadores e foco.
- Cada item identifica origem; nova criação no modo Geral exige selecionar âmbito.
- Geral é apenas apresentação; Estudos permanecem pessoais e finanças respeitam âmbitos e moedas.
- Sem duplicar nem reclassificar registros.
- Plano: `.local/tasks/imperador-modo-geral.md`.

#### #34 — Criar Espaço de Desenvolvimento de Projetos

- Cada projeto tem áreas de visão geral, ideias/desenvolvimento, contexto MCP, pendências e progresso.
- Ideias, hipóteses, pesquisa e decisões não viram obrigações sem confirmação.
- Notas MCP separadas das ideias; agentes consultam/atualizam somente por ferramentas autorizadas e escopos existentes.
- Notas MCP não executam ações automaticamente nem armazenam credenciais.
- Pendências/progresso reutilizam entidades, identidade, histórico, evidências e tempo confirmados sem duplicação.
- Plano: `.local/tasks/imperador-espaco-projetos.md`.

#### #35 — Construir Central de Tratamento de Tarefas

- Fila diária inclui todas as tarefas ativas (vencidas, futuras, sem prazo, andamento, aguardando, bloqueadas e não organizadas); tarefas concluídas/canceladas/arquivadas ficam fora por padrão.
- Priorize por urgência, prioridade, prazo, dependências e situação. Mostre total, tratadas, restantes e cobertura.
- A fila é retomável; novos itens entram; repetição não duplica tratamento.
- Prontuário mostra estado, histórico, bloqueios, decisões, evidências, dependências, checklists e próximos passos.
- Tratamento direto preserva status/prazo; evolução registra mudanças; “tratado” ≠ “concluído”; iniciar agora integra foco e solicita resultado final.
- Estudos preservam vínculos e fonte única de tempo.
- Plano: `.local/tasks/imperador-central-tratamento.md`.

#### #36 — Adicionar Notificações Inteligentes

- Avisos de prazos, tratamentos, bloqueios, acompanhamentos, compromissos, estudos, revisões, obrigações, conflitos e mudanças.
- Prioridade explicável com urgência, importância, prazos, status, último tratamento, bloqueios, dependências, alterações e preferências.
- Ações abrem prontuário, tratamento, conflito, reagendamento, projeto ou foco, ou dispensam aviso sem alterar a entidade original.
- Deduplicar e recalcular avisos; incluir silêncio e resumos apenas em canais disponíveis.
- Não criar urgência falsa para tarefa distante; não declarar entrega externa sem confirmação.
- Plano: `.local/tasks/imperador-notificacoes-inteligentes.md`.

#### #37 — Homologar Expansão Operacional Integrada

- Depende de #28 e de todas as tarefas #31–#36.
- Teste em conjunto formulários, Geral, espaço de projeto/notas MCP, fila e prontuário, calendário e avisos.
- Verifique IDs, origem, âmbito, prazos, planejamento, histórico, permissões e ausência de duplicatas.
- Confirme distinção tratamento/execução/conclusão, confirmação humana, tempo único e recuperação após falha/repetição.
- Dados descartáveis apenas; sem publicar ou testar com dados financeiros/pessoais reais.
- Plano: `.local/tasks/imperador-homologacao-expansao.md`.

## 5. Dependências resumidas

Respeite as dependências do painel e os planos originais. A cadeia principal é:

1. #16 já está em andamento.
2. Concluir #17, #18, #24, #25, #26 e #27 após validar a base mesclada.
3. Iniciar #19 depois de #16, #17 e #18; depois #20 e #22.
4. #21 depende de #18; #23 depende de #17.
5. #28 aguarda todos os itens #16–#27 requeridos no painel.
6. #31 depende de #26 e #27; #32 depende de #31 e #19; #33 depende de #32; #34 depende de #33, #24 e #26; #35 depende de #34; #36 depende de #35, #32 e #21; #37 depende de #28 e de #31–#36.

Se o estado real no painel divergir desta lista, o painel e os planos atuais prevalecem. Não remova dependências para acelerar a conclusão.

## 6. Como trabalhar e validar

1. Comece confirmando o branch/commit atual, leia `replit.md`, os planos aplicáveis e a árvore dos artefatos. Registre sucintamente o que já está implementado, o que falta e riscos identificados.
2. Inspecione o código existente antes de desenhar novas tabelas, APIs, telas ou sistemas. Prefira ampliar a fonte de verdade atual.
3. Implemente uma tarefa de cada vez, seguindo a ordem das dependências. Não paralelize mudanças que editam os mesmos módulos.
4. Para cada tarefa, cubra interface, API, domínio, persistência, autorização e recuperação conforme o escopo. Uma API sem UI ou uma UI sem comportamento não está concluída.
5. Adicione ou atualize testes isolados para regras de domínio, rotas, persistência, concorrência, idempotência, autorização e fluxos visuais conforme aplicável.
6. Rode verificações proporcionais após cada fase e uma suíte integrada final. No mínimo, use `pnpm run typecheck`; rode builds por artefato com as variáveis de ambiente requeridas pelo artefato e os testes existentes pertinentes.
7. Reinicie somente workflows necessários após mudar código/configuração. Se uma reinicialização falhar por lock, confira primeiro o processo proprietário.
8. Confirme que o Cockpit permanece servido em `/`, que apenas o artefato atual existe, que a API MCP/OAuth continua protegida e que nada alterou visibilidade ou publicação.
9. Não marque progresso como concluído sem verificar cada critério observável. Preserve alterações preexistentes do usuário.

## 7. Relatório final obrigatório

Ao concluir, entregue:

- Status de cada tarefa #16–#28 e #31–#37: concluída, parcial ou bloqueada, com justificativa verificável.
- Arquivos e áreas afetados em alto nível.
- Comandos de testes/build executados e seus resultados; liste claramente falhas ou verificações não realizadas.
- Migrações necessárias e impacto; nunca alegue que foram aplicadas se não foram.
- Instruções de sincronização/merge para o proprietário, sem alterar o estado do painel.
- Confirmação explícita de que o app continua Privado e **não foi publicado**.
- Próximos passos necessários antes da publicação final.
