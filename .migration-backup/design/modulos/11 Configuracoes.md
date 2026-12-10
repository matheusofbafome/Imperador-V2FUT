# Configurações

Estado: especificação funcional; controles não configuram serviços reais nesta etapa.
Âmbito: preferências do proprietário; políticas de contexto pessoal/profissional são distintas.
Visual e componentes: [[../visual/Sistema visual|Sistema visual]].

## Objetivo, entradas e saídas

- Dar controle sobre tempo, privacidade, autonomia, avisos e consumo sem exigir conhecimento técnico.
- Entrada: preferências explícitas do master e estado consultado dos serviços realmente configurados.
- Saída: políticas versionadas aplicadas no backend, com efeito futuro claro e opção de desfazer quando cabível.
- Segredos, tokens e chaves administrativas não são campos desta interface.
- Links: [[12 Acesso e recuperacao]], [[10 Notificacoes]], [[05 Rotina e espiritualidade]], [[06 Conhecimento e documentos]].

## Regiões e comportamento responsivo

- Desktop: seções Geral, Avisos, Automação e Privacidade; Tempo dentro de Geral, Dados/Conta por link. Uma seção por vez, sem painel com todos os controles.
- Área central com seção focada; rodapé fixo contextual aparece somente quando há alterações não salvas.
- Mobile: lista de seções e tela individual; “Salvar alterações” permanece alcançável sem cobrir campos.
- Rótulos descrevem efeitos concretos; detalhes técnicos ficam em informação secundária.
- Consumo da IA mostra gasto confirmado, reservas, disponível para novas chamadas e início/fim do ciclo.
- Estados “Ativo”, “Pausado”, “Não configurado” e “Erro” não dependem apenas de cor.
- Mudanças amplas exibem prévia; não usar um botão “Salvar tudo” que esconda efeitos em várias seções.

## Fluxo: alterar tempo e avisos

1. Abrir “Tempo” e selecionar fuso IANA, semana de trabalho e disponibilidade.
2. Conferir exemplos de datas/horários; datas de dia inteiro não mudam com o fuso.
3. Rever impacto nas recorrências futuras; eventos já definidos mantêm seu instante salvo.
4. Salvar a seção com versão atual; atualizar telas e próximas ocorrências conforme a política exibida.
5. Em “Avisos”, escolher silêncio e apresentação interna. Proposta de iminência: 60 minutos antes de prazo rígido confirmado com hora; data sem hora não ganha horário inventado.
6. Som começa desligado: Ativar/testar som exige gesto no próprio controle, com sinal breve e conteúdo genérico. Silêncio interrompe som/pop-up; exceção para urgente é desligada por padrão.
7. Manter avisos visuais se áudio for bloqueado; permitir novo teste manual. Não solicitar permissão de notificações do sistema automaticamente nem ao ativar som.
8. Canal externo futuro terá controle separado com contexto seguro, compatibilidade e permissão explícita; permissão não comprova entrega.

## Fluxo: controlar a IA

1. Abrir “Automação” e visualizar OpenAI como provedor escolhido, sem campo de chave.
2. Escolher funções internas, escopo e limites. Revisão diária e eventos relevantes são agrupados; não existe envio por clique, monitor de digitação ou do sistema operacional.
3. Ver a política proposta: teto US$ 15/mês; novas admissões até US$ 13,50 de uso mais reservas; US$ 1,50 de margem.
4. Exibir ciclo proposto em UTC, do primeiro ao último dia do mês; a UI traduz datas sem mudar o ciclo.
5. Permitir reduzir limites ou pausar IA; aumentos acima da decisão atual exigem nova decisão explícita de Matheus.
6. Salvar a política; impedir novas admissões e revisar jobs enfileirados, sem prometer cancelar chamadas já enviadas.
7. Mostrar o motivo da indisponibilidade da Atena; suspender novas automações, preservando consulta de tarefas/calendário, salvamento manual, exportação e apresentação de avisos existentes.

### Preferências sugeridas — proposta, não controle implementado

Se a personalização por correções for aprovada, Automação terá uma seção recolhível de candidatas, com descrição, âmbito, evidência curta, validade e estado. Permitir editar, ativar, rejeitar, desativar e excluir; deixar claro o efeito futuro antes de ativar. Escolhas declaradas e candidatas inferidas aparecem separadas. Nenhuma inferência aumenta permissões ou substitui decisões explícitas. A regra responsável está em [[fluxos/Motor de IA]]; não criar um painel de vigilância ou pontuação de comportamento. Este acréscimo permanece proposta, sem novos controles funcionais no protótipo.

## Campos e validações

