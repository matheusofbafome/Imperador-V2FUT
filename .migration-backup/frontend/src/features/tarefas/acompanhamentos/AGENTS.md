# Acompanhamentos

Herdar `../AGENTS.md`. Fonte funcional canônica: `design/fluxos/Acompanhamentos e plano do dia.md` na raiz.

- Assunto acompanhado, resultado esperado e verificação são entidades distintas. A data esperada da resposta não se torna prazo rígido da verificação.
- Exibir intervalo, próxima verificação, origem, estado e a única tarefa aberta. Não expandir uma fila de ocorrências futuras.
- Concluir uma verificação no detalhe, no quadro ou em Hoje deve produzir o mesmo resultado: registrar a consulta e calcular a próxima data, sem presumir resposta recebida.
- Resolver encerra o acompanhamento; pausar, adiar e dispensar aviso têm efeitos distintos. Preservar identidade e histórico da ocorrência.
- Impedir que reabrir uma verificação antiga crie duas ações abertas. Cancelar ou arquivar não é verificar.
- Explicar adiamentos por capacidade e permitir ajuste. Autonomia e intervalo são configuráveis. A regra é determinística, mas novas verificações automáticas dependem da disponibilidade autenticada da Atena; conclusão, edição e reconciliação de registros existentes continuam disponíveis.
- A simulação de outro dia deve estar identificada. Persistência, agendador e concorrência só estarão garantidos após implementação no backend.
