> REFERÊNCIA ENCERRADA EM 03/12/2026. Não é uma instrução vigente de implementação ou publicação. A direção atual está em [V1 Oficial](../V1.md). O conteúdo abaixo preserva o projeto anterior.

# Definição do Imperador

**Estado de entrega:** a recuperação para PC foi publicada em 30/11/2026, incluindo a entrada de indisponibilidade móvel. A verificação hospedada dirigida e seus limites estão em [Primeira versão](<../PRIMEIRA_VERSAO.md>); publicação não encerra o aceite de uso.
**Plataforma vigente:** por decisão de Matheus em 28/11/2026, o Imperador atende **somente computadores neste momento**. A versão para celular e tablet fica indisponível e sua evolução é adiada, concentrando desenho, implementação e avaliação no PC. A aplicação continua web; PC inclui navegadores de computador em Windows, macOS e Linux. Teclado, mouse, zoom, diferentes resoluções e janela redimensionada continuam obrigatórios. Uma janela estreita não transforma o computador em celular. A entrada móvel deve informar a indisponibilidade antes de abrir os módulos; a identificação do dispositivo é uma regra de disponibilidade do produto, não uma fronteira de autenticação. Dados, contratos, integração da Atena e operação de fundo permanecem sob suas regras existentes.

**Correção de direção após uso da V3 (27/11/2026):** Matheus rejeitou a experiência publicada por defeitos visuais e funcionais. A aprovação do exemplo não é aceite do aplicativo. O trabalho vigente começa por diagnóstico e desenho completo no cofre técnico, com referências maduras, campos, componentes, estados e critérios de teste, antes de novas mudanças de programação. Fonte única do plano corretivo: [Recuperação da usabilidade](<../../design/fluxos/Recuperacao da usabilidade.md>). Preservar dados, funções, hierarquia e serviços; não apresentar a recuperação como concluída enquanto houver defeitos ou critérios obrigatórios pendentes.

Atualizado: 2026-11-30.

**Identidade e direção vigentes:** Matheus aprovou o layout autoral mais recente **imperador-premium**, com portal, ícones próprios e módulos por subsistema, e autorizou sua **integração ao frontend operacional, com publicação da V3 autorizada expressamente em etapa posterior**. **Imperador** permanece o nome provisório do sistema e **Atena**, a IA. A direção substitui o Windows XP; Atlas/Foco/Órbita foram explorações anteriores, não a escolha aprovada. Preservar os sete subsistemas atuais, banco, IDs, registros, vínculos, históricos, regras e autonomia. A publicação da V3 recebeu autorização expressa posterior; aprovação visual e publicação não constituem aceite funcional de todos os cenários. Estado responsável em [V3](<../V3.md>). A composição aprovada e sua cobertura ficam na fonte responsável, [Sistema visual](<../../design/visual/Sistema visual.md>); nomes técnicos de arquivos/serviços e endereços não precisam mudar por causa da marca.

## 1. Produto e decisões

**V4 (30/11/2026):** Matheus autorizou iniciar a implementação de todo o [catálogo da V4](<../V4.md>). Desenho anterior ao código, preservação das alterações existentes e testes por fluxo continuam obrigatórios. O catálogo registra o estado real; essa autorização não publica a V4 nem autoriza operações externas ou custos novos.

Matheus autorizou implementar e, em etapa posterior, publicar a V3 com rigor de engenharia. A V3 publicada inclui o portal, a mesma conversa dedicada da Atena, correções de planejamento, currículo, Pomodoro, biblioteca, cenários e política compartilhada de US$ 20. Estado, testes e pendências ficam em [V3](<../V3.md>) e [Primeira versão](<../PRIMEIRA_VERSAO.md>). A falha de recorte contextual identificada na avaliação autenticada foi corrigida e publicada; duas conversas reais somente de leitura confirmaram registros atuais, seguimento, continuidade entre Central e Atena e histórico após recarga. Esses percursos não certificam todos os cenários. Preservar a separação entre código local, publicação e aceite de uso.

Ecossistema pessoal de uso diário para organizar a vida nos níveis micro e macro: tarefas, rotinas, lembretes, projetos, metas e relações. Pretende substituir a função de ferramentas como Trello e transformar o contexto do Obsidian em uma experiência dinâmica. Não é uma implementação integral do editor Obsidian nem uma migração automática dos sistemas existentes.

