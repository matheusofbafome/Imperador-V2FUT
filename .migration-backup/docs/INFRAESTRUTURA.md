> **REFERÊNCIA ANTERIOR — direção substituída em 03/12/2026.** Estado e provas da linhagem anterior preservados; não descrevem a nova aplicação. A fonte vigente é a [V1 Oficial](V1.md). As instruções de migração/implementação abaixo não autorizam continuidade da V4.

# Infraestrutura do Imperador

Decisões e contratos atualizados: 2026-11-27. As quotas abaixo conservam a data de verificação indicada; publicação e versões efetivas ficam em [Primeira versão privada](PRIMEIRA_VERSAO.md).

## Decisões e estado atual

- Decisão de Matheus: frontend na **Vercel**, backend no **Supabase**, inicialmente nos planos gratuitos e com apenas sua conta master.
- Implementação V1: **TypeScript + Vite**, com runtime DOM modular XP; Supabase Auth, Postgres, RLS, Edge Functions e Cron. React não faz parte do runtime atual. A atualização da interface usa consultas periódicas; Realtime e Storage de anexos não estão ativados.
- Vercel Hobby e Supabase Free provisionados. Banco, funções e frontend publicados; acesso master vinculado à conta confirmada. A publicação atual inclui assistência de preenchimento, orientação e continuidade validada pelo recibo da gravação; os Crons estão ativos. O estado de liberação fica em [Primeira versão privada](PRIMEIRA_VERSAO.md), sem confundir provisionamento com V1 concluída.
- A cópia local do Obsidian não implica importação ou publicação na nuvem. Importar somente conteúdo selecionado e autorizado, preservando a separação pessoal/profissional.
- Vercel/Supabase permanecem gratuitos dentro das quotas. Matheus escolheu **OpenAI como único provedor de IA**, com segredo configurado no backend e teto vigente de **US$ 20/mês para IA**, separado da hospedagem e compartilhado por todas as superfícies e trabalhos da Atena. A migração foi aplicada em 27/11/2026: a política do banco confirmou admissão de US$ 18 e margem de US$ 2; Configurações autenticada confirmou o teto de US$ 20. Versões e evidências ficam no estado de liberação. O aplicativo já registra inferências e conciliação reais; esse consumo não equivale ao saldo ou ao limite geral da conta OpenAI. Não pressupor SLA, disponibilidade contínua ou garantia absoluta de segurança.

## Arquitetura e capacidades

| Componente | Responsabilidade |
|---|---|
| Vercel | Hospedar o frontend e entregar os arquivos estáticos. |
| Supabase Auth | Autenticar Matheus; cadastro público e acesso anônimo desativados. |
| Postgres + RLS | Guardar projetos, tarefas, relações, prazos, calendário, rotinas e permissões. |
| Conhecimento | Metadados, referências e trechos selecionados; Storage de anexos permanece não ativado. |
| Atualização de telas | Consulta autenticada periódica e ao retornar à página, preservando rascunhos; estado da IA consultado a cada 30 segundos. Não é Realtime nem push. |
| Cron + Edge Functions | Processar lembretes e trabalhos curtos, retomáveis e idempotentes. |
| OpenAI API pelo backend | Analisar contexto mínimo, propor prioridades e tarefas dentro de orçamento separado e limites definidos. |

IA indisponível ou orçamento esgotado **suspende novas automações**, inclusive a geração determinística de novas ocorrências. Consulta, salvamento manual, exportação e avisos já existentes permanecem disponíveis. Datas, vínculos e capacidade continuam validados por regras determinísticas. Atena atua em segundo plano, nos campos e na mesma conversa apresentada em seu espaço próprio e na Central; abrir a conversa não é condição de execução do fundo. Ações automáticas são identificáveis e reversíveis dentro dos contratos.

## Limites gratuitos verificados

