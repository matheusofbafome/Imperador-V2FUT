# Sistema visual — Gerenciador Neural

Atualizado: 2026-11-26. Direção escolhida: Windows XP como referência visual. Este é o contrato de aparência e interação; publicação e cobertura verificadas ficam em [Primeira versão](../../docs/PRIMEIRA_VERSAO.md).

## 1. Intenção

O sistema deve lembrar um ambiente pessoal organizado: azul Luna, janelas com profundidade, pastas amarelas, painel claro e botão Iniciar verde. A nostalgia aparece na moldura e nos objetos; o conteúdo mantém tamanho confortável, hierarquia e linguagem simples. Não reproduzir um desktop com dezenas de janelas sobrepostas.

Referências funcionais permanecem nas notas de [[modulos/01 Dashboard|Dashboard]], [[modulos/02 Projetos|Projetos]] e demais módulos. Esta nota governa a aparência e o movimento de todos eles.

## 2. Composição global

1. Fundo azul celeste com formas discretas de horizonte, desenhadas por CSS; sem fotografia ou marca de terceiros.
2. Janela principal central, borda azul de 3 px e cantos superiores de 9 px.
3. Barra de título azul com símbolo autoral do sistema, nome da visão e controles da janela.
4. Barra de ferramentas creme: Voltar, início, captura e busca.
5. Linha de localização com breadcrumb legível e seletor de contexto.
6. Navegação lateral dedicada aos módulos do espaço escolhido na barra inferior.
7. Conteúdo principal claro, com título e uma ação principal; descrição apenas quando ajuda a decidir, sem parágrafos fixos em todas as telas.
8. Barra de status com contexto e estado de gravação; sem frases falsas de sincronização.
9. Barra inferior azul com Iniciar, espaços do sistema, sino global e relógio/fuso.
10. Região de avisos única no shell: todos não modais; prazo rígido iminente recebe destaque forte em [[modulos/10 Notificacoes]], sem criar uma janela por módulo.

Uma única janela de trabalho basta. Detalhes e captura usam diálogo ou painel; mudar módulo não cria outra instância da tarefa. Minimizar/restaurar é efeito visual, sem encerrar sessão ou perder edição.

### Espaços na barra XP

Matheus escolheu usar a barra inferior para alternar entre áreas do mesmo sistema. Os botões mantêm aparência de janelas XP, com nome, ícone e estado ativo legível. Cada espaço oferece seu próprio menu de módulos; registros e serviços continuam compartilhados.

| Espaço | Módulos e recortes |
|---|---|
| Tarefas | Central, Entrada, Execução, Agenda, Acompanhamentos, Revisão e Automação |
| Projetos | Portfólio e Revisão; ao abrir um projeto, Resultado, Etapas e ações, Marcos, Relações e Referências |
| Financeiro | Visão geral, pagar, receber, caixa, contas, categorias, séries e planejamento |
| Estudos | Central, Matérias, Cronograma, Sessões, Revisões e Materiais; cronômetro continua durante a navegação |
| Saúde | Central, Registro, Histórico, Fatores e Privacidade; relatos voluntários |
| Rotina | Central, Hábitos, Sequências, Histórico, Inspiração e Revisão |
| Conhecimento | Biblioteca, Documentos, Importação e Revisão |

Trocar de espaço restaura sua última seção nesta sessão; um link de tarefa, evento ou aviso abre a área e o registro responsáveis, sem criar cópias. Contexto pessoal/profissional continua sendo filtro e fronteira distintos desses espaços. Configurações e notificações são globais, alcançáveis pelo Iniciar e pelo sino.

No celular, a barra permite rolar os espaços horizontalmente dentro dela e mantém Iniciar e sino acessíveis. O menu Iniciar oferece os módulos da área e a troca de espaço. Botões funcionam por toque/teclado, indicam o ativo além da cor e não ocupam a tela com múltiplas janelas. Não esconder uma edição aberta ao trocar de área.

### Composição do espaço Tarefas

Os sete módulos seguem [[../sistemas/tarefas/00 Sistema de tarefas]]. Central usa contagens compactas, próxima ação, tarefas do dia, prazos confirmados e agenda das tarefas. Meu dia e os percursos opcionais de abertura/encerramento permanecem acessíveis. Finanças, saúde, reflexão e gestão de projetos ficam em seus espaços responsáveis.

