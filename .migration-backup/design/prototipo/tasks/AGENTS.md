# Subsistema de Tarefas — protótipo

Herdar `../AGENTS.md`, `../../AGENTS.md` e a raiz. Esta área implementa somente a simulação local de Tarefas; dados fictícios em memória, sem chamadas externas.

- `domain.js`: identidade, escopo, validações, dependências, subtarefas, operações e reversão. Fonte operacional continua `state.tasks`; nunca manter cópia editável em cada tela.
- `editor.js`: captura/detalhe/edição comuns por task_id, incluindo todos os pontos de entrada anteriores.
- `system.js` e `styles.css`: Central, Entrada, Execução, Agenda, Acompanhamentos, Revisão e Automação, preservando Luna/XP e acessibilidade.
- `automation.js`: políticas e processamento local por regras, evidência, ações internas, deduplicação e histórico; explicitar ausência de OpenAI conectada.
- Projetos é subsistema independente. Aqui só há referências e tarefas vinculadas; não editar objetivos, marcos, orçamento ou progresso de projeto.
- Estudos, finanças, saúde, rotina e conhecimento conservam seus registros e regras. Consultar disponibilidade e abrir origens; não copiar operações para Tarefas.
- Preservar âmbito pessoal/profissional, prioridade humana, prazos confirmados, compromissos protegidos e edições posteriores. Subtarefas e dependências não formam ciclos; conclusão nunca se propaga por inferência.
- Operações em lote são identificáveis, validadas antes de gravar e reversíveis sem apagar alterações posteriores. Planejar, concluir, cancelar e arquivar são atos distintos.
- Validar domínio, integração dos handlers, navegador e adaptação móvel antes de declarar o fluxo demonstrado.
