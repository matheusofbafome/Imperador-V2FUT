# Imperador V2 — sistema visual

Fundação visual do cockpit pessoal e profissional: **precisão calma, leitura tática e ação sem ruído**. A interface prioriza PC e iPad/tablet; a densidade deve permanecer confortável em telas menores sem transformar o produto num layout telefônico. Pessoal e Profissional são âmbitos distintos e persistentes, nunca apenas filtros decorativos.

## Direção

- **Paradigma:** cockpit de duas zonas — fluxo de trabalho principal e inspetor contextual.
- **Estética:** superfícies obsidianas e grafite, índigo para ações primárias e sinais de esmeralda, âmbar, céu e rosa para estados.
- **Referências conceituais:** Linear, Sunsama e Notion Calendar. Não reproduzir seus ativos, layouts ou implementação.
- **Princípio de leitura:** primeiro a próxima ação, depois prioridades e fila, por fim contexto lateral, agenda e pulso.
- **Princípio de origem:** ações e dados devem manter acesso à fonte original; sinais nunca substituem o estado ou os cálculos de origem.

## Tokens

`artifacts/imperador-design-system/tokens.json` é a única fonte de verdade para cores, tipografia, espaçamento e raio. O Cockpit importa o tema gerado por esse pacote em `artifacts/imperador-cockpit/src/index.css`; não crie cópias locais nem valores paralelos.

| Papel | Token CSS | Origem |
| --- | --- | --- |
| Fundo / texto principal | `--background` / `--foreground` | Tema claro e escuro do pacote |
| Superfícies | `--card` / `--popover` / `--muted` | Tema claro e escuro do pacote |
| Ação primária / foco | `--primary` / `--ring` | Tema claro e escuro do pacote |
| Texto secundário / divisores | `--muted-foreground` / `--border` | Tema claro e escuro do pacote |
| Borda / preenchimento discreto de campos | `--input` / `--input-surface` | Borda interativa e superfície independente |
| Navegação | `--sidebar` e tokens `--sidebar-*` | Tema claro e escuro do pacote |
| Estados e gráficos | `--chart-1` a `--chart-5` | Paleta semântica do pacote |

Use as classes semânticas do tema; não use valores hexadecimais para recriar esses papéis. Cor não é o único indicador: combine-a com texto, ícone ou estado.

### Tipografia

- Interface e títulos: **Inter**, conforme o token `sans`.
- Medidas, horas, revisões e metadados técnicos: **JetBrains Mono**, conforme o token `mono`; use numerais tabulares quando comparar valores.
- Títulos devem ser claros e compactos, sem tracking excessivo. Texto de apoio precisa manter contraste e leitura de pelo menos 11 px sempre que possível; reserve tamanhos menores para metadados compactos e eixos de gráficos.
- Use os estilos semânticos do pacote: `text-page-title` (28/36 px), `text-heading` (24/32 px), `text-body` (14/20 px), `text-control` (13/20 px), `text-meta` (12/16 px), `text-label` (11/16 px) e `text-micro` (10/14 px). `text-micro` fica reservado a eixos, contadores e metadados técnicos compactos.
- Pesos usam os tokens `font-normal` (400), `font-medium` (500), `font-semibold` (600) e `font-bold` (700). Para letras espaçadas, use os tokens `tracking-compact`, `tracking-numeric`, `tracking-overline`, `tracking-label`, `tracking-section`, `tracking-kicker`, `tracking-broad` e `tracking-display`.
- Não repita tamanhos ou tracking em pixels/em arbitrários quando houver um estilo semântico equivalente.
- Fallbacks sem rede: `sans-serif` e `monospace`. A fonte externa é melhoria progressiva, não requisito de funcionamento.

### Espaçamento e densidade

Escala do Tailwind baseada em 4 px, definida pelo token `spacing.base` do pacote. Use as utilidades de espaçamento existentes; não declare uma escala CSS local.

