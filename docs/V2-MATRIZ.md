# Imperador V2 — implementação e validação local

Atualizado em 10/12/2026. Base GitHub `7c3dd3c5ba2e74eb1af7e5a9245272cc39cdd9b0`, branch local `codex/v2-completo`. Escopo: os 20 planos recuperados do Replit, #16–#28 e #31–#37, conforme [critérios](V2-CRITERIOS.md). O painel Replit continua sendo a autoridade dos estados oficiais; nenhum item foi marcado como concluído externamente.

O código foi integrado na cópia local e validado com dados sintéticos. Isso não é aceite da instância publicada. Instruções de instalação, arquitetura, configuração e retorno ao Replit: [replit.md](../replit.md).

## Checklist de aceite

- [x] As 20 frentes têm implementação integrada na cópia local e evidências descritas abaixo.
- [x] Validação funcional local existente: 99 testes da API e 27 de apoio da interface, tipagem, build e servidor compilado.
- [x] Tratamento corrigido para reutilizar o desenho V1 do repositório: indicadores `Stat`, cartões `c-next`, fila com seleção, filtros e checkbox do kit, campos em duas colunas e ações compactas. Sem mudança nos comandos de gravação.
- [x] Após essa correção: tipagem do workspace e build do cockpit aprovados; navegador confirmou rascunho após recarga, revisão com 50% de cobertura e duas tarefas ainda ativas, pulo, desktop 1280, tablet 768 e reflow 512 sem excesso horizontal. Não foi repetida a suíte completa.
- [ ] Aceite visual de Matheus. A primeira tela de Tratamento foi rejeitada; o ajuste local não equivale a aprovação. Fidelidade estrita de todos os módulos novos à instância original do Replit ainda não foi certificada.
- [ ] Concluir provas específicas de interface: importação por upload, arraste nativo, zoom nativo 200%, leitor de tela e Safari/iPad reais.
- [ ] Confirmar banco/schema operacional, backup/restore e credenciais antes de homologar no Replit.
- [ ] Fazer Pull no projeto Replit existente, homologar e publicar. Matheus autorizou a transferência da fonte para a `main` do GitHub e fará o Pull. O estado do envio deve ser conferido no histórico do repositório.

**Conclusão:** implementação local entregue; aceite visual e homologação publicada permanecem abertos. Não declarar “tudo concluído” com base apenas nos testes automáticos.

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
| **27 — Experiência acessível** | Formulários com rótulos, erros persistentes, dados preservados e foco; contraste ajustado; retirada da limitação de zoom no viewport; seleção em lote expõe estado acessível. Teclado, desktop1280, tablet1024 e reflow512/640 conferidos. Leitor de tela real, Safari/iPad real e zoom nativo200% permanecem sem certificação. |
| **28 — Integração V2** | Jornada entre módulos, REST/MCP, concorrência, rollback, recuperação, compilação e servidor compilado. Medições sintéticas e resultados conjuntos abaixo. Limites de ambiente explicitados, sem banco operacional. |
| **31 — Formulários rápidos/completos** | Alternância preserva campos; criação/edição completa atômica com recibo de payload integral e versão; observações não executam tarefa. `v2-entity-editors`; navegador confirmou quick/full, checklist inválido sem gravação parcial, rascunho preservado e projeto Planejado. |
| **32 — Calendário interativo** | Dia/semana/mês/agenda, criação por horário, filtros, detalhes, movimento/redimensionamento com prévia e confirmação; eventos fixos e séries exigem aceite específico. `v2-calendar-interaction`; navegador moveu09h30min→14h45min preservando ID/prazo15dez, exibiu conflito e preservou formulário no erro. Operação por botão/teclado conferida; arraste nativo não foi exercitado. |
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
- Importação visual depende de habilitar acesso a arquivos locais na extensão; testes de importação pela API passaram. Zoom nativo200%, leitor de tela e iPad/Safari reais não foram certificados. Arraste nativo do calendário permanece sem prova visual; alternativa acessível de movimento/redimensionamento passou.
- Bundle do cockpit após ajuste visual720,06kB minificado/204,33kB gzip. O aviso de tamanho permanece; não foi ocultado.
- Um diretório temporário antigo de fixtures permaneceu porque a revisão automática rejeitou a remoção com “blocked by policy”; não houve tentativa de contornar a rejeição. Os testes atuais limpam exclusivamente seus próprios diretórios validados.
