# Motor de Interface — V1 Oficial

Pacote React/TypeScript independente, sem rede, regras de domínio ou imports do sistema anterior. Componentes recebem dados e ações; a aplicação mantém o estado funcional.

## Entradas

- `@imperador/interface-engine/primitives`: `EngineProvider`, `Surface`, `SectionHeader`, `DataGrid`, `StatBlock`, `EngineGrid`, `Skeleton` e `EmptyState`.
- `@imperador/interface-engine/CommandPalette`: `CommandPalette` e `EngineCommand`.
- `@imperador/interface-engine/controls`: `Button`, `TextField`, `TextAreaField`, `SelectField`, `CheckboxField`, `SwitchField` e `DialogModal`. Importar `controls.css`.
- `@imperador/interface-engine/AtenaGuide`: orientação livre sobre um `HTMLElement` real. Importar `guide.css`.
- `@imperador/interface-engine/ImperadorChart`: gráfico ECharts encapsulado, carregado somente por importação explícita.
- `@imperador/interface-engine/useLinkedSelection`: seleção/foco compartilhados entre tabela e gráfico.
- `@imperador/interface-engine/useContextPreference`: preferência visual local com chave exclusiva da V1 Oficial.

Importar `engine.css` uma vez no aplicativo. A paleta e o gráfico têm folhas explícitas `command-palette.css` e `chart.css`. `EngineProvider` recebe `density="default" | "compact"`; portais usam `engine-host`.

## Contrato de composição

Não há propriedades livres de cor, `style` ou `className` nos primitivos. A aplicação compõe ações e conteúdo por filhos tipados, usando classes definidas em suas folhas e os mesmos tokens. Cores são exclusivas de `src/tokens.css`, inclusive erro e tooltip. Controles usam 150 ms, gráficos 200 ms e movimento reduzido.

`DataGrid` é uma tabela HTML semântica, com legenda, cabeçalhos, região de rolagem identificada e alinhamento numérico comum a cabeçalhos/células. `null`, `undefined`, texto vazio e números não finitos aparecem como “Não informado”; zero continua zero. A seleção opcional usa botões nativos, rótulos e `aria-pressed`.

`CommandPalette` aceita comandos dos grupos `Ações`, `Ambientes` e `Densidade`. Ctrl/Cmd+K abre/fecha; outro diálogo ativo mantém seu fluxo. Escape devolve o foco ao controle anterior. Um comando com `focus: 'destination'` assume a responsabilidade de posicionar foco na rota/controle de destino. Comandos são executados após fechar o diálogo, uma vez, pelo evento da biblioteca.

O gráfico recebe somente séries, descrição, unidade e interação. Eixos, cores e duração derivam dos tokens. Pontos ausentes preservam lacunas, rótulos do tooltip são escapados e existe navegação por teclado. A tela deve fornecer alternativa tabular. A geometria ECharts e SVG é interna; nenhuma página recebe um escape para opções de estilo do fornecedor.

## Controles e guia

`Button` usa variantes `primary | secondary | text` e tamanhos `default | compact`. `asChild` compõe um link com o mesmo visual; a captura em ancestral impede a ação do filho desabilitado. Campos de texto expõem os atributos nativos necessários, incluindo refs, rótulos ARIA, limites e eventos, sem repassar propriedades arbitrárias.

`SelectField` recebe `value`, `onValueChange` e opções `{ value, label, disabled? }`; valor vazio pertence ao `placeholder`, nunca a um item. Os controles binários recebem `checked` e `onCheckedChange`; Checkbox também aceita `indeterminate`. `required` bloqueia o formulário, apresenta erro e foca o controle visível. O atributo `data-tour-id` e a ref pertencem ao controle utilizável.

`DialogModal` é controlado por `open/onOpenChange`, com título, descrição e conteúdo. `dismissible=false` impede Escape, clique externo e fechar durante um salvamento. `initialFocusRef` e `returnFocusRef` são opcionais; por padrão, a primeira ação do conteúdo recebe foco e a origem é restaurada. O rascunho continua sob responsabilidade da aplicação. Select/Dialog usam isolamento nativo com contadores próprios, limpeza por ciclo de abertura e preservação de bloqueios anteriores.

`AtenaGuide` recebe `target`, `title`, `description`, `step`, `onPause`, `onRetry?`, `children?` e `presentation?: auto | dock`. A apresentação automática usa Floating UI (`offset`, `flip`, `shift`, `autoUpdate`); adota ajuda no fluxo em janela de 960 px/zoom ou risco de cobrir controles. Não duplica alvos, não rouba foco durante digitação e limpa destaque/descrição temporários. Escape respeita diálogos e seletores abertos. Este componente não oferece um modo restrito/modal de onboarding.

## Trava de construção

`v1/scripts/check-design.mjs` audita a árvore de fontes da aplicação e do motor, segue dependências relativas/workspaces e recusa dependências fora da V1, cores literais fora dos tokens, estilo inline, injeção de HTML/CSS e classes com valores arbitrários. Exceções de fornecedor não tornam código da aplicação isento: estilos calculados internamente pelo ECharts/Radix são responsabilidade dessas bibliotecas, enquanto nossas fontes continuam verificadas.

A geometria do guia tem um adaptador com validação finita e autorização AST para somente `--guide-x`/`--guide-y`; cores, HTML e qualquer outro estilo continuam proibidos. Controles nativos e importações Radix fora do motor também falham na construção.

Prova reproduzível de navegador: executar `node packages/interface-engine/tests/browser-check.mjs` a partir de `v1/`. Ela usa Chrome headless, dados fictícios e fixtures temporárias, sem API/banco da aplicação; cobre required, teclado, link desabilitado, Axe WCAG A/AA, modal/seleção aninhados, restauração de foco/inert e guia em 1440/960/zoom. A suíte `v1/tests/engine.test.ts` mantém os contratos semânticos, dados ausentes e as regressões do isolamento; `design-guard.test.ts` cobre tentativas de contornar o motor.