Entrada apresenta capturas em linhas com Organizar e A fazer. Execução alterna Quadro/Lista; título, prioridade textual, projeto, prazo/meta e dia de execução permanecem identificáveis. O quadro tem rolagem própria e seletor Mover para, sem depender de arrastar. Seleção e Alterar seleção formam uma faixa separada dos filtros; arquivadas e canceladas exigem um recorte explícito. Vistas guardam filtros/layout nesta sessão, sem copiar registros.

Revisão usa grupos de pendências com contagem e origem. Automação mostra política, propostas, motivo e histórico sem personagem ou conversa. O detalhe/editor comum usa seções progressivas para organização, prazo/planejamento, dependências, checklist/subtarefas e alterações. Uma tarefa aberta por projeto ou agenda conserva esse mesmo detalhe. Campos e regras ficam em [[../modulos/03 Tarefas]], sem segundo contrato visual.

## 3. Paleta e tokens

| Token | Valor inicial | Uso |
|---|---|---|
| `--xp-blue` | `#0755CE` | Barra de título e seleção forte |
| `--xp-blue-dark` | `#003B9C` | Borda da janela, texto sobre azul claro |
| `--xp-blue-light` | `#4A94F3` | Brilho superior e gradação |
| `--xp-sky` | `#72AEEA` | Ambiente externo ao conteúdo |
| `--xp-pane` | `#EEF4FF` | Painel lateral e cabeçalho de grupo |
| `--xp-cream` | `#ECE9D8` | Barra de ferramentas e controles |
| `--xp-paper` | `#FFFEFA` | Superfície de leitura |
| `--xp-ink` | `#17324E` | Texto principal |
| `--xp-muted` | `#566579` | Texto secundário |
| `--xp-line` | `#BCC7D7` | Separadores e contorno de formulário |
| `--xp-green` | `#24762A` | Iniciar e conclusão |
| `--xp-green-light` | `#69B951` | Brilho do botão Iniciar |
| `--xp-gold` | `#F3C753` | Pastas e acento de organização |
| `--xp-warning` | `#8A4A00` | Prazo próximo com fundo `#FFF0CA` |
| `--xp-danger` | `#A52E2E` | Borda/ícone de erro e urgência, nunca um fundo saturado para parágrafos |
| `--xp-urgent-bg` | `#FFF1F0` | Fundo vermelho claro do cartão/etiqueta URGENTE |
| `--xp-urgent-ink` | `#171717` | Texto quase preto sobre fundo urgente |
| `--xp-urgent-line` | `#B42318` | Contorno e ícone de urgente |
| `--xp-calendar-task` | `#E6F0FF` | Tarefa azul; prazo/bloco com rótulos próprios |
| `--xp-calendar-milestone` | `#EEE7FA` | Marco roxo, rótulo Marco |
| `--xp-calendar-study` | `#E2F2E6` | Estudo verde, rótulo Estudo |
| `--xp-calendar-review` | `#E2F4F4` | Revisão turquesa, rótulo Revisão |
| `--xp-calendar-routine` | `#F7E8ED` | Rotina rosa, rótulo Rotina |
| `--xp-calendar-finance` | `#FFF0D7` | Finanças âmbar, rótulo Pagar/Receber |
| `--xp-focus` | `#8B4500` | Contorno de foco sobre superfícies claras |

Gradiente de título: azul claro no brilho inicial, azul médio no corpo, azul escuro na base. Corpo de texto não recebe gradiente. Cor nunca é o único indicador de status: acompanhar com rótulo, símbolo e/ou formato.

O urgente usa texto quase preto em vermelho claro, com ícone e borda vermelhos. A palavra URGENTE é curta e legível; não pisca. Prioridade manual pode receber esse destaque, mas somente a regra temporal de [[modulos/10 Notificacoes]] gera alerta temporal urgente.

Calendário: cor indica tipo; urgência é sobreposição semântica independente. Texto dos eventos usa tinta escura; nunca texto branco sobre esses fundos claros. Legenda traz os nomes. Prazo/bloco continuam diferentes por rótulo, ícone e posição mesmo sem cor. Âmbito aparece no seletor e não reutiliza essas cores como permissão.

## 4. Tipografia e espaçamento

