# Motor de Onboarding da Atena — V1 Oficial

Atualizado: 2026-12-03. Guia interativo implementado na aplicação local. Evidências e limites de entrega ficam em [docs/V1.md](../../docs/V1.md).

## Percurso real

O convite da Home oferece “Começar com a Atena” e “Agora não”. A barra superior permite retomar ou rever o guia. Nada é criado por abrir a tela. Não há formulário de demonstração, cópia de exemplos nem salvamento automático.

A criação do projeto tem um percurso condicional, sem limite de três etapas: objetivo e escolhas → organização, relações, estrutura, Estudos, primeiras ações e referências selecionadas → revisão final. A orientação acompanha os controles realmente montados; `project.form.submit` existe somente na confirmação final. Avançar ou voltar no rascunho não comprova salvamento. A preparação inteira é gravada por `project.prepare`, com um recibo e um mapa de identidades. Quando o conjunto contém uma primeira tarefa elegível, o mesmo recibo humano comprova projeto e tarefa vinculada; a Atena conduz ao registro de progresso sem pedir outra tarefa. Sem tarefa elegível no conjunto, o guia mantém a criação vinculada como etapa seguinte. Um alvo desmontado nunca é usado como âncora.

| Passo | Alvos reais | Evidência necessária |
|---|---|---|
| 1 · Boas-vindas | `projects.create`, portal e ambientes | Início explícito do guia confirmado no servidor; clique no link real de criação. |
| 2 · Projeto | `project.form.name`, `project.form.outcome`, `project.form.submit` | Recibo humano `project.create` ou `project.prepare`, ID e âmbito confirmados. |
| 3 · Tarefa vinculada | `project.tasks.create`, `task.form.title`, `task.form.project`, `task.form.submit` | Recibo humano `task.create` ligado ao projeto ou `preparation.firstTaskId` validado no recibo humano do conjunto. |
| 4 · Progresso e painel | `task.progress.note`, `task.progress.action`, `task.complete.action`, `dashboard.project-progress` | Progresso/conclusão humano confirmado, registros válidos, revisão atualizada exibida na Home e encerramento explícito. |

Um avanço parcial verdadeiro é suficiente. O guia nunca inventa execução, minutos, datas ou conclusão para chegar ao final. Concluir o percurso não conclui o projeto. Rever depois usa os registros existentes e preserva `completedAt`, sem cadastrar cópias.

## Responsabilidades implementadas

| Fonte | Responsabilidade |
|---|---|
| `apps/web/src/onboarding/Onboarding.tsx` | Convite, quatro passos, navegação explícita, pausa/retomada, revisão e recuperação da mesma operação. |
| `apps/web/src/onboarding/targets.tsx` e `tour-targets.ts` | Catálogo tipado e registro de referências React; alvo conectado, visível, habilitado e único. |
| `packages/interface-engine/src/AtenaGuide.tsx` | Apresentação sem regra de negócio, descrição acessível, destaque e Floating UI. |
| `apps/api/src/onboarding.ts` | Estado por proprietário/âmbito/versão e prova por recibos canônicos. |
| `database/002_dot_onboarding.sql` | Evolução apenas do banco novo V1, preservando registros anteriores dessa fundação. |

O engine não consulta projetos, API ou banco. O guia usa os formulários normais e o mesmo executor transacional. `data-tour-id` não é autorização nem prova de salvamento. A IA não fornece seletores ou JavaScript.

## Estados e persistência

`not_started`, `in_progress`, `paused`, `completed` são estados duráveis. “Agora não” grava a preferência de convite sem marcar conclusão. O banco contém `onboarding_runs` e `onboarding_action_receipts`; as etapas são derivadas dos recibos de domínio com `guideRunId`, sem uma segunda cópia editável do progresso.

```mermaid
stateDiagram-v2
  [*] --> not_started
  not_started --> in_progress: Iniciar confirmado
  in_progress --> paused: Pausar / Esc
  paused --> in_progress: Retomar e revalidar
  in_progress --> completed: recibos validos + painel atualizado + encerrar
```

