> REFERÊNCIA ENCERRADA EM 03/12/2026. Não é uma instrução vigente de implementação ou publicação. A direção atual está em [V1 Oficial](../V1.md). O conteúdo abaixo preserva o projeto anterior.

# Imperador — desenho do sistema

Este é o **cofre técnico exclusivo** do projeto. Guarda o desenho funcional e visual; o cofre pessoal original permanece separado. As demonstrações usam dados fictícios e permanecem sem serviços; os contratos também orientam a V3 operacional publicada. Estado e limites de implantação ficam em [Primeira versão](<../PRIMEIRA_VERSAO.md>).


Ampliação da revisão: [[fluxos/Mapa de erros e atritos|Erros e atritos além dos relatos iniciais]], com evidência e cobertura pendente.

## Comece pelo trabalho vigente

**A recuperação da V3 foi publicada em 30/11/2026; o aceite integral de uso permanece aberto.** Abra [[fluxos/Recuperacao da usabilidade|o plano corretivo]] e [[08 Recuperacao da usabilidade.canvas|o mapa de recuperação]] para consultar pendências e evidências. O [[visual/Catalogo de formularios|catálogo de campos]], os [[visual/Sistema visual|componentes]] e o [[fluxos/Roteiro de avaliacao|roteiro de aceite]] orientam cada fluxo. Desenho e critérios continuam precedendo novas mudanças de código.

**V4 em implementação:** Matheus autorizou iniciar todo o [catálogo único da V4](<../V4.md>) em 30/11/2026. Desenho por fluxo antecede código; o catálogo distingue implementação local, verificação e publicação. Defeitos impeditivos continuam sendo obrigações da base. O foco permanece PC e a publicação da V4 é uma etapa separada.

As fichas concretas estão em [[fluxos/Composicoes corretivas]] e [[fluxos/Composicao da Central e conversa]]. O [[visual/Estudo corretivo|estudo visual navegável]] permite revisar seis cenas com dados fictícios; registra verificações e lacunas sem se apresentar como correção publicada. Os padrões externos estudados estão em [[fluxos/Referencias de implementacao corretiva]].

## Quadros do sistema

1. [[01 Mapa do sistema.canvas|Mapa do sistema]] — os 12 módulos e suas relações.
2. [[02 Dashboard.canvas|Dashboard em detalhe]] — composição da tela inicial, sequência do dia e estados.
3. [[03 Fluxos e sincronizacao.canvas|Fluxos e sincronização]] — uma alteração atravessando telas, banco, lembretes e IA.
4. [[04 Design e estados.canvas|Design e estados]] — componentes do Imperador, estados, movimento e aplicação por módulo.
5. [[05 Modulos e submodulos.canvas|Módulos e submódulos]] — profundidade funcional, navegação e ligações com calendário.
6. [[06 Sistema de tarefas.canvas|Sistema de Tarefas]] — Central, Entrada, Execução, Agenda, Acompanhamentos, Revisão e Automação, com Projetos em espaço próprio.

7. [[07 Subsistemas e primeira versao.canvas|Subsistemas e primeira versão]] — domínios, Atena e suas fronteiras compartilhadas.
8. [[08 Recuperacao da usabilidade.canvas|Recuperação da usabilidade]] — diagnóstico, contratos responsáveis e critérios de verificação.
9. [[09 Fluxos corretivos.canvas|Fluxos corretivos]] — composições de Biblioteca, captura, checklist, espera, conclusão, erro e rascunho.
10. [[10 Central e Atena.canvas|Central e Atena]] — leitura pronta, conversa, fontes, execução autorizada e recuperação.

Os cards de arquivos abrem a nota responsável. As conexões indicam navegação, dados ou efeitos, conforme o rótulo. O quadro organiza; a nota guarda a definição completa. Não editar uma cópia paralela do mesmo requisito.

## Função por função, na ordem de leitura