- Família: `Tahoma, Verdana, Arial, sans-serif`; sem download de fontes.
- Texto principal 14 px, entrelinha 1,5. Em celular, formulários com 16 px para evitar zoom involuntário.
- Título de página 26 px/1,2; subtítulo de painel 15 px/1,3; dados secundários 12 px/1,45; nunca abaixo de 12 px para informação útil.
- Títulos em peso 700; corpo em 400; botões em 600. Evitar caixa alta em parágrafos e rótulos longos.
- Escala de espaço: 4, 8, 12, 16, 24 e 32 px. Conteúdo de painel tem 16–20 px de respiro.
- Números e horários usam algarismos tabulares. Valores monetários preservam moeda e separadores locais.
- Área clicável mínima 40 × 40 px no desktop e 44 × 44 px no celular; ícones podem ser menores dentro dela.

## 5. Grid e adaptação

Desktop largo: janela até 1440 px, margem externa 24 px, navegação de 190 px e conteúdo fluido. Dashboard usa coluna principal de aproximadamente 2/3 e agenda de 1/3. Contagens formam uma linha compacta, sem faixa de cartões estatísticos.

Entre 900 e 1100 px, navegação reduz levemente, títulos quebram e a terceira região do dashboard passa para baixo. Abaixo de 760 px, a navegação lateral vira faixa de módulos com rolagem própria e também fica disponível em Iniciar; conteúdo vira uma coluna, busca ocupa linha própria e barra inferior conserva os espaços.

Calendário mensal mantém sete colunas com conteúdo resumido; agenda semanal pode rolar horizontalmente dentro de uma região identificada. O restante da página não deve rolar horizontalmente. Detalhes completos abrem ao tocar no dia.

## 6. Componentes e estados

Regra de densidade: uma ação principal por tela, uma barra de filtros, cartões com título e até duas linhas de contexto. Título e controle permanecem visíveis; fonte, motivo, ajuda, métricas, campos avançados e ações secundárias entram em detalhe, “Mais” ou seção recolhível. Não esconder prazo crítico ou erro. No móvel, não depender de hover.


| Componente | Base | Interação e estados |
|---|---|---|
| Janela | Moldura azul, título de 34 px, sombra discreta | Restaurada/maximizada/minimizada; estado não altera dados |
| Botão | Creme, borda dupla visual e leve relevo | Hover clareia; pressionado reduz relevo; foco externo; desabilitado mantém leitura e explica limite |
| Ação principal | Azul com texto branco | Uma ação predominante por área; loading troca rótulo e impede duplicação |
| Grupo Explorer | Cabeçalho azul muito claro e corpo branco | Pode recolher, mantendo título e contagem; não usar só ícone |
| Linha de tarefa | Checkbox, título, projeto, prazo e prioridade | Concluída mantém título legível com marca; desfazer disponível |
| Abas | Guias retangulares, ativa ligada ao conteúdo | Seleção por rótulo/borda, teclado e foco preservados |
| Campo | Fundo branco, borda interna discreta, rótulo externo | Erro ao lado do campo, valor preservado e orientação concreta |
| Escolha visual | Opções clicáveis com ícone/emoji e texto, relevo XP e contorno de seleção | Uma escolha por grupo; teclado, foco, desabilitado, não informado e validação preservados; não salva ao selecionar |
| Etiqueta | Pequena superfície colorida com texto | Área, status ou origem; nunca controle disfarçado |
| Diálogo | Janela central com título azul e ações inferiores | Foco contido, Esc fecha, retorno ao acionador; nada se salva ao fechar |
| Toast / aviso comum | Faixa curta, título e Abrir/ação útil; conteúdo completo na central | Anúncio acessível discreto; não rouba foco nem cobre formulário; mesma ocorrência em qualquer módulo |
| Aviso urgente | Fundo vermelho claro, texto quase preto e contorno vermelho; prazo e Abrir/Adiar/Dispensar | Uma apresentação elegível; não modal inclusive urgente, sem autofoco; preserva rascunho e oferece Abrir/Adiar/Dispensar |
| Detalhe progressivo | Cabeçalho claro com indicador de aberto/fechado | Teclado/toque, contagem quando útil; não carrega fonte sensível sem autorização |
| Estado vazio | Ícone de pasta, título factual e próxima ação | Não apresentar zero como sucesso nem usar mensagens culpabilizantes |
| Estado de erro | Ícone e mensagem específica | Tentar novamente e preservar o que foi digitado |

## 7. Iconografia

Símbolos autorais com aparência tridimensional leve: pasta dourada, calendário branco/azul, relógio, livro verde, documento, coração coral, engrenagem e sino dourado. Contorno de 1–1,5 px, dois níveis de sombra e pequeno brilho superior. Tamanhos de 18 px em ações, 24 px em navegação e 40–48 px em estados vazios.

