# Função: notificações

Herdar as instruções do frontend. Contrato: `design/modulos/10 Notificacoes.md`; aparência: `design/visual/Sistema visual.md`.

- Avisos proativos pertencem ao shell e funcionam em qualquer módulo; central e pop-up compartilham ocorrência/ID. Nenhuma fila independente por tela.
- Usar o componente comum: aviso normal não modal, sem roubar foco; URGENTE com fundo vermelho claro, texto quase preto, rótulo e borda/ícone vermelhos.
- Alerta temporal urgente exige prazo rígido confirmado com instante e janela configurada, não apenas prioridade manual. Data civil sem hora não ganha vencimento inventado.
- Primeira versão: inclusive URGENTE é pop-up não modal, com role alert sem autofoco nem foco contido; comum usa anúncio discreto. Um por ocorrência elegível, com Abrir/Adiar/Dispensar. Preservar rascunho/foco e não empilhar diálogos; Abrir usa editor existente.
- Abrir navega ao tipo/ID exatos; adiar altera aviso, nunca prazo; dispensar não conclui alvo. Recolher não significa dispensar.
- Leitura, apresentação, agendamento, tentativa e entrega são estados distintos. Trocar módulo/atualizar render não reapresenta aviso nem reenvia.
- `lastPresentedVersion`/`lastPresentedAt` persistem a apresentação do pop-up na mesma entidade, sem marcar leitura. Adiar incrementa `presentation` e permite uma nova apresentação no instante escolhido. Avisos legados já lidos não reaparecem; preservar apenas o adiamento legado ainda futuro. A versão de apresentação não depende da disponibilidade da IA para mostrar um aviso existente.
- Central não repete `reason` quando já é o `body`. Marcar visíveis como lidas respeita filtro, âmbito e autorização da fonte; não altera avisos ocultos.
- Silêncio vale entre módulos; exceção urgente explicitamente configurada, inicialmente desligada. Retorno após ausência agrupa avisos, sem avalanche.
- Som opcional, desligado por padrão, ativação/teste por gesto no controle próprio. Tratar bloqueio de autoplay; falha de som preserva aviso visual.
- Não solicitar permissão de notificação do SO ao abrir app, mudar tela ou ativar som. Canal externo futuro tem autorização, compatibilidade e evidência de entrega próprias.
- Timer no protótipo só demonstra a página ativa; voltar à aba reavalia regras. Não afirmar funcionamento com aba fechada, persistência ou entrega externa.
- Produção consome ocorrências persistidas do backend e concilia versões/sessões; Realtime não substitui agendamento determinístico.
- Avisos consultivos da Atena usam `origin:Atena` e `insight` com origem tipada, referências e versões. Não são prazos urgentes. Pop-up, central, dispensa e adiamento usam a mesma entidade; abrir exige fonte atual/autorizada e preserva edição ou medição. Revogar contexto financeiro/saúde ou fonte esconde o aviso correspondente até nova análise autorizada. Análises e avisos não alteram valores, sintomas, status de tarefas ou agenda por inferência.
- A autorização de leitura aceita `contextAccess:all_app` para referências do âmbito atual, inclusive finanças, saúde pessoal e fontes. Voltar a `selected` reativa as restrições seletivas preservadas. Leitura completa não ignora versão, arquivo/exclusão, contexto, preferência global desativada ou automação do âmbito desativada; não concede autoridade para executar ações.
- Texto sensível fica genérico fora do contexto autorizado; abrir outro âmbito exige navegação explícita. Origem arquivada/excluída ou versão alterada não permite apresentar nem abrir seu aviso antigo; arquivar não modifica a data original do prazo nem significa concluir a tarefa.
- Aceite: aviso em outro módulo, dedup após navegação, aviso sem roubar foco ou perder rascunho, silêncio, adiar preservando prazo e visual preservado quando som/modelo falham. Fixtures sintéticas; sem chamada paga nesta preparação.