| Ordem | Módulo | Pergunta que resolve |
|---|---|---|
| 01 | [[modulos/01 Dashboard|Dashboard — Hoje]] | O que merece atenção agora? |
| 02 | [[modulos/02 Projetos|Projetos]] | Onde quero chegar e do que isso depende? |
| 03 | [[modulos/03 Tarefas|Tarefas]] | Qual ação concreta precisa ser executada? |
| 04 | [[modulos/04 Calendario|Calendário]] | Em que dia e horário isso cabe? |
| 05 | [[modulos/05 Rotina e espiritualidade|Rotina e espiritualidade]] | O que quero repetir, lembrar e cultivar? |
| 06 | [[modulos/06 Conhecimento e documentos|Conhecimento e documentos]] | Qual fonte sustenta a decisão e onde está o documento? |
| 07 | [[modulos/07 Estudos|Estudos]] | O que vou aprender e qual progresso realmente registrei? |
| 08 | [[modulos/08 Financas|Finanças]] | O que pagar, receber, registrar no caixa e planejar? |
| 09 | [[modulos/09 Saude e humor|Saúde e humor]] | O que escolhi registrar sobre meu bem-estar? |
| 10 | [[modulos/10 Notificacoes|Notificações]] | O que precisa da minha atenção e por quê? |
| 11 | [[modulos/11 Configuracoes|Configurações]] | Como quero que o sistema se comporte? |
| 12 | [[modulos/12 Acesso e recuperacao|Acesso e recuperação]] | Como entrar, proteger e recuperar meus dados? |

Cada nota descreve composição desktop/móvel, ações identificadas, campos, validações, passo a passo, sincronização, exceções, acessibilidade e critérios. O núcleo confirmado da primeira produção inclui os básicos solicitados; recursos avançados e integrações adicionais ficam separados. A ordem de construção não torna Estudos, finanças ou rotina opcionais.

A base histórica XP alternava sete espaços: Tarefas, Projetos, Financeiro, Estudos, Saúde, Rotina e Conhecimento. Cada espaço mostra seus módulos, com registros compartilhados. O [[sistemas/tarefas/00 Sistema de tarefas|Sistema de Tarefas]] reúne Central, Entrada, Execução, Agenda, Acompanhamentos, Revisão e Automação. Projetos administra objetivos e entregas em seu próprio espaço. Captura estruturada e Começar/Encerrar dia têm fluxos locais. A navegação é definida em [[visual/Sistema visual]].

A direção vigente é `imperador-premium`, com portal, módulos próprios e Pomodoro Lazer. Os contratos dos sete espaços originais permanecem, cada um com módulos, operação e revisão próprios:

- [[sistemas/projetos/00 Sistema de projetos|Projetos]]: portfólio, plano, conclusão revisada e arquivo/restauração.
- [[sistemas/financeiro/00 Sistema financeiro|Financeiro]]: oito módulos, orçamento mensal e revisão determinística.
- [[sistemas/estudos/00 Sistema de estudos|Estudos]]: seis módulos, sessões e materiais vinculados.
- [[sistemas/saude/00 Sistema de saude|Saúde]]: relato voluntário, resumo descritivo, histórico e privacidade.
- [[sistemas/rotina/00 Sistema de rotina|Rotina]]: hábitos, sequências, histórico e revisão.
- [[sistemas/conhecimento/00 Sistema de conhecimento|Conhecimento]]: biblioteca, documentos, importação simulada e revisão.
- [[sistemas/pomodoro-lazer/00 Sistema de Pomodoro Lazer|Pomodoro Lazer]]: subsistema publicado na V3; foco ligado a tarefas/estudos, pausas e lazer; evidências e limites em Primeira versão.

No protótipo isolado, avisos e demais fluxos usam memória, dados fictícios e regras locais, sem IA conectada. [Primeira versão privada](<../PRIMEIRA_VERSAO.md>) registra a implantação real da V3 e suas verificações separadamente.

