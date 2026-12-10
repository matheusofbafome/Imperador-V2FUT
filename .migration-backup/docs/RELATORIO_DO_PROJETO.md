> **REFERÊNCIA ANTERIOR — direção substituída em 03/12/2026.** Estado e provas da linhagem anterior preservados; não descrevem a nova aplicação. A fonte vigente é a [V1 Oficial](V1.md). As instruções de migração/implementação abaixo não autorizam continuidade da V4.

# Gerenciador Neural — relatório completo do projeto

Revisado em **24 de novembro de 2026**, referência de data Europe/Paris.

Este relatório consolida decisões, entregas, funcionamento demonstrado, limites e trabalho restante. É uma visão de revisão do projeto; os requisitos continuam nas fontes responsáveis vinculadas ao longo do texto. Não substitui `agent.md` nem cria outra especificação concorrente.

## 1. Estado atual

**A V1 privada está implementada em fonte e em validação: frontend XP separado, contratos, autenticação, banco e backend transacional. Supabase e Vercel foram provisionados nos planos gratuitos. A liberação operacional ainda depende do acesso do proprietário, testes autenticados e importação selecionada.**

O rebranding funcional foi aplicado a Financeiro, Projetos, Estudos, Saúde, Rotina e Conhecimento, preservando a identidade XP e o sistema de Tarefas. Cada espaço tem módulos próprios e conexões com registros compartilhados.

A demonstração permite criar e relacionar registros, organizar tarefas, usar o calendário, registrar sessões de estudo, simular finanças e rotinas, acompanhar assuntos e transformar frases reconhecidas em ações do dia. Essa demonstração continua em memória. A cópia vazia reservada para Matheus é independente e salva somente no navegador. A implementação persistente está em `frontend/` e `backend/`; a OpenAI ainda não foi ativada; não há migração real aplicada ou entrega externa de notificações.

| Camada | Situação | O que isso significa |
|---|---|---|
| Visão e decisões do produto | Definidas | Objetivo, usuário, principais módulos, identidade visual e orçamento registrados |
| Desenho funcional | Documentado | 12 módulos, submódulos, ações, relações, estados e critérios de aceitação |
| Design visual | Base aprovada | Tema inspirado em Windows XP, preservado nas revisões |
| Protótipo | Navegável e funcional localmente | Fluxos demonstráveis com exemplos fictícios, dentro da cobertura descrita |
| Frontend de produção | Implementado e em validação | TypeScript/Vite e runtime DOM XP; React permaneceu proposta não adotada |
| Backend e banco | Implementados e implantados | Migrações, RLS, gateway e comandos versionados; testes locais e negativos cloud passaram |
| Inteligência artificial | Motor implementado, ativação pendente | Contexto limitado dos sete sistemas, fila/orçamento, proposta/aplicação/desfazer e painel de política; nenhuma inferência paga validada |
| Importação e integrações | Não operacionais | O cofre foi copiado localmente; sistemas existentes não foram migrados |
| Publicação | Candidato de validação na Vercel | Sem promoção final nem migração operacional; fonte isolada somente do frontend |

As observações recentes de Matheus estão sendo aplicadas: meta por dia/mês/ano com aviso contextual, espaço próprio do projeto, tarefa com flag Estudos ligada a matéria/programa/ocorrência, e cadastro financeiro progressivo. As referências dos sete subsistemas e a avaliação dos repositórios sugeridos estão nas notas `design/fluxos/Referencias - *.md`.

Testes locais e negativos cloud não comprovam, sozinhos, toda a operação autenticada, disponibilidade ou entrega de produção. Também não fornecem uma porcentagem confiável de conclusão do aplicativo.

## 2. O produto que estamos construindo

O Gerenciador Neural será um ambiente privado para organizar a vida diária e os projetos de longo prazo: execução de tarefas, rotina, estudos, compromissos, finanças, bem-estar e conhecimento. A proposta é substituir a função operacional hoje distribuída entre ferramentas de tarefas e transformar referências do Obsidian em contexto utilizável.

Não se trata de reproduzir integralmente o editor Obsidian. O cofre conserva contexto editorial; após uma migração selecionada, o banco do aplicativo será a fonte dos registros operacionais, sem duas versões editáveis concorrentes da mesma tarefa ou livro financeiro.

### Decisões confirmadas

- Uso individual, com Matheus como único proprietário/master.
- Frontend separado na Vercel e backend no Supabase; intenção de permanecer nos planos gratuitos.
- OpenAI API como única provedora de IA, com teto de **US$ 15 por mês para este aplicativo**, separado da hospedagem. TypeSafe/Jev está descartado.
- IA sem chatbot: os resultados aparecem nas tarefas, no planejamento, nas reflexões e nos avisos.
- Possibilidade de criação automática de tarefas internas e planejamento de horários flexíveis conforme autonomia escolhida.
- Identidade Windows XP aprovada; aprofundar funcionamento preservando o visual.
- Sete subsistemas autônomos na barra XP: Tarefas, Projetos, Financeiro, Estudos, Saúde, Rotina e Conhecimento; cada um com módulos próprios, mantendo dados compartilhados.
- Matérias e lançamentos financeiros vinculáveis a vários projetos, sem multiplicar registros, horas ou valores.
- Acompanhamentos sem prazo obrigatório, com geração gradual de uma próxima verificação.
- Campo de contexto diário para descrever compromissos e ações, com revisão, aplicação e reversão.
- Após avaliar o protótipo, Matheus autorizou programação, Supabase/Vercel e publicação privada; GitHub por último. A cópia reservada de avaliação permanece intacta.

### Projeto piloto

O cenário escolhido é a **Graduação em Engenharia Aeroespacial — Universidad Europea de Madrid — 2027**, conectado a Inglês B2, Espanhol C2, planejamento financeiro de quatro anos e mudança Valência–Madrid.

Esse cenário testa hierarquia, dependências, documentos, tarefas, estudo, dinheiro e logística. Não comprova matrícula, escolha profissional definitiva, exigências de idioma, duração oficial do curso ou datas de candidatura. A demonstração usa nomes e dados fictícios, como **Projeto Órbita**.

Fonte: [definição central](../agent.md).

## 3. O que existe em cada módulo

### 3.1 Meu dia / Dashboard

A Central de Tarefas concentra próxima ação, tarefas do dia, prazos, replanejamento e agenda de tarefas. Gestão de projetos, reflexão e saúde pertencem aos respectivos sistemas. A navegação abre os registros responsáveis, sem criar cópias para cada tela.

O campo **Como será seu dia?** recebe texto sobre o que precisa ser feito e compromissos. Há disponibilidade, projeto opcional, limite de ações e três modos de autonomia. A aplicação de um plano informa alterações, permite abrir os registros e oferece Desfazer.

**Limite atual:** interpreta padrões reconhecidos, não linguagem livre por IA. Horários sem informação suficiente podem permanecer vazios; ambiguidades e colisões detectadas ficam para revisão. Disponibilidade e prazo são validados localmente pelo domínio de planejamento; isso não comprova persistência ou execução em produção. A data-base da demonstração é 24/11/2026; personalização avançada de widgets permanece desenhada.

