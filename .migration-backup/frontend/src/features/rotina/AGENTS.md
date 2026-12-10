# Função: rotina e espiritualidade

Herdar as instruções do frontend. Especificação: `design/modulos/05 Rotina e espiritualidade.md`; referências: `design/fluxos/Referencias - estudos e cotidiano.md`.

- Abas: Hoje, Hábitos, Rotinas, Histórico e Inspiração. Priorizar lista diária e ações curtas.
- Hábito precisa de nome, dias e marcação simples; rotina agrupa passos. Horário e descrição são opcionais.
- Cadastro/edição/pausa/arquivamento locais têm efeito real; função futura não recebe botão de sucesso fictício.
- IDs de regras, ocorrências e passos permanecem estáveis. Chave da ocorrência usa regra + originalDate.
- Adiar muda planejamento, nunca identidade. Atualizar hoje não recria o que foi adiado.
- Hoje já criado conserva configuração ao editar regra; futuro pendente pode ser regenerado, passado preservado.
- Feito, pulado, pendente e pausado não são equivalentes. Rotina completa exige seus passos explicitamente marcados.
- Histórico mostra marcações/adiamentos; desfazer restaura estado e registro relacionado de modo coerente.
- Hábitos/rotinas não criam tarefas globais por padrão nem geram dívida ao voltar após ausência. Acompanhamentos são fluxo separado e podem criar uma verificação interna devida conforme a autonomia, nunca uma fila futura.
- Quantidades, resumos semanais, recorrências compostas e acervo real são extensões, não controles simulados como completos.
- Inspiração é aba opcional; frases distinguem citação, referência e reflexão autoral. Dados religiosos reais não entram no protótipo.
- Trocar/favoritar/ocultar não cria tarefa. Automação futura será interna, limitada, identificável e reversível.
- Não inferir humor, saúde, culpa, caráter ou estado espiritual; contexto profissional e prévias não expõem conteúdo íntimo.
- Visual XP conserva teclado, rótulos textuais e adaptação mobile. Não exigir arraste ou hover.
- A regra é determinística, mas novas ocorrências automáticas dependem da disponibilidade autenticada da Atena. Salvar/pausar a regra, marcar uma ocorrência existente e desfazer continuam manuais. Definição e geração são lotes separados. Offline bloqueia mutações; navegação continua.
- Preservar IDs R01–R19 e limites da nota canônica. Estado local não comprova cron, notificação externa ou nuvem.
- Aceite: criar hábito → feito/desfazer → adiar → atualizar sem duplicar; criar rotina → marcar passos → concluir → editar futuro sem apagar histórico.

## Integração com acompanhamentos e o dia

- Contrato único: `design/fluxos/Acompanhamentos e plano do dia.md`; não duplicar motor ou armazenamento de acompanhamento dentro de hábitos.
- Acompanhamento aguarda um assunto e verifica em intervalos; hábito registra prática recorrente. “Sem novidade” não é hábito falhado, e verificar não comprova resposta externa.
- Contexto “Como será seu dia?” é opcional e só dispara revisão ao salvar. Capacidade e disponibilidade vêm de declaração/preferência, sem inferir humor/saúde.
- Autonomia escolhida permite internas/planejamento flexível sem aprovação repetida; sessões marcadas, compromissos protegidos e prazos rígidos permanecem.
- Simular outro dia mostra referência explícita; não cria dívida/fila futura nem transforma blocos planejados em realizações. Motivo e Desfazer acompanham ações automáticas internas.