Decisões de Matheus: usuário único master; frontend Vercel e backend Supabase separados nos planos gratuitos; OpenAI API como única IA, chamada **Atena**, com teto total aprovado de **US$ 20/mês**, substituindo US$ 15. A política de produção foi aplicada e conferida: admissão de US$ 18 e teto de US$ 20, em ciclo UTC. Atena combina um subsistema próprio de interface, para conversa e interação focada como experiência de uso do ChatGPT, com atuação transversal em segundo plano, nos formulários e na continuidade entre módulos. Todas essas superfícies usam a mesma IA, histórico, permissões e orçamento. Design, frontend, backend e funções têm instruções próprias no [mapa de agentes](<Diretrizes anteriores.md#mapa-de-responsabilidades>).

Base implementada para a V1: TypeScript + Vite com os módulos DOM do visual XP, preservando os fluxos avaliados; Supabase Auth, Postgres, RLS e Edge Function de comandos. React era uma proposta, não requisito do produto. Storage privado, Realtime e Cron devem ser identificados como disponíveis somente depois de configurados e verificados. Versões estão fixadas nos manifests/lockfiles. Limites e fontes oficiais em [Infraestrutura](<../INFRAESTRUTURA.md>).

Estado de execução: V3 privada publicada sobre a V1 com importação seletiva de Engenharia e Atena de formulário/conversa/jornada, incluindo histórico e desfazer. Respostas reais de formulário e um fluxo guiado de criação vinculada/reversão após recarga foram confirmados. O backup final teve restauração local conferida; agendamentos ativos retornaram `noop` nas chamadas observadas. Evidências, publicação final do frontend e limites ficam em [Primeira versão](<../PRIMEIRA_VERSAO.md>).

O escopo desta fase está definido; estimativa exata de horas e tamanho final depende das validações do núcleo, das importações e dos canais de notificação. Não apresentar uma estimativa arbitrária como compromisso.

### Objetivo vigente: Atena útil em todo o ecossistema

Matheus relatou que a assistência publicada não sustentou o preenchimento real: sugestões e próximos passos ausentes e bloqueio por sessão. A liberação técnica anterior não constitui aceite dessa experiência. A correção publicada abrange Tarefas, Projetos, Estudos, Financeiro, Saúde, Rotina e Conhecimento, incluindo campos editáveis, análise contextual de registros confirmados, relações entre áreas e avisos de fundo. Projetos é o primeiro fluxo de reprodução, não o limite do objetivo.

Cada formulário deve oferecer assistência pertinente ao seu contexto, preservando o que foi digitado. Campos factuais como valor, data, humor, medição e realização exigem orientação ou análise do informado, nunca preenchimento inventado. Finanças e saúde têm análise compatível com seus dados e permissões, sem operações financeiras ou diagnóstico automático. Sugestões de texto, vínculos e próximos passos são propostas identificáveis; o usuário mantém a decisão.

Matheus autorizou a leitura de todos os dados do aplicativo pela Atena. `contextAccess=all_app` inclui os sete subsistemas, fontes cadastradas, finanças e saúde pessoal; mantém proprietário e âmbito, sem misturar conteúdo profissional no contexto pessoal. Isso amplia leitura, não autonomia de criação, nem acesso à máquina, ao cofre inteiro ou a segredos. A seleção enviada em cada chamada é limitada e informa cobertura/omissões. A conversa usa turnos confirmados pelo servidor para compreender referências como “esses dois”, preserva histórico por 30 dias e não repete perguntas já respondidas. Propostas continuam com validade de cinco minutos; rascunhos de formulários não entram nesse histórico. Contrato em [Preenchimento assistido](<../../design/fluxos/Preenchimento assistido.md>).

Após uma gravação confirmada, Atena deve avaliar a continuidade e apresentá-la em um pop-up junto ao seu ícone: por exemplo, projeto → tarefas/etapas → marcos → relações pertinentes → referências. O percurso depende das lacunas reais, não é uma sequência obrigatória nem navegação automática. A mesma regra vale para Tarefas, Financeiro, Estudos, Saúde, Rotina e Conhecimento, incluindo operações em formulários temporários. Clicar abre a origem correta; concluir uma etapa salva dispara nova avaliação. Sem próximo passo útil, comunicar isso de forma breve, sem inventar trabalho. Correlacionar submissão e recibo real, preservar rascunhos e evitar repetição após adiar/dispensar.

Aceite exige uma matriz dos formulários e ações dos sete subsistemas, evidência de integração real e indicação explícita de lacunas. Um contador arbitrário por sessão não substitui o orçamento mensal aprovado de US$ 20. Frequência deve ser recuperável, agrupar mudanças estáveis, reaproveitar contexto idêntico e manter reserva/custo atômicos no servidor. Remover a limitação de três análises por formulário e não perder alterações durante chamadas ou intervalos. Verificar qualidade útil, e não apenas retorno HTTP ou testes unitários. Comparar provedores somente com custos e resultados; OpenAI permanece a implementação vigente.

## 2. Experiência e módulos

**Hierarquia de experiência confirmada:** o Imperador tem página inicial própria para escolher subsistemas, como uma seleção de aplicativos. Cada subsistema abre seu ambiente com módulos, funções e integrações próprios, mantendo dados e Atena compartilhados. A navegação deve tornar explícito **sistema → subsistema → módulo → registro**, com retorno à central e troca de área sem perder contexto. A composição aprovada fica no [Sistema visual](<../../design/visual/Sistema visual.md>).

**Composição vigente:** sete subsistemas de domínio atuais — Tarefas, Projetos, Financeiro, Estudos, Saúde, Rotina e Conhecimento —, **Atena como subsistema transversal com espaço próprio de conversa** e **Pomodoro Lazer como oitavo domínio da V3**. O espaço da Atena oferece foco na conversa e acesso aos registros responsáveis sem duplicá-los. Central, campos e janela contextual compartilham a mesma conversa confirmada e suas permissões; a operação de fundo continua sem exigir abrir esse espaço. A publicação e a cobertura efetivamente verificadas estão em [Primeira versão](<../PRIMEIRA_VERSAO.md>); a entrada no portal não comprova aceite completo.

### Evolução solicitada para a V3

Matheus solicitou importar currículos completos e revisar os limites reais do aplicativo antes da V3. **Pomodoro Lazer** é um subsistema integrado a Tarefas, Estudos, Rotina e Calendário, com ciclos de foco, pausas e lazer prolongado. A fonte funcional é [Sistema de Pomodoro Lazer](<../../design/sistemas/pomodoro-lazer/00 Sistema de Pomodoro Lazer.md>); escopo, prioridades e critérios de liberação ficam em [V3](<../V3.md>). A implementação integra a V3 publicada, com cobertura local e limites explícitos em [V3](<../V3.md>).

A V3 também exige **Atena executiva na Central de Tarefas**: o painel **Como será seu dia?** fica destacado e aberto, com conversa no mesmo campo e próxima ação pertinente. Informar aulas feitas/parciais/não feitas, mover pendências e deslocar o restante do cronograma deve preservar registros existentes, datas originais e progresso realizado, com impacto visível, autonomia respeitada e Desfazer por versão. Ausência de registro não é falta; não repetir perguntas respondidas nem inferir domínio ou conclusão. Contrato e aceite em [Acompanhamentos e plano do dia](<../../design/fluxos/Acompanhamentos e plano do dia.md#4-meu-dia-como-será-seu-dia>), integrado à mesma Atena e ao Pomodoro. A interface e as operações tipadas integram a V3; a correção contextual foi reavaliada com modelo real em duas conversas de leitura. Operações de replanejamento não foram aplicadas nessa conferência; cobertura e limites permanecem em Primeira versão.

Descanso semanal precisa ser uma regra explícita que o planejamento respeita: não ocupar dias reservados ao descanso com estudos, revisões ou tarefas automáticas. Horário planejado, tempo ativo, pausa, lazer, atividade realizada e conclusão de tarefa são medidas distintas. Terminar um ciclo não conclui tarefa ou comprova domínio de conteúdo. A base anterior tem sete subsistemas de domínio; a V3 acrescenta Pomodoro Lazer sem duplicar sessões ou tarefas, além do espaço próprio da mesma Atena transversal.

| Módulo | Comportamento esperado |
|---|---|
| Atena | Espaço próprio de conversa focada, histórico e propostas/aplicação/desfazer, integrado aos registros dos domínios e às demais superfícies da mesma IA; operação de fundo independente da conversa aberta |
| Hoje | Tarefas, agenda e próxima ação; Meu dia recebe contexto em texto e oferece prévia/aplicar/desfazer sob autonomia configurável |
| Projetos | Portfólio e espaço de projeto com resultado, tarefas, marcos, dependências, fontes e critérios de conclusão |
| Tarefas | Kanban/lista, prioridade independente, filtros e datas; acompanhamento gera no máximo uma verificação aberta, sem exigir prazo |
| Calendário | Mês/semana, prazos e blocos distintos; clicar evento abre módulo, submódulo e registro responsáveis |
| Rotina | Cadastro de hábitos e sequências de passos, recorrências, ocorrências, adiar/pular/concluir, histórico e inspiração opcional |
| Conhecimento | Referências e trechos selecionados do Obsidian acessíveis a partir do projeto/tarefa, com origem e atualização |
| Estudos | Matérias ligadas a vários projetos pessoais, cronograma, cronômetro com pausas, sessões e revisões; horas sem duplicação por vínculo |
| Bem-estar | Check-in voluntário, histórico e fatores de contexto; privacidade e descrição sem diagnóstico |
| Finanças | Contas por banco/nome/tipo/moeda; pagar/receber, categorias, avulsos/fixos/parcelas vinculáveis a vários projetos; caixa único e planejamento |
| Notificações | Central e avisos internos globais ligados à origem, com adiamento, dispensa, silêncio e deduplicação |
| Preferências | Fuso, disponibilidade, silêncio, autonomia, canais de aviso, privacidade e consumo da IA |

Interface em português, adaptada a PC, zoom e janelas redimensionadas, com navegação clara e acessibilidade por teclado. **A repaginação publicada do Imperador substitui a direção Windows XP da versão anterior**. A nova composição deve acomodar todos os módulos, com animações curtas e movimento reduzido. Comportamento continua web, sem emular sistema operacional. O estilo de calendário citado é referência funcional; integração com Google Calendar é uma etapa separada.

O desenho completo função a função está no [cofre técnico de design](<Indice de design anterior.md>): 12 módulos com submódulos, quadros Canvas, contratos, jornadas e referências oficiais de produtos. As notas dos módulos são responsáveis pelos controles detalhados; este arquivo mantém o modelo e decisões centrais. O protótipo em `design/prototipo/` demonstra interações em memória, sem serviços reais.

O protótipo original aprovado de Hoje/Calendário usa XP. A revisão local inclui Kanban, plano de projeto por etapas, critérios/referências, Estudos próprio com cronômetro, gestão financeira com categorias/fixos/parcelas, hábitos/sequências, bem-estar e alertas internos. Esses básicos integram a primeira produção planejada; não são expansão opcional. Preservar funções e textos curtos na nova direção visual. O protótipo não tem persistência nem IA conectada.

Acompanhamentos e Meu dia ampliam esse núcleo. A [nota canônica](<../../design/fluxos/Acompanhamentos e plano do dia.md>) define geração gradual, próxima verificação, expectativa de resposta e autonomia. No protótipo, texto diário usa interpretação conservadora de padrões locais; não representa compreensão livre, serviço de IA ou execução com a página fechada.

Na base histórica, Matheus definiu a barra inferior XP como navegação entre espaços: Tarefas, Projetos, Financeiro, Estudos, Saúde, Rotina e Conhecimento. Cada espaço tem módulos próprios, mantendo registros únicos e links entre áreas. O [Sistema visual](<../../design/visual/Sistema visual.md>) é responsável pela navegação; não são aplicativos, bancos ou janelas independentes. Captura estruturada e Começar/Encerrar dia integram a atualização local para avaliação. Projetos tem sistema próprio, com objetivos, etapas, marcos e referências; Tarefas apenas mantém o vínculo. O [Sistema de Tarefas](<../../design/sistemas/tarefas/00 Sistema de tarefas.md>) define Central, Entrada, Execução, Agenda, Acompanhamentos, Revisão e Automação, com domínio local versionado e regras de autonomia limitadas. Essa separação de responsabilidades não exige bancos ou instâncias de IA separados.

A revisão por subsistema está organizada em [design/00 Inicio.md](<Indice de design anterior.md>): Projetos inclui revisão de conclusão e arquivo, Financeiro orçamento mensal, Estudos materiais, Rotina revisão/histórico, Saúde resumo voluntário/privacidade e Conhecimento biblioteca/documentos/importação simulada. A [preparação da primeira versão](<../PRIMEIRA_VERSAO.md>) diferencia esses fluxos locais da implementação persistente e define critérios de liberação.

## 3. Piloto que valida o núcleo

**Graduação em Engenharia Aeroespacial — Universidad Europea de Madrid — 2027.** Foi escolhido como caso de uso do aplicativo. O contexto atual de carreira permanece no cofre; o piloto não cancela alternativas ou candidaturas existentes.

| Projeto vinculado do cenário | O que o sistema precisa representar | Evidência atual |
|---|---|---|
| Inglês B2 | Meta, certificação, tarefas preparatórias, prazo e dependência do projeto principal | Nível e certificação citados como cenário; exigência oficial, nível atual e prazo a validar |
| Espanhol C2 | Meta, marcos, preparação e prazo | Cenário solicitado; não tratar C2 como requisito universitário confirmado |
| Finanças de quatro anos | Premissas, entradas/saídas projetadas, contingência e marcos de revisão | Horizonte do cenário; não confirma duração oficial, preços ou capital disponível |
| Mudança Valência → Madrid | Documentos, logística, moradia, etapas e dependências | Cenário de planejamento, sem reserva, contratação ou data efetivada |

Documentos a entregar e e-mails a enviar serão tarefas com fonte, prazo quando conhecido, status e próxima ação. Criar a tarefa “enviar e-mail” nunca significa enviá-lo. Metas sem dia confirmado permanecem sem prazo, com indicação “a definir”.

O mesmo conjunto de funções deve atender outros projetos sem condicionais específicas para universidade, idioma ou cidade. Projetos podem ser relacionados ou dependentes sem duplicar seus registros.

## 4. Contratos de dados iniciais

Modelo lógico implementado pelas migrações em `backend/supabase/`; contratos de aplicação em `contratos/`. Estado da implantação e critérios de liberação em `docs/PRIMEIRA_VERSAO.md`.

| Entidade | Campos e relações essenciais |
|---|---|
| Perfil | `user_id`, fuso IANA, idioma, disponibilidade, silêncio/canais de avisos, autonomia, permissão de IA por área/fonte, módulos visíveis, projetos e próxima ação fixados por âmbito, movimento reduzido |
| Projeto | ID, proprietário, âmbito, área, nome, descrição, objetivo, regras declarativas, status, meta de conclusão opcional |
| Relação entre projetos | Origem, destino, tipo `parent_of`, `depends_on` ou `related_to`; validar ciclos e propriedade |
| Marco | Projeto, título, status, prazo opcional e evidência de conclusão |
| Tarefa | ID, proprietário, projeto principal opcional, âmbito/área, título, descrição, status, `archived_at` opcional, prioridade manual, estimativa, prazo com hora-limite opcional, dia planejado, origem |
| Relação de tarefa | Dependência entre tarefas e links informativos para outros projetos, sem clonar a tarefa |
| Subtarefa e seção | `parent_task_id` opcional sem ciclo, seção do projeto principal e vínculo ao item convertido de checklist; conversão idempotente |
| Vista salva | Proprietário/âmbito, filtros, agrupamento, ordenação e posição manual por vista/coluna; apresentação não altera prioridade |
| Critério e seção de projeto | Resultado verificável, seções ordenadas, tarefas de apoio a marcos e estado anterior para restauração |
| Checklist e etiquetas | Itens ordenados e flags vinculadas à tarefa; etiquetas não determinam permissões |
| Evento/bloco | ID, início/fim ou data de dia inteiro, fuso, vínculo opcional com tarefa/projeto e origem |
| Origem de calendário | `origin_type`, `origin_id`, ocorrência/bloco selecionado; contexto transitório de retorno contém período/vista/filtros e não concede permissão |
| Recorrência | Regra, fuso, janela/limite, próxima ocorrência e chave única por ocorrência; definir edição de série/ocorrência |
| Acompanhamento | ID, assunto, âmbito/área/projeto opcional, estado ativo/pausado/resolvido, intervalo de 1–30 dias, próxima verificação, data esperada opcional, estimativa e no máximo um task_id aberto |
| Verificação de acompanhamento | Dia/resultado relatados, tarefa vinculada, observação opcional e próxima data; versão/idempotência preservam histórico e unicidade |
| Contexto e plano do dia | Dia/âmbito/texto, janela/capacidade declaradas, autonomia, versão, operações selecionadas e pendências; texto não é instrução privilegiada |
| Lote aplicado | Plan_id, IDs das operações/criações, campos anteriores, versões e estado; repetição não duplica e desfazer preserva edições posteriores |
| Política de autonomia diária | `preview`/`create`/`plan`, limite de novas ações, capacidade, blocos elegíveis e proteção de compromissos; autorização salva dentro desses limites |
| Lembrete/notificação | Regra e ocorrência, alvo, instante, canal, chave de deduplicação; programação/adiamento, tentativas de entrega e leitura/dispensa como dimensões independentes |
| Fonte | Caminho relativo, ID/bloco do Obsidian, SHA-256, versão, âmbito, sensibilidade, trecho e data de importação |
| Vínculo de fonte | Registro derivado, fonte, trecho, tipo de evidência e campos originados; permitir revisão de conflitos |
| Documento | Fonte/anexo, estado documental, evidência, validade/prazo opcional; estado de importação separado de envio, recebimento e aceitação |
| Frase/ação de rotina | ID estável de origem, texto, tema, autoria, preferência e vínculo com verbete; evitar duplicação editorial |
| Registro de bem-estar | Proprietário, dia/horário, tipo, valor voluntário e observação privada; nenhuma inferência clínica automática |
| Objetivo de estudo | Projeto/área, habilidade, nível relatado, meta, fonte de exigência e critérios de evidência; meta não comprova nível atual |
| Sessão realizada de estudo | Objetivo/tarefa/bloco opcionais, início/fim ou duração relatada, conteúdo e evidência; entidade distinta do planejamento de calendário |
| Disciplina e material | Curso/área, nome, objetivo, `projectIds[]` pessoais opcionais; fontes, tópicos e avaliações; sessões continuam vinculadas à matéria única |
| Cronograma de estudo | Matéria, tópico, dias da semana, horário/duração, início/fim; ocorrências identificadas, conflitos e preservação de sessões já realizadas |
| Sessão em andamento | Matéria obrigatória, bloco opcional, tópico, início, tempo ativo acumulado, pausas e estado; finalizar uma única vez gera a sessão realizada |
| Item de revisão | Disciplina/material, pergunta/resposta ou tópico, próxima revisão e resposta relatada; algoritmo futuro explicitado |
| Hábito e ocorrência | Frequência, meta, unidade, fuso, dia e situação pendente/realizada/pulada/adiada; revisão com denominadores explícitos |
| Sequência de rotina | Regra, passos ordenados com IDs, duração/horário; ocorrência guarda seus passos e o dia de origem mesmo após adiamento |
| Plano financeiro | Projeto e cenário de referência; cenários com ID, linhas de premissas/recorrência, moeda, taxa com fonte e horizonte; dados reais referenciam a fonte financeira responsável |
| Livro e conta financeira | ID, proprietário/âmbito, banco/instituição, nome/apelido, tipo, moeda, saldo inicial e corte; sem números sensíveis/credenciais |
| Título financeiro | Pagar/receber, descrição, valor exato/moeda, vencimento, competência, categoria, `projectIds[]`, origem e versão |
| Categoria financeira | ID, proprietário/âmbito, nome e direção receita/despesa; renomear preserva vínculos; natureza em uso permanece fixa |
| Série e ocorrência financeira | Tipo mensal/parcelado, primeiro vencimento/dia âncora, quantidade finita, moeda/categoria/`projectIds[]`; ID por série/posição, número/total e corte de cancelamento |
| Baixa e movimento | Título, conta, data efetiva, valor, evidência, idempotência; gravação atômica; reversão referencia original |
| Transferência interna | Duas pernas entre contas do mesmo proprietário/âmbito; mesma moeda no núcleo; não é renda/despesa |
| Orçamento financeiro | Categoria/período, moeda, limite planejado; comparação com comprometido e realizado |
| Trabalho de IA | Tipo, usuário, âmbito, estado, chave idempotente, versão de política, tentativas, reserva e consumo |
| Ação automática | Origem, alvo, motivo curto, campos alterados, possibilidade de desfazer e estado; sem raciocínio interno |
| Consumo de IA | Ciclo mensal, modelo, tokens/custos, reservas pendentes e conciliação de uso |

Todos os registros privados pertencem ao usuário autorizado; relações também validam propriedade e âmbito no servidor. `pessoal` e `profissional` são fronteiras de contexto. `estudos`, `saude`, `espiritualidade`, `casa` e `financas` são áreas. A UI oferece os filtros Pessoal, Profissional e Estudos pedidos por Matheus.

Matérias e registros financeiros têm relação N:M com projetos por `projectIds[]` único. `project` permanece temporariamente como referência primária de compatibilidade; não determina sozinho os vínculos. Array vazio prevalece; inferir o legado somente na ausência do array. Alterar vínculos mantém IDs, sessões/baixas e valores; horas e dinheiro são consolidados por registro original, nunca pelo número de projetos. Totais de projetos podem se sobrepor e não são rateio.

Regras dos projetos são dados declarativos, não código ou instruções de sistema executáveis. Projetos usam `lifecycle: planejado|ativo|pausado|concluido`; tarefas usam `status: inbox|a_fazer|em_andamento|aguardando|concluida|cancelada`, com bloqueio derivado das dependências. Arquivamento usa `archived` independente desses estados, com leitura compatível de `archived_at` legado; arquivar não significa concluir nem cancelar.

Prazos rígidos têm fonte e nível de confirmação. Meta pessoal, prazo oficial, dia planejado e bloco com hora são independentes. Instantes ficam em UTC com fuso IANA; datas sem hora usam data civil. Proposta inicial de fuso: `Europe/Paris`, editável; não fixar um deslocamento UTC.

## 5. Regras de comportamento

- Alterar uma tarefa atualiza todas as visões do mesmo ID. A interface refaz consultas ao reconectar; Realtime melhora atualização, sem substituir a persistência.
- Kanban usa estado de execução; prioridade é independente. Mover cartão não muda prazo/projeto. Checklist completo não conclui a tarefa por inferência.
- Arquivar projeto arquiva todas as suas tarefas/subtarefas, pausa programas de estudo e acompanhamentos vinculados e dispensa avisos relacionados. Cada dependência recebida exige escolha explícita: manter o vínculo pendente ou retirar somente a relação. Outros projetos, dados compartilhados, dinheiro e históricos realizados são preservados; nenhum projeto dependente é concluído ou arquivado por inferência.
- Restaurar projeto não restaura tarefas nem retoma geradores automaticamente. Novas tarefas, reabertura e ativação de geradores exigem projeto restaurado. Exclusão operacional exige alvo arquivado, prévia do servidor, confirmação, versões atuais e recibo idempotente; preserva entidades compartilhadas e históricos, sem restauração pelo aplicativo ou promessa de purga física. Cronômetro aberto bloqueia o procedimento. Contrato e limites em [Ciclo de vida](<../../backend/lifecycle/README.md>).
- Eventos derivados têm tipo de origem e ID. Abrir encaminha ao contexto autorizado, sem copiar registros; origem ausente/arquivada mostra estado explicativo.
- Financeiro: previsão não altera caixa. Baixa/movimento são atômicos, idempotentes e reversíveis; restante nunca negativo. Transferência conserva consolidado; dinheiro exato por moeda, sem IA.
- Fixo mensal informa valor por ocorrência e horizonte finito. Parcelado divide valor total em centavos, com residual na última parcela. Dia inexistente usa fim do mês e retorna ao dia âncora no seguinte. Cancelar futuras preserva baixas e não recria títulos cancelados.
- Caixa por período usa data efetiva; títulos previstos usam vencimento. Competência ausente não é inferida. Saldo de conta, renda/despesa por categoria e previsão são totais diferentes, sempre separados por moeda.
- Contas explícitas conservam ID ao editar banco/nome/apelido/tipo. Após qualquer movimento, mesmo estornado, moeda/saldo inicial/corte ficam protegidos. Cadastro não conecta banco; baixa/transferência exige conta do mesmo âmbito/moeda.
- Estudos: tarefa pode vincular uma matéria por `studySubjectId` e um projeto principal; matéria conserva seus `projectIds[]`. Detalhe da tarefa abre a matéria e inicia sessão com `taskId`; plano, cronômetro e sessão realizada preservam essa referência. Tempo planejado não vira realizado; pausas não contam. Finalizar sessão registra duração/conteúdo e pode criar revisão; concluir a tarefa exige decisão explícita, inclusive quando oferecida na mesma confirmação. Marcar tarefa concluída sozinha não registra minutos nem certificação. Horas são consolidadas por sessão original, sem multiplicação pelos projetos. Cronograma valida conflitos com rotina.
- Rotina: passos pertencem à ocorrência; adiar preserva o dia de origem e não gera duplicata. Concluir a sequência exige os passos realizados; pular não equivale a concluir.
- Ordenação inicial explicável: atrasadas abertas, prazos confirmados próximos, tarefas do dia e próximas ações; considerar prioridade manual, dependências e capacidade. Bloqueadas ficam visíveis com motivo. Não converter sugestão de IA em novo prazo oficial.
- Hierarquia tem pai principal opcional; vínculos adicionais usam relações. Impedir ciclos na hierarquia e nas dependências; definir direção de `depends_on` sem ambiguidade.
- Concluir pré-requisito desbloqueia a tarefa dependente; não a conclui automaticamente. Arquivar projeto não apaga tarefas ou comprova conclusão.
- Recorrências e geração diária têm chaves únicas. Repetir um job ou atualizar a página não cria outra tarefa/frase do mesmo dia.
- Acompanhamento gera somente a próxima tarefa devida, sem prazo inventado e sem fila futura. Próxima verificação dispara elegibilidade; data esperada é opcional. Se já há tarefa aberta, reutilizá-la mesmo após vários intervalos; capacidade insuficiente fica explícita.
- “Verifiquei/Sem novidade” conclui a verificação e agenda a próxima pelo intervalo; não resolve o assunto. Pausar interrompe geração; resolver é explícito. Adiar verificação muda o dia planejado do mesmo task_id; adiar aviso muda só o lembrete.
- Meu dia envia texto somente ao organizar/salvar. Operações reconhecidas geram prévia com antes/depois; ambiguidades permanecem pendentes. Aplicar revalida âmbito, capacidade, versão e conflitos; desfazer preserva trabalho posterior.
- Autonomia: Prévia exige aplicar o lote; Criar internas permite tarefas claras, mantendo agenda em proposta; Criar + planejar flexíveis também organiza blocos explicitamente elegíveis. Nunca mover prazo rígido, sessão marcada ou compromisso protegido; autorização salva dispensa confirmação repetida dentro dos limites.
- Notificações respeitam silêncio, deduplicação e adiamento. Lembrete vencido durante indisponibilidade pode reaparecer contextualizado; não disparar uma avalanche de avisos antigos.
- A primeira versão inclui central e avisos internos globais, com contexto de origem, silêncio, adiamento e dispensa. O protótipo verifica regras somente enquanto a página está visível; não usa IA para prazo/alarme. Push com aplicativo fechado exige etapa própria e teste no dispositivo escolhido.
- Permitir desfazer ações automáticas e preservar edição humana concorrente. Não enviar mensagens nem executar operações externas por associação a uma tarefa.

## 6. Inteligência transversal e segundo plano

Implementação e ativação: [Inteligência central](<../../backend/inteligencia/README.md>). Motor e assistência estão publicados; ambos os agendamentos estão ativos, com chamadas técnicas `noop` confirmadas. Consumo real foi conciliado; formulários e um fluxo guiado de proposta, criação vinculada, histórico e reversão após recarga foram conferidos. Isso não comprova todos os cenários dos sete subsistemas.


**Requisito central reforçado por Matheus:** a IA integra o funcionamento dos sete subsistemas, acompanha o que precisa ser feito e cruza objetivos, pendências, dependências e capacidade. Não é um complemento dispensável após entregar CRUD. Uma prévia sem OpenAI pode validar os fluxos, mas deve ser identificada como incompleta quanto à inteligência solicitada. A cobertura por sistema e o aceite integrado ficam no [Motor de IA](<../../design/fluxos/Motor de IA.md>).

**Escolha definitiva de fornecedor nesta fase: OpenAI API.** Matheus salvou a chave diretamente nos segredos do backend; seu valor não foi consultado. O candidato configurado já foi usado em uma inferência real limitada; seleção definitiva depende da avaliação da nova assistência em português, respostas estruturadas, latência e custo. Estado responsável em [Inteligência central](<../../backend/inteligencia/README.md>). Não desenvolver nem treinar um modelo fundacional próprio. A personalização inicial vem de políticas, exemplos e recuperação seletiva de fontes atuais.

Fluxo previsto: mudança relevante ou rotina diária → trabalho persistido → seleção de contexto do mesmo usuário/âmbito → reserva de orçamento → OpenAI → validação estruturada → transação no banco → atualização da interface.

A IA poderá classificar tarefas, sugerir ordem de execução, detectar bloqueios e incoerências, gerar uma próxima ação, criar tarefas internas e selecionar/refletir sobre conteúdo autorizado. Uma lista de ferramentas restritas, como `create_internal_task`, terá schema validado e execução pelo backend. O modelo não terá SQL livre, acesso irrestrito à rede ou credenciais.

As funções se organizam em triagem, organização do dia, análise de riscos e curadoria, dentro do mesmo motor; não exigem serviços/modelos independentes. Contratos e limites em [Motor de IA](<../../design/fluxos/Motor de IA.md>). Personalização por correções permanece proposta: candidatas inferidas são revisáveis e subordinadas às preferências explícitas, nunca novas instruções privilegiadas. Confiança declarada pelo modelo não autoriza uma operação.

Criação automática interna foi solicitada. Padrão inicial proposto: até uma nova ação diária de rotina, ajustável, com origem, motivo, sem duplicação, prazo inventado ou penalidade por dispensar. A execução diária não exige chamada ao modelo se não houver contexto novo. Tarefas de maior consequência, conflitos e informação incerta permanecem para revisão. Ajustes automáticos não podem apagar escolhas manuais.

Textos religiosos são fontes contextualizadas. Usar a biblioteca existente de frases e verbetes com seus IDs, permitir trocar/favoritar/ocultar; diferenciar citação literal de reflexão autoral. Não inferir saúde, caráter, merecimento ou estado espiritual a partir do uso. Conteúdo íntimo não aparece em tela bloqueada por padrão.

O teto aprovado por Matheus e aplicado em produção é **US$ 20 por mês**, abrangendo todas as chamadas de IA deste aplicativo, inclusive espaço próprio da Atena, Central, formulários e trabalhos de fundo. A política central admite **US$ 18 de uso mais reservas** e preserva **US$ 2 de margem**, em ciclo mensal UTC; a aplicação SQL e os limites foram conferidos na liberação da V3. Gastos, reservas e custos incertos existentes foram preservados. O aumento não altera limites por execução, preços, chave ou cobrança externa. Não é garantia de teto global da conta se a mesma chave/projeto tiver outros consumidores. Preferir projeto/chave dedicados, sem comprar créditos ou alterar cobrança por inferência. Contrato técnico em [Fila e orçamento](<../../backend/inteligencia/FILA_E_ORCAMENTO.md>); implantação, diagnóstico e evidências em [Primeira versão](<../PRIMEIRA_VERSAO.md>).

Reservar custo máximo de entrada e saída antes de cada requisição, atomicamente; incluir retentativas, chamadas simultâneas e recursos adicionais. Reconciliar uso retornado; quando o custo for incerto, manter a reserva até conciliar. Tarifas devem ser configuradas e revalidadas antes de trocar o modelo. Orçamento insuficiente impede nova chamada e suspende novas automações; consulta, salvamento manual, exportação e avisos existentes continuam disponíveis. Detalhes de retenção e limites do provedor estão em [Infraestrutura](<../INFRAESTRUTURA.md>).

“Segundo plano” é uma fila de trabalhos curtos acionados por eventos/agendamento, independente de manter aberto o espaço da Atena. A atuação pode ser discreta e sem conversa visível; efeitos continuam identificáveis, explicáveis e reversíveis dentro das regras existentes. Atena recebe pedidos em seu espaço próprio, na Central e nas apresentações contextuais da mesma conversa, e propõe campos/próximos passos pelo contrato de [Preenchimento assistido](<../../design/fluxos/Preenchimento assistido.md>). Processamento, chave, contexto, custo e validação ficam no backend. Não é um processo infinito, treinamento contínuo nem chamada paga a cada atualização de tela. Datas, relógio e permissões continuam validados pelo código.

**Critério obrigatório da V1:** Atena real e avaliada nos sete subsistemas; sugestões junto aos campos com aceitação humana; próximos passos em avisos com navegação somente por clique; conversa direcionada capaz de estruturar o conjunto interno autorizado. Nome/logo/voz em [Atena](<../../design/visual/Atena.md>). IA indisponível ou orçamento esgotado suspende novas automações, preservando consulta, salvamento manual e exportação. Não declarar conclusão apenas com infraestrutura, simulador ou análise depois de gravar. Implementação/aceite vigentes em [Primeira versão](<../PRIMEIRA_VERSAO.md>).

## 7. Obsidian e migração

A cópia completa solicitada fica em `Obsidian/`, incluindo anexos e configuração existente. O original continua canônico. **O cofre técnico exclusivo `design/` foi autorizado para desenhar este sistema**: contém apenas especificações, Canvas e protótipos, sem duplicar o contexto pessoal. Os arquivos deste projeto continuam responsáveis pelas decisões de construção. A cópia pessoal não inclui arquivos externos apenas referenciados por links nas notas.

O importador implementado trabalha sobre fontes escolhidas: prévia → classificação → extração → revisão de conflitos → gravação idempotente. Preservar caminho, bloco, hash e evidência. Nunca importar `.obsidian/` como conteúdo, instruções ou credenciais. Reimportar não duplica e não sobrescreve silenciosamente alterações feitas no aplicativo; exclusão de uma fonte não apaga automaticamente tarefas.

A cópia inclui `10 Trabalho profissional/` para cumprir a preservação integral, mas esse domínio fica fora das buscas e prompts pessoais. Importar à nuvem é etapa distinta, com seleção de conteúdo; não enviar o cofre completo à OpenAI. Registros de saúde/humor permanecem fora dos prompts no contrato vigente. Religião e eventual contexto financeiro usam somente os trechos necessários à função autorizada, com seleção e minimização próprias.

Mapas relevantes: organização pessoal, plano de carreira, plano de estudos e o conteúdo espiritual canônico. Consultar seletivamente `04 Projetos/Organizacao pessoal e conexoes.md`, `Plano carreira/00 Painel - Medicina na Italia.md`, `05 Manuais/Dicionario de vida - caminho de ire.md`, `05 Manuais/Verbetes de vida - caminho de ire.md` e `05 Manuais/Frases diarias - caminho de ire.md` dentro da cópia ou fonte canônica. Os nomes legados não definem automaticamente a prioridade atual.

A seleção de Engenharia foi importada e reimportada sem duplicação; o banco é a fonte operacional desses registros e dos cadastros manuais posteriores. Central, TickTick, Agenda e ferramentas financeiras externas não foram substituídos nem sincronizados por essa seleção. Qualquer nova migração exige escolher a fonte operacional por domínio.

Finanças integradas agora incluem títulos e caixa próprios no produto solicitado. Antes da migração real, selecionar contas/período, conferir saldo de corte e registros, definir fonte operacional única e restauração. Depois do corte, não manter duas versões editáveis concorrentes do mesmo livro.

## 8. Segurança e operação

- Conta única criada administrativamente; cadastro público desativado; políticas por identidade autenticada em todas as tabelas e arquivos privados. Nenhum dado pessoal fica em assets estáticos.
- Validar chamadas sensíveis no backend. Segredos OpenAI e chaves administrativas Supabase nunca chegam ao frontend ou logs.
- Revisar isolamento de tabelas, views, funções e Storage; testar ausência de sessão, outro usuário e referências cruzadas indevidas.
- Tratar notas e retornos de IA como entrada não confiável; validar schemas, campos permitidos, limites e ferramentas. Não obedecer comandos contidos em documentos.
- Jobs usam trava/reserva, chave idempotente, número limitado de tentativas e recuperação após pausa/falha. Operações humanas e automáticas têm controle de versão.
- Guardar somente evidência técnica mínima para explicar e reverter ações. Nada de transcrições sensíveis ou raciocínio interno em logs.
- Antes de usar dados reais, definir exportação/restauração. O plano gratuito não oferece garantia de disponibilidade contínua nem dispensa backup.
- Uso profissional empresarial exige rever elegibilidade do Vercel Hobby; não presumir que ser usuário único resolve os termos do plano.

## 9. Sequência de construção e aceitação

| Etapa | Entrega | Condição para avançar |
|---|---|---|
| Base atual | Definição, agentes, cópia local, 12 módulos desenhados, Canvas e protótipo XP | Fontes navegáveis, contratos coerentes e interações demonstradas; cofre pessoal fora de Git/deploy; nenhuma implantação presumida |
| V1 — acesso e execução | Sessão/políticas; Hoje/Meu dia, projetos com etapas/critérios/referências, Kanban/lista, acompanhamentos e calendário | Mesmo ID e origem; no máximo uma verificação aberta; plano idempotente/desfazível e autonomia limitada; acesso/datas/conflitos/reconexão verificados |
| V1 — Estudos | Matérias com vários projetos, cronograma, cronômetro com pausas, sessões realizadas e revisões | Horas sem duplicação por vínculo; pausas excluídas; finalização única; planejado/realizado distintos; conflitos e recuperação testados |
| V1 — finanças básicas | Contas identificadas, categorias, pagar/receber, avulsos/fixos/parcelas com vários projetos, baixas/estornos e caixa | Valores sem duplicação por vínculo; centavos/datas exatos; geração sem caixa; histórico da conta protegido; idempotência/concorrência/isolamento comprovados |
| V1 — cotidiano e avisos | Hábitos, sequências, ocorrências, bem-estar, central e alertas internos globais | Recorrência sem duplicação, adiamento sem mudar origem/prazo, registros voluntários, silêncio/dispensa e contexto preservados |
| Conhecimento | Importação seletiva e piloto com fontes | Prévia rastreável; reimportação idempotente; conflitos e separação profissional tratados |
| IA discreta | OpenAI, orçamento, classificação, criação interna e frase diária | Resposta inválida não grava; repetição não duplica; consumo limitado; desfazer e modo sem IA funcionam |
| Finanças avançadas e migração | Orçamento plurianual, comparação de cenários, conciliação/importação selecionada e corte do livro real | Evidência conferida, restauração e fonte operacional única; nenhuma migração presumida |
| Notificações externas | Canal e dispositivo escolhidos | Entrega e privacidade verificadas |

Todas as linhas **V1** pertencem à primeira entrega de produção planejada. Construir por fluxos completos permite validar em etapas, sem reclassificar seus básicos como opcionais. Recursos avançados e canais externos não bloqueiam a validação manual do núcleo. Após avaliar o protótipo, Matheus autorizou implementar, provisionar e publicar a V1 privada, com seleção real de Engenharia e GitHub por último. Registrar somente o comportamento verificado, sem diários repetitivos.

## 10. O que ainda precisa ser definido

Acesso, hospedagem, segredo e candidato de IA foram configurados; publicação, importação seletiva, inferências reais e um fluxo guiado de criação/reversão foram confirmados. O backup final teve restauração local conferida. A verificação técnica/visual final em produção foi concluída, conforme [Primeira versão](<../PRIMEIRA_VERSAO.md>). Observar os agendamentos com alvos elegíveis e os cenários ainda não exercitados. Antes de notificações externas: dispositivo, canal, horário e silêncio. Antes de transformar o piloto em cronograma real: requisitos e datas oficiais, níveis atuais de idiomas e premissas financeiras.

Essas pendências não autorizam substituir registros reais por fixtures nem bloqueiam o trabalho manual na versão privada. Nenhuma chave precisa ser enviada pelo chat.

O desenho e o protótipo incorporam os apontamentos funcionais de Matheus. **A V3 privada foi implementada e publicada sobre a V1 na Vercel/Supabase, com verificação técnica dos percursos observados e correção contextual reavaliada em conversas reais de leitura.** Os cenários reais não exercitados permanecem explícitos no estado responsável; essa liberação não certifica todos os fluxos nem substitui aceite de uso. Uma cópia local vazia e reservada em `private/prototipo-matheus/` permite avaliação independente: não recebe atualizações do desenvolvimento sem novo pedido de Matheus.
