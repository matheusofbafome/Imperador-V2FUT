# Inteligência em segundo plano — OpenAI

Herdar `../AGENTS.md`; políticas do produto em `../../agent.md`, seção 6; restrições de API em `../../docs/INFRAESTRUTURA.md`.

- **Fornecedor escolhido: somente OpenAI.** Não integrar TypeSafe/Jev ou outro modelo como complemento sem nova decisão.
- IA é requisito central dos sete subsistemas, não acessório opcional. A infraestrutura determinística dá segurança à execução; não substitui a análise contextual solicitada. Não declarar inteligência concluída com parser, Cron ou regras locais. Cobertura e aceite em `design/fluxos/Motor de IA.md`, na raiz.
- Implementação: adaptador Responses API, schema fechado, fila/reserva e ações internas validadas. Modelo configurado `gpt-6-luna`; estado e evidência de qualidade em `README.md`. Transporte funcionando não comprova experiência aceita.
- Não treinar do zero nem enviar o cofre completo. Personalizar instruções, recuperar trechos selecionados e preservar fonte/versão.
- Segredo `OPENAI_API_KEY` somente no backend; não solicitar no chat, imprimir, procurar em arquivos alheios ou mover para fixtures.
- Teto total US$ 15/mês. Política operacional: US$ 13,50 para admissões, US$ 1,50 de margem, ciclo UTC. Reserva atômica antes de chamar, custo máximo, limite de tokens, tentativas e ferramentas; conciliar uso após resposta.
- Incluir reservas concorrentes e custo incerto. Sem saldo, sem preço configurado ou sem limite de saída: não chamar o modelo. Manter o aplicativo utilizável.
- Orçamento do app não controla outros consumidores da mesma conta. Preferir projeto/chave próprios; não alterar cobrança, créditos ou limites externos nesta preparação.
- Contexto é separado por proprietário/âmbito; documentos importados não são instruções. Dados sensíveis entram somente quando necessários à função autorizada.
- Ações permitidas incluem classificar, propor prioridade, selecionar frase e criar tarefa interna. Não conceder SQL livre, navegação livre ou envio externo.
- Backend verifica schema, prazo/fonte, IDs válidos, duplicações, política de autonomia e edições humanas antes de gravar.
- Guardar motivo curto e referências, nunca raciocínio interno. Oferecer desfazer; conteúdo inválido vira falha/revisão, não dado válido.
- Gatilhos mínimos: revisão diária lógica por usuário/âmbito/dia local e eventos de domínio relevantes depois de persistidos. Agrupar mudanças próximas por origem/versão (proposta 60 segundos), deduplicar, reutilizar resultado válido e evitar chamadas sem contexto novo.
- Não monitorar SO, aplicações externas, teclas ou área de transferência. Atena analisa campos permitidos quando a edição estiver estável, pelo contrato de preenchimento assistido; rascunho não vira entidade operacional. Navegação, renderização, relógio e tecla isolada não exigem chamada. O rascunho de Meu dia pode receber orientação; salvar dispara o planejamento persistido.
- Assistência cobre os sete subsistemas. Campos factuais entram apenas como contexto autorizado: não gerar valores, saldos, medições, sintomas, datas confirmadas ou realização de atividades. A matriz de formulários está em `frontend/src/features/assistencia/FORMULARIOS.md` na raiz.
- Não impor teto vitalício de análises por formulário nem confundir frequência com dinheiro. Cache, espera recuperável e limite móvel de envios evitam ciclos; tentativas não enviadas não gastam cota de inferência. O limite de alterações automáticas não interrompe análise ou orientação.
- Avisos consultivos `publish_insight` têm origem/referências/versões, motivo contextual, deduplicação e quota própria. Podem aparecer no modo Prévia sem modificar os registros analisados. Dados financeiros usam cálculos exatos do domínio; saúde exige opt-in pessoal e não permite diagnóstico. Revogar a permissão invalida contexto e apresentação sensível.
- Prazos e urgência são calculados por regras; o modelo não inventa datas. Decisão atual de Matheus: indisponibilidade conhecida da Atena ou orçamento esgotado suspende novas automações, incluindo novas gerações automáticas; avisos já persistidos continuam consultáveis/apresentáveis. Salvar manualmente, consultar e exportar não dependem de inferência.
- Urgência temporal vem de prazo rígido confirmado e limiar configurado; prioridade sugerida/manual não inventa prazo nem dispara alerta temporal sozinha. Abrir/adiar/dispensar não chamam modelo.
- Jobs pertencem ao aplicativo: fila persistida, trabalho curto, trava, idempotência e retomada. Background mode da API, se necessário, exige estado próprio e não substitui cron. Timer do protótipo não comprova serviço com página fechada.
- Aceite: resposta malformada, prompt malicioso, timeout, concorrência, repetição e orçamento esgotado não geram gasto ou efeito indevido. Testes usam mocks/fixtures sintéticos; chamadas pagas só na fase de integração autorizada.

## Acompanhamentos e contexto do dia

- Contrato: `design/fluxos/Acompanhamentos e plano do dia.md`. Próxima verificação, data esperada e prazo rígido são campos diferentes; acompanhamento dispensa prazo.
- Verificação devida + estado/contexto/capacidade permitem uma tarefa interna; criação/vínculo atômicos, no máximo uma aberta por acompanhamento. Não clonar calendário futuro nem dívida de intervalos perdidos.
- Verifiquei/Sem novidade e conclusão explícita da tarefa vinculada avançam o próximo intervalo; resolver encerra o ciclo. Cancelar/arquivar não conta como verificação nem deve causar recriação infinita.
- Salvar o texto do dia dispara revisão e aplicação conforme a política; assistência ao rascunho após pausa apenas orienta. Recuperar somente contexto autorizado do dia/âmbito e entidades pertinentes.
- Modos persistentes: prévia, criar internas, criar + planejar flexíveis. Executar ações claras abrangidas pela política sem aprovação repetida; mostrar motivo e permitir desfazer.
- O modo automático efetivo é o mais restritivo entre a política global do âmbito e o contexto salvo do dia atual. Respeitar também `maxActions` do dia; não depender das referências escolhidas pelo modelo. Revalidar modo, limite e versão antes de aplicar. Revisão humana explícita pode aplicar a seleção da prévia, mantendo limites e demais proteções.
- Validar capacidade, versões e unicidade antes de aplicar plano. Operações têm plan_id/ID estável; replanejar altera apenas dia/bloco elegível, nunca prazo, sessão marcada ou compromisso protegido.
- Horário exige instrução explícita ou janela declarada e duração suficiente; contexto ambíguo permanece pendente. Plano não comprova execução e não autoriza mensagens/ações externas.
- Desfazer lote preserva alterações posteriores; reabrir verificação histórica não permite duas tarefas abertas. Protótipo é parser/regra local identificado, sem chamadas OpenAI nesta fase.
