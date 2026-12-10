# V1 Oficial do Imperador

**Estado em 04/12/2026: Codex pausado a pedido de Matheus para continuidade por outra IA.** Projetos/Tarefas possuem base verificada localmente; Biblioteca/Estudos estão implementados em fonte com validação final interrompida. A V1 não está publicada.

Comece por [COMECE_AQUI.md](COMECE_AQUI.md) e pela [passagem técnica](docs/V1.md#passagem-para-outra-ia). Ela registra o erro atual de checagem, provas parciais, próximos passos e proteção do banco antes de abrir o código novo. Não reiniciar os ambientes já implementados.

- [Plano, estado e condições para publicar](docs/V1.md)
- [Relatório completo](output/Imperador-V1-visao-geral.md)
- [Contrato do produto](agent.md) · [Instruções para agentes](AGENTS.md)
- [Arquitetura nativa](<design/v1/Arquitetura.md>) · [Continuidade funcional](<design/v1/Continuidade funcional.md>)
- [Biblioteca/Estudos](<design/v1/Biblioteca e Estudos.md>) · [Onboarding](<design/v1/Onboarding Atena.md>) · [Sistema visual](<design/v1/Sistema visual.md>)
- [Execução local e limites](v1/README.md) · [Design](<design/00 Inicio.md>)

A V1 é nativa em React/TypeScript, com Motor de Interface e banco próprio. A V4 e a migração V3 foram encerradas. `frontend/`, `backend/`, `contratos/` e `design/estudio-v4/` conservam referências anteriores; a V1 não importa seus módulos nem compartilha a fonte operacional. Candidatos selados permanecem imutáveis.

PC apenas; OpenAI é o único provedor escolhido, com teto total compartilhado de US$ 20/mês. Conexão operacional Dot, inferência paga Atena, contas, importações e publicação não são ativadas por esta passagem. Histórico: [V3](docs/V3.md), [V4 encerrada](docs/V4.md) e [contrato anterior](<docs/referencia/Contrato anterior.md>).