| Campo | Regra e apresentação |
|---|---|
| Idioma/fuso | Português inicial; fuso IANA válido e editável, proposta Europe/Paris. |
| Disponibilidade | Intervalos válidos por dia, sem sobreposição interna; não altera compromissos existentes. |
| Semana/calendário | Primeiro dia da semana e faixa visual; não modifica datas armazenadas. |
| Silêncio | Intervalos/fuso; suprime som e pop-up, mantém central. Exceção urgente explícita, inicialmente desligada. |
| Som | Desligado inicialmente; ativação/teste por gesto; falha não desativa aviso visual. |
| Iminência | Janela positiva em minutos; proposta 60, aplicada só a prazo rígido confirmado com instante. |
| Aviso global | Interno em qualquer módulo; prioridade manual Urgente não dispara alerta temporal; pop-ups não tomam foco. |
| Notificação do sistema | Separada de som/aviso interno; indisponível até canal implementado, sem pedido automático. |
| Automação interna | Funções permitidas e limite diário; até uma nova ação de rotina é proposta inicial. |
| Contexto de IA | Áreas/fontes autorizadas, exclusões e sensibilidade; registros de saúde/humor excluídos da IA no contrato vigente. |
| Orçamento | US$15 total/mês, corte proposto US$13,50; valores não negativos e corte inferior ao teto. |
| Consumo | Confirmado e reservado separados; custo incerto mantém reserva até conciliação. |
| Privacidade | Prévia íntima, cartão de saúde e envio à IA são controles independentes. |
| Exportação | Formato/escopo/período e destino local escolhido; nenhuma publicação implícita. |

## Ações e sincronização

| ID / ação | Efeito | Sincronização |
|---|---|---|
| G01 Salvar seção | Valida e grava política com versão. | Módulos afetados recebem configuração persistida. |
| G02 Descartar edição | Restaura valores salvos da seção. | Nenhuma alteração no backend. |
| G03 Alterar fuso | Aplica regra de apresentação e recorrências futuras explicitada. | Calendário, rotina e avisos; datas civis preservadas. |
| G04 Testar canal | Cria aviso de teste identificável e limitado. | Notificações registra tentativa/resultado real. |
| G05 Pausar/retomar IA | Altera admissão de jobs; retomar depende de orçamento. | Automação e indicador de consumo, sem travar outros módulos. |
| G06 Ajustar autonomia | Grava funções/limites permitidos. | Jobs futuros e revisão dos ainda não iniciados. |
| G07 Revogar fonte/área | Retira dados de novos contextos. | Conhecimento e jobs pendentes; não afirma apagar dados já enviados. |
| G08 Exportar dados | Prepara exportação do escopo escolhido. | Arquivo privado; progresso e resultado verificáveis. |
| G09 Restaurar preferência | Retorna somente seção ao padrão exibido. | Prévia/confirmação; não exclui dados de módulos. |
| G10 Abrir conta | Navega às opções de sessão/recuperação. | [[12 Acesso e recuperacao]]. |
| G11 Ativar/testar/desligar som | Gesto explícito habilita/testa áudio; desligar vale imediatamente. | Avisos globais; nenhuma permissão do SO solicitada. |
| G12 Ajustar silêncio/iminência | Valida e mostra exemplo de próximo aviso antes de salvar. | Mesma política em todos os módulos; dedup preservada. |

## Estados e falhas

- Carregando: controles ficam indisponíveis até carregar versão atual; não aplicar valores padrão silenciosamente.
- Vazio/não configurado: explicar qual recurso falta, sem mostrar status ativo.
- Erro de gravação: manter edição e sinalizar que a regra anterior segue vigente.
- Offline: consulta dos valores carregados; bloquear mudanças de política, orçamento e privacidade.
- Conflito: comparar versões por campo; jamais usar “último a salvar vence” para políticas de acesso/custo.
- Consumo atrasado: exibir última conciliação; reservas conservadoras continuam reduzindo disponibilidade.
- Navegação com alterações: permitir salvar, descartar ou permanecer, sem confirmação quando nada mudou.
- Falha parcial: mostrar quais operações foram efetivadas; não repetir teste de canal ou exportação automaticamente.

## Inteligência e limites

- A IA não pode alterar seu próprio orçamento, permissões, fonte autorizada ou canal de saída.
- Explicações de consumo são determinísticas; não enviar dados de cobrança ao modelo para preencher a tela.
- Teto cobre todos os recursos de IA do aplicativo; outros consumidores da mesma conta podem gastar fora dele.
- Proposta de projeto/chave dedicados fica operacional; não solicitar segredo nem alterar cobrança pela UI de preferências.
- Revogar autorização impede novo envio, com indicação honesta dos limites de retenção de chamadas anteriores.

## Entrega e critérios de aceitação

- Inicial: fuso, avisos globais, silêncio, iminência, som opcional, privacidade e política de IA diária/eventos; serviços e IA aparecem não configurados até existirem. O protótipo simula preferências em memória, sem configurar conta, modelo ou cobrança.
- Produção precisa conciliar consumo e reservas antes de chamar OpenAI; não é um contador ilustrativo de segurança. Expansão de interface: autonomia avançada, exportação/restauração e canais externos.
- Aceitar quando salvar uma seção atualizar somente os efeitos explicitados e persistidos.
- Recusar uma nova reserva de US$0,01 quando US$13,40 confirmados + US$0,10 reservados já atingirem o corte de US$13,50; custo incerto continua reservado.
- Aceitar quando pausar IA mantiver tarefas/lembretes ativos e chamadas em andamento identificadas.
- Aceitar quando nenhuma tela, exportação ou erro de configuração expuser credenciais.

Avisos, orçamento e privacidade usam texto factual curto; explicações de retenção, fuso e entrega ficam em “Entender esta opção”. Salvar configuração não executa chamada paga. Aceitar quando som se mantém opcional, silêncio persiste entre módulos e nenhuma abertura de tela dispara permissão do navegador.