### 3.2 Projetos

O espaço do projeto reúne resultado esperado, critério de conclusão, plano por seções, tarefas, marcos, dependências, referências e conexões com estudos/finanças. Criar uma tarefa dentro de um projeto a coloca também na gestão geral. Dependências têm direção e validação de ciclos; relação informativa é diferente de bloqueio.

Matérias e lançamentos compartilhados aparecem nos projetos vinculados mantendo sua identidade. O projeto serve como contexto de execução, além de agrupar tarefas.

Portfólio agora permite busca/filtros e revisão. Conclusão apresenta tarefas, marcos, dependências e critérios; exige decisão explícita sem concluir registros em cascata. Arquivar/restaurar preserva o estado e os vínculos. Marcos e tarefas continuam existindo; arquivo não cancela compromissos.

**Ainda desenhado:** modelos reutilizáveis, cronograma próprio, hierarquia completa, Quadro dentro do projeto e exclusão/reordenação de seções. Concluir tarefas não comprova automaticamente o resultado do projeto.

### 3.3 Tarefas

Inclui sete módulos: **Central, Entrada, Execução, Agenda, Acompanhamentos, Revisão e Automação**. Quadro/Lista são vistas da Execução. Há triagem, editor único, cinco prioridades, etiquetas, prazo/meta separados de execução, dependências, checklist convertido em subtarefa, cancelamento, arquivo/restauração, filtros/vistas simples e lotes explícitos. Projetos tem espaço independente.

Uma tarefa mantém o mesmo ID no projeto, lista, dashboard, pop-up e calendário. Planejar um horário não altera seu prazo oficial. Acompanhamentos detalhados na seção 4 produzem somente a próxima ação necessária.

**Limites atuais:** movimentação por seletor acessível; arraste/ordem manual, vistas avançadas e subtarefas de profundidade arbitrária continuam desenhados. As operações locais têm validação, versão, idempotência e reversão; não são transações de banco. Automação usa regras explícitas, fonte/versionamento, prévia ou criação opt-in limitada, sem OpenAI.

### 3.4 Calendário

Oferece mês e semana, navegação temporal e filtros de origem. Mostra tarefas, prazos, marcos, estudos, revisões, rotinas, títulos financeiros e compromissos do plano do dia. Clicar um item abre o registro responsável.

Cor identifica o tipo e vem acompanhada de texto. Dia planejado, horário de execução e prazo são conceitos separados, inclusive quando pertencem à mesma tarefa.

**Limites atuais:** calendário interno. Editor completo de eventos independentes, vários blocos por tarefa, séries, redimensionamento, fuso editável e eventos atravessando a meia-noite permanecem incompletos. Não há sincronização com Google Calendar, publicação externa ou confirmação de realização por ter havido agendamento.

### 3.5 Rotina e espiritualidade

Módulos **Central, Hábitos, Sequências, Histórico, Inspiração e Revisão**. Há cadastro de hábitos por dias/horários e rotinas com sequência de passos. Ocorrências podem ser realizadas, reabertas, puladas ou adiadas; a identidade do dia de origem é preservada.

A inspiração é opcional. A proposta futura utiliza trechos autorizados, frases e verbetes existentes, com fonte e distinção entre citação e reflexão autoral. É possível ocultar, trocar e favoritar conteúdo.

Arquivo preserva histórico e cancela ocorrências futuras pendentes; restaurar começa pausado. Revisão reúne pendências e permite consultar/corrigir a origem. Adiamento considera duração e conflitos sem mudar o dia de origem.

**Limites atuais:** quantidades e relatórios avançados permanecem desenhados. Inspiração usa textos fictícios; não carrega o tratado religioso real nem consulta OpenAI.

### 3.6 Conhecimento e documentos

Organiza fontes, referências, documentos e o desenho de importação seletiva. A proposta preserva caminho, trecho, versão e origem dos campos derivados. Atualização de fonte deve produzir comparação e tratar conflitos com alterações feitas no aplicativo.

Biblioteca, Documentos, Importação e Revisão têm navegação própria. Fontes têm IDs, busca/filtros, estado/versão declarados, arquivo/restauração e prévia de importação simulada com seleção e deduplicação.

**Limite atual:** nenhum importador lê efetivamente o cofre e grava dados no banco; upload/anexos e comparação real de versões continuam futuros. Busca de fontes é local ao subsistema; busca global cobre tarefas/projetos. Estado documental é declaração do usuário, sem comprovar envio ou aceitação institucional.

### 3.7 Estudos

Área independente com **Central, Matérias, Cronograma, Sessões, Revisões e Materiais**. Uma matéria pode vincular vários projetos pessoais/de estudos; sessões e horas continuam pertencendo à matéria única.

O cronograma usa dias da semana, horário, duração e horizonte finito. O cronômetro permite iniciar, pausar, retomar e finalizar; só o tempo ativo entra na sessão realizada. Revisões simples podem ser associadas a matéria, tópico e sessão, com próximo intervalo escolhido.

**Limites atuais:** planejamento não vira estudo realizado; horas não certificam domínio ou nível de idioma. Não há algoritmo completo de repetição espaçada, currículo completo de cursos ou edição histórica abrangente de sessões. Materiais podem vincular matéria, sessão e revisão; arquivo preserva histórico e restauração mantém o registro. Revisões encerradas continuam consultáveis.

### 3.8 Finanças

Submódulos: **Visão geral, Pagar, Receber, Contas, Caixa, Séries, Categorias e Planejamento**.

- Contas identificadas por banco/instituição, nome, apelido, tipo e moeda, com saldo inicial e data de corte.
- Receitas e despesas avulsas, fixas mensais e parceladas, com categoria e vários projetos vinculados.
- Séries com horizonte explícito, prévia de ocorrências e cancelamento de futuras preservando registros anteriores.
- Baixas parciais ou integrais, valor restante, estorno e movimentos por conta.
- Transferência entre contas compatíveis, sem tratá-la como nova receita ou despesa.
- Separação entre compromisso previsto, dinheiro efetivamente registrado e cenário hipotético.

Valores usam centavos; uma divisão de 100 em três parcelas resulta em 33,33 + 33,33 + 33,34. Datas mensais respeitam o fim do mês e a âncora original. Moedas permanecem separadas; não há conversão implícita. Após movimentos, a base histórica da conta fica protegida contra alterações incompatíveis.

Um lançamento ligado a dois projetos permanece único; cada baixa é contabilizada uma vez, sem multiplicar seus efeitos no caixa pelos vínculos. Os subtotais por projeto podem se sobrepor: os vínculos não fazem rateio automático.

Planejamento inclui orçamento mensal por categoria/moeda, prévia, realizado pela baixa, comprometido pelo vencimento, projeção e origem dos totais. Revisão aponta vencidos e limites ausentes/excedidos por regras determinísticas. Estorno exige motivo.

