# Protótipo do sistema de Estudos

Herdar `../AGENTS.md`. Composição: `../../sistemas/estudos/00 Sistema de estudos.md`; campos e ações: `../../modulos/07 Estudos.md`.

- `system.js` instala `GNStudySystemInstall(ctx)` após `learning`; reaproveita o cronômetro e as entidades existentes. `styles.css` só estiliza Estudos.
- Matéria, bloco, sessão, revisão e material têm identidades distintas. Vínculos múltiplos com projetos nunca multiplicam tempo.
- O domínio local verifica estudo, rotina materializada/projetada, tarefas e blocos do contexto pessoal. Limites coincidentes são permitidos; datas impossíveis e meia-noite são rejeitadas.
- Retirar plano marca `cancelled`; arquivar matéria conserva planos e sessões. Restaurar matéria não reativa séries silenciosamente.
- Sessão ativa impede mudanças incompatíveis no cronograma. Pausas ficam fora do tempo realizado; sessão manual é duração declarada.
- Materiais são referências/anotações locais, sem abrir serviços, importar conteúdo privado ou simular RemNote. Revisão encerrada permanece consultável.
- Preservar isolamento de contexto, bloqueio offline, dados fictícios e ausência de persistência. Não alterar Saúde nem instalar serviços.
