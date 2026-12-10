<!-- imperador-v1-handoff:start -->
> **Passagem vigente — 04/12/2026.** Codex pausado a pedido de Matheus para continuidade por outra IA. Área ativa da V1 Oficial. Identidade visual aprovada preservada; controles fechados e trava visual obrigatórios. Não abrir nova rodada de redesign. Ler [estado real, retomada e critérios de publicação](../../../docs/V1.md#passagem-para-outra-ia) antes de agir; essa fonte prevalece sobre estados anteriores.
<!-- imperador-v1-handoff:end -->

# Motor de Interface da V1 Oficial

Herdar ../../AGENTS.md e design/v1/Sistema visual.md a partir da raiz. Fundação, ciclo local e extensão do guia interativo/controles do motor estão autorizados na etapa vigente. Sem publicação por inferência.

Fonte canônica dos tokens, primitivos e componentes React/TypeScript nativos da V1. Sem dependência de runtime, presenters, código ou banco anteriores. Sem regras de negócio, rede ou persistência operacional.

- Cores somente nos tokens; densidade, números tabulares, estados acessíveis e movimento reduzido são contratos do pacote.
- Aplicações consomem controles de `./controls`; tags nativas de formulário, atalhos por `role`, import Radix direto e tipos de TextField que simulam outros controles são bloqueados pelo build.
- Não abrir propriedades `style`/`className` nos controles. Atributos nativos aceitos são tipados e repassados explicitamente. `Button asChild` permite links e impede ações do filho quando desabilitado.
- `AtenaGuide` é orientação livre. Não conclui passos, não salva dados e não implementa modalidade restrita. Foco, pausa e associação temporária ao alvo não substituem recibos do domínio.
- Única adaptação de geometria: `floating-geometry.ts`, coordenadas x/y finitas. A trava AST autoriza apenas essas propriedades no arquivo canônico; nenhuma exceção global de estilo.
- Select e Dialog isolam o restante da página com `inert` nativo por efeito controlado por `open` e nó conectado. Limpar antes de devolver foco, preservar estado prévio e testar portais aninhados. Não combinar os contadores compartilhados de `inertOthers` e `hideOthers` da biblioteca.
- `tests/browser-check.mjs` mantém a prova isolada e cria/remove somente fixtures temporárias do pacote. A suíte da aplicação continua responsável pelo fluxo de negócio real.
