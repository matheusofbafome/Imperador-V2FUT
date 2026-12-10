# Protótipo do sistema de Rotina

Herdar `../AGENTS.md`. Composição: `../../sistemas/rotina/00 Sistema de rotina.md`; ações: `../../modulos/05 Rotina e espiritualidade.md`.

- `GNRoutineSystemInstall(ctx)` instala após `living` e usa `GNStudySystemLogic` para conferir horários compartilhados. Carregar `study/system.js` antes deste arquivo.
- Regra, ocorrência e histórico permanecem únicos. `originalDate`, duração e passos são snapshots da ocorrência; adiamento não recria o dia original.
- Pausa/arquivo retiram apenas futuros pendentes, conservando IDs via `cancelled`. Feito/pulado e hoje já criado permanecem; restauração da regra começa pausada.
- Salvar, retomar, adiar e desfazer revalidam conflitos. Mutação é atômica e desfazer recusa edição posterior.
- Revisão semanal explica denominador e sobreposição de adiados/pendentes. Não produz pontuação moral ou clínica.
- Inspiração é voluntária e demonstrativa, com ocultação local; não importar frases religiosas reais. Saúde pertence a outro plugin.
- Nada de execução com app fechado, rede, persistência ou tarefas compensatórias automáticas.
