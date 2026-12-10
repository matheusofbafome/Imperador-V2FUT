# Saúde e humor

Estado: desenho e simulação local voluntária; dados fictícios, sem armazenamento em nuvem ou interpretação clínica.
Âmbito pessoal. Visual: [[../visual/Sistema visual|Windows XP]]. Referências: [[../fluxos/Referencias - estudos e cotidiano]].

Sistema autônomo: [[../sistemas/saude/00 Sistema de saude]].

## Direção e navegação

Registrar rapidamente como a pessoa está e permitir consultar ou corrigir o que ela contou.
Um check-in não deve exigir justificativa, escala completa, diagnóstico nem preenchimento de vários painéis.

| Aba | Conteúdo e ação principal |
|---|---|
| Central | Últimos sete dias, novo registro e atalho para planejar cuidado. |
| Registro | Humor textual em cinco opções; salvar relato voluntário. |
| Histórico | Registros individuais com data/hora; Editar ou Excluir. |
| Fatores | Tags pessoais opcionais; criar, renomear e arquivar. |
| Privacidade | Notas recolhidas e lembrete opt-in ao abrir o espaço. |

A Central mostra um resumo descritivo. Registro tem uma pergunta e um formulário. Energia, sono e contexto ficam recolhidos em opções.
Ícones decorativos não substituem rótulos; campos de seleção são acessíveis por teclado.

## Fluxo: registrar e corrigir

1. Escolher humor ou abrir opções para registrar outra informação voluntária.
2. Energia, sono, fatores, nota e data podem ser informados independentemente.
3. Salvar exige ao menos uma informação; humor sozinho basta.
4. Data padrão é hoje no cenário. Data futura ou civil impossível é recusada.
5. Histórico recebe um novo ID, mantendo registros anteriores do mesmo dia separados.
6. Editar abre o próprio registro; salvar preserva ID, instante original e campos não alterados.
7. Excluir pede confirmação e remove somente aquele registro; desfazer restaura localmente.
8. Limpar/Cancelar sai do rascunho sem criar dado.

Energia não informada e sono não informado são null, nunca zero ou valores inferidos pelo humor.
O histórico mostra somente os campos relatados. Não transforma ausência de marcação em um estado negativo.

## Fatores e histórico

- Fator tem ID estável e nome; criar/renomear/arquivar não altera registros em lote.
- No protótipo, um fator marcado significa presença relatada; desmarcado significa não informado.
- Estado explícito de ausência é extensão futura. Não usar desmarcado como grupo de comparação.
- Arquivar remove da seleção nova, mas mantém o fator nos relatos antigos.
- Histórico filtra período, humor e fator; cada entrada preserva data e horário próprios.
- Resumo usa o último valor informado de cada campo no dia (humor, energia, sono), preservando zero e mantendo dias ausentes sem preencher. O rótulo explica que os valores podem vir de relatos diferentes. Sono médio usa no máximo um valor informado por dia; os relatos originais permanecem intactos.
- Registro manual não vira medição clínica. Nada altera agenda, tarefa ou prioridade automaticamente.
- Histórico exporta JSON local com os filtros ativos, sem notas por padrão; inclusão de notas exige escolha explícita.
- Lembrete opt-in aparece apenas ao abrir Saúde. Comparações entre fatores e calendário histórico permanecem futuros.

## Campos e validações

| Campo | Regra |
|---|---|
| Humor | Muito baixo, Baixo, Neutro, Bem, Muito bem; opcional. |
| Energia | 1–5, opcional; independente do humor. |
| Sono | 0–24 horas relatadas; opcional, com zero distinto de desconhecido. |
| Fatores | IDs escolhidos voluntariamente; nenhum fator presumido. |
| Nota | Opcional; até 1.000 caracteres no protótipo. |
| Data | Civil válida e não futura; cenário local usa data fictícia. |
| Instante | Criado ao salvar; edição preserva o instante original e identifica atualização. |
| Origem | Manual; nenhuma importação ou sensor ativo. |

## Ações e alcance

| ID | Ação | Estado da entrega |
|---|---|---|
| H01 | Novo registro | Formulário rápido local. |
| H02 | Editar registro | Mesmo ID e relato corrigido. |
| H03 | Excluir registro | Confirmação e desfazer local. |
| H04 | Filtrar histórico | Período, humor e fator. |
| H05 | Tendências | Resumo diário descritivo; análises e inferências não implementadas. |
| H06 | Criar tarefa | Ação explícita abre formulário compartilhado vazio; sem copiar relato. |
| H07 | Lembrete voluntário | Opt-in local ao abrir o espaço. |
| H08 | Visibilidade do cartão | Preferência local para notas abertas/recolhidas; nada exposto em trabalho. |
| H09 | Exportar | JSON local da seleção; notas excluídas por padrão. |
| H10 | Gerenciar fatores | Criar, renomear e arquivar. |
| H11 | Marcar fator | Presença explícita; desconhecido preservado. |
| H12 | Lista/calendário | Lista disponível; calendário histórico futuro. |
| H13 | Comparar fatores | Futuro, somente descritivo e solicitado. |

## Privacidade, estados e aceite

- IA permanece desativada neste módulo; visibilidade no app não autoriza envio à OpenAI.
- Nenhum diagnóstico, prescrição, classificação de risco ou inferência de causalidade/estado espiritual.
- Relatos pessoais ficam fora do contexto profissional, prompts, logs, analytics e prévias externas.
- Nenhum sensor, prontuário ou medicamento é integrado por inferência a partir do nome do módulo.
- Offline permite consulta; formulários não gravam e informam como voltar ao estado Normal.
- Estado vazio oferece registrar ou continuar sem punição. Erros preservam rascunho em memória.
- Teclado, foco, contraste e mobile são obrigatórios; campos não dependem apenas de cor.
- Aceitar humor sozinho → salvar → editar → filtrar → excluir/desfazer sem inventar energia/sono.
- Aceitar dois registros no dia sem fundi-los e arquivar fator sem apagar relato.
- Segurança de produção exige controles de acesso verificados; a simulação local não comprova isolamento em nuvem.