- A densidade é informativa, não comprimida: alinhe dados e reduza ornamento antes de reduzir área de interação ou contraste.
- Grupos relacionados usam 8–12 px; painéis distintos usam 16–24 px; mudanças de seção usam 24–32 px.
- **Dashboard:** os quatro KPIs têm a mesma altura, quatro colunas equilibradas, gap de 16 px e padding interno de 20 px. Em tablet estreito, devem formar duas colunas por duas linhas sem perder simetria.
- Preserve respiro entre a próxima ação e listas; a próxima ação tem destaque visual e ações primárias inequívocas. O inspetor tático acompanha o conteúdo quando houver largura útil.
- Alvos interativos devem ter pelo menos 40 px sempre que possível; exceções compactas de 36 px precisam de alternativa acessível.

### Bordas, elevação e movimento

- O token de raio base é 8 px; use os raios derivados do tema para controles, cartões e painéis.
- Use `--border` e os tokens de borda dos componentes para agrupar; realce a borda apenas em hover, seleção, foco ou estado.
- Campos, seletores e outros controles que usam `--input` mantêm contraste mínimo de 3:1 contra a superfície adjacente em repouso; use `--input-surface` apenas para preenchimentos discretos.
- Elevação é sutil e escura. Gradientes limitam-se a superfícies de profundidade e não devem competir com conteúdo.
- Movimento é breve e funcional: entrada suave, translação de poucos pixels e feedback de ação. Anime apenas `transform` e `opacity` quando possível; evite movimento contínuo sem significado.
- `prefers-reduced-motion: reduce` desativa ou reduz animações e transições. O conteúdo e a confirmação de estado permanecem compreensíveis sem movimento.

## Componentes e comportamento

- **Ações:** índigo do token primário para a ação principal; botão secundário contornado para alternativas; ação terciária para navegação leve. Rótulos descrevem o resultado, não o mecanismo.
- **Cartões e listas:** superfície grafite, borda fina, alinhamento consistente e informação original visível. Links indicam que abrem o registro-fonte; controles de conclusão preservam seu rótulo acessível.
- **KPIs:** quatro métricas simétricas e de altura igual. Valores usam números tabulares; subtítulos podem quebrar linha sem deslocar a hierarquia.
- **Âmbito:** Pessoal e Profissional precisam de estado selecionado perceptível, incluindo indicação semântica (`aria-pressed` ou equivalente) e preservação da escolha.
- **Filtros:** distinguir seleção visual e programática. Não esconder a quantidade nem os resultados aplicados.
- **Inspetor:** contexto complementar e tático — confirmações humanas, agenda e pulso. Não deve se sobrepor ao fluxo principal.
- **Fontes originais:** qualquer resumo, prioridade ou sinal derivado deve manter um caminho claro ao projeto, tarefa ou evento de origem.

## Acessibilidade e foco

- Preservar hierarquia de cabeçalhos, landmarks, nomes acessíveis, `aria-current`/`aria-pressed` apropriados e identificadores de teste existentes.
- Ordem de tabulação segue a ordem visual e lógica. Elementos interativos funcionam por teclado; atalhos não interceptam edição de campos.
- Foco visível usa o token `--ring` com indicação perceptível, sem depender apenas de cor. Não remover indicação de foco em controles.
- Diálogos prendem o foco, fecham conforme o padrão estabelecido e devolvem foco ao acionador conectado. Mensagens assíncronas anunciam estado sem roubar foco.
- Ícones decorativos são ocultos de leitores de tela quando o texto adjacente já informa sua função. Contraste de texto e controles deve permanecer legível sobre cada superfície.

## Estados do sistema

- **Espera:** skeletons estáveis e rotulados como carregamento; manter a estrutura visual esperada em vez de substituir a página por um spinner.
- **Erro:** texto claro e localizado, papel de alerta e ação de tentar novamente. Não apresentar dados antigos como atualizados sem indicar incerteza.
- **Vazio:** explicar o estado e o próximo passo útil; oferecer ação contextual quando possível. Vazio não é erro.
- **Recibo:** depois de uma ação confirmada, apresentar confirmação breve e rastreável (incluindo revisão quando disponível). Erros de ação usam mensagem de erro, não recibo positivo.
- **Desabilitado:** manter o controle visível com motivo acessível quando a causa não for óbvia; não sugerir que uma ação foi concluída.
