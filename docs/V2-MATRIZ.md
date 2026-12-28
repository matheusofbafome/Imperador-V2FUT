# Imperador V2 — implementação e homologação no Replit

Atualizado em 19/12/2026 após Pull na `main` do projeto Replit `gerenciador-neural`. Escopo: os 20 planos (#16–#28 e #31–#37), conforme [critérios](V2-CRITERIOS.md).

O código foi integrado no Replit, ajustado ao design system V1 do Cockpit Tático e validado integralmente com banco descartável. Publicação em produção permanece aguardando aceite visual e decisão de banco/infraestrutura. Instruções de arquitetura e configuração: [replit.md](../replit.md).

## Checklist de aceite

- [x] Pull integrado na `main` do Replit com as 20 frentes (#16–#28 e #31–#37) presentes e operacionais.
- [x] Revisão visual e de fidelidade ao Cockpit Tático V1 aplicada aos módulos novos (`Modo Geral`, `Avisos`, `Configurações` — Agentes/Portabilidade/Automações, `Calendário`, `Desenvolvimento de Projetos`, `Revisão Semanal e Metas`, `Estudos Avançados`), corrigindo paginação e acentuação em `Avisos`, alinhando componentes (`Stat`, `DarkSelect`, `DatePicker`, `.c-note`, `.c-check-grid`, `.c-disclosure`, `.c-file-input`) e validando desktop (1280×720) e tablet (1024×768) sem erros de console.
- [x] Validação completa pós-ajustes executada no Replit: `typecheck` aprovado, `test:study-ui` (14/14), `test:finance-ui` (8/8), `test:project-ui` (5/5), API `@workspace/api-server` (99/99 em 16 suítes), `build:replit` e `test:built` aprovados.
- [x] Estado real de banco e publicação confirmado no Replit: publicação vigente em `autoscale`/`private` (`https://Imperadorv1.replit.app`) rodando PGlite local; sem PostgreSQL de produção provisionado; PostgreSQL de dev com `0` tabelas.
- [ ] Aceite visual de Matheus no Preview antes da publicação.
- [ ] Provas manuais em iPad físico registradas como bloqueadas em 19/12/2026: Safari em paisagem/retrato, zoom nativo 200%, seletor nativo de arquivos e gestos do Calendário. Sem acesso ao dispositivo nesta execução; nenhum viewport emulado conta como prova.
- [ ] Leitor de tela real continua sem certificação.
- [ ] Decisão sobre infraestrutura/banco de produção (provisionar PostgreSQL + Reserved VM e configurar `V1_MODE=hosted`, `V1_SECRET_KEY`, `V1_PUBLIC_ORIGIN`) e publicação via Publish/Republish.

**Conclusão:** implementação, fidelidade visual ao Cockpit V1 e regressões completas validadas no preview descartável do Replit; aguardando aceite visual e decisão de banco/publicação de Matheus.

## Registro de testes manuais em iPad

**Data da tentativa:** 19/12/2026. **Dispositivo:** iPad físico não disponível nesta execução. **Resultado geral:** bloqueado; Safari/iPadOS real e controles nativos não foram exercitados. Os metadados do aparelho e do navegador ficam indisponíveis até a prova ser executada; viewport emulado não foi usado como substituto. Nenhum dado de produção foi consultado ou alterado, nenhum registro descartável foi criado e nenhum arquivo foi importado.

| Prova | Modelo e versão do sistema | Navegador e versão | Resultado | Evidência e ação necessária |
|---|---|---|---|---|
| Safari em paisagem, telas prioritárias e controles | Não disponível — sem iPad físico nesta execução | Não disponível — Safari real não acessível | **BLOQUEADO — não executado** | Nenhuma captura ou gravação. Disponibilizar um iPad físico e registrar modelo, versão do iPadOS/Safari, fluxos percorridos e controles inacessíveis, se houver. |
| Safari em retrato, telas prioritárias e controles | Não disponível — sem iPad físico nesta execução | Não disponível — Safari real não acessível | **BLOQUEADO — não executado** | Nenhuma captura ou gravação. Disponibilizar um iPad físico e registrar modelo, versão do iPadOS/Safari, fluxos percorridos e controles inacessíveis, se houver. |
| Zoom nativo de 200% | Não disponível — sem iPad físico nesta execução | Não disponível — Safari real não acessível | **BLOQUEADO — não executado** | Nenhuma captura ou gravação. Requer iPad físico; registrar se conteúdo e ações essenciais continuam visíveis e utilizáveis. |
| Importação pelo seletor nativo de arquivos | Não disponível — sem iPad físico nesta execução | Não disponível — Safari real não acessível | **BLOQUEADO — seletor nativo não aberto** | Nenhuma evidência de importação. Requer acesso autorizado aos Arquivos no iPad e um arquivo sintético descartável; não usar dados pessoais ou operacionais. |
| Arraste e redimensionamento de compromisso no Calendário, incluindo conflito | Não disponível — sem iPad físico nesta execução | Não disponível — Safari real não acessível | **BLOQUEADO — gestos nativos não executados** | Nenhuma captura ou gravação. Requer compromisso descartável em iPad físico; confirmar que o prazo externo é preservado e que conflitos exigem confirmação. |

**Para desbloquear:** disponibilizar acesso a um iPad físico com permissão ao seletor de Arquivos, ou enviar os registros de execução contendo modelo, versão do iPadOS, versão do Safari, resultado por prova e evidências. Só então atualizar os resultados; até lá, a homologação manual permanece pendente.

## Matriz dos 20 planos

| Plano | Entrega local e evidência |
|---|---|
| **16 — Estudos estáveis** | Identidade de matéria/currículo/bloco/tarefa, relatos e retificações, sessão única, recuperação do resultado, FSRS, paginação e reagendamento com prévia. Testes `v2-studies-integrity` e `test:study-ui`; navegador: parcial→foco→recarga→resultado, conflito entre abas, nota zero, revisão e correção sem duplicar tarefa/tempo. [Detalhes](ESTUDOS-LOCAL.md). |
| **17 — Integridade financeira** | Centavos exatos, moeda explícita, baixas parciais, estornos, transferência entre moedas e importação revisável. Testes `v2-finance-integrity`, `test:finance-ui`; navegador: BRL1.234,56 exato, pagamento40/100 deixando60, estorno, BRL/EUR separados, transferência com taxa e reimportação ignorando duplicatas. |
| **18 — Foco e avisos** | Heartbeat recorrente sem emissões sobrepostas; consultas agregadas mínimas para controle de sessão entre âmbitos; relatório inclui sessões que cruzam datas; dispensa/adiamento não alteram origem. Testes `v2-focus-notices` e integração; recuperação de estudo conferida no navegador. |
| **19 — Planejamento adaptativo** | Proposta diária/semanal, seleção, replanejamento, antes/depois, capacidade desconhecida explícita, descanso/fixos/prazo externo e undo. `v2-adaptive-planning`; navegador bloqueou política incompleta e confirmou aplicação/retorno de uma seleção. |
| **20 — Metas e revisão semanal** | Metas vinculadas a fatos existentes, cinco métricas, evidência original, arquivar/restaurar e proposta da semana seguinte. `v2-goals-review`; navegador criou/editou meta30min com10min confirmados, arquivou/restaurou e conferiu capacidade desconhecida sem inventar carga. |
| **21 — Automações** | Regras limitadas com gatilhos/condições, simulação, confirmação, ativação revogável, dedupe, limites diários e histórico/falhas. Editar pausa; ocorrências anteriores só entram por simulação confirmada. `v2-automations`; navegador simulou revisão devida, confirmou um aviso, ativou e pausou. |
| **22 — Acadêmico avançado** | Trilhas e pré-requisitos sem cópias; avaliações e questões corrigidas, carga adicional, capacidade real e estimativa de domínio inconclusiva sem evidência suficiente. `v2-advanced-studies`; navegador criou trilha, registrou questão incorreta, vinculou revisão FSRS e manteve10min na fonte única. |
| **23 — Planejamento financeiro** | Orçamentos, limites e caixa realizado/comprometido/projetado por conta/âmbito/moeda; importação e cenários reutilizam livro existente. `v2-finance-cashflow`; navegador confirmou orçamento50 com compromisso100, baixa40 preservando projetado100, saldo960/pendente60/projetado900 e ausência de saldo inicial inventado. |
| **24 — Agentes e integrações** | Painel de credenciais/grants/revogação/atividade/falhas, catálogo de operações, lote com prévia real e confirmação. `v2-agent-governance` e `v2-discovery`; REST/MCP autenticados com credenciais descartáveis comprovaram grants, replay e revogação. Navegador confirmou duas tarefas em lote sem mudar prazo ou estado. Consulta agregada legada exige todos os módulos envolvidos. |
| **25 — Portabilidade** | Exportação integral/seletiva com fechamento das relações, importação com validação e conflito, idempotência e lixeira recuperável. `v2-portability` testa conteúdo/IDs/relações/restauração em outro banco; navegador exportou arquivo real e conferiu painéis. Upload pelo navegador ficou limitado pela permissão da extensão; importação foi exercitada pela API. Anexos binários e credenciais não são exportados. |
| **26 — Modelos de projeto** | Criar/editar/arquivar/restaurar/aplicar modelos com etapas, marcos, tarefas, subtarefas, checklist, dependências e datas relativas; IDs novos sem copiar histórico. `v2-project-templates` e `test:project-ui`; navegador confirmou dependências30+20=50min e caminho crítico indisponível sem duração. |
| **27 — Experiência acessível** | Formulários com rótulos, erros persistentes, dados preservados e foco; contraste ajustado; retirada da limitação de zoom no viewport; seleção em lote expõe estado acessível. Teclado, desktop1280, tablet1024 e reflow512/640 conferidos. Leitor de tela real continua sem certificação; Safari/iPad real e zoom nativo200% estão bloqueados por falta de acesso a dispositivo físico nesta execução (ver registro manual). |
| **28 — Integração V2** | Jornada entre módulos, REST/MCP, concorrência, rollback, recuperação, compilação e servidor compilado. Medições sintéticas e resultados conjuntos abaixo. Limites de ambiente explicitados, sem banco operacional. |
| **31 — Formulários rápidos/completos** | Alternância preserva campos; criação/edição completa atômica com recibo de payload integral e versão; observações não executam tarefa. `v2-entity-editors`; navegador confirmou quick/full, checklist inválido sem gravação parcial, rascunho preservado e projeto Planejado. |
| **32 — Calendário interativo** | Dia/semana/mês/agenda, criação por horário, filtros, detalhes, movimento/redimensionamento com prévia e confirmação; eventos fixos e séries exigem aceite específico. `v2-calendar-interaction`; navegador moveu09h30min→14h45min preservando ID/prazo15dez, exibiu conflito e preservou formulário no erro. Operação por botão/teclado conferida; arraste e redimensionamento nativos em iPad permanecem bloqueados por falta de dispositivo físico nesta execução (ver registro manual). |
| **33 — Geral** | Agrega os dois âmbitos mantendo origem e registros; criação exige escolha explícita; Estudos pessoal; finanças separadas por âmbito/moeda. `test:project-ui`; navegador confirmou homônimas distintas, BRL200,50 pessoal e EUR100,25 profissional sem soma implícita e os modais de escolha. |
| **34 — Desenvolvimento de projetos** | Visão geral/progresso, ideias/hipóteses/pesquisas/decisões, contexto MCP separado com consentimento por projeto e conversão confirmada única. `v2-project-development`; navegador criou nota, converteu em tarefa aberta sem data, recarregou e confirmou vínculo/consentimento inicialmente bloqueado. |
| **35 — Tratamento diário** | Fila de todas as ativas, critérios de prioridade, prontuário, notas, cobertura, pulo, rascunho e retomada; mudança posterior invalida revisão; foco/estudo abrem vínculos originais. `v2-treatments`; navegador persistiu rascunho após recarga, confirmou50% de cobertura e manteve as duas tarefas abertas. |
| **36 — Avisos inteligentes** | Prioridade explicada por origem/tratamento/dependência/mudança; ações ligadas à origem; recálculo e resolução, snooze multidiário, silêncio, resumo interno e paginação. `v2-intelligent-notices`:5cenários dedicados; Navegador confirmou aviso→tratamento→resolução, adiamento até08h no fuso, dispensa mantendo tarefa aberta e preferência de resumo persistida. Canais externos não são prometidos. |
| **37 — Integração da expansão** | `v2-integrated-journey`: projeto→nota→tarefa→calendário→tratamento→foco10min→aviso→conclusão explícita→revisão→export→importação em segundo banco→reinício→reimportação. Mesmo ID, prazo e tempo, sem duplicatas; escopo profissional intacto. Percursos de interface31–35 complementam a prova. |

## Verificações conjuntas

- Instalação com `--frozen-lockfile`: aprovada, pnpm10.34.9.
- Interface/domínio:14 testes de Estudos,8 financeiros e5 de modelos/Geral, todos aprovados.
- Suíte completa da API: **99/99 aprovados**,16 grupos, zero falhas/ignorados;363,28 s com dois arquivos em paralelo.
- Tipagem de todo o workspace e build final: aprovados.
- Bundle real final: inicialização com migrações, sessão local, health/API, SPA em links internos, assets e rejeição de arquivos ocultos aprovados.
- Contrato OpenAPI: JSON válido, referências internas resolvidas e extensão V2 gerada a partir de53 tipos; não equivale a certificar toda a superfície remota.
- Execução dos testes limitada a dois arquivos em paralelo para reduzir memória dos bancos PGlite; `IMPERADOR_TEST_CONCURRENCY` aceita1–4.

Medição local com **200 tarefas,20 dependências,20 tratamentos e10 compromissos em dois âmbitos**, três amostras: fila18,12/14,35/15,10ms; avisos96,25/91,33/83,32ms; calendário de 7 dias48,76/48,02/47,71ms. Retornos200 tarefas/200 avisos/50 itens. São leituras locais em PGlite, sem rede e sem teste controlado de concorrência sob carga; não predizem produção ou histórico longo.

## Migrações e recuperação

Novas migrações063–072: falhas de agentes, modelos, portabilidade, automações, metas, Estudos avançados, tratamentos, desenvolvimento, recibos dos editores e avisos contextuais. O pacote deve incluir toda a pasta `artifacts/api-server/database`; inicialização e versão esperada estão sincronizadas em72. Nenhuma migração foi executada no banco do usuário.

A importação restaura registros e relações com a mesma identidade; versões divergentes são recusadas, não sobrescritas silenciosamente. Restore de uma base operacional não foi executado. O export JSON não contém credenciais nem anexos binários e não substitui backup integral. Dados reais não participaram das provas.

## Limites de entrega

- Código e configurações preparados localmente; transferência para a `main` do GitHub autorizada por Matheus. Nenhum Pull, deploy, mudança de visibilidade ou estado no painel Replit faz parte desse envio.
- Backend/schema da publicação e procedimentos de backup/rollback real precisam ser confirmados antes de retornar ao Replit. O runtime preparado usa PostgreSQL com TLS verificado e uma instância contínua.
- Credenciais expostas no anexo não foram usadas/copiadas; rotação não confirmada. Conexões baseadas no antigo token irrestrito precisam ser reconectadas via OAuth/credencial revogável.
- Testes de importação pela API passaram, mas não comprovam o seletor nativo; importação visual, zoom nativo200%, Safari/iPad reais e arraste/redimensionamento nativos do calendário estão bloqueados por falta de acesso a dispositivo físico nesta execução (ver registro manual). Leitor de tela real segue sem certificação; alternativa acessível de movimento/redimensionamento passou.
- Bundle do cockpit após ajuste visual720,06kB minificado/204,33kB gzip. O aviso de tamanho permanece; não foi ocultado.
- Um diretório temporário antigo de fixtures permaneceu porque a revisão automática rejeitou a remoção com “blocked by policy”; não houve tentativa de contornar a rejeição. Os testes atuais limpam exclusivamente seus próprios diretórios validados.
