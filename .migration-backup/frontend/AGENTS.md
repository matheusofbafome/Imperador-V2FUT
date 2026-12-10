# Frontend

Herdar `../AGENTS.md`; produto em `../agent.md`; visual em `../design/`.

- Produção V1: TypeScript e Vite, com runtime DOM modular para preservar os fluxos XP validados. A decisão evita uma camada React sobre os mesmos controles; não duplica entidades. Hospedagem estática na Vercel; raiz de deploy nesta pasta e saída `dist/`.
- Responsável por navegação, sessão, formulários, consultas, cache, estados de UI e acessibilidade. Regras de autorização e ações privilegiadas pertencem ao backend.
- Features ficam em `src/features/`, cada qual com seu `AGENTS.md`. Componentes comuns não devem conter regras específicas do piloto.
- A marca do aplicativo reutiliza `src/assets/atena.png` na entrada, barra de título, visão minimizada e favicon. O Vite resolve o mesmo asset no HTML de entrada e nos imports; o shell importado como texto recebe a URL compilada em `launch.ts`. Não apontar imagens do shell para caminhos de desenvolvimento. Imagens adjacentes ao nome do aplicativo são decorativas para leitores de tela.
- Consumir contratos compartilhados; uma tarefa tem um único ID, independentemente da tela. Atualizar consultas após mutações e reconexão.
- Separar carregando, vazio, sem permissão, erro, dados antigos e indisponibilidade. Falha da Atena suspende novas automações, preservando consulta, salvamento manual e exportação.
- Nunca importar `../Obsidian`, `../private`, variáveis secretas ou arquivos pessoais no bundle. Somente URL e chave pública apropriada do Supabase podem ser públicas, com RLS efetiva.
- Não colocar OpenAI no navegador. Não considerar ocultar um botão uma regra de acesso.
- Usar fixtures sintéticas. Validar fluxo principal, navegação por teclado e layout móvel; ampliar testes conforme o comportamento implementado.
- Atualização visual via Realtime não comprova entrega de push nem funcionamento offline. Não prometer nenhum dos dois antes de implementação/teste.

## Implementação de produção

- `src/main.ts` controla sessão e entrada; só monta o runtime após `getUser` e bootstrap autorizado pelo backend.
- `src/api.ts` usa apenas URL/chave pública e token da sessão. Não expor email do proprietário em assets nem permitir cadastro público.
- `src/data/` traduz entidades versionadas em visões do runtime. `src/coordinator.ts` envia lotes CAS, confirma sucesso após recibo e restaura dados confirmados quando o servidor rejeita.
- `src/runtime/` é a cópia de produção dos componentes próprios. Não importar o protótipo, o cofre ou `private/` durante build. A demonstração em `design/prototipo/` permanece independente.
- Financeiro envia intenções tipadas; o frontend não grava movimentos/saldos como fatos autoritativos. Fonte, âmbito e versões são validados no servidor.
- Alterações automáticas e preferências passam pela mesma persistência. Sem conexão, consulta apenas; não há fila offline silenciosa.
- Fixtures sintéticas pertencem a testes. Estado inicial de produção vem vazio ou dos registros selecionados importados pelo backend.
- Receber alterações do backend ao retornar à página e a cada dois minutos enquanto visível. Não redesenhar formulário com rascunho, diálogo aberto ou cronômetro ativo; revalidar depois da resposta para preservar digitação iniciada durante a consulta. Isso é atualização periódica, não Realtime ou prova de entrega de avisos externos.
- Configurações distingue IA OpenAI pendente de automação determinística de Estudos. Mostrar automação ativa somente com diagnóstico autenticado de execução recente; configuração ou implantação isoladas não bastam.
- Decisão atual de disponibilidade: Atena indisponível, consumo incerto ou saldo esgotado suspendem novas automações, inclusive regras locais. `capabilities.automationAvailability` é diagnóstico autenticado por âmbito, válido por até 180 segundos; ausência ou expiração bloqueiam a geração. Não usar `bridge.paused` para essa política: salvar manualmente, revisar explicitamente, consultar, exportar, medir tempo, desfazer e apresentar avisos existentes permanecem disponíveis.
- Geração local em segundo plano passa por `ctx.runAutomation`/`bridge.runAutomation` em lote exclusivo com `automation:true`, sem absorver alterações manuais, rascunhos ou medições. O backend revalida o lote; recibo e identidade são preservados na retentativa. Rejeição expira o diagnóstico local até nova consulta. Salvamento de regra e materialização automática de ocorrências são operações separadas.
- Integrações locais leem `bridge.readConfirmed()`: cópia de revisão, entidades versionadas, capabilities e estado da inteligência, excluindo rascunhos. `gn:committed` só é emitido após recibo, uma vez por operação, com `operationId`, `revision`, `replayed`, `scope`, `automatic`, `changed:[{kind,id,version,deleted}]` e `interactions:[{id,changed}]`; nunca inclui conteúdo dos registros. `trackSubmission(id)` associa o delta síncrono de um formulário ao recibo real por IDs, sem prazo artificial ou comparação de títulos. Só o clique explícito da jornada pode fechar detalhes de tarefa com checklist vazio e intocado, após `canCloseReadOnlyDialog` comprovar ausência de rascunho, alteração pendente ou medição. `hasProtectedWork` impede interferência em edição/medição. `runServerAction` retorna `{confirmed:true,result}` somente depois de ação e bootstrap confirmados; bloqueio ou erro devolve `{confirmed:false}`, inclusive se a chamada foi concluída mas sua atualização não chegou.
- `bridge.refreshDiagnostics()` renova apenas capabilities e estado da inteligência autenticados, inclusive durante uma edição; não hidrata dados, não avança versões/revisão, não redesenha o formulário nem interrompe medição. Uma consulta em curso e intervalo mínimo de 30 segundos; respostas anteriores à revisão confirmada ou ao diagnóstico atual são descartadas. Diagnóstico atualizado não equivale a revalidação dos registros em edição.
