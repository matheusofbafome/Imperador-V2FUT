# Biblioteca e Estudos — contrato da V1 Oficial

Atualizado: 2026-12-04. Item 2 da sequência aprovada: **implementado em fonte, validação final interrompida e Codex pausado**. Não reconstruir este ambiente novamente nem marcar concluído por existência de código. Este contrato registra mineração, curadoria e invariantes; estado, falhas, evidências e retomada pertencem a [docs/V1.md](../../docs/V1.md#passagem-para-outra-ia).

## Mineração e decisões

| Capacidade | Fonte examinada | Reconstrução e curadoria |
|---|---|---|
| Biblioteca e lista/leitor | `frontend/src/runtime/knowledge/system.js`, testes `recovery-knowledge` | Busca, filtros, paginação, texto seguro, origem e vínculos; retorno conserva recorte e foco. Reference já existente permanece fonte única. |
| Materiais de estudo | `frontend/src/runtime/study/library.js`, `frontend/src/domain/library.mjs`, testes `v3-study-library` | Matéria, curso, módulo e páginas são contexto pedagógico sobre referenceId; texto não é copiado. Busca por tokens sem acentos, facetas e paginação. |
| Documentos | `knowledge/system.js`, contrato anterior de Conhecimento | Preparado/enviado/recebido/aceito/rejeitado são declarações, com evidência e histórico. Validade vencida pede revisão; não renova nem altera estado. |
| Atualização seletiva | [Fluxo anterior](<../fluxos/Atualizacao seletiva de fontes.md>), `importacao/update.mjs`, testes `source-update` | Pacote selecionado, diferenças por campo, base conhecida/desconhecida, escolhas explícitas, prévia e transação. Não modifica consentimento, execução, vínculos ou estado documental. |
| Matérias e programas | `study/system.js`, `study/programs.js` | Reutilizar entidades V1, vínculos N:M, uma tarefa aberta, pausa/retomada e descanso. Não criar outro gerador. |
| Currículo longo | Contrato `curriculum.mjs` e testes de conteúdo, relato e replanejamento | Conteúdo ordenado com IDs e proveniência; datas originais separadas do planejamento. Relato por atividade não cria horas ou domínio. |
| Atualização editorial | [Fluxo anterior](<../fluxos/Atualizacao versionada de curriculo.md>) e testes `curriculum-content` | Comparação por identidade, proteção do realizado/relatado, ordem relativa preservada, itens novos sem agenda automática, revisão concorrente e recibo único. |
| Sessões e avaliações | `runtime/learning.js`, `study/evaluations.js`, testes `study-evaluations` | Uma execução ativa, pausas fora do tempo, duração medida ou informada identificada, retificação auditável; avaliação com evidência, zero distinto de ausência. |
| Revisões | Revisões manuais anteriores e [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) | Cartões e logs próprios; nota humana, instante e algoritmo/parâmetros persistidos. Próxima revisão calculada não é domínio comprovado nem sessão realizada. |

Há divergência entre as notas anteriores, que dizem que a correção de Biblioteca não foi implementada, e o código examinado, que já contém paginação e retorno. A V1 recupera essa capacidade sem inferir publicação anterior. O [Logseq](https://github.com/logseq/logseq) orienta vínculos e referências de retorno; não incorporamos seu editor/runtime ou seu banco.

PDF físico privado foi encontrado em código com flag desativada por padrão. Upload, armazenamento privado, extração/OCR e sua recuperação permanecem capacidade posterior explícita, sem declarar que o leitor textual os realiza. Reflexão/inspiração contextual permanece no inventário transversal da Atena.

## Superfícies

Conhecimento contém Biblioteca, Documentos e atualização/revisão de fontes. A lista tem busca submetida, filtros compactos, paginação e abertura explícita. Leitor mostra conteúdo, origem e contexto; edição, vínculos, privacidade e histórico ficam sob revelação progressiva. Em janelas menores de PC, o leitor ocupa o conteúdo e oferece retorno ao recorte. Texto extenso quebra e conteúdo importado nunca executa HTML.

Estudos agrupa Agora, Matérias, Planejamento, Histórico e Revisões. Matérias expõem materiais/programas no contexto. Planejamento separa programas graduais, currículo e cronograma; Histórico separa sessões e avaliações. Projetos e Tarefas abrem esses registros pelos mesmos IDs. Ambiente pessoal indisponível no âmbito profissional, sem misturar dados.

As telas usam apenas controles/primitivos do Motor. Novos módulos são carregados por rota. Leituras paginadas próprias evitam inserir currículo, texto extenso e logs no WorkspaceState. Busca, página, item e retorno são preservados; requisição atrasada não substitui outro âmbito ou filtro. Não anunciar recursos futuros por botões sem efeito.

## Identidade e invariantes

- Reference é a fonte canônica; extensão 1:1 adiciona corpo textual, classificação, estado de revisão e metadados documentais. Usa a mesma versão para impedir dois editores concorrentes. Permissão Atena é explícita e separada de privacidade/arquivo.
- Material liga referência e matéria; currículo, sessão, avaliação e cartão referenciam os mesmos IDs. Backlinks são derivados, sem cópias editáveis de origem. Exclusão precisa tratar dependências; arquivo preserva evidências.
- Documento tem histórico de declarações com evidência. Abrir, importar ou ler não produz “enviado”, “aceito”, realização ou renovação.
- Currículo conserva ordem, título, espécie, páginas, fonte e identidade das atividades. `unknown`, `not_done`, `partial` e `done` são estados distintos. Relato parcial conserva partes realizadas e pendentes; correção não apaga a evidência original.
- Bloco de estudo é programação, com data/duração explícitas. Replanejar só pendências usa prévia, versões, conflitos e descanso; não move realização nem prazo externo. Desfazer recusa alterações posteriores. Capacidade transversal completa pertence ao Item 3.
- Sessão conserva uma identidade, autoria e modo de medição próprios, mesmo vinculada a vários contextos. Pausa não conta; encerrar exige confirmação e não conclui tarefa/projeto. Recuperação não presume estudo durante indisponibilidade. Correção preserva histórico e exige motivo.
- Avaliação registra evidência e resultado declarado; nota opcional e nota zero diferem. Não derivar domínio de horas, checklist ou FSRS.
- FSRS roda no servidor com dependência fixada e configuração identificada. Estado de memória não vem do cliente. Registrar revisão exige resposta humana informada; log e próxima data são persistidos juntos. Descanso conserva vencimento calculado e adia a apresentação para dia útil; não fabrica revisão nem dívida.
- Fontes e currículo têm atualização editorial separada de execução. Prévia somente lê; confirmação revalida conteúdo/versões na transação. Conteúdo já aplicado é identificado; resposta perdida recupera a mesma operação. Não ler pastas, seguir links ou sincronizar o cofre automaticamente.

## Engenharia e aceite

Domínio puro tipado; extensões SQL próprias da V1; executor comum conserva source atribuído no servidor, dono/âmbito, versões, recibos e auditoria. API semântica do Dot tem paridade das operações. Novas leituras passam pela fila transacional autenticada; resultados paginados não revelam outro proprietário/âmbito.

Estados: carregando, vazio real, filtro vazio, indisponível, arquivado, conflito com rascunho preservado, confirmação incerta/recuperação, sessão ativa/pausada, currículo parcialmente realizado, revisão de fontes sem base anterior. Confirmação depende do recibo.

Aceite exige testes próprios de domínio/API para fonte única, isolamento, textos/URLs seguros, atualização seletiva, idempotência, concorrência, proteção de conteúdo realizado, replanejamento/Desfazer, sessões sem dupla contagem, avaliações e revisão reproduzível. Percursos Chrome com dados fictícios verificam lista/leitor/retorno, criação/manutenção, erro/recuperação e teclado/Axe/geometria em 1440/960/720. Banco populado da própria V1 deve evoluir em cópia preservando conteúdo anterior antes de atualizar a prévia. Testes locais não certificam hospedagem ou acessibilidade manual completa.