Usar a mesma metáfora em todas as telas. Ícones sempre têm rótulo na navegação; decorativos são ignorados pelo leitor de tela. Matheus pediu ampliar o uso de ícones e emojis nas escolhas dos formulários, começando por humor. Emojis coloridos são permitidos como pista visual acompanhada de texto; sua aparência pode variar entre sistemas, mas significado, valor, seleção e acessibilidade não dependem do glifo. Não usar logos do Windows/Microsoft.

### Escolhas visuais nos formulários

Trocar listas curtas e estáveis por opções visíveis quando isso facilitar comparar e selecionar. O ícone ajuda a reconhecer; o rótulo explica. Humor usa expressões e os mesmos cinco valores textuais existentes, com “Não informar” preservado. Nenhuma expressão recebe valor presumido, diagnóstico ou julgamento. Energia continua independente do humor.

| Subsistema | Escolhas adequadas à apresentação visual | Manter seleção textual quando houver |
|---|---|---|
| Tarefas | Prioridade, situação, área e tipo de captura | Projetos, etapas e listas variáveis |
| Projetos | Situação e precisão da meta | Projeto relacionado, etapa e referência |
| Financeiro | Pagar/receber, frequência e tipo de conta | Contas existentes, categorias, projetos e moeda |
| Estudos | Resultado de revisão e filtros curtos de situação | Matérias, programas e materiais cadastrados |
| Saúde | Humor e energia voluntários | Fatores cadastrados e campos numéricos de relato |
| Rotina | Hábito/sequência e situações curtas | Rotinas ou fontes cadastradas |
| Conhecimento | Tipo de fonte e situação documental | Fontes, projetos e vínculos dinâmicos |

O catálogo de implementação em `frontend/src/features/visual-choices/catalog.ts` delimita os campos efetivamente convertidos. Esta matriz orienta a escolha; não autoriza converter toda lista suspensa nem alterar os valores do domínio. Opções desconhecidas ou quantidade inadequada conservam o controle nativo.