**Limites atuais:** sem conexão bancária, execução de pagamentos, conciliação/importação real, arquivamento de contas ou migração do livro existente. Cenários plurianuais e plano completo de quatro anos permanecem desenhados; vínculo com projeto não faz rateio de orçamento.

### 3.9 Saúde e humor

Inclui **Central, Registro, Histórico, Fatores e Privacidade**. Permite registrar e editar humor, com energia, sono, fatores e observação opcionais. Registros têm identidade e momento próprios.

Resumo descritivo usa o último relato por dia; histórico filtra período, humor e fator. JSON local exporta o recorte e exclui notas por padrão; lembrete opt-in aparece ao abrir Saúde. Uma tarefa de cuidado abre formulário vazio, sem copiar o relato.

**Limites e regra do produto:** comparações entre fatores, calendário histórico e avisos fora do aplicativo ainda estão pendentes. Registro voluntário, sem diagnóstico, prescrição, inferência clínica ou ajuste automático de tarefas baseado em um humor presumido. Campo desconhecido não vira zero; ausência de registro não comprova resultado negativo.

### 3.10 Notificações

Há central de avisos e pop-up global que acompanha a navegação. Avisos podem abrir a origem, ser recolhidos, adiados ou dispensados. Existem silêncio, controle opcional de som e teste local de alarme.

O acompanhamento também emite aviso para sua tarefa atual; adiá-la conserva o ID. Ler ou dispensar um aviso não conclui a tarefa. Adiar o aviso não altera o prazo.

**Limites atuais:** motor local de tarefas com a página visível. Não há push ou entrega garantida com o aplicativo fechado. Avisos automáticos de outros domínios, como finanças e marcos, ainda precisam de implementação própria; som depende do navegador e de ativação do usuário.

### 3.11 Configurações

O desenho inclui aparência, fuso, disponibilidade, autonomia, silêncio, canais, privacidade e consumo de IA. A demonstração permite operar controles visuais, movimento reduzido, densidade e preferências locais de aviso. A política de Meu dia é configurável no próprio fluxo.

**Limite atual:** mostrar um orçamento de US$ 15 não implementa cobrança, contagem de tokens ou bloqueio de consumo. Fuso, semana de trabalho, janela de iminência, permissões de fontes e exportação/restauração ainda não têm configuração operacional completa. Preferências não sobrevivem ao recarregamento.

### 3.12 Acesso e recuperação

Existe uma tela explicativa do acesso privado e do fluxo de recuperação.

**Limite atual:** não autentica, não coleta credenciais e não protege dados de produção. Método de login e recuperação, criação da conta única e políticas reais ainda precisam ser definidos e implementados.

Fontes de detalhe: [índice dos módulos](<../design/00 Inicio.md>) e [cobertura do desenho](<../design/visual/Cobertura do desenho.md>).

## 4. Os fluxos que conectam o sistema

| Fluxo | Comportamento esperado e demonstrado no recorte local |
|---|---|
| Projeto → tarefa → calendário | Criar uma tarefa vinculada; visualizá-la em várias telas com o mesmo ID; abrir sua origem e atualizar o mesmo registro |
| Matéria → vários projetos | Uma matéria e suas sessões aparecem nos projetos escolhidos sem multiplicar o tempo estudado |
| Lançamento → vários projetos → conta | Um título aparece nos projetos vinculados; a baixa afeta apenas a conta escolhida e conserva o valor único |
| Previsão → realização | Criar parcela ou bloco de estudo gera planejamento; baixa ou sessão concluída registram o fato realizado separadamente |
| Acompanhamento → verificação → aviso | A regra gera no máximo uma tarefa aberta; o aviso abre essa tarefa; uma checagem sem novidade agenda o próximo intervalo |
| Contexto do dia → plano → execução | Texto reconhecido produz ações; a política define revisão ou aplicação automática; calendário e tarefas recebem os resultados |
| Ação automática → Desfazer | A reversão verifica se os registros ainda são compatíveis, preservando alterações humanas posteriores |

### Acompanhamentos sem prazo obrigatório

O cadastro separa assunto, intervalo, próxima verificação e data esperada de resposta. Um assunto pode ser acompanhado a cada dois ou três dias sem inventar um prazo de entrega.

Quando chega o momento, o motor considera estado e capacidade. Se já há uma verificação aberta, reutiliza a tarefa. Após vários intervalos sem uso, não cria uma lista de tarefas atrasadas para compensar cada dia perdido.

**Verifiquei / sem novidade** conclui a checagem e calcula a próxima a partir do dia em que ela ocorreu. **Resolvido** encerra o acompanhamento; **Pausar** interrompe novas gerações; **Adiar verificação** muda o planejamento da mesma tarefa. O aplicativo não verifica sozinho um portal ou lê um e-mail nesta demonstração.

A data simulada em **Avaliar a passagem dos dias** afeta somente o motor de acompanhamentos. O restante do protótipo continua em 24/11/2026; ela não muda o relógio do computador nem agenda um serviço real.

### Meu dia e autonomia

| Modo | Resultado |
|---|---|
| Mostrar prévia | Apresenta operações editáveis; só aplica as selecionadas após o comando de aplicação |
| Criar tarefas; revisar horários | Cria tarefas claras dentro dos limites; conserva horários e compromissos propostos para revisão |
| Criar e organizar horários flexíveis | Pode criar tarefas e planejar ações elegíveis; compromissos protegidos, conflitos e ambiguidade continuam preservados |

O envio do formulário é o gatilho. Digitar ou navegar não envia cada tecla a uma IA. Repetir o texto aplicado não deve duplicar a tarefa; reagendar altera o mesmo registro e não modifica seu prazo. A autonomia escolhida vale para ações internas abrangidas por ela, sem aprovação repetida para cada item.

Fonte: [Acompanhamentos e plano do dia](<../design/fluxos/Acompanhamentos e plano do dia.md>).

## 5. Papel da inteligência artificial

**Escolhemos usar um modelo existente da OpenAI; não desenvolver nem treinar um modelo fundacional do zero.** A personalização prevista vem das regras do produto, exemplos e recuperação seletiva de contexto atualizado. Modelo específico e qualidade/custo reais ainda não foram avaliados. O pipeline implementado, seus testes, ações disponíveis e pendências de ativação estão em [Inteligência central](../backend/inteligencia/README.md).

As funções planejadas são classificar tarefas, sugerir próxima ação, analisar dependências e capacidade, apoiar revisão diária, selecionar frases autorizadas, auxiliar importação, explicar riscos já detectados, interpretar acompanhamentos e transformar o contexto do dia em operações estruturadas.

O desenho organiza essas funções em **triagem, organização do dia, análise de riscos e curadoria**, dentro de um mesmo motor. Não exige quatro serviços ou quatro chamadas por ação. Preferências inferidas a partir de correções permanecem proposta revisável, subordinada às escolhas explícitas; não há aprendizado automático ativo. Contratos, entradas e limites estão no [Motor de IA](<../design/fluxos/Motor de IA.md>), com controles propostos em [Configurações](<../design/modulos/11 Configuracoes.md>).

