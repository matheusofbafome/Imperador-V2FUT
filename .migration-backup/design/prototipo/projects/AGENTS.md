# Subsistema de Projetos — protótipo

Herdar `../AGENTS.md`. `system.js` mantém o portfólio, resultado, critérios, etapas, marcos, relações, referências e revisão. Fonte de desenho: `../../sistemas/projetos/00 Sistema de projetos.md`.

- Usar os objetos de `projects`, `state.tasks`, `state.milestones` e `state.relations` existentes, sem cópias operacionais.
- Editar tarefa pelo editor comum. Arquivar ou concluir projeto nunca conclui tarefas, marcos, títulos financeiros ou sessões.
- Conclusão exige confirmação dos critérios e reconhecimento explícito das pendências atuais; rejeitar formulário desatualizado.
- `sourceIds` preserva os índices legados de `state.sources`; Conhecimento acrescenta IDs estáveis sem reordenar a coleção.
- Escopo, estado offline, ciclos e versões são validados também nos handlers. Dados apenas fictícios em memória.
