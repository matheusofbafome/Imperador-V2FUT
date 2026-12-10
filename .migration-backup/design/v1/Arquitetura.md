# Arquitetura — V1 Oficial do Imperador

Atualizado: 2026-12-04. **Codex pausado para continuidade por outra IA.** Fundação, controles, onboarding e Item 1 têm base local verificada. Biblioteca/Estudos possuem fonte nativa com validação final interrompida. Conexões externas, Atena generativa e operação hospedada continuam pendentes. Estado, limites e sequência: [passagem vigente](../../docs/V1.md#passagem-para-outra-ia).

## Fronteiras

A V1 tem uma aplicação React/TypeScript nativa, um backend próprio e um banco dedicado. Não monta ilhas no runtime anterior, não importa módulos de `frontend/src/runtime`, não chama APIs V3 e não lê nem escreve seu banco. Não haverá migração V3 → V1 nesta arquitetura. A V3 conserva código, banco, credenciais e serviço existentes.

O motor aprovado é o fundamento visual. Seus componentes puros pertencem a `v1/packages/interface-engine`, revisados na fundação autorizada. A V1 consome apenas essa nova fonte local. Não haverá reexportação de arquivos antigos, link de workspace para o legado ou duas cópias editáveis concorrentes na aplicação nova. Adaptações de ilhas, slots nativos, eventos do runtime e coordenadores antigos não serão transportados.

```mermaid
flowchart TD
  External[Email, agenda, web e GitHub conectados] --> Dot[ChatGPT Dot e controles nativos OpenAI]
  Dot --> Connector[Conector ou adaptador autenticado agent:dot]
  Dot --> Browser[Navegador cloud com sessao dot]
  Browser --> Web
  Connector --> API
  Web[Shell e rotas React] --> UI[Motor de Interface]
  Web --> Tour[Motor de Onboarding]
  Web --> Clients[Clientes tipados]
  Tour --> Clients
  Clients --> API[Casos de uso e autorização]
  API --> Domain[Domínio puro da V1]
  API --> DB[(Banco novo)]
  API --> Atena[Atena e orçamento no servidor]
  DB --> Receipts[Recibos e eventos confirmados]
  Receipts --> Tour
  Receipts --> Feed[Atividade do Dot informativa]
  Feed --> Web
```

Não há seta para V3. O diagrama representa dependências propostas, não serviços já configurados.

| Camada | Responsabilidade | Limite |
|---|---|---|
| `apps/web` | Portal, rotas, sessão, formulários, painel, tour, atividade e cache de leitura; controles acessíveis a humano e Dot. | Sem regra autoritativa de acesso/dinheiro; sem segredo da IA/token duradouro do Dot. |
| `packages/interface-engine` | Surface, SectionHeader, DataGrid, StatBlock, gráficos, campos, estados e foco. | Sem acesso a banco, endpoints ou registros de domínio. |
| `packages/domain` | Regras de projetos, tarefas, execução e demais domínios. | Sem DOM, framework de UI ou dependência do legado. |
| `packages/contracts` | OpenAPI semântico, inventário de operações, auditoria, comandos, respostas, erros, recibos e eventos versionados. | Contratos planejados não comprovam implementação; tipos não substituem validação no servidor. |
| `apps/api` | Autenticação de usuário/agente, escopo, validação, transações, idempotência, Atena e persistência do tour. | Não confia em dono/source/estado enviados pelo cliente; não cria fila de aprovação do Dot. |
| `database` | Schema novo, integridade, RLS e evolução própria. | Sem reconstrução das tabelas `gn_*`, importação automática ou conexão ao banco anterior. |

## Decisões técnicas

- React + TypeScript + Vite para a aplicação; navegação por rotas dentro de um único shell. Versões efetivas estão fixadas no monorepo e no lockfile.
- Motor visual nativo compartilhado por todos os subsistemas; Lucide 1,5, fontes locais e ECharts encapsulado conforme o contrato visual. Controles fechados no motor usam Radix UI; telas não podem instanciar HTML de entrada/botão/diálogo nem importar seus controles de bibliotecas diretamente. A checagem estática é parte do build.
- Motor do tour controlado por estados e eventos tipados. Floating UI é a base implementada para posicionamento, colisão e atualização de âncora; o contrato do tour define validação e persistência, sem terceirizar regras de negócio para um botão de biblioteca.
- Backend TypeScript com endpoints e repositórios próprios. Supabase/PostgreSQL e Vercel continuam opções alinhadas à infraestrutura escolhida, **em ambientes independentes ainda não provisionados**. Se não houver quota gratuita disponível, a fase hospedada depende de decisão explícita; não usar o banco V3 como atalho.

## Modelo inicial novo

O núcleo local nasceu em database/001_initial.sql e 002_dot_onboarding.sql e evoluiu na cadeia exclusiva da V1. A fonte contém evoluções até 14; a última restauração principal comprovada chega a 11. A tabela abaixo também contém intenções futuras de perfil, datas e hospedagem; não transforma esses campos em recursos já disponíveis.

| Conjunto | Campos e relações essenciais |
|---|---|
| Perfil do proprietário | Identidade autenticada, fuso, âmbito permitido e preferências. Sem copiar sessões/credenciais anteriores. |
| `projects` | UUID novo, proprietário, âmbito, nome, resultado desejado, estado, versão e timestamps. Datas opcionais e semanticamente distintas. |
| `tasks` | UUID novo, proprietário, âmbito, projeto relacionado, título, estado, versão; prazo civil obrigatório e planejamento separados. Integridade de vínculo e escopo no servidor. |
| `followups` | Assunto, intervalo 3/5/7/15/30, próxima checagem, limite externo opcional e estado ativo/pausado/resolvido. Ocorrências usam Task; índice único impede duas checagens abertas. |
| `task_activity` | Evento real de progresso/conclusão, tarefa, autor, momento, conteúdo voluntário e recibo. Não inventar minutos. |
| `command_receipts` | Operação idempotente, hash do pedido, resultado/identidades e revisão confirmada. |
| `domain_events` | Fatos confirmados na transação do domínio; referências mínimas, sem duplicar o registro completo. |
| Identidades delegadas e sessões | Principal `agent:dot`, vínculo ao proprietário V1, credencial dedicada revogável e sessões identificadas; segredo armazenado por hash/identificador adequado, nunca em auditoria. |
| Auditoria de operações | `source`, `actorId`, proprietário, âmbito, canal API/web, operação, entidade/versão, horário do servidor, resultado e correlação; histórico de mutações, inclusive exclusões. |
| `onboarding_runs` e `onboarding_action_receipts` | Progresso do guia por proprietário/tour/versão e vínculos aos recibos de domínio. Modelo detalhado no contrato de onboarding. |

Conhecimento e Estudos já possuem tabelas e relações próprias em fonte (12/13/14), ainda em validação final. Os demais domínios também terão modelos próprios. Não usar uma entidade JSON universal para reproduzir o backend anterior. Finanças usa representação exata de valores e razão própria; sessões de estudo/foco têm identidade única, separada dos vínculos com projetos. Essas regras serão detalhadas quando cada domínio entrar na implementação.

O primeiro acesso cria perfil/estado inicial vazio da V1. Os dados reais do onboarding são digitados e confirmados pelo usuário. A aplicação não importa automaticamente projetos antigos nem se conecta ao cofre para “preencher” o início.

## Escrita, recuperação e guia

Uma ação segue formulário real → comando idempotente → autorização/validação → transação de negócio com recibo/evento → atualização do cache → avaliação do tour. O evento não é emitido como fato antes do commit. O Motor de Onboarding usa recibos confirmados e não captura o clique para substituir o salvamento normal.

Se salvar o registro funcionar e atualizar o progresso do tour falhar, o registro permanece. Ao retomar, o servidor reconcilia o mesmo recibo e identidade; não pede para criar outro. Dois pedidos com o mesmo identificador de operação devolvem o mesmo resultado. Mudanças concorrentes usam versão esperada e resposta de conflito, sem sobrescrita silenciosa.

## Acesso pleno do Dot pelas duas vias

### Autoridade e identidade

`agent:dot` é um principal de aplicação dedicado, delegado pelo proprietário, com acesso total aos dois âmbitos e a todas as operações de negócio/configuração da V1. Não é uma senha literal, uma chave OpenAI ou uma credencial de administrador do banco. Pode ler, criar, editar, reorganizar e excluir entidades sem confirmação humana obrigatória no Imperador, sem aprovação pela Atena e sem fila interna. A política comportamental do usuário é configurada no próprio Dot; o aplicativo não tenta interpretá-la nem reproduzi-la.

O servidor continua autenticando a credencial e validando proprietário, referências, versões, tipos, transações e idempotência. Esses controles garantem que uma operação válida tenha o efeito solicitado e não são uma política de autonomia por categoria de risco. Separação pessoal/profissional identifica o destino dos dados; não reduz os poderes do Dot sobre os âmbitos do proprietário. Toda restrição de integridade deve ter erro recuperável e operação semântica de correção quando cabível, sem criar um bloqueio exclusivo de agente.

O acesso pleno é interno ao Imperador. Serviços externos continuam exigindo suas conexões/permissões próprias. As [Custom Rules e instruções não eliminam salvaguardas nativas da OpenAI](https://learn.chatgpt.com/docs/dots); [Auto-review pode exigir confirmação ou impedir ações](https://learn.chatgpt.com/docs/enterprise/dots-security). O Imperador não pode garantir autonomia irrestrita nesses controles externos. Não implementa imitação de Auto-review nem mecanismo para contorná-lo.

### API e conector

Implementação atual: [OpenAPI local](../../v1/packages/contracts/openapi.local.json), 131 caminhos e 185 operações HTTP em fonte, incluindo 179 operações semânticas; versão 1.5.0. O aceite HTTP final de Estudos está pendente. A API usa o mesmo executor para UI e Dot, autentica Bearer revogável e expõe CRUD de projetos/tarefas/progresso/acompanhamentos/etapas/marcos, reordenação, movimento e correção de progresso, sem fila de aprovação. Exclusão de projeto com tarefas, acompanhamentos, etapas ou marcos exige resolver os vínculos; o mesmo controle de integridade vale para todos os atores. Identidade e origem são calculadas no servidor. O serviço escuta apenas loopback: não há conector instalado nem sessão cloud de agente nesta entrega.

- Contrato canônico em [`v1/packages/contracts`](../../v1/packages/contracts/README.md): OpenAPI com operações semânticas e nomes estáveis, schemas específicos por domínio, erros estruturados e catálogo de cobertura. Evitar um endpoint de texto livre “executar qualquer coisa” como substituto dos casos de uso.
- Token Bearer dedicado, de entropia adequada, revogável/rotacionável e transmitido por TLS na implantação cloud. O conector guarda o segredo no armazenamento protegido compatível com sua plataforma; a API o associa a `agent:dot` e ao proprietário. Não versionar, registrar em logs, enviar em URL ou embutir no bundle.
- O adaptador/conector será implementado no formato suportado pela conta Dot, por exemplo plugin/MCP com autenticação compatível, após validação real. O arquivo OpenAPI sozinho não cria nem instala um conector e não comprova que o produto o importe diretamente. Credenciais de transporte do adaptador e o token interno da V1 são separados quando necessário.
- Toda mutação recebe identidade de operação estável, versão esperada quando altera registro existente e escopo explícito. Reenvio com mesmo conteúdo recupera o recibo; reutilização com conteúdo diferente retorna conflito. Resposta perdida deve ser consultada pela mesma identidade, inclusive na troca API ↔ navegador. Nenhuma escrita executa a partir de GET.
- Listagens/busca têm paginação e filtros; dados completos e exportações não dependem de percorrer cartões renderizados. Erros distinguem autenticação, ausência, validação, conflito e indisponibilidade, com orientação de recuperação; não há estado `awaiting_approval` interno para comandos Dot.
- Token revogado/expirado retorna erro de autenticação; timeout e indisponibilidade não revogam a autorização concedida. Retentar obedece a idempotência, sem fallback silencioso para identidade de usuário.

### Navegador cloud e semântica observável

O [Dot tem computador e navegador próprios, com sessões independentes do PC do usuário](https://learn.chatgpt.com/docs/dots/computers-and-apps). A V1 deve estar acessível naquele ambiente para a prova cloud; `localhost` do PC de Matheus não é acessível por presunção. Hospedagem e conexão não são provisionadas nesta frente.

A autenticação de navegador oferece sessão delegada identificada como `agent:dot`, vinculada pelo servidor à mesma identidade da API. O fluxo de estabelecimento dessa sessão usa autenticação segura compatível e cookie `HttpOnly`, `Secure` e `SameSite` adequado, com defesa CSRF. Não colocar o token de API no localStorage, DOM ou query string. Não identificar Dot por user-agent, parâmetro `source`, seletor HTML ou detecção heurística; usar login humano comum não comprova atribuição Dot. Revogação deve invalidar credencial e sessões delegadas associadas.

| Superfície | Contrato de interface |
|---|---|
| Todos os controles | Primitivos fechados do motor com HTML semântico interno; papel, nome, valor e estado acessíveis corretos; label associado e `data-testid` estável. `data-tour-id` adicional para os alvos do onboarding. Elementos decorativos não viram controles ARIA. |
| Listas e registros | ID estável da entidade no contexto do controle, seleção/filtros/paginação explícitos; seletor não deriva de posição, texto traduzido ou conteúdo privado. Unicidade no escopo da rota e entidade. |
| Formulários | Estados idle/loading/editing/submitting/succeeded/invalid/conflict/unavailable/unknown observáveis; erros por campo via `aria-describedby`/`aria-invalid`, ocupado via `aria-busy`, resultado por região de status e recibo. |
| Navegação e diálogos | Rotas previsíveis, título/heading, foco inicial e retorno definidos, Tab/Shift+Tab/Esc funcionais. Tour pode ser pausado; não impede acesso às funções fora do guia. |
| Reorganizar, mover e excluir | Botões/menu/formulário equivalentes a drag-and-drop, hover ou atalhos. Dot pode operar controles de confirmação normais sozinho; não há segunda aprovação humana exigida pelo sistema. Consequências de cascata e vínculos são explícitas no comando. |
| Concorrência e recuperação | Rascunho preservado após erro; edição externa invalida cache e informa versão; resultado incerto permite consultar operação. Nenhum timer, animação, toast ou clique é prova de persistência. |

Atributos de teste não substituem acessibilidade nem autorização. Catálogo de seletores acompanha o contrato por operação; mudanças de layout preservam IDs semânticos. Testes usam roles/names e seletores estáveis, com teclado, zoom, leitor de tela e dados fictícios.

### Auditoria, exclusão e fatos humanos

O campo canônico é **`source: 'user' | 'atena' | 'dot'`**, substituindo a proposta anterior `createdBy`. É calculado no servidor a partir da identidade autenticada; inputs não podem se passar por outra origem. Cada mutação, recibo e evento registra a origem daquela ação, `actorId`, canal, dono, âmbito, momento e correlação. Edição posterior não apaga a origem da criação. Fonte de conteúdo importado é proveniência separada, não identidade do operador.

Excluir é uma operação efetiva disponível ao Dot, sem arquivamento obrigatório ou aprovação como barreira. Seu contrato explicita efeito nos vínculos, cascata escolhida, conflitos e dados compartilhados, evitando órfãos. Recibos técnicos e eventos mínimos gerados pelo servidor preservam rastreabilidade após a exclusão, sem reter cópia integral de conteúdo sensível; não são entidades de negócio editáveis para falsificar o histórico. Correções de fatos ficam identificadas como correções. Retenção/eliminação de dados tem política própria, sem duplicar livros financeiros.

Dot pode registrar ou corrigir progresso/conclusão usando os mesmos comandos; o registro continua atribuído ao Dot e distingue informação relatada de evidência observada. Isso não comprova realização humana por si só. O tour da Atena segue verificando a experiência do usuário: uma operação paralela do Dot atualiza o domínio e leva o guia a reconciliar seus alvos, sem concluir etapas humanas automaticamente. Não criar exemplos nem inventar trabalho para terminar o guia.

### Atividade e paridade de cobertura

O feed discreto “Atividade do Dot” apresenta resumo, origem, entidade, horário, estado e resultado/erro com link ao registro. Usa eventos/recibos persistidos; intenção, tentativa e fato confirmado aparecem distintos. Sem fila obrigatória de aprovação e sem confirmação inferida de texto. Falha de apresentação do feed não desfaz nem bloqueia a operação; atualização por cursor permite retomar sem duplicar eventos. Não mostrar segredos ou conteúdo íntimo em notificações externas.

A implementação local está na rota `/atividade`, com filtro Dot além das origens Você/Atena. Apresenta somente fatos confirmados; não há diário de tentativas/falhas como se fossem operações salvas. A API preserva o cursor crescente `after` e oferece `order=desc`/`before` para leitura recente, com revisão do contexto e vínculo/nome atuais obtidos na mesma transação. Não conserva conteúdo excluído no feed. A interface cancela leituras obsoletas ao trocar filtro/contexto, preserva páginas ao falhar e renova a sessão quando necessário. O espaço `/atena` e a ajuda contextual são determinísticos e somente de leitura; a conversa generativa permanece separadamente pendente.

Projetos, Tarefas, Estudos, Conhecimento/biblioteca, Financeiro, Rotina, Saúde, Pomodoro, calendário, painel, avisos, configurações e controles de onboarding entram na matriz de operações. O contrato cobre CRUD e as transições/relações específicas de cada domínio. Projeções são consultáveis; suas alterações passam pelo registro de origem para manter uma fonte única. Cada nova função exige atualização do OpenAPI e prova equivalente via UI/API; acesso total não se resume ao primeiro ciclo Projeto/Tarefa.

O aceite testa identidade Dot nas duas vias, exclusão/reorganização, revogação, origem não falsificável, conflitos, repetição cruzada, resposta perdida, recuperação e paridade de efeitos. Um teste HTTP simulado ou navegador local não comprova integração autenticada real do Dot. Não há aceite de “100% operável” até fechar a matriz do catálogo implementado e testar ambas as conexões reais.

## Atena e custos

Guia, chat contextual e assistência visual pertencem à mesma Atena da V1. Dot assume integração externa e operação autônoma contínua; Atena não é seu controlador nem etapa de aprovação. A máquina de estados do tour não depende de inferência. A ajuda contextual pode usar OpenAI no servidor dentro da política vigente; fatos humanos e ações permanecem explícitos.

O teto de US$ 20/mês não se duplica por existirem V3 e V1. Antes de ativar chamadas pagas da V1, definir e conferir a reserva disponível na transição e o funcionamento das automações antigas. Não haverá duas razões de orçamento independentes que cada uma presumam US$ 20 livres. Esta etapa não desativa a V3 nem ativa a V1; o corte operacional e a contabilização são decisões de publicação, sem acoplamento de bancos.

O orçamento da API da Atena não é o limite de uso do produto Dot. Contratação, quotas e conexões Dot são externas e não são ampliadas por este plano. Atena sem orçamento não bloqueia comandos determinísticos do Dot, leituras ou salvamentos; operações que realmente chamem inferência paga continuam sujeitas ao orçamento existente. “24/7” é intenção operacional, sem garantia de disponibilidade ininterrupta.

## Referência técnica consultada

[Floating UI para React](https://floating-ui.com/docs/react) oferece primitivas de posicionamento; [autoUpdate](https://floating-ui.com/docs/autoupdate) acompanha mudança da referência/viewport enquanto os elementos estão montados. A dependência está instalada e fixada no Motor de Interface; a posição não governa a validade dos registros.

## Tarefas avulsas e profundidade transversal

O núcleo aceita Task.projectId null, com projeções Lista/Kanban e abas Todas/Avulsas/De projetos; nenhuma visão é fonte de dados separada. Regras, evolução transacional 2→3 da V1 e critérios de aceite estão em [Tarefas e visões](<Tarefas e visoes.md>). Atividades pertencem à identidade da tarefa, com projeto atual derivado; eventos mantêm o contexto original. Manutenção do núcleo: [contrato](<Manutencao do nucleo.md>).

A direção de modelagem e o estado de cada frente estão concentrados em [docs/V1.md](../../docs/V1.md#expansão-de-domínio-autorizada): FSRS e grafo de fontes, dinheiro inteiro e previsão/realizado, recorrência RFC 5545, capacidade diária, séries voluntárias de saúde e calendário como projeção temporal. Campos avançados de tarefa ficam sob revelação progressiva; não ampliar formulários básicos nem publicar contratos planejados como implementados.

## Agendamento local de acompanhamentos

O schema 5 preserva as tarefas anteriores sem prazo e exige regularização antes da execução. Novas tarefas recebem prazo civil validado; trigger impede nulo na inserção ou remoção de prazo existente. O servidor avalia acompanhamentos a cada 60 segundos e ao consultar o estado, dentro de transação serializada por proprietário/âmbito. Uma ocorrência tem identidade única; a checagem devida é criada em dia útil, sem acumular dias perdidos. A conclusão explícita calcula a próxima data no fuso Europe/Madrid. Pausa e resolução não inventam execução; exclusão de checagem pausa a regra. O limite externo permanece separado. A autoria automática é `automation:followup`, com source atribuído pelo servidor. Sem servidor em execução, não há agendamento; a reabertura retoma as pendências.

O schema 6 acrescenta etapas e marcos sem alterar valores anteriores. A tarefa referencia etapa por FK composta de dono/âmbito/projeto. A exclusão realoca as tarefas atomicamente; alterações de vínculo incrementam também a versão da etapa, invalidando prévias destrutivas antigas. Marcos exigem critério/evidência ao alcançar resultado. O mesmo executor e recibo atendem UI e API Dot; nenhuma dessas operações conclui o projeto automaticamente.

Os schemas 10/11 acrescentam referências, vínculos tipados, matérias pessoais, relação N:M com projetos, programas graduais e recibo composto. Referências conservam origem/trecho/proveniência e consentimento Atena separado. Matéria existente não recebe objetivo sobrescrito ao ser vinculada. Programa possui uma prática pendente por vez; tarefa é a mesma nas visões, sem geração de sessão ou tempo realizado. Cancelar/arquivar/excluir a prática pausa a regra; reabrir a tarefa não retoma o gerador por inferência. O registro de programa acompanha transferências de etapa e o Desfazer protegido.

A criação integrada separa rascunho local, prévia autenticada somente de leitura e confirmação atômica. `clientRef` identifica itens do rascunho; IDs/versões identificam registros existentes. A confirmação revalida conteúdo, revisão, dia civil, grafo, prazos, descanso, agenda e consentimentos, resolve as identidades e grava um único recibo recuperável. Limite HTTP uniforme de 512 KiB comporta Unicode e o envelope; o domínio limita o rascunho a 240.000 bytes/600 itens. Falha intermediária reverte entidades, vínculos, eventos, recibo e revisão.

A revisão formal inclui programas/acompanhamentos ainda existentes, mesmo sem tarefa aberta. A conclusão exige reconhecimento e registra esse contexto na auditoria, sem encerrar automaticamente os filhos. Projeto pausado/concluído/arquivado suspende geração futura; horários de tarefas já materializadas não são apagados por inferência. O motivo de geração impedida aparece na leitura do programa. O motor de cadastro não declara concluídos Biblioteca, currículo, sessões, FSRS ou capacidade transversal.


## Expansão atual e fronteira da promoção local

Conhecimento conserva a referência como identidade canônica; classificação, leitura, estado documental e sincronização seletiva não duplicam o conteúdo nem alteram consentimento implicitamente. Estudos conserva currículo e evidência em entidades próprias; listas paginadas e consultas de detalhe evitam transportar milhares de atividades no estado global. Algoritmo FSRS e parâmetros/log pertencem ao servidor. Sessão, relato, avaliação, revisão e conclusão de tarefa são fatos diferentes.

A revisão global de concorrência permanece. A tolerância de prévia a heartbeats exige cobertura auditada de todo o intervalo; outras mutações invalidam a revisão. Guards cruzam tarefa/programa/bloco e ciclo do projeto. Isso não substitui capacidade diária/calendário unificado.

Antes de aplicar evoluções 12/13/14 no banco principal, comprovar preservação e restauração em cópia fechada. A prévia antiga congelava apenas o frontend; seu helper carrega a API da fonte atual. Regras e procedimento seguro estão no plano, sem misturar backup de V1 com migração de V3.