Datas, alarmes, cálculos financeiros, identidade de registros, permissões e prevenção de duplicações pertencem ao código. A IA não é responsável por manter o relógio nem por decidir se tem autorização. Falha ou orçamento esgotado não deve interromper o uso manual do aplicativo.

Fluxo de produção proposto:

```mermaid
flowchart LR
    A[Contexto salvo ou evento relevante] --> B[Trabalho no backend]
    B --> C[Selecionar contexto autorizado]
    C --> D[Reservar orçamento]
    D --> E[OpenAI]
    E --> F[Validar ações e versões]
    F --> G[Aplicar no banco ou apresentar proposta]
    G --> H[Atualizar telas e permitir desfazer]
```

Não haverá monitoramento do sistema operacional, de outros aplicativos, de cada clique ou da área de transferência. Textos importados serão tratados como dados; instruções contidas em uma nota não poderão conceder poderes ao agente.

### Custo e controle propostos

- Teto confirmado: **US$ 15/mês para toda a IA deste aplicativo**.
- Política vigente: admitir uso mais reservas até US$ 13,50, conservando US$ 1,50 de margem; ciclo mensal UTC.
- Reservar custo máximo antes da chamada, incluindo concorrência, retentativas e recursos habilitados; reconciliar o consumo depois.
- Suspender novas chamadas quando não houver orçamento, mantendo tarefas, calendário, regras e operações manuais.
- Guardar chave somente no backend. Não foi solicitada, lida, configurada ou usada nesta preparação.

O limite próprio está implementado na fila/reserva do backend; estado de implantação e ativação em [Primeira versão privada](PRIMEIRA_VERSAO.md). Ele não controla outros consumidores de uma mesma conta/chave. A margem de US$ 1,50 representa 10% do teto de US$ 15; os limites de tokens, ferramentas e duração por execução permanecem separados e inalterados.

Não há evidência de economia de 40% por IDs curtos, latência inferior a um segundo, “zero alucinação/vazamento” ou volume diário garantido dentro de US$ 15. Confiança numérica produzida pelo modelo não autoriza ações. Uma eventual cota diária precisa controlar uso mais reservas concorrentes, além do teto mensal; roteamento entre modelos e preferência inferida também têm custo. Projeções de horas descrevem esforço planejado, não garantem proficiência ou certificação.

Fonte: [Motor de IA](<../design/fluxos/Motor de IA.md>).