Quotas de banco, tráfego e runtime reconferidas nas fontes oficiais em 25/11/2026. Antes da importação, o banco ocupava aproximadamente 12,8 MB; esse retrato não estima o crescimento futuro. O Cron de IA a cada minuto e o núcleo determinístico a cada cinco minutos estão ativos: até 53.568 invocações em um mês de 31 dias, além das chamadas da interface/API. Dispatcher vazio não chama o modelo; inferências continuam sujeitas à reserva e ao orçamento próprios.

| Serviço | Limite relevante | Implicação |
|---|---|---|
| Supabase Free | 500 MB de banco por projeto; 1 GB de arquivos; 5 GB de egress e 5 GB de cached egress | O cofre local mede aproximadamente 38 MB; dimensionar separadamente anexos importados, vetores, índices, histórico técnico e tráfego. |
| Supabase Auth | 50.000 usuários ativos/mês; até 2 projetos Free ativos | Suficiente em escala para a conta única, sem dispensar controle de acesso. |
| Supabase Realtime | 200 conexões simultâneas e 2 milhões de mensagens/mês | Evitar assinaturas duplicadas e atualizações excessivas. |
| Supabase Edge Functions | 500.000 invocações/mês; worker Free de até 150 s, 256 MB e 2 s de CPU | Executar lotes pequenos; não hospedar grandes modelos nesse runtime. |
| Supabase Free | Pausa após uma semana de inatividade; sem backups automáticos ou SLA de uptime incluídos | Exportação privada e restauração local de ensaio disponíveis; manter uma rotina de backup e recuperação dos trabalhos pendentes. |
| Vercel Hobby | 100 GB de transferência; 1 milhão de invocações; 4 horas de CPU ativa | Priorizar frontend estático e acompanhar consumo. |

