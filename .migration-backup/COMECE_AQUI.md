# Imperador — comece aqui para continuar com outra IA

Atualizado: 2026-12-04. Matheus pediu a pausa do trabalho no Codex por disponibilidade de tokens e a preparação desta passagem. O projeto não foi cancelado. A continuidade por outra IA deve respeitar as autorizações e a sequência já aprovadas; publicação continua dependendo do aceite do pacote específico.

## Ordem de leitura

1. [AGENTS.md](AGENTS.md): limites, preservação, comunicação e regras obrigatórias.
2. [Estado real e retomada](docs/V1.md#passagem-para-outra-ia): ponto de interrupção, evidências, problemas conhecidos, passos imediatos e caminho até produção. É a fonte canônica do estado e da sequência.
3. [Contrato do produto](agent.md) e [arquitetura](<design/v1/Arquitetura.md>): decisões que não podem se perder.
4. [Continuidade funcional](<design/v1/Continuidade funcional.md>) e [Biblioteca/Estudos](<design/v1/Biblioteca e Estudos.md>): cobertura a preservar, mineração da V3 e reconstrução nativa.
5. Instruções `AGENTS.md` da área que será alterada. O [relatório](output/Imperador-V1-visao-geral.md) oferece a visão geral para Matheus.

## Ponto exato de retomada

Atualizado em 04/12/2026, após a retomada pelo Claude Code ([detalhes](docs/V1.md#passagem-para-outra-ia)).

- **Item 1 — Projetos/Tarefas:** concluído e verificado localmente.
- **Item 2 — Biblioteca/Estudos:** fechado e verificado localmente na mesma rodada: check, 187/187 testes, build, 60/60 percursos Chrome, motor no navegador e evolução/restauração 11→14 em cópia. Lacunas preservadas: arquivos privados/PDF/OCR e reflexão Atena.
- **Próximo: Item 3** — calendário unificado, capacidade e Central. Mineração V3 → curadoria → reconstrução nativa.
- **Cadência dos Itens 3 e 4:** durante a frente, só `npm run check` + testes unitários do módulo novo. A bateria pesada (suíte, Chrome, adversariais, concorrência, restauração) roda uma vez ao final de todos os subsistemas.
- **Banco principal:** schema 11, fechado. Não iniciar `npm run dev` com o diretório padrão: as novas frentes trarão evoluções 15+ ainda não provadas. Prévias com dados fictícios em diretório temporário.
- Não existe V1 publicada, conexão operacional Dot ou inferência paga da Atena comprovada.

## Instrução pronta para a próxima IA

> Continue a V1 Oficial do Imperador neste repositório. Leia primeiro AGENTS.md e a seção “Passagem para outra IA” de docs/V1.md. Preserve a base existente e todas as alterações paralelas; não resete o banco nem reconstrua o projeto. Retome a validação interrompida de Biblioteca/Estudos, respeitando a ordem documentada, a segurança do banco e o Motor de Interface. Não altere a V3, não importe seus dados e não publique por autorização histórica. Informe resultados comprovados e limites; não prometa perfeição nem use contagens antigas como prova do código atual.

Este arquivo orienta a entrada; os detalhes técnicos e a lista de publicação permanecem no plano canônico, sem uma segunda fila de trabalho.
