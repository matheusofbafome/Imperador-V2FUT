<!-- imperador-v1-handoff:start -->
> **Passagem vigente — 04/12/2026.** Codex pausado a pedido de Matheus para continuidade por outra IA. Área ativa da V1 Oficial. Contrato de produto preservado; o plano canônico distingue a base validada da expansão ainda em validação. Ler [estado real, retomada e critérios de publicação](docs/V1.md#passagem-para-outra-ia) antes de agir; essa fonte prevalece sobre estados anteriores.
<!-- imperador-v1-handoff:end -->

# Imperador — contrato da V1 Oficial

Atualizado: 2026-12-04. Fonte de escopo/entrega: [V1 Oficial](docs/V1.md). A V4 e a migração V3 foram encerradas por Matheus; este contrato substitui a direção anterior, preservada apenas como [referência de negócio](<docs/referencia/Contrato anterior.md>).

## 1. Produto e decisões

Imperador é o sistema pessoal de projetos, execução, estudos e organização; Atena é sua inteligência nativa de interface e onboarding. ChatGPT Dot é o operador autônomo e peça central de integração externa. A V1 Oficial é uma aplicação nova, nativa em React e TypeScript, sobre o Motor de Interface aprovado, com banco próprio. A V3 permanece intacta como referência; não há acoplamento de código, API ou banco, nem migração de dados nesta decisão.

O foco é PC. Celular e tablet indisponíveis; zoom, teclado, mouse e janelas menores fazem parte da experiência de computador. A arquitetura preserva Imperador → subsistema → módulo → registro e a troca de ambiente com contexto.

## 2. Continuidade funcional do produto

A base técnica é nova; a definição funcional já construída continua obrigatória. Antes de implementar cada ambiente, resgatar objetivos, regras, campos e jornadas da primeira versão e suas evoluções, conforme [mapa de continuidade](<design/v1/Continuidade funcional.md>). Não reduzir o produto a CRUD genérico nem tratar funções anteriores como ideias opcionais. Referências externas complementam essa base; decisões vigentes de arquitetura/PC/Dot prevalecem sobre trechos superados.

Projetos organiza objetivos, critérios, etapas, marcos e relações. Tarefas organiza ações, prioridades, listas, execução e acompanhamento. Estudos separa plano, progresso, sessões e domínio de conteúdo. Conhecimento organiza fontes e documentos autorizados. Financeiro separa previsão, competência, obrigação e caixa realizado. Rotina contém recorrências e ocorrências distintas; Saúde guarda relatos voluntários sem diagnóstico; Pomodoro separa foco, pausas, interrupção e lazer.

Painel, calendário, avisos e configurações conectam esses domínios. Atena tem conversa própria e presença contextual. O escopo funcional anterior orienta a cobertura, sem obrigar a nova implementação a reproduzir tabelas, módulos de código ou APIs antigas.

## 3. Primeiro acesso

Atena conduz um guia prático sobre os elementos reais: orientação → criar Projeto → criar Tarefa vinculada → registrar progresso/conclusão humana e observar o painel. O usuário cria seus próprios registros reais no banco novo. Não existem slides substituindo o uso, cópia de exemplos para a conta ou salvamento automático por sugestão.

A criação do projeto tem etapas condicionais, sem limite fixo de três: objetivo, organização, relações, estrutura/molde, Estudos, primeiras ações e referências selecionadas, seguidas de revisão. Somente a confirmação final grava o conjunto. Um recibo humano de preparação pode comprovar projeto e primeira tarefa elegível juntos; o guia não exige uma tarefa duplicada. As capacidades e os limites estão no [contrato de Projetos/Tarefas](<design/v1/Tarefas e visoes.md>).

Cada etapa exige o fato correto: a criação e o registro são comprovados por recibos do servidor, não pelo clique. Pausar/retomar conserva dados e não duplica ações. Encerrar o onboarding não conclui projeto ou tarefa. O contrato completo está no [Motor de Onboarding](<design/v1/Onboarding Atena.md>).

## 4. Invariantes de domínio

- Um registro tem uma identidade; listas, painéis e calendário são projeções. Vínculos múltiplos não duplicam horas ou dinheiro.
- Âmbito pessoal/profissional é explícito e distinto da área. Estudos pessoais não migram para trabalho empresarial por filtro visual.
- Prazo externo, meta pessoal, sugestão e agendamento são distintos. Ausência de registro não é falta; tempo decorrido não conclui trabalho.
- Prazo civil é obrigatório nas novas tarefas. Acompanhamento representa espera sem data de desfecho: intervalo de 3/5/7/15/30 dias, próxima checagem e limite externo opcional; uma tarefa datada por ocorrência, sem fila retroativa. Registros anteriores sem prazo aguardam regularização explícita.
- Conclusão, execução e dados factuais preservam proveniência. Dot pode operar/corrigir registros com acesso pleno; `source=dot` não comprova realização humana. Onboarding não inventa execução. Arquivar um projeto não conclui outro nem apaga caixa/histórico; dependências não formam ciclos.
- Planejamento respeita descanso e capacidade configurados; não cria dívida automática por dias perdidos. Acompanhamento gera uma próxima verificação devida, sem fila retroativa.
- Etapa organiza tarefas sem alterar execução; sua exclusão exige destino e revisão atual dos vínculos. Marco atingido exige critério/evidência e não conclui o projeto.
- Comandos têm autorização, validação, versão esperada e idempotência. Recibo incerto é recuperado pela mesma operação; não reenviar como comando novo.
- Financeiro usa valores exatos e histórico próprio de baixa/estorno. Medição de estudo/foco distingue tempo realizado e plano.
- Fontes e documentos têm proveniência, consentimento e revogação. “Privado” não significa “nunca enviado à IA” se o usuário autorizou esse contexto; a interface deve explicar o uso real.

## 5. Arquitetura e dados novos

`v1/` é a única árvore ativa de implementação. `apps/web` apresenta; `apps/api` autentica e executa; pacotes de motor, domínio e contratos têm dependências explícitas; `database` contém o schema novo. O [plano arquitetural](<design/v1/Arquitetura.md>) define as fronteiras e a dupla via API/navegador para o Dot.

O proprietário continua único, Matheus, com papel master do aplicativo. Isso não expõe credencial administrativa ao navegador. A V1 terá autenticação, políticas e dados próprios; não reutilizar sessões, RLS ou tabelas da V3. O schema próprio evolui a partir dos casos de uso, preservando registros criados na V1 e sem incorporar o banco anterior.

## 6. Inteligência transversal e segundo plano

OpenAI é o único provedor escolhido. O teto total existente é US$ 20/mês, compartilhado pelas superfícies da Atena; não é ampliado pela reconstrução. A etapa de operação deve resolver a contabilidade da transição antes de ativar inferência paga na V1. Nenhum serviço atual é desligado ou reconfigurado por este plano.

Atena orienta o onboarding, explica campos e presta assistência visual imediata; seu histórico não é uma cópia automática da V3. Dot capta demandas externas, pesquisa e opera com acesso total às entidades/configurações da V1, inclusive criar, editar, reorganizar e excluir, sem fila interna de aprovação. Instruções e Custom Rules são configuradas por Matheus no Dot; salvaguardas nativas OpenAI e permissões externas continuam aplicáveis. Atena não autoriza nem bloqueia suas ações. O feed de atividade é informativo. A API local dos domínios Projetos/Tarefas/Progresso já autentica o principal `agent:dot` por credencial dedicada revogável e atribui `source` no servidor. Sessão de navegador Dot e conexão externa real continuam pendentes; o contrato local está separado do catálogo futuro.

IA indisponível ou orçamento esgotado suspende operações dependentes de inferência paga da Atena. Consulta, salvamento manual, exportação, guia determinístico e comandos determinísticos do Dot permanecem disponíveis. Uso/quotas do produto Dot são externos ao orçamento da API da Atena. Chaves e processamento privilegiado ficam no backend. Não inventar dinheiro, saúde, datas oficiais, execução ou proficiência.

## 7. Estado e sequência

Entrega atual: Item 1 — Projetos/Tarefas e criação integrada — validado localmente; Item 2 — Biblioteca/Estudos — implementado em fonte, com validação final interrompida. Há erro TypeScript em uma asserção de teste, quatro falhas na última rodada Chrome cujas correções ainda precisam de reexecução, regressão final e ensaio 11→14 pendentes. Codex pausado em 04/12 a pedido de Matheus para continuidade por outra IA. Não reiniciar esses ambientes do zero. Conexão real Dot, Atena generativa, capacidade transversal, demais ambientes e operação hospedada seguem na ordem aprovada. Entrada: [COMECE_AQUI.md](COMECE_AQUI.md). Estado, evidências, retomada e critérios de publicação: [docs/V1.md](docs/V1.md#passagem-para-outra-ia).