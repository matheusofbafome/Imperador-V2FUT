# Contratos compartilhados

Herdar `../AGENTS.md`. O modelo lógico vigente está em `../agent.md`.

- Fonte de schemas, DTOs, enums, códigos de erro e contratos entre frontend/backend. V1 documentada em `v1.md`, formato em `v1.json` e tipos em `v1.ts`; validação executável no backend. Evitar contratos duplicados por tela.
- Compartilhar semântica de projeto, tarefa, prazo, fonte, âmbito, prioridade e ação automática; tecnologia final depende do bootstrap.
- Incluir pai/subtarefa e seção, vista salva/posição, critérios de projeto e origem tipada do calendário. Coluna de Kanban e prioridade são dimensões distintas.
- Contratos financeiros separam título, baixa, movimento, transferência e cenário; baixa/estorno usam idempotência e versão. Valores exatos incluem moeda.
- Matérias, títulos e séries financeiros usam `projectIds[]` sem duplicatas; relacionamento N:M valida todas as referências. `project` é alias legado de compatibilidade; array vazio é explícito e só se infere legado quando o array estiver ausente. Estudos aceita somente projetos pessoais/estudos; finanças não cruza âmbito.
- Horas/valores são somados por sessão/título/movimento único, nunca por linha de vínculo. Totais individuais de projetos podem se sobrepor; não constituem rateio automático.
- Contas têm banco/instituição, nome, apelido, tipo, moeda, saldo inicial e corte. Não coletar números bancários/credenciais neste núcleo. Após histórico, bloquear moeda/base/corte; metadados conservam o ID.
- Acompanhamento: assunto, estado, intervalo, próxima verificação, data esperada opcional, capacidade/política, tarefa aberta e histórico. No máximo uma tarefa aberta; geração atômica e idempotente, sem pré-criar fila futura. Próxima verificação/data esperada/prazo são tipos semânticos distintos.
- Meu dia: contexto por dia/âmbito, versão, operações tipadas, seleção, capacidade e lote de aplicação/desfazer. Modos `preview`, `create`, `plan`: prévia; criar internas; criar e planejar apenas blocos flexíveis. Revalidar versões/conflitos antes de aplicar, preservar mudanças posteriores ao desfazer.
- O parser local reconhece padrões limitados, sem chamada à OpenAI; dúvida vira pendência. Produção terá validação de backend e IA dentro do orçamento, sem delegar ao modelo datas, unicidade ou autorização.
- Fonte funcional desses fluxos: `design/fluxos/Acompanhamentos e plano do dia.md` na raiz. Manter uma definição canônica; não confundir parser demonstrativo com schema final ou processamento persistente.
- Datas sem hora, instantes UTC e fuso IANA são tipos distintos. Dinheiro inclui moeda; valores desconhecidos não viram zero.
- Metas de projeto distinguem dia, mês/ano e ano; fim de período é somente limite calculado. Exceção confirmada vincula meta, datas, IDs e versões semânticas, além do CAS normal. Editar a meta apenas sinaliza itens existentes para revisão, sem cascata ou bloqueio absoluto.
- Programa de estudo liga matéria/projeto/etapa e gera tarefas gradativamente, com uma aberta por programa e identidade programa/dia. Ocorrência preserva o dia original ao reagendar; não criar fila perdida, tempo realizado ou certificação. Regras compartilhadas em `context.mjs`, com cópias verificadas no frontend e Edge.
- Distinguir payload público do cliente de dados internos privilegiados. Proprietário e permissões não são confiados ao navegador.
- Erros comunicam ação possível sem revelar documentos, SQL, segredos ou existência de dados de outro usuário.
- Mudanças de contrato exigem atualização dos consumidores e migração compatível quando houver dados reais.
- Aceite: schemas de entrada e saída validam o mesmo comportamento nas áreas; não expõem chaves nem regras sensíveis de operação.
