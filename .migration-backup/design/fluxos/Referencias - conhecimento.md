# Referências funcionais — conhecimento

Atualizado: 2026-11-24. Referência para biblioteca e integridade de dados. Não substitui o editor Obsidian nem propõe sincronizar todo o cofre com outro serviço.

| Fonte primária | Comportamento observado | Adaptação própria |
|---|---|---|
| [Joplin — aplicações](https://joplinapp.org/help/apps/) | Organiza notas em cadernos e distingue conteúdo local de sincronização. | Biblioteca com coleções/filtros; ter cópia não significa fonte atualizada. |
| [Joplin — importação/exportação](https://joplinapp.org/help/apps/import_export/) | Importa conteúdo/metadados; formato pode limitar formatação ou vínculos. JEX permite exportação reimportável com metadados. | Prévia, identidade estável, conflitos explícitos e teste de exportar/restaurar. |
| [Joplin — licença](https://github.com/laurent22/joplin/blob/dev/LICENSE) | AGPL-3.0-or-later como regra, exceções por diretório e regras próprias para logos/ícones. | Referência aberta; eventual reutilização requer verificar arquivo/versão/licença. |

## Três prioridades

1. **Encontrar e abrir a origem.** Busca por nome/trecho, coleção/etiqueta, tipo/estado; fonte informa origem e versão conhecida. Distinguir conteúdo selecionado de mera referência.
2. **Vincular uma vez, usar em vários contextos.** Projeto, tarefa e matéria apontam para o mesmo ID. Remover um vínculo não exclui a fonte dos demais.
3. **Importar e atualizar com integridade.** Seleção/prévia, repetição/alteração/conflito explícitos; nota antiga não sobrescreve mudança operacional humana.

Módulos próprios em [[../sistemas/conhecimento/00 Sistema de conhecimento]] e controles em [[../modulos/06 Conhecimento e documentos]]. Esta nota reúne somente referências e critérios.

| ID | Critério mínimo verificável |
|---|---|
| CONREF01 | Criar referência começa com título/origem; texto, etiquetas e vínculos são progressivos. URL não implica baixar anexo nem acessar conta. |
| CONREF02 | Coleção/etiqueta organiza; âmbito restringe dados e não é etiqueta livremente removível. |
| CONREF03 | Origem/versão/hash aparecem quando conhecidos; falta de verificação não recebe selo Atualizado. |
| CONREF04 | Fonte vinculada a dois projetos conserva ID único; busca/contagem não dobram conteúdo. |
| CONREF05 | Remover relação preserva fonte/demais relações; arquivar conserva histórico. |
| CONREF06 | Prévia mostra trechos, entidades derivadas e campos sugeridos; sem evidência não há prazo confirmado. |
| CONREF07 | Mesma chave/versão importa uma vez. Fonte alterada abre revisão; edição humana posterior não é apagada. |
| CONREF08 | Link ambíguo/alvo ausente fica pendente; título parecido não autoriza inventar resolução. |
| CONREF09 | Documento distingue importado, revisado, enviado e aceito. Copiar não comprova envio, validade ou aprovação. |
| CONREF10 | Exportação contém schema/IDs/vínculos; restauração valida e expõe conflitos. JSON baixado sozinho não comprova recuperação. |
| CONREF11 | Texto importado não executa comandos, altera políticas ou amplia acesso da IA. Contexto usa apenas trechos autorizados. |
| CONREF12 | Vazio, origem indisponível, formato incompatível e conflito oferecem ação clara sem alegar leitura/importação inexistente. |

## Percurso de avaliação

- Criar fonte sintética; vincular a projeto e matéria; abrir por ambos e conferir mesmo ID/conteúdo.
- Editar título e buscar; retirar um vínculo conservando o outro.
- Revisar prévia da importação selecionada; aplicar e repetir sem duplicar.
- Alterar fonte e campo operacional derivado; mostrar conflito em vez de sobrescrever.
- Exportar recorte fictício e restaurar em estado limpo; conferir origem, identidades, relações e arquivo.
- Origem ausente/ambígua permanece pendente, sem criação de fatos ou prazos.

Só marcar esses passos como disponíveis após execução no fluxo real. Importação simulada do protótipo não comprova upload, parsing, Storage ou acesso ao Obsidian. Estado da V1 em [[../../docs/PRIMEIRA_VERSAO]].

## Reutilização e fonte operacional

Nenhum código do Joplin foi copiado e seu servidor não foi adotado. Considerar biblioteca apenas para função concreta, com licença/comportamento verificáveis. Não transplantar produto inteiro como solução automática de permissões e referências.

O Obsidian conserva contexto editorial; após migração selecionada, tarefas/operações vivem no banco. Não manter dois registros operacionais editáveis. Preservar XP, lista legível e detalhe progressivo em [[../visual/Sistema visual]].
