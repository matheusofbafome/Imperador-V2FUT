# Estudos — estado local vigente

Atualizado em 10/12/2026. A implementação atual reúne os planos #16 (integridade do ciclo) e #22 (preparação acadêmica avançada) no checkout canônico `C:\Users\mathe\.codex\worktrees\imperador-v2-completo\Imperador-V2FUT`, baseado no GitHub `main` em `7c3dd3`, com alterações locais. O escopo autorizado passou a abranger os 20 planos; o estado geral é mantido em [V2-MATRIZ.md](V2-MATRIZ.md), sem outra tabela paralela neste documento.

Os critérios foram recuperados do projeto original no Replit e normalizados em `.local/replit-planos-recuperados.md`. Não foi comprovada identidade binária com os arquivos originais. Estados e dependências oficiais continuam no painel Replit, que não foi atualizado por esta implementação local.

## Ciclo íntegro — #16

- Matéria não exige projeto. Atividade, currículo, bloco e tarefa usam IDs originais; agendar uma atividade não a copia para outro currículo nem associa uma tarefa apenas pelo título.
- Resultados parcial, concluído e não realizado são explícitos. Correção referencia o relato vigente; prazo curricular original, histórico e parte pendente são preservados. Alterações na tarefa vinculada exigem escolha explícita e permanecem na mesma transação do relato, com checklist, dependências e versão verificados.
- Estudos e Pomodoro de estudo usam somente `study_sessions`. Pausa, retomada, recarga e intervalo incerto usam estado persistido; encerrar a sessão não copia tempo para `focus_executions`. O Shell mantém um controle global de heartbeat por aba.
- Erro de domínio ao gravar o resultado depois do encerramento preserva o tempo e deixa resultado pendente para nova confirmação. Falha de armazenamento desfaz a transação inteira: a interface exige releitura/recuperação e não declara sucesso. Reenviar resultado pendente não lança tempo outra vez.
- FSRS preserva parâmetros e histórico. A elegibilidade considera instante de vencimento, adiamento, descanso, fuso e limites por grupo/dia. A resposta é conferida antes da nota. Reagendar um cartão não equivale a respondê-lo nem a validar automaticamente conteúdo sugerido.
- Reagendar um bloco inteiro usa prévia e conserva bloco, tarefa, prazo externo e data curricular original. Revisão obsoleta bloqueia aplicar/desfazer. Retificar uma conclusão restaura o bloco histórico quando a tarefa continua aberta. Alterações isoladas de planejamento que desalinhem a tarefa e seu bloco são recusadas ao final da operação composta.
- As coleções da interface percorrem todas as páginas, verificando revisão, duplicatas e continuação. Conflitos mantêm o texto do formulário e exigem nova confirmação com versão atual.

## Preparação acadêmica — #22

- Trilhas ordenam currículos existentes e registram matérias pré-requisito, sem copiar atividades. Referências são validadas; ciclos, currículos de outra matéria, restauração inconsistente e exclusão de referências ativas são bloqueados.
- Avaliações diferenciam prova, simulado e prática, planejados ou realizados. Questões têm identidade, tópico, atividade opcional, enunciado, resposta, gabarito e correção explícita. Questão ainda não corrigida permanece desconhecida; os totais de acertos são derivados apenas das questões corrigidas.
- A avaliação pode referenciar uma sessão concluída da mesma matéria. O vínculo não cria outra sessão e não soma tempo novamente. Uma questão com revisão vinculada conserva sua identidade e atividade ao ser retificada.
- Questões diferentes podem ter cartões FSRS independentes, além do resumo da avaliação. A sugestão de reforço abre um rascunho que exige confirmação humana do conteúdo e da data; não cria revisões automaticamente.
- Exposição, prática corrigida, avaliação, revisão e tempo são apresentados separadamente. A estimativa combinada de domínio é um indicador conservador explícito: o menor percentual entre prática, notas e respostas Good/Easy. Ausência de qualquer um dos três tipos mantém o indicador inconclusivo. Tempo e conclusão de aula não entram nessa fórmula; ela não garante domínio real.
- A preparação para prova compara conteúdo restante, prática e revisão com a capacidade real calculada pelo planejador #19. Usa os dias anteriores à prova, até 120 dias, respeita política confirmada, compromissos dos dois âmbitos e reservas próprias contadas uma vez. Do outro âmbito só considera ocupação de tempo.
- Carga adicional vazia significa desconhecida; zero precisa ser informado. Atividade parcial sem estimativa restante confiável, dependências pendentes, capacidade desconhecida ou horizonte não verificável tornam a suficiência inconclusiva. Falta de tempo gera alternativas explícitas; nenhuma muda o calendário automaticamente.
- A migration `068_v2_advanced_studies.sql` acrescenta trilhas e a unicidade por questão nas revisões. Questões e preparação permanecem na avaliação canônica; não há biblioteca nem cronômetro paralelo.