Fontes: [Supabase Pricing](https://supabase.com/pricing), [pausa de projetos Free](https://supabase.com/kb/faqs/platform/free-project-pausing), [preço de Edge Functions](https://supabase.com/docs/guides/functions/pricing), [limites de Edge Functions](https://supabase.com/docs/guides/functions/limits), [Vercel Hobby](https://vercel.com/docs/plans/hobby).

Os termos da Vercel destinam Hobby a uso pessoal ou não comercial. Antes de usar o sistema para operação empresarial, reavaliar o enquadramento; um único usuário não determina a elegibilidade. [Termos, seção 4](https://vercel.com/legal/terms).

## Agendamento e notificações

- **Supabase Cron:** mecanismo ativo para selecionar trabalhos vencidos e acionar lotes limitados, com IA a cada minuto e regras a cada cinco minutos; evidências em [Scheduler](../backend/supabase/SCHEDULER.md) e [Inteligência](../backend/inteligencia/README.md). Não existe processo infinito. [Cron](https://supabase.com/docs/guides/cron), [agendamento de funções](https://supabase.com/docs/guides/functions/schedule-functions).
- **Vercel Cron Jobs legado:** Hobby permite cada cron uma vez por dia, com execução dentro da hora, inadequado para lembretes pontuais. [Limites](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing).
- **Vercel Schedules beta:** alternativa distinta, atualmente com intervalo mínimo e jitter de 15 minutos, 5.000 execuções e 500 criações dinâmicas por período no Hobby. Limites podem mudar; não é a dependência principal proposta. [Limites](https://vercel.com/docs/schedules/limits).
- Jobs precisam de chave de idempotência, estado persistido, retentativas limitadas e recuperação após falhas ou pausas. Não duplicar tarefas ou notificações ao reexecutar.
- Guardar instantes em UTC e o fuso IANA do usuário; respeitar horário de verão. Datas sem horário permanecem datas, sem conversão indevida.
- Distinguir lembrete criado, envio tentado e entrega confirmada. Atualização em tempo real na tela não comprova entrega externa.
- Lembretes com o aplicativo fechado exigem canal, dispositivo, permissões e comportamento de entrega ainda a definir. E-mail, push e integrações podem ter custos ou limites próprios.

## IA em segundo plano com OpenAI API

- Decisão de Matheus: integrar exclusivamente a **OpenAI API** pelo backend, com orçamento separado da hospedagem. A chave está configurada privadamente e o modelo já foi utilizado em avaliações reais; nunca solicitar a credencial no chat. Estado de execução e avaliação em [Inteligência](../backend/inteligencia/README.md).
- **Responses API** implementada em adaptador do backend. Fila persistida, reserva atômica, validação e aplicação de ações internas estão publicadas; chamadas reais e conciliação foram verificadas, com evidências em [Primeira versão](PRIMEIRA_VERSAO.md). O banco é a fonte dos estados operacionais. [Quickstart](https://developers.openai.com/api/docs/quickstart).
- **Segundo plano do aplicativo** significa fila, cron, eventos e controle de execução; a conversa dirigida opcional é um fluxo separado da interface. **Background mode da API** é uma opção para uma solicitação de inferência longa executar assincronamente; não substitui o agendador nem gerencia sozinho a rotina. Usá-lo somente quando necessário, com resultado recebido por webhook validado ou consulta de estado, sem manter uma Edge Function esperando indefinidamente. [Background mode](https://developers.openai.com/api/docs/guides/background).
- Não treinar um modelo do zero: personalizar instruções, exemplos, regras e recuperação de trechos atuais do Obsidian. Contexto recuperado atualiza o conhecimento usado em cada tarefa; fine-tuning modifica comportamento com exemplos e não substitui essa fonte atualizada. O guia oficial informa encerramento gradual da plataforma de fine-tuning e indisponibilidade para novos usuários; não faz parte da base proposta. [Otimização de modelos](https://developers.openai.com/api/docs/guides/model-optimization).
- Avaliar continuamente o modelo configurado pela qualidade em português, precisão sobre tarefas/prazos, latência e custo. Manter contexto mínimo e limites de entrada, saída, ferramentas, chamadas e tentativas. Uma troca de modelo exige nova avaliação. [Modelos e preços](https://developers.openai.com/api/docs/pricing).
- A política publicada é **US$ 20/mês**, com admissão até **US$ 18** e margem de **US$ 2**, em ciclo UTC; banco e diagnóstico autenticado foram conferidos em 27/11/2026. Reserva atômica do custo máximo inclui simultaneidade e custo incerto; a transição preserva consumo, reservas, configuração, ativação e limites por execução. O consumo e o saldo operacional devem ser consultados no diagnóstico autenticado. Ao esgotar o saldo, novas chamadas e automações são suspensas; consulta e uso manual continuam disponíveis. Política central em [agent.md, seção 6](../agent.md#6-inteligência-transversal-e-segundo-plano) e [Fila e orçamento](../backend/inteligencia/FILA_E_ORCAMENTO.md#orçamento-exato). Incluir no teto os custos de IA habilitados, não apenas tokens de saída.
- Alertas de orçamento do provedor não bloqueiam requisições. A documentação atual prevê **Enforce a hard limit**, mas a aplicação pode atrasar; não presumir que esteja ativo na conta de Matheus nem depender dele como único controle. Não elevar limites, comprar créditos ou ativar recarga sem pedido compatível. [Limites e alertas](https://help.openai.com/en/articles/9186755-managing-projects-in-the-api-platform).
- Minimização implementada: `store:false` nas chamadas e estado necessário sob controle do aplicativo. Isso evita a persistência padrão da resposta para recuperação, mas não significa retenção zero: logs de prevenção de abuso podem incluir conteúdo por até 30 dias, com exceções; background mode ainda usa armazenamento temporário. Reavaliar retenção por recurso antes de habilitar arquivos, busca hospedada ou caching adicional. Dados de API não treinam modelos por padrão, salvo adesão explícita. [Controles de dados](https://developers.openai.com/api/docs/guides/your-data).
- Guardar `OPENAI_API_KEY` somente em secrets/variáveis do backend; nunca no browser, bundle Vite, repositório ou logs. Usar chave restrita ao projeto quando configurada. [Autenticação](https://developers.openai.com/api/reference/overview#authentication).
- Sem IA: consultar projetos, tarefas e calendário, salvar manualmente, exportar e acessar avisos existentes continuam disponíveis. Novas automações e gerações de recorrências ficam suspensas. Falha, orçamento esgotado ou resposta inválida não podem apagar prazos nem concluir tarefas por inferência.

## Privacidade e acesso

- Criar a conta master administrativamente e desativar novos cadastros; proteger o acesso pelo backend, não apenas pela interface. [Configuração Auth](https://supabase.com/docs/guides/auth/general-configuration).
- Habilitar RLS e concessões mínimas em toda tabela exposta, com políticas baseadas no usuário autenticado e testes de permitir/negar acesso. Revisar também views, funções e Storage. [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).
- Chaves secretas e `service_role` ficam somente no backend; nunca em variáveis públicas, frontend, repositório, logs ou cópia de contexto enviada ao modelo.
- Não enviar o cofre completo a um provedor. Usar apenas os trechos necessários, com origem identificável, exclusões e separação de âmbitos.
- Religião, saúde, humor, documentos e finanças exigem minimização de dados e acesso privado. Não registrar conteúdo sensível em telemetria.
- A segurança é verificada por controles e testes; nenhum desenho permite prometer ausência absoluta de vazamentos.

## Custo, frequência e permissões da Atena

O bloqueio permanente de três análises por formulário e o limite de vinte por dia foram removidos. A admissão agora permite uma assistência ativa por proprietário, intervalo de dez segundos e até 60 inferências efetivamente enviadas em janela móvel de uma hora. Cache e falhas anteriores ao envio não consomem essa cota; respostas de limite trazem motivo e tempo para tentar novamente. O orçamento mensal continua compartilhado por todas as funções da Atena.

A leitura contextual de todos os dados do aplicativo, inclusive financeiro e saúde, foi autorizada por Matheus com `intelligence.contextAccess=all_app`. A autorização conserva a separação pessoal/profissional e não amplia a autonomia de escrita nem permite ler indiscriminadamente o computador ou o cofre. No modo seletivo, consentimento de um preenchimento sensível vale apenas para aquele formulário. A política efetiva e sua implantação são conferidas no diagnóstico e no estado de liberação.

Os valores de consumo são observações do ledger do aplicativo, não saldo da conta OpenAI nem previsão de custo por chamada. Modelo, versões das funções, total de migrações e evidências de publicação são mantidos em [Primeira versão](PRIMEIRA_VERSAO.md), evitando retratos de consumo concorrentes. A cadência ativa descrita acima permanece abaixo da franquia de 500.000 invocações mensais, antes do uso adicional; não presume banco ou tráfego ilimitados. Referências: [preço de Functions](https://supabase.com/docs/guides/functions/pricing), [Cron](https://supabase.com/docs/guides/cron).

## Decisões ainda abertas

- Acesso autenticado e persistência já conferidos; detalhes e limites vigentes em [Primeira versão](PRIMEIRA_VERSAO.md).
- Canal e dispositivos de notificação, além dos avisos dentro do aplicativo.
- Avaliação contínua da qualidade e da jornada da Atena nos sete subsistemas; cobertura ampliada e limites recuperáveis já publicados, com resultados vigentes em Primeira versão. A configuração usa `store:false`, sem promessa de retenção zero.
- Novas seleções de conteúdo, anexos e atualização do Obsidian; o piloto de Engenharia já foi importado.
- Destino e frequência de backups posteriores; exportação e restauração local de ensaio já conferidas.
- Revalidar preços, limites e termos antes de alterações de configuração ou mudança de escopo.
