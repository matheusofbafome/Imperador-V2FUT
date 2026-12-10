# Subsistema de Conhecimento — protótipo

Herdar `../AGENTS.md`. Fonte de desenho: `../../sistemas/conhecimento/00 Sistema de conhecimento.md`.

- Biblioteca, documentos, seleção de importação fictícia e revisão usam a mesma coleção `state.sources`.
- Acrescentar IDs estáveis sem reordenar a coleção; preservar índices legados em `project.sourceIds`.
- Documento preparado, enviado, recebido e aceito são estados declarados separadamente da importação. Nenhuma ação do módulo envia arquivos.
- Importação usa catálogo sintético embutido, seleção explícita, prévia versionada e chave de origem por âmbito. Conflito nunca sobrescreve silenciosamente uma edição.
- Sem leitura de arquivos, upload, busca no cofre, download remoto, editor Obsidian ou API. Validar âmbito, offline e alterações posteriores em todos os handlers.