## Evidência local

| Verificação | Evidência vigente |
|---|---|
| Regressões de integridade #16 na nova base | 11/11 executadas durante integração com o planejador #19. |
| Acadêmico avançado | `v2-advanced-studies.test.ts`: 6/6; retificação da atividade de questão com cartão também foi repetida em cenário focado aprovado. |
| Tipagem | API e cockpit aprovados após integração acadêmica. A rodada global atual pertence à homologação final, registrada na matriz geral. |
| CUA #16 | Parcial → foco → pausa/recarga → encerramento; resultado pendente/retry; conclusão/retificação; nota zero; FSRS/adiamento; reagendamento com prévia e identidade preservada. |
| CUA #22 | Trilha sem copiar atividade; prática errada `0/1` sem inferir domínio; carga adicional `20 + 10` min; reforço convertido em revisão FSRS vinculada; sessão original manteve 10 min. |

A suíte acadêmica cobre referências estáveis, ciclos, idempotência, versões obsoletas, questões não corrigidas, múltiplos cartões por avaliação, tempo único, capacidade ocupada no outro âmbito, reserva sem dupla contagem, parcial inconclusivo e importação de conteúdo sem duplicar atividades. Inclui REST autenticado de trilhas: criação, replay, leitura por ID com ETag, edição e rejeição de âmbito profissional.

Os percursos CUA usam dados sintéticos e HTTP em loopback. Na confirmação acadêmica houve uma atualização de HMR; o diálogo foi reaberto e a operação afetada repetida antes do aceite local. Inspeção visual não certifica WCAG, leitor de tela ou Safari/iPad real.

## Reprodução

Requer Node 24 e Corepack; usar `corepack pnpm` fixado no projeto, não o pnpm global. Na raiz:

```powershell
corepack pnpm install --frozen-lockfile
corepack pnpm exec tsc --noEmit -p artifacts/api-server/tsconfig.json
corepack pnpm exec tsc --noEmit -p artifacts/imperador-cockpit/tsconfig.json
node artifacts/api-server/run-tests.mjs v2-studies-integrity.test.ts v2-advanced-studies.test.ts
corepack pnpm run test:study-ui
```

O runner cria seu próprio diretório descartável por execução. Os testes usam PGlite novo, relógio controlado e credenciais sintéticas quando necessárias. O preview autorizado usa `scripts/start-study-preview.mjs`, que informa uma porta livre; não iniciar o servidor operacional para reproduzir estes cenários. O agendador fica desligado no harness; geração de avisos de teste pode ser executada uma vez no seed.

## Limites e entrega

Nenhum teste desta frente depende de dados reais. A validação local não demonstra compatibilidade de uma base operacional existente com PostgreSQL hospedado, funcionamento da instância publicada ou prontidão para implantação. Nenhum commit, push, merge, deploy, migração de produção ou alteração de visibilidade foi realizado nesta frente.

O checkout antigo `imperador-estudos` é somente a origem do patch de integridade já integrado. Não portar novamente esse patch sobre esta base. A entrega conjunta deve levar contratos, domínio, API, interface e migrations compatíveis, seguindo a comparação e o pacote de integração coordenados na matriz geral.