- `GET /api/onboarding` é somente leitura. Busca os recibos persistidos para reconstruir o percurso, inclusive quando a gravação ocorreu e a resposta se perdeu.
- `POST /api/onboarding/actions` exige sessão humana, CSRF, UUID de operação e revisão esperada. Repetir a mesma operação retorna o resultado original; trocar o conteúdo gera conflito.
- O formulário inclui o ID do percurso apenas quando o guia está ativo na rota correspondente. Pausar retira essa associação de novos comandos. Uma escrita já enviada conserva sua identidade original.
- O servidor valida proprietário, âmbito, projeto/tarefa, origem humana e atividade ainda válida. Dot pode operar registros livremente, mas `source=dot` não cumpre passos humanos. Correção por Dot, exclusão ou movimento incompatível invalida a prova corrente sem apagar as identidades originais do percurso.
- `finish` exige revisão observada suficiente e não futura. Uma marcação local `done` ou um clique isolado não conclui o guia.
- Alterações do próprio guia pendentes ficam temporariamente em `sessionStorage` com a mesma operação. Após recarga ou resposta incerta, “Conferir guia” recupera/reenvia esse pedido sem duplicá-lo. Registros e conclusão continuam autoritativos no banco.
- Estado é relido ao recuperar foco e após nova revisão do workspace; conflitos entre abas exigem releitura. Não há transição silenciosa entre âmbitos.
- Registro removido ou vínculo alterado mostra recuperação explícita e permite pausar. Não recriar automaticamente. Uma substituição consciente de registros de um percurso interrompido exige evolução própria; não está implementada como atalho.

## Ancoragem e ergonomia

Referências são registradas/desregistradas com a montagem React. Duplicação, ausência, desabilitação ou ocultação do alvo impedem o destaque; a interface permite localizar novamente ou pausar. Não selecionar o primeiro elemento por texto, classe, posição ou coordenada fixa.

Floating UI calcula posicionamento, colisão e atualização por scroll/resize. A geometria aceita somente coordenadas finitas no adaptador revisado do motor. Sem espaço, com zoom ou em janela de 960 px, a ajuda fica no fluxo da página. Durante preenchimento e registro, a apresentação permanece no fluxo para não mover o botão entre o foco e o clique. O painel da Home é trazido à vista para acompanhar o resultado.

O percurso inicial usa **orientação livre**: destaque e `aria-describedby`, sem impedir a navegação normal e sem roubar o foco dos campos. Fora da rota do passo, oferece retorno explícito. Não existe alegação de bloqueio modal do tour nesta entrega. Se uma etapa futura exigir restrição, alvo, campos relacionados e saída precisam compartilhar o mesmo escopo acessível; nunca ocultar um ancestral do controle necessário.

`Esc` pausa, preservando o rascunho e retirando a decoração do alvo. Se um SelectField ou DialogModal estiver aberto, esse controle recebe Escape primeiro. A solicitação de pausa durante uma confirmação em curso permanece válida e é persistida assim que a operação anterior se resolve. Todos os controles usam o motor, incluindo foco visível, movimento reduzido e estados de erro/espera.

## Atena e limites

As orientações atuais são textos locais versionados. O guia funciona sem chamada paga de IA, com fatos confirmados no servidor. Isso não comprova assistência generativa ou conversa OpenAI integrada na V1. Quando essa camada for implementada, sugestões não substituirão rascunhos nem salvarão fatos por inferência.

Testes cobrem o percurso real, validação recusada, resposta perdida, retomada, rascunhos, revisão sem duplicar, duas abas e separação da autoria do Dot. A matriz e as contagens verificadas pertencem a docs/V1.md; acessibilidade automatizada não equivale a uma avaliação manual com leitor de tela.

Referências técnicas: [Floating UI React](https://floating-ui.com/docs/react), [atualização da âncora](https://floating-ui.com/docs/autoupdate) e [padrão de diálogo modal](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/).