Matérias e lançamentos podem pertencer a vários projetos sem duplicar horas ou valores. Contas têm banco/nome/apelido/tipo/moeda próprios. Acompanhamentos geram somente a próxima verificação devida, com no máximo uma tarefa aberta; Meu dia transforma texto reconhecido em prévia e operações reversíveis, conforme autonomia escolhida. A interpretação desta demonstração é local e conservadora.

## Conexões e inteligência

- [[fluxos/Jornadas completas|Jornadas completas]]: do primeiro acesso ao uso cotidiano e às falhas.
- [[fluxos/Sincronizacao e eventos|Sincronização e eventos]]: origem, efeito, destino e o que nunca pode ser presumido.
- [[fluxos/Acompanhamentos e plano do dia|Acompanhamentos e plano do dia]]: intervalos, data esperada sem prazo obrigatório, geração gradual, texto diário, prévia/aplicar/desfazer e três modos de autonomia.
- [[fluxos/Motor de IA|Motor de IA]]: OpenAI em segundo plano, tarefas internas, contexto selecionado e teto compartilhado de US$ 20/mês.
- [[fluxos/Referencias - tarefas e projetos|Referências de tarefas e projetos]], [[fluxos/Referencias - estudos e cotidiano|estudos e cotidiano]] e [[fluxos/Referencias - financas|finanças]]: padrões existentes, fontes oficiais e adaptação proposta.

## Visual e interação

**Direção do exemplo aprovado anteriormente:** `imperador-premium`, com portal, símbolos autorais, aparência clara/escura e módulos por subsistema. A experiência inicial foi rejeitada; o pacote corretivo está publicado, com avaliação de uso ainda aberta. Windows XP é a referência histórica do primeiro protótipo. A aplicação continua sendo web, com dados e serviços compartilhados.

- [[visual/Sistema visual|Sistema visual]]: paleta, tipografia, componentes, tamanhos, estados e animações.
- [Abrir protótipo histórico XP](<C:/Users/mathe/Documents/ChatGPT/Gerenciador Neural/design/prototipo/index.html>): demonstração histórica com dados fictícios, sem conexão com serviços; não é a referência visual de aceite da recuperação.
- [[visual/Cobertura do desenho|Cobertura do desenho]]: o que está especificado, desenhado ou demonstrado.
- [[fluxos/Roteiro de avaliacao|Roteiro de avaliação]]: percursos pelos controles disponíveis na versão revisada.
- [Relatório histórico do projeto](<C:/Users/mathe/Documents/ChatGPT/Gerenciador Neural/docs/RELATORIO_DO_PROJETO.md>): retrato da preparação anterior; não substitui o estado publicado em Primeira versão nem o backlog atual da V4.

## Fontes de definição

A definição central continua em [agent.md](<C:/Users/mathe/Documents/ChatGPT/Gerenciador Neural/agent.md>). As responsabilidades de desenvolvimento estão no [AGENTS.md](<C:/Users/mathe/Documents/ChatGPT/Gerenciador Neural/AGENTS.md>), e limites de serviços em [Infraestrutura](<C:/Users/mathe/Documents/ChatGPT/Gerenciador Neural/docs/INFRAESTRUTURA.md>).

O diretório irmão `Obsidian/` é uma cópia privada da base pessoal, não parte deste cofre técnico. Não transcrever seus dados reais para os exemplos. O cenário Aeroespacial serve para validar relações, sem transformar B2/C2, quatro anos ou datas em exigências oficiais.

## Uso deste cofre

Abrir a pasta `C:/Users/mathe/Documents/ChatGPT/Gerenciador Neural/design` como cofre no Obsidian. Este índice é a entrada. Não requer plugins externos. Arquivos Canvas seguem o [formato JSON Canvas](https://jsoncanvas.org/spec/1.0/) e as notas permanecem Markdown.
