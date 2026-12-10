# Manutenção do núcleo — V1 Oficial

Atualizado: 2026-12-03. Fluxo local autorizado pela continuação da V1; estado e provas em [docs/V1.md](../../docs/V1.md). Usa as operações já existentes, sem criar um segundo domínio nem conectar serviços externos.

## Percurso e controles

O detalhe de Projeto/Tarefa oferece “Gerenciar”. Cada registro de progresso oferece “Corrigir registro”. A manutenção ocupa uma página própria, com contexto, uma ação por vez, campos do Motor de Interface e retorno ao registro de origem. O seletor de ação navega entre operações; não executa escrita. Trocar de ação, sair ou mudar de contexto protege o rascunho pelo mesmo diálogo existente.

| Registro | Ações | Campos e efeito |
|---|---|---|
| Projeto | Editar, ordenar, excluir | Nome (120), resultado esperado (2000); posição numérica na lista de projetos do contexto. Exclusão exige resolver todas as tarefas vinculadas, inclusive concluídas; não há cascata silenciosa. |
| Tarefa | Editar, mover, ordenar, reabrir, excluir | Título (180), projeto de destino do mesmo contexto ou Sem projeto, com posição numérica na coleção escolhida. Movimento conserva identidade e histórico. Reabrir exige tarefa concluída e conserva o histórico anterior. Exclusão retira tarefa e seus registros da consulta; eventos mínimos permanecem. |
| Progresso | Corrigir, excluir | Tipo avanço/conclusão e texto (2000); avanço exige texto. Correção mantém ID e data original, registra nova origem/versão e pode recalcular a situação da tarefa. Excluir mantém a tarefa e recalcula a situação conforme as regras existentes. |

Ordenação usa posições absolutas da lista consultada, não representa prioridade nem garante uma relação fixa com um vizinho se houver outra edição concorrente. A interface mostra o recorte/projeto e conserva as escolhas após erro; o servidor valida posição e versão.

## Confirmação e recuperação

- Edição começa com cópia da versão lida. Dados atualizados em outra aba não sobrescrevem campos digitados. A tela mostra os valores atuais e exige revisão explícita antes de reutilizar a versão nova.
- Registro removido enquanto aberto mantém o rascunho copiável e impede envio. Campos inválidos não geram comando; estado ocupado impede duplo envio.
- Exclusão apresenta o efeito real e pede confirmação no DialogModal do motor. Cancelar/Escape retorna ao acionador sem escrever; não há uma fila de aprovação nem restrição exclusiva para agentes.
- Toda operação passa pelo mesmo `save`/executor com versão e idempotência. Resposta perdida conserva comando e destino local permitido, inclusive após recarga. Recuperar retorna ao projeto/tarefa/lista correto, nunca trata ID de progresso ou de projeto como ID de tarefa.
- Reenvio definitivamente rejeitado por conflito de versão, vínculo ou estado libera a edição e conserva rascunho. Resultado ainda incerto não é descartado nem reenviado com uma nova identidade.
- A origem continua atribuída no servidor. Nenhum controle pode fabricar prova do tour; correções/exclusões reconciliam o guia já existente.

## Aceite

Percursos reais em banco temporário: edição → recarga; mudança de projeto com IDs/histórico preservados; ordenação; reabertura; correção/exclusão de progresso e situação recalculada; projeto com vínculo protegido; cancelamento/exclusão confirmada; conflito entre abas; remoção externa com rascunho; resposta perdida/recarga/replay de edição e exclusão; contexto pessoal/profissional; teclado, foco, contraste e janelas PC. Nenhuma operação de teste usa o banco de Matheus. O núcleo via UI não comprova sessão cloud Dot, demais domínios ou produção.