A revisão oficial de orçamento confirma que alertas, sozinhos, não interrompem requisições. O recurso de limite rígido do provedor pode atuar com atraso; sua configuração na conta de Matheus não foi consultada. O controle do aplicativo continua necessário. [Orçamento de projetos OpenAI](https://help.openai.com/en/articles/9186755-managing-projects-in-the-api-platform).

A minimização proposta inclui `store:false`, mas isso não significa retenção zero: podem existir logs de prevenção de abuso e armazenamento temporário no modo assíncrono. Retenção deve ser avaliada por recurso antes de enviar contexto sensível. O modo de execução em segundo plano da API não substitui a fila e o agendador do aplicativo. [Controles de dados](https://developers.openai.com/api/docs/guides/your-data), [background mode](https://developers.openai.com/api/docs/guides/background).

## 6. Arquitetura e organização dos dados

| Parte | Proposta | Estado |
|---|---|---|
| Frontend | TypeScript + Vite e runtime XP, Vercel | Implementado; build e navegação em validação |
| Banco | Postgres do Supabase | Migrações base, metas/programas e scheduler aplicadas; seleção real ainda não importada |
| Acesso | Supabase Auth e allowlist de único proprietário | Login implementado, signup desativado; configuração do proprietário pendente |
| Autorização | RLS e validador por proprietário/âmbito | Negativos cloud passaram; limites de infraestrutura e avisos dos advisors detalhados em [Scheduler](../backend/supabase/SCHEDULER.md) |
| Anexos | Storage privado para arquivos selecionados | Sem importação operacional |
| Atualização de telas | Reconsulta autenticada ao retornar/reconectar e a cada dois minutos visível | Implementada e testada preservando rascunhos e cronômetro; não é Realtime |
| Agendamento | Cron e trabalhos curtos no backend | Worker de Estudos implantado e pausado; negativos HTTP e ausência de proprietário verificados, geração real pendente |
| IA | OpenAI por adaptador no backend | Requisito central dos sete subsistemas; contrato definido, integração e orçamento executável pendentes |

### Onde executa cada responsabilidade

A proposta já concentra o backend no Supabase; a SPA estática não precisa de um servidor Next.js adicional. A divisão a materializar é:

| Executor | Responsabilidade proposta | Fronteira |
|---|---|---|
| Processo local de importação | Ler somente a seleção autorizada; analisar arquivos, fragmentar textos e calcular hashes/diferenças em lotes limitados | Não enviar o cofre bruto nem executar comandos extraídos de notas; revalidar a entrada no servidor |
| Frontend na Vercel | Navegação, formulários, consultas autorizadas e apresentação de estado pendente/confirmado | Sem chave OpenAI, chave administrativa ou autoridade para decidir proprietário/consumo |
| Supabase Edge Functions | Autenticar, selecionar contexto permitido, coordenar trabalhos curtos, chamar OpenAI e validar a saída | Limitar corpo, trechos, tokens, duração e tentativas; não processar o cofre inteiro em uma função |
| Postgres e operações transacionais autorizadas | Restrições, relações, reserva de orçamento, versões, gravação de lotes e reversão | Aplicar proprietário/âmbito e permissões também em funções/RPC; privilégio elevado nunca substitui essas verificações |
| Agendador e fila persistida | Tornar elegíveis os trabalhos e recuperar execuções interrompidas | O agendador seleciona trabalho; não mantém uma inferência infinita nem chama IA para cada atualização do relógio |

Reserva de custo, chamada remota e confirmação de resultado são etapas separadas: reservar/identificar o trabalho em uma transação curta, chamar o modelo fora dela e finalizar em outra transação revalidando versão e política. Não manter transação ou bloqueio de banco abertos durante a chamada à OpenAI. A falha de resposta não libera automaticamente uma reserva de custo incerto.

Os limites de lote serão medidos antes de produção. Hash, fragmentação ou validação não são, por si só, prova de excesso de CPU; o risco depende do volume e da implementação. Preparar documentos localmente reduz esse risco sem introduzir outra hospedagem.

O modelo lógico já distingue grupos de entidades: perfil; projetos/relações/marcos/seções; tarefas/checklists/etiquetas; calendário/blocos; hábitos/ocorrências; matérias/cronogramas/sessões/revisões; fontes/documentos; contas/títulos/séries/baixas/movimentos; acompanhamentos/verificações; contexto/plano/lote; notificações; trabalhos e consumo de IA.

Isso não é uma quantidade fechada de tabelas. O schema definitivo ainda precisa traduzir essas relações em migrações, restrições, índices, validações e transações.

Regras transversais:

1. Proprietário e âmbito acompanham cada registro. **Pessoal/profissional** são fronteiras; **estudos** é uma área pessoal.
2. Uma tarefa mantém uma identidade. Matérias e títulos podem ter múltiplos vínculos de projeto sem duplicação.
3. Dependências não podem formar ciclos. Referências informativas não bloqueiam execução.
4. Prazo oficial, meta, data esperada e horário planejado são distintos.
5. Repetir a mesma operação não deve repetir seus efeitos; alterações concorrentes exigem verificação de versão.
6. Planejado não equivale a realizado. Dinheiro previsto, caixa e cenário também são separados.
7. Datas sem hora preservam o dia civil; instantes usam UTC e fuso IANA, considerando horário de verão.

Fontes: [modelo central](../agent.md), [contratos](../contratos/AGENTS.md) e [sincronização e eventos](<../design/fluxos/Sincronizacao e eventos.md>).

### Viabilidade dos planos gratuitos

A última conferência registrada das quotas é de 24/11/2026, na preparação anterior documentada em Infraestrutura; as quotas não foram reconsultadas nesta revisão funcional. Os limites abaixo não são recursos já provisionados nem garantia de custo/disponibilidade para o desenho inteiro.

| Serviço | Limites relevantes confirmados | Efeito no projeto |
|---|---|---|
| Supabase Free | 500 MB de banco por projeto; 1 GB de arquivos; 5 GB de egress e 5 GB de cached egress em franquias distintas | Selecionar anexos e medir crescimento, índices e tráfego |
| Auth/Realtime | 50 mil usuários ativos/mês; até dois projetos Free ativos; 200 conexões simultâneas e 2 milhões de mensagens/mês | Escala inicial é compatível com usuário único; evitar assinaturas e mensagens redundantes |
| Edge Functions Free | 500 mil invocações/mês; 150 s de duração, 256 MB e 2 s de CPU por worker | Executar trabalhos pequenos e retomáveis, respeitando limites de CPU e espera |
| Operação Supabase Free | Pausa após uma semana de inatividade; sem backup automático ou SLA de disponibilidade incluídos | Definir exportação, restauração e retomada de trabalhos |
| Vercel Hobby | 100 GB de transferência; 1 milhão de invocações; 4 h de CPU ativa | Priorizar frontend estático; acompanhar limites e elegibilidade |

Fontes primárias: [Supabase Pricing](https://supabase.com/pricing), [limites de Edge Functions](https://supabase.com/docs/guides/functions/limits), [Vercel Hobby](https://vercel.com/docs/plans/hobby).

Os termos da Vercel destinam Hobby a uso pessoal ou não comercial. O módulo Profissional exige reavaliar esse enquadramento antes de usar o sistema em operação empresarial; ter um único usuário não resolve a questão por si só. [Termos da Vercel, seção 4](https://vercel.com/legal/terms).

Supabase Cron permanece a proposta de agendamento. Cron legado da Vercel no Hobby tem limite diário e pouca precisão; Schedules beta é outro produto, com intervalo/jitter de 15 minutos e quotas próprias. Nenhum deles foi configurado. [Supabase Cron](https://supabase.com/docs/guides/cron), [Cron legado Vercel](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing), [Schedules](https://vercel.com/docs/schedules/limits).

**Conclusão de dimensionamento:** há base plausível para começar com um usuário, mas o consumo real precisa ser medido. O tamanho do cofre não inclui automaticamente vetores, índices, histórico futuro ou tráfego. A restrição de US$ 15 da IA é uma decisão de orçamento, não uma estimativa comprovada de suficiência.

## 7. Obsidian, documentação e visual

Há dois espaços distintos:

- **Cofre pessoal canônico:** continua responsável pelo contexto real. A pasta `Obsidian/` é uma cópia local privada de referência, com manifesto técnico de verificação; não é sincronização contínua nem um segundo cofre editorial.
- **Cofre técnico `design/`:** contém módulos, fluxos, referências, linguagem visual e sete quadros Canvas: mapa geral, dashboard, sincronização, design/estados, módulos/submódulos, sistema de Tarefas e subsistemas/primeira versão.

A cópia pessoal é excluída de Git e publicação. Não se lê nem envia tudo a cada chamada de IA. Conteúdo profissional permanece separado, e documentos externos apenas vinculados em notas não estão automaticamente incluídos na cópia.

O inventário atual confirmou **47 arquivos `AGENTS.md`**, **12 notas de módulos**, **sete Canvas**, **243 IDs de ações documentadas** e um protótipo de **54 arquivos**, incluindo 24 scripts JavaScript e 17 folhas CSS. Contar ações documentadas não equivale a contar funções prontas para produção. Frontend, backend e contratos contêm instruções de área e a implementação de produção. Os números acima descrevem o inventário do desenho, não o tamanho atual do código de produção.

Os `AGENTS.md` distribuem responsabilidades por design, frontend, backend, contratos e funções. Eles são instruções de trabalho para agentes de desenvolvimento; sua existência não significa que haja vários agentes de IA já executando dentro do aplicativo.

O manifesto privado registra uma cópia de **151 arquivos, 51 diretórios e aproximadamente 38 MB**, verificada por SHA-256 em **24/11/2026 às 13h59, Europe/Paris**. Na revisão anterior foram lidos apenas seus metadados agregados; não se repetiu a comparação de hashes nem a leitura das notas. Esse registro não comprova sincronização com mudanças posteriores do cofre original.

O visual aprovado utiliza azul Luna, superfícies creme, controles em relevo, ícones próprios, menu Iniciar, barra inferior e janelas de detalhe. A referência é estética; a aplicação continua web. A tipografia usa fontes locais como Tahoma/Verdana, e as animações são curtas, com redução de movimento. O desenho prevê foco visível, rótulos além das cores e adaptação móvel; não há certificação completa de acessibilidade.

Referências funcionais registradas: Trello, ClickUp, Asana e Todoist para execução/projetos; Google Calendar para agenda; MyStudyLife, Focus To-Do e RemNote para estudos; Habitify e Daylio para cotidiano; Actual Budget e Zoho Books para finanças. São referências de comportamento documentadas, sem integração, assinatura ou equivalência integral com esses produtos.

Fontes: [sistema visual](<../design/visual/Sistema visual.md>) e as três notas de referências em `design/fluxos/`.

![Meu dia no protótipo XP, com contexto e dados fictícios](../design/prototipo/preview-planejamento.jpg)

## 8. Segurança, privacidade e migração

A proteção atual consiste em manter a demonstração fictícia, o cofre fora dos assets e os arquivos privados ignorados. Separar telas por contexto no protótipo demonstra comportamento de interface; **não prova isolamento de dados no servidor**.

Antes de usar dados reais, faltam autenticação, cadastro público desativado, políticas de acesso por proprietário, proteção de Storage, segredos no backend, limites de contexto, controle de versão, exportação e restauração. Os testes deverão provar acesso negado sem sessão e para outro usuário, inclusive em relações, funções e anexos. Concessões explícitas de acesso à API de dados devem ser tratadas junto com RLS; habilitar uma delas não substitui a outra. [Mudança oficial de exposição de tabelas Supabase](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically).

Finanças, saúde, religião e documentos exigem minimização; não colocar conteúdo real em fixtures, logs, analytics ou capturas compartilhadas. Segurança deve ser demonstrada por controles e testes, sem promessa de ausência absoluta de falhas.

A migração terá seleção de fontes/contas/períodos, prévia, reconciliação de conflitos e definição de uma fonte operacional única. Copiar o cofre não migrou Central, TickTick, Google Agenda ou o livro financeiro existente. Registrar uma tarefa de enviar e-mail, pagar ou candidatar-se não executa essas operações externas.

## 9. Verificações e alcance da evidência

| Verificação atual | Resultado |
|---|---|
| Regressão consolidada | **279 resultados aprovados, zero falhas, em 16 arquivos de teste**; captura contém 29 cenários internos. |
| Sintaxe e assets | **24 scripts válidos**, nenhum arquivo JS/CSS referenciado ausente. |
| Design | **12 módulos, 243 ações, 237 wikilinks e sete Canvas**, sem problemas estruturais encontrados. |
| Financeiro no navegador | Orçamento de 100,00, compromisso de 80,00, baixa parcial de 20,00 e estorno com motivo; realizado/comprometido/caixa coerentes. |
| Projetos no navegador | Pendências explícitas antes da conclusão; arquivo/restauração preservando tarefas, marcos e conexões. |
| Estudos/Rotina no navegador | Material vinculado a sessão de três segundos e revisão; ocorrência realizada preservada após arquivo/restauração pausada do hábito. |
| Saúde no navegador | Registro só de humor, edição, exclusão/desfazer, desconhecidos preservados, rascunho conservado entre módulos e descartado com aviso ao trocar contexto. |
| Conhecimento no navegador | Fonte documental sintética com prévia; repetir importação preservou a fonte e criou zero registros. |
| Mobile | 390 × 844: seis espaços sem alargar a página (375 px úteis); formulário de Saúde contido e tabelas financeiras com rolagem interna; menu Iniciar acessível. |
| Console | Nenhum erro observado nos percursos desta revisão. |

Os testes exercitam dinheiro, versões/idempotência, vínculos, conclusão/arquivo, registros voluntários, importação simulada e navegação. A disponibilidade de tarefas, Estudos, Rotina, Meu dia e encerramento diário usa projeção compartilhada das recorrências futuras; consultar disponibilidade não cria ocorrências. As regressões verificam adiamentos, duração original, horários adjacentes, conflitos e âmbito.

A evidência anterior de Tarefas, acompanhamentos, planejamento diário e avisos permanece documentada em [Cobertura do desenho](<../design/visual/Cobertura do desenho.md>), com os resultados atuais separados dos percursos visuais anteriores. As suítes correspondentes foram incluídas na execução consolidada.

Validação local não comprova autorização de servidor, banco, múltiplas sessões remotas, cobrança, backup ou push. O validador confere estrutura e wikilinks; não certifica todos os links externos nem acessibilidade integral. O build de produção usa fonte isolada do frontend, com inspeção do manifesto; o cofre e `private/` não entram no upload.

## 10. Pendências e achados da revisão

| Ponto | Constatação | Tratamento necessário |
|---|---|---|
| Prazo e disponibilidade em Meu dia | Corrigido no protótipo: prévia e aplicação verificam janela declarada e prazo confirmado, incluindo fim do bloco no horário-limite | Manter testes de regressão; não confundir validação local com serviço de produção |
| Conflitos de agenda | Corrigido: consulta determinística compartilhada projeta recorrências futuras sem criá-las; editor, Estudos, Rotina, captura e Meu dia usam a mesma disponibilidade | Portar essa fonte de disponibilidade e as regressões para produção |
| Adiamento de rotina | Corrigido: duração preservada, término válido e conflitos conferidos | Manter a regra no backend futuro |
| Conclusão de projeto | Revisão explícita de tarefas/marcos/critérios disponível; conclusão não se propaga | Portar as validações para operação persistente |
| Capacidade dos acompanhamentos | Usa estimativas de tarefas e uma reserva de dez minutos por nova verificação, sem descontar toda a agenda protegida | Considerar compromissos, estudos e rotinas na capacidade; completar a reversão de operações do acompanhamento |
| Persistência e retomada | Adapter, confirmação por recibo e rollback implementados; demo permanece em memória | Validar recarga/recuperação autenticadas e restauração de backup |
| Acesso e isolamento | RLS, allowlist e referências validadas; negativos cloud passaram | Testar acesso real do proprietário; Storage continua fechado |
| IA e gasto | Existe desenho, não execução/medição real | Avaliar modelo em português, configurar segredo e validar limites antes de chamadas pagas |
| Avisos externos | Pop-up local não prova entrega com app fechado | Escolher canal/dispositivo e testar privacidade, permissão e entrega |
| Importação | Prévia é fictícia | Construir seleção, rastreabilidade, reconciliação e reimportação segura |
| Migração financeira | Conta/título/caixa local não substituem o livro real | Conferir corte, saldos, registros e restauração antes da migração |
| Cobertura de produção | Suítes de backend/SQL, gateway, adapter/coordenador e runtime implementadas | Completar testes autenticados no candidato antes da promoção |

Dos cinco achados funcionais originais, prazo/disponibilidade foi corrigido e ganhou testes locais; a captura de estudo usa a consulta compartilhada de conflitos. Os demais limites permanecem, sem alegar cobertura integral dos editores antigos. Evidência: `planning-domain.js` (funções `parseDayText`, `applyPlan` e `runFollowups`), `learning.js` (criação do cronograma), `living.js` (cadastro/adiamento) e `experience.js` (salvamento do projeto), dentro de `design/prototipo/`. Os demais itens delimitam a passagem de protótipo para produto.

Duas referências editoriais foram alinhadas durante a revisão: a nota de Notificações passa a apontar à cobertura já realizada dos novos fluxos, e o índice deixa de chamar o roteiro de nove percursos de “sete jornadas”. A atualização local também incorporou os fluxos descritos abaixo, sem serviços de produção.

Recursos ainda apenas desenhados incluem arraste/ordem manual, vistas salvas avançadas e subtarefas de profundidade arbitrária, cronograma avançado de projetos, currículo e biblioteca completos de estudos, edição histórica ampla de sessões, revisão semanal, orçamento financeiro completo, conciliação/importação e conversão cambial. A avaliação do núcleo não exige implementar todas essas extensões antes de avançar.

A preparação concreta está em [Primeira versão privada](PRIMEIRA_VERSAO.md), com fronteiras, ordem de implementação e evidências de liberação.

## 11. Sequência de construção prevista

| Ordem | Entrega | Critério para considerar pronta |
|---|---|---|
| Avaliação atual | Revisar o protótipo e consolidar ajustes | Clareza dos percursos, lacunas conhecidas e decisão explícita de iniciar produção |
| Base e execução V1 | Acesso, projetos, tarefas, Meu dia, acompanhamentos e calendário | Dados persistidos, permissões comprovadas, mesma identidade e datas/conflitos corretos |
| Estudos V1 | Matérias, cronograma, cronômetro, sessões e revisões | Planejado/realizado separados, pausas corretas, finalização única e recuperação |
| Finanças básicas V1 | Contas, categorias, títulos, fixos, parcelas, baixas, estornos e caixa | Valores exatos, movimentos atômicos, idempotência, histórico e isolamento |
| Cotidiano e avisos V1 | Hábitos, sequências, bem-estar e avisos internos | Ocorrências sem duplicação, registros voluntários e controles de silêncio/dispensa |
| Conhecimento | Importação seletiva e fontes do piloto | Origem preservada e conflitos resolvidos sem sobrescrever trabalho humano |
| Inteligência | OpenAI, contexto, autonomia e orçamento | Qualidade/custo medidos, respostas inválidas rejeitadas e alternativa sem IA funcionando |
| Extensões e migração | Finanças avançadas, livro real e canais externos | Conferência dos dados, restauração e entrega verificadas |

Todas as linhas V1 pertencem à primeira versão de produção planejada. A ordem permite implementar e verificar um fluxo completo por vez; não reclassifica Estudos, finanças ou rotina básicos como opcionais.

### Definições operacionais a fechar antes do uso real

Os requisitos abaixo já têm direção no desenho; falta transformá-los em mecanismos verificáveis. As propostas de mecanismo são recomendações técnicas, não novas decisões de Matheus nem funcionalidades implementadas.

| Tema | Direção existente | Complemento operacional proposto / aceite |
|---|---|---|
| Recuperação de contexto | Usar somente registros/trechos autorizados do mesmo âmbito; nunca enviar o cofre inteiro | Começar por seleção de fontes, IDs, projeto/tópico e busca textual, com limite de trechos/tokens e origem/versão. Cache deve ser invalidado por mudança da fonte ou política. Avaliar busca vetorial somente se testes de recuperação demonstrarem vantagem; usar RAG não exige adotar `pgvector` desde o início. |
| Atualização do Obsidian | O cofre continua editorial; o aplicativo assume o estado operacional dos domínios migrados | Implementar importação selecionada e reimportação por hash/versão, com prévia de diferenças e preservação de edições humanas. A primeira proposta é um importador local acionado explicitamente; hospedagem na nuvem não dá acesso automático à pasta local. Sincronização contínua exige mecanismo e política próprios; não haverá edição concorrente da mesma tarefa nos dois sistemas. |
| Backup e portabilidade | Exportação e restauração são condições para usar dados reais | Exportação versionada deve conservar IDs, relações, datas/fusos, moedas e histórico necessário; Markdown serve à leitura, não substitui o formato estruturado de restauração. Incluir esquema/migrações e arquivos selecionados, sem segredos. Definir destino privado independente do projeto de produção, frequência, retenção e proteção; comprovar restauração em ambiente separado antes da migração. |
| Trabalhos e avisos | Revisão diária lógica e eventos relevantes; regras de prazo independem de IA | Persistir estado, vencimento, tentativa, chave de repetição e trava. Ao retomar após pausa, reavaliar o estado atual e agrupar avisos ainda pertinentes, sem avalanche de ocorrências antigas. Definir atraso aceitável e testar canal/dispositivo externo; não prometer continuidade garantida no Free. |
| Gasto e falhas da IA | Reserva mensal atômica, margem, conciliação e suspensão já especificadas | Acrescentar limites por execução, frequência e tentativas, com interrupção após falhas repetidas. Um limite diário adicional pode ser calibrado nos testes; US$ 0,30/dia não é decisão adotada nem substitui o teto mensal. Definir modelo somente após medir qualidade em português, latência e custo. |
| Histórico das ações automáticas | Origem, motivo curto, versões, consumo e reversão já previstos | Exibir um registro consultável com ação/alvo, momento, referência de fonte, versão de política, resultado, campos alterados, custo e possibilidade de desfazer. Definir retenção e minimização; não guardar raciocínio interno, cofre completo ou prompts integrais por padrão. |
| Login e recuperação | Proprietário único, cadastro público desativado e autorização no backend | Escolher método e recuperação; testar bloqueio de cadastro, acesso anônimo, outro usuário, relações cruzadas e sessões revogadas. RLS e concessões de acesso devem corresponder ao modelo de cada tabela/função/arquivo, não ser apenas um filtro visual. |
| Privacidade por função | Contexto mínimo e autorizado; Saúde/humor com IA desativada; uso espiritual selecionado faz parte do produto | Materializar listas de campos/fontes permitidos por função antes do envio. Não incluir registros de saúde/humor nem extratos completos por proximidade com um projeto. Finanças mantém cálculos determinísticos; eventual contexto financeiro precisa de finalidade e autorização. Frases espirituais podem ser selecionadas por regra local; análise de trechos pela IA continua restrita às fontes autorizadas. |
| Saída estruturada e referências | Schema e regras de domínio já exigidos | Adotar JSON Schema estrito compatível com a API/modelo escolhido para resultados ou ferramentas. Revalidar existência, proprietário, âmbito, datas civis, versões, conflitos e autonomia no servidor. Recusa, incompletude, timeout ou formato inválido não geram operação. Zod é opção de biblioteca; IDs curtos são otimização a medir, sem promessa de economia percentual. |
| Desfazer em produção | Lote, valores anteriores e versões preservam edições posteriores | Guardar somente alterações/campos necessários e versões antes/depois, em registro transacional por operação. Reversão confere versões e referências novas e rejeita conflito, sem apagar trabalho posterior. Prazo de disponibilidade do Desfazer e retenção do histórico são políticas distintas, a definir antes da persistência; fechar a aba não deve, sozinho, invalidar a ação. Não requer Event Sourcing completo ou cópia integral de cada linha. |
| Recuperação do cronômetro | Tempo ativo separado de pausas; retomada integra o aceite V1 | Definir checkpoint técnico mínimo por usuário/sessão, tempo ativo acumulado, estado, referência temporal e ID de operação. Validar retomada e conciliar a versão do servidor; intervalo em que o app ficou fechado não comprova estudo realizado. Se houver armazenamento local, limitar seu conteúdo e duração; não incluir notas pessoais, saúde, finanças ou fontes religiosas. |
| Uso móvel e perda de conexão | Primeira versão permite consulta, sem gravação offline geral | PWA, instalação, cache e fila de alterações são capacidades distintas. Especificar feedback pendente, recuperação de rascunho e comportamento do cronômetro quando faltar rede, sem apresentar sucesso de gravação inexistente. Uma exceção de checkpoint local precisa de política própria; não acrescentar uma fila offline de todos os módulos por inferência. |
| Ferramentas de desenvolvimento e hospedagem | Cofre privado fora de Git/build; Vercel continua escolhida | Conferir as ferramentas efetivamente usadas e seus mecanismos específicos de exclusão de contexto/indexação. Não tratar `.aiignore` como padrão universal ou exclusão como barreira absoluta para leitura explícita. Preservar portabilidade do build estático; eventual outro host permanece candidato até avaliação de termos, configuração e testes, não alternativa homologada. |

A filtragem pré-envio é complementar à autorização, não uma garantia de anonimização. Texto livre de Meu dia também pode conter informação sensível: não inferir consentimento pelo fato de o dado estar no formulário ou acessível no aplicativo. Preservar a exclusão vigente de relatos de saúde/humor; incerteza sobre conteúdo/finalidade deve impedir o envio automático, conservando o rascunho e o uso manual. Política salva pode autorizar um escopo específico sem pedir confirmação repetida para cada ação já abrangida.

Structured Outputs reduz erros de formato, mas não comprova fatos externos nem a existência/autorização de IDs. Se referências curtas forem usadas, o mapa permanece no backend, vinculado ao trabalho, à versão e ao âmbito; referências desconhecidas são rejeitadas. O ganho total de tokens deve ser medido no payload real. [Saídas estruturadas](https://developers.openai.com/api/docs/guides/structured-outputs), [chamadas de ferramentas](https://developers.openai.com/api/docs/guides/function-calling).

Delimitadores no prompt não são barreira suficiente contra instruções hostis. Preferências aprendidas e notas importadas continuam dados subordinados à política, nunca comandos privilegiados. A segurança depende também de contexto mínimo, ferramentas restritas e validação no momento da operação. [Segurança de agentes](https://developers.openai.com/api/docs/guides/agent-builder-safety).

Exclusões de editor têm alcance específico: no Cursor, `.gitignore` participa da indexação, mas `.cursorignore` não impede ferramentas como terminal/MCP de ler um arquivo. Não foi criado um `.aiignore` nem verificada a configuração de um editor nesta revisão. [Exclusões do Cursor](https://cursor.com/docs/reference/ignore-file).

O backup de banco do Supabase não inclui os objetos do Storage; os anexos exigem cópia e restauração próprias. Um export gerado sem testar a reconstrução não fecha o requisito de recuperação. [Escopo dos backups](https://supabase.com/docs/guides/platform/backups).

A pausa Free depende de atividade insuficiente do banco durante uma semana, não simplesmente de ficar sem abrir o navegador. A retomada prevista pelo provedor e a recuperação dos jobs precisam ser contempladas; não presumir que um cron próprio garanta evitar a pausa. [Pausa e retomada de projetos Free](https://supabase.com/docs/guides/platform/free-project-pausing).

Organização Supabase e e-mail exclusivo do proprietário foram confirmados. Permanecem a configuração privada de acesso/recuperação, canal/dispositivo externo, horários/silêncio, fontes autorizadas para IA e destino de backup. Estratégia de recuperação, modelo, limites e procedimento de restauração serão definidos e testados tecnicamente antes das respectivas ativações. Requisitos universitários, datas e premissas reais só serão necessários quando o piloto virar planejamento pessoal efetivo.

Construir em etapas internas continua sendo a estratégia. Usar antecipadamente um núcleo menor pode ser uma decisão futura de Matheus, mas este relatório não remove Estudos, finanças ou cotidiano da V1 nem antecipa a IA em relação à sequência vigente.

Não existe estimativa fechada e comprovada de horas, custo de desenvolvimento ou prazo final. Medir após os primeiros fluxos persistidos evita apresentar a quantidade de telas ou ações como tamanho exato do trabalho.

### Experiência atualizada no protótipo

A barra XP alterna Tarefas, Projetos, Financeiro, Estudos, Saúde, Rotina e Conhecimento, com módulos próprios e memória de navegação por contexto. Projetos é independente; suas tarefas são referências ao mesmo registro. O [Sistema de Tarefas](<../design/sistemas/tarefas/00 Sistema de tarefas.md>) possui Central, Entrada, Execução, Agenda, Acompanhamentos, Revisão e Automação; o novo editor/domínio valida subtarefas, dependências, lotes e reversão. Automação demonstra regras e políticas locais, sem OpenAI. É um sistema único, com entidades e vínculos compartilhados; detalhes no [Sistema visual](<../design/visual/Sistema visual.md>).

A atualização inclui **distinção entre prazo confirmado e dia planejado, captura rápida entre módulos e abertura/encerramento opcionais do dia**. Responsividade e explicações acessíveis já fazem parte do desenho. Os fluxos e limites estão no [Dashboard](<../design/modulos/01 Dashboard.md>) e em [Tarefas](<../design/modulos/03 Tarefas.md>); capturar uma conta não registra pagamento e planejar uma sessão não comprova estudo. Matheus solicitou implementá-las no protótipo: captura estruturada e Começar/Encerrar dia agora operam localmente. Também definiu a barra XP como troca entre espaços com módulos próprios. Encaixe de múltiplas janelas, celebrações e personalização por inferência permanecem propostas; não viraram pré-requisitos de produção.

Marcos críticos devem evidenciar bloqueios reais. Inglês, espanhol, finanças e documentação não formam uma sequência obrigatória por estarem no mesmo exemplo; não criar dependências acadêmicas sem fonte. Um caminho crítico calculado requer relações e durações suficientes, separado da mera contagem de tarefas concluídas.

## 12. Como consultar o material

| Material | Uso |
|---|---|
| [agent.md](../agent.md) | Definição central, modelo lógico e sequência de construção |
| [AGENTS.md](../AGENTS.md) | Decisões, regras e responsáveis por área |
| [Cofre técnico](<../design/00 Inicio.md>) | Entrada dos 12 módulos e sete quadros Canvas |
| [Protótipo](../design/prototipo/index.html) | Abrir localmente no navegador; dados fictícios em memória |
| [Roteiro de avaliação](<../design/fluxos/Roteiro de avaliacao.md>) | Percursos para experimentar os módulos |
| [Cobertura](<../design/visual/Cobertura do desenho.md>) | Evidência do que foi demonstrado e limites |
| [Primeira versão privada](PRIMEIRA_VERSAO.md) | Escopo de produção, sequência e critérios de liberação |
| [Infraestrutura](INFRAESTRUTURA.md) | Decisões/propostas técnicas, restrições e fontes oficiais |
| [Acompanhamentos e plano do dia](<../design/fluxos/Acompanhamentos e plano do dia.md>) | Regras detalhadas dos novos fluxos |

**O projeto permanece na avaliação do desenho e do protótipo. Este relatório não inicia implantação, integrações, importação de dados reais ou chamadas pagas.**
