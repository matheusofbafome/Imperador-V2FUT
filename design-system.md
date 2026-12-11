# Imperador V2 — sistema visual

Fundação visual do cockpit pessoal e profissional: **precisão calma, leitura tática e ação sem ruído**. A interface prioriza PC e iPad/tablet; a densidade deve permanecer confortável em telas menores sem transformar o produto num layout telefônico. Pessoal e Profissional são âmbitos distintos e persistentes, nunca apenas filtros decorativos.

## Direção

- **Paradigma:** cockpit de duas zonas — fluxo de trabalho principal e inspetor contextual.
- **Estética:** cartografia operacional noturna; superfícies azul-marinho/grafite com sinais de menta, céu, ouro, violeta e rosa usados com parcimônia.
- **Referências conceituais:** Linear, Sunsama e Notion Calendar. Não reproduzir seus ativos, layouts ou implementação.
- **Princípio de leitura:** primeiro a próxima ação, depois prioridades e fila, por fim contexto lateral, agenda e pulso.
- **Princípio de origem:** ações e dados devem manter acesso à fonte original; sinais nunca substituem o estado ou os cálculos de origem.

## Tokens

Os valores abaixo documentam a paleta já presente em `src/index.css`. Tokens CSS existentes continuam sendo a referência de implementação; os nomes semânticos preservam consistência entre páginas.

| Papel | Token | Valor |
| --- | --- | --- |
| Fundo profundo | `--bg` | `#080c11` |
| Trilha de navegação | `--rail` | `#0b1118` |
| Superfície primária | `--panel` | `#101720` |
| Superfície elevada | `--panel2` | `#141e29` |
| Texto principal | `--ink` | `#e9f0f5` |
| Texto secundário | `--muted-c` | `#91a2ae` |
| Texto discreto | `--quiet` | `#8da0ae` |
| Divisor padrão / forte | `--line` / `--line-hi` | `#263442` / `#3a5060` |
| Ação primária / sucesso | `--mint` | `#6ce5aa` |
| Acento informativo | `--sky` | `#79c8e8` |
| Atenção | `--gold` | `#e9bd71` |
| Categoria auxiliar | `--violet` | `#b39af5` |
| Erro / vencimento crítico | `--rose` | `#ef8a80` |

Os pares suaves de contexto são `--mint-dim: #143326`, `--sky-dim: #142e3b` e `--gold-dim: #362b1d`. Cor não é o único indicador: combine-a com texto, ícone ou estado. Evite branco/preto puros e acentos saturados sem função.

### Tipografia

- Interface e títulos: **IBM Plex Sans**, pesos 400–700.
- Medidas, horas, revisões e pequenos rótulos técnicos: **DM Mono**, pesos 400–500; use numerais tabulares quando comparar valores.
- Títulos devem ser claros e compactos, sem tracking excessivo. Texto de apoio precisa manter contraste e leitura acima de 11 px sempre que possível.
- Fallbacks sem rede: `sans-serif` e `monospace`. A fonte externa é melhoria progressiva, não requisito de funcionamento.

### Espaçamento e densidade

Escala base em múltiplos de 4 px: `--space-1` 4, `--space-2` 8, `--space-3` 12, `--space-4` 16, `--space-5` 20, `--space-6` 24, `--space-8` 32, `--space-10` 40 e `--space-12` 48 px.

- A densidade é informativa, não comprimida: alinhe dados e reduza ornamento antes de reduzir área de interação ou contraste.
- Grupos relacionados usam 8–12 px; painéis distintos usam 16–24 px; mudanças de seção usam 24–32 px.
- **Dashboard:** os quatro KPIs têm a mesma altura, quatro colunas equilibradas, gap de 16 px e padding interno de 20 px. Em tablet estreito, devem formar duas colunas por duas linhas sem perder simetria.
- Preserve respiro entre a próxima ação e listas; a próxima ação tem destaque visual e ações primárias inequívocas. O inspetor tático acompanha o conteúdo quando houver largura útil.
- Alvos interativos devem ter área confortável para toque em tablet (idealmente 40 px ou mais; exceções compactas devem ter alternativa acessível).

### Bordas, elevação e movimento

- Controles: raio de 6 px (`--radius-control`); cartões: 9 px (`--radius-card`); painéis e diálogos maiores: 12 px (`--radius-panel`).
- Use linhas azul-acinzentadas de baixo contraste para agrupar; realce a borda apenas em hover, seleção, foco ou estado.
- Elevação é sutil e escura. Gradientes limitam-se a superfícies de profundidade e não devem competir com conteúdo.
- Movimento é breve e funcional: entrada suave, translação de poucos pixels e feedback de ação. Anime apenas `transform` e `opacity` quando possível; evite movimento contínuo sem significado.
- `prefers-reduced-motion: reduce` desativa ou reduz animações e transições. O conteúdo e a confirmação de estado permanecem compreensíveis sem movimento.

## Componentes e comportamento

- **Ações:** menta sólida para a ação principal do contexto; botão secundário contornado para alternativas; ação terciária para navegação leve. Rótulos descrevem o resultado, não o mecanismo.
- **Cartões e listas:** superfície grafite, borda fina, alinhamento consistente e informação original visível. Links indicam que abrem o registro-fonte; controles de conclusão preservam seu rótulo acessível.
- **KPIs:** quatro métricas simétricas e de altura igual. Valores usam números tabulares; subtítulos podem quebrar linha sem deslocar a hierarquia.
- **Âmbito:** Pessoal e Profissional precisam de estado selecionado perceptível, incluindo indicação semântica (`aria-pressed` ou equivalente) e preservação da escolha.
- **Filtros:** distinguir seleção visual e programática. Não esconder a quantidade nem os resultados aplicados.
- **Inspetor:** contexto complementar e tático — confirmações humanas, agenda e pulso. Não deve se sobrepor ao fluxo principal.
- **Fontes originais:** qualquer resumo, prioridade ou sinal derivado deve manter um caminho claro ao projeto, tarefa ou evento de origem.

## Acessibilidade e foco

- Preservar hierarquia de cabeçalhos, landmarks, nomes acessíveis, `aria-current`/`aria-pressed` apropriados e identificadores de teste existentes.
- Ordem de tabulação segue a ordem visual e lógica. Elementos interativos funcionam por teclado; atalhos não interceptam edição de campos.
- Foco visível usa contorno de 2 px em menta com afastamento, sem depender apenas de cor. Não remover indicação de foco em controles.
- Diálogos prendem o foco, fecham conforme o padrão estabelecido e devolvem foco ao acionador conectado. Mensagens assíncronas anunciam estado sem roubar foco.
- Ícones decorativos são ocultos de leitores de tela quando o texto adjacente já informa sua função. Contraste de texto e controles deve permanecer legível sobre cada superfície.

## Estados do sistema

- **Espera:** skeletons estáveis e rotulados como carregamento; manter a estrutura visual esperada em vez de substituir a página por um spinner.
- **Erro:** texto claro e localizado, papel de alerta e ação de tentar novamente. Não apresentar dados antigos como atualizados sem indicar incerteza.
- **Vazio:** explicar o estado e o próximo passo útil; oferecer ação contextual quando possível. Vazio não é erro.
- **Recibo:** depois de uma ação confirmada, apresentar confirmação breve e rastreável (incluindo revisão quando disponível). Erros de ação usam mensagem de erro, não recibo positivo.
- **Desabilitado:** manter o controle visível com motivo acessível quando a causa não for óbvia; não sugerir que uma ação foi concluída.