- Cada opção traz ícone e rótulo legível. Seleção usa contorno, marca e estado acessível além da cor; foco tem indicador distinto da seleção. Preservar as áreas de toque definidas nesta nota, espaçamento e quebra em linhas no celular.
- Um grupo representa uma escolha única. `Tab` entra/sai do grupo; setas percorrem e selecionam; `Espaço` seleciona o item focado. O grupo e cada opção têm nomes acessíveis, e a opção escolhida anuncia seu estado. `Home`/`End` podem alcançar os extremos como conveniência adicional. A referência de teclado e semântica é o [Radio Group Pattern da WAI-ARIA APG](https://www.w3.org/WAI/ARIA/apg/patterns/radio/).
- Ícones decorativos não são lidos como nomes de emojis. Texto visível continua disponível para leitor de tela, ditado e compreensão sem cor. Não introduzir tooltip como única explicação nem legenda obrigatória para interpretar uma escolha.
- A select original conserva valor, nome e comportamento de formulário. Os proxies não duplicam entradas em `FormData`, não enviam formulário e não salvam ao receber foco. A ação do usuário dispara os eventos normais para rascunho e assistência; a atualização visual de um valor já alterado não deve repetir esses eventos.
- Desabilitado, opção vazia, valor desconhecido, reset e mudanças feitas pela Atena permanecem sincronizados. Validação de campo obrigatório apresenta o erro e direciona o foco para um controle visível. Repintar a captura ou trocar um filtro preserva foco coerente no novo grupo, sem tentar focar elementos removidos.
- A transformação não depende de IA nem gera interpretação de humor ou intenção. Aplicar uma escolha mantém os mesmos limites de edição, confirmação e salvamento do formulário existente. Preferência de movimento reduzido continua respeitada.

A WCAG 2.2 define uma referência mínima de tamanho/afastamento de alvos; o contrato deste produto mantém os alvos maiores já definidos, de 40 px no desktop e 44 px no celular. Ver [Target Size (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum).

## 8. Movimento por evento

| Evento | Duração e curva | Comportamento |
|---|---|---|
| Abrir módulo | 140 ms, `ease-out` | Conteúdo sobe 3 px e ganha opacidade; shell permanece estável |
| Abrir Iniciar | 150 ms, `cubic-bezier(.2,.8,.2,1)` | Menu sobe 6 px a partir da barra; foco vai para o primeiro item |
| Abrir diálogo | 160 ms, `ease-out` | Opacidade e escala 0,985 → 1, sem deslocamento grande |
| Fechar diálogo | Imediato | Priorizar resposta e retorno do foco; sem animação bloqueante |
| Concluir tarefa | 120 ms, `ease-out` | Checkbox muda; contador atualiza; linha não desaparece antes do feedback |
| Selecionar aba/filtro | 100 ms, `ease-out` | Fundo e borda mudam; sem animação de layout desnecessária |
| Mostrar toast | 160 ms, `ease-out` | Sobe 4 px e aparece; mantém leitura por alguns segundos |
| Reorganizar lista futura | Até 180 ms, `ease-in-out` | Preservar foco/posição; impedir movimento durante edição |
| Carregamento | Sem brilho periódico obrigatório | Placeholder estático; texto informa o estado |

Não usar animação em loop, sons decorativos de sistema, confetes, tela de boot ou pausas artificiais. Som breve de lembrete é opcional, desligado inicialmente, ativado/testado por gesto específico e sujeito a silêncio/deduplicação; falha de autoplay mantém o aviso visual. `prefers-reduced-motion` e a preferência do aplicativo desativam transições espaciais e suavização; feedback continua por texto, cor e ícone. A preferência manual pode reduzir ainda mais o movimento do sistema.

## 9. Aplicação por módulo

| Módulo | Composição e detalhe visual |
|---|---|
| Dashboard / Central | Próxima ação, até cinco tarefas, prazos confirmados e agenda de tarefas; contagens em linha e Meu dia |
| Projetos | Espaço próprio com Portfólio; Resultado, Etapas e ações, Marcos, Relações e Referências; cronograma abre Agenda |
| Tarefas | Sete módulos próprios; Quadro/Lista na Execução, detalhe comum, filtros/vistas, seleção/lote e prioridade com rótulo |
| Calendário | Grade clara, tipo com cor/rótulo, hoje contornado; mês com até três linhas e Mais N; prazos distintos de blocos |
| Rotina e espiritualidade | Folha clara, texto confortável, fonte visível e ações Trocar/Guardar/Ocultar |
| Conhecimento | Árvore/lista de documentos e prévia; origem e estado de importação próximos do título |
| Estudos | Matérias e cronograma simples; planejar, iniciar sessão e revisar conforme [[modulos/07 Estudos]] |
| Finanças | Pagar, Receber, Caixa e Planejamento separados; categoria/fixa/parcela no detalhe conforme [[modulos/08 Financas]]; protótipo com valores fictícios |
| Saúde e humor | Entrada voluntária, controles textuais além dos ícones, histórico privado sem avaliação moral |
| Notificações | Sino/aviso global em qualquer módulo e central compacta; cada aviso abre sua origem e distingue leitura de entrega |
| Configurações | Grupos de painel de controle; escolhas claras para aparência, autonomia, privacidade e orçamento |
| Acesso e recuperação | Janela simples; identidade e ação principal, sem informações pessoais antes da autenticação |

## 10. Atenção, foco e som

Todos os avisos da primeira versão usam região não modal sem mudar o elemento ativo. Prazo rígido iminente recebe role alert, contraste forte e apresentação única; comum usa anúncio discreto. Não conter Tab, não empilhar diálogos nem perder rascunho. Abrir registro é ação explícita que usa o editor existente. Fechar recolhe à central sem concluir o alvo. Silêncio suprime pop-up/som; urgência não contorna a preferência por omissão. Diálogo automático urgente fica apenas como possibilidade futura, sujeita a necessidade observada e revisão de acessibilidade.

Ativar som não pede notificação do sistema. Interface não simula permissões do SO. Timer da página ativa é demonstração local; produção usa fila/job persistente e canal externo quando implementado. Fontes e limites do navegador em [[fluxos/Referencias - tarefas e projetos]].

## 11. Validação do desenho

Verificar contraste real das combinações (texto comum ao menos 4,5:1), urgência sem cor, zoom de 200%, navegação por Tab, foco visível, leitura de rótulos, escalas móveis e preferência de movimento reduzido. O protótipo demonstra navegação e estado sintético; não comprova RLS, autenticação, sincronização de produção ou entregas de notificação.

O arquivo `prototipo/index.html` abre sem rede. Dados são fictícios e vivem somente em memória; recarregar reinicia a demonstração. Criação e conclusão de tarefas alimentam as mesmas listas de Dashboard, Projetos e Calendário para permitir avaliar o fluxo visual.
