# Cobertura do desenho

Estado atual da proposta; não é relatório de produção. Fonte funcional em [[../00 Inicio]], aparência em [[Sistema visual]].

## O que cada entrega representa

- **Especificado:** comportamento, campos, validações, conexões, falhas e critérios descritos na nota canônica do módulo.
- **Desenhado:** composição desktop/móvel e linguagem de componentes definidas; quadros Canvas relacionam funções e camadas.
- **Implementado localmente:** interação com estado fictício em `prototipo/index.html`, incluindo cronômetro, recorrências, parcelas, acompanhamentos, planejamento por texto e avisos na página visível. Não comprova backend, login, armazenamento, IA ou entrega com o aplicativo fechado.
- **Implementado em produção:** nenhum módulo nesta etapa.

## Por módulo

| Módulo | Especificação e desenho | Demonstração local |
|---|---|---|
| Dashboard / Central de Tarefas | Atenção, próxima ação, tarefas e agenda do dia; contexto e autonomia | Central focada em execução, com Meu dia e Começar/Encerrar dia; reflexão permanece em Rotina |
| Projetos | Portfólio, seções, critérios, marcos, dependências, cronograma e fontes | Portfólio/Revisão, criar/editar, conclusão com pendências, arquivo/restauração; resultado e critério; seções, marcos e dependências sem ciclos; referências; lançamentos e matérias compartilhados entre projetos, com origem única |
| Tarefas | Sistema com Central, Entrada, Execução, Agenda, Acompanhamentos, Revisão e Automação; Projetos independente | Editor único; cinco prioridades, etiquetas, checklist convertido/subtarefas, dependências, arquivo/restauração/cancelamento, filtros/vistas simples e lotes versionados; regras locais com fonte/política/histórico |
| Calendário | Origem tipada, mês/semana, blocos, datas civis e retorno | Filtros por tipo; horários 00h–23h e prazo com hora; tarefa, marco, plano, revisão, ocorrência e título abrem a origem; compromissos e horários do plano do dia; revisão encerrada é ocultada |
| Rotina | Central/Hábitos/Sequências/Histórico/Inspiração/Revisão | Cadastrar/editar hábitos e sequências com passos; dias/horários; concluir/reabrir/pular/adiar; histórico, arquivo/restauração pausada e geração sem duplicação |
| Conhecimento | Fontes, documentos, importação seletiva, estados e conflitos | Biblioteca/Documentos/Importação/Revisão; busca, fonte/estado/versão declarados, arquivo, prévia e deduplicação sintética; sem ler arquivos do usuário |
| Estudos | Grupo próprio, disciplinas, vínculos N:M com projetos, plano, sessões, revisões e materiais | Cadastrar/editar matéria ligada a vários projetos pessoais/de estudos, sem duplicar sessões ou horas; cronograma finito e conflitos; cronômetro com pausa; sessões, materiais e revisão ligada à sessão |
| Finanças | Visão geral/Pagar/Receber/Contas/Caixa/Séries/Categorias/Planejamento, vínculos N:M, títulos, baixas, orçamento e migração | Contas com banco, nome/apelido, tipo, moeda e saldo; avulsos, fixos e parcelas ligados a vários projetos sem duplicar valores; categorias, cancelamento futuro, baixa parcial/integral, estorno, transferência e filtros; orçamento mensal categoria/moeda com origem do realizado/comprometido/projeção; moedas separadas |
| Saúde/humor | Central/Registro/Histórico/Fatores/Privacidade | Criar/editar check-in; humor/energia/sono/fatores opcionais; resumo diário, filtros, fatores, exportação local e privacidade; sem interpretação clínica |
| Notificações | Regras, ocorrências, entrega e leitura separadas | Central, pop-up global enquanto a página está visível, prazo próximo, adiar 10 min, dispensar, abrir tarefa e teste de alarme; regras locais sem IA |
| Configurações | Fuso, disponibilidade, autonomia, privacidade e orçamento | Movimento reduzido/densidade; pop-ups, silêncio, ativação de som por ação do usuário, teste e revisão local do dia |
| Acesso | Sessão, entrada, recuperação e proteção de conteúdo | Tela explicativa de fluxo; não coleta credenciais nem autentica |

## Verificação consolidada

A verificação atual executa as suítes locais e confere os fluxos novos no navegador. Contagens consolidadas são registradas no [relatório do projeto](<../../docs/RELATORIO_DO_PROJETO.md#9-verificações-e-alcance-da-evidência>). Testes locais não comprovam autenticação, banco, concorrência remota, cobrança nem entrega com aplicativo fechado.

### Domínio e integração

- Dinheiro exato, parcelas/fim de mês, baixa parcial, estorno com motivo, moeda/conta/âmbito, versão/idempotência e orçamento sem criar caixa.
- Projetos: resultado, critério, revisão de pendências, dependências/ciclos, conclusão sem cascata, arquivo/restauração e vínculos preservados.
- Conhecimento: IDs estáveis, fonte declarada, versões, seleção sintética, repetição sem duplicata, preservação de edição local, arquivo e referências.
- Estudos/Rotina: tempo ativo versus pausas, sessão realizada versus plano, materiais e revisões, histórico, arquivo/restauração e conflito de horários. A consulta compartilhada também projeta recorrências futuras para Tarefas, captura, Meu dia e encerramento diário, sem criar ocorrências.
- Saúde: relato voluntário, zero versus desconhecido, múltiplos relatos/dia, versão, reversão, privacidade, filtros e exportação sem notas por padrão.
- Navegação: sete espaços, módulos próprios, filtros/contextos, retorno, menu, minimizar/restaurar e proteção de diálogo.
- Tarefas/planejamento: operações atômicas locais, versões, checklist/subtarefas, dependências, lotes/desfazer, autonomia, captura, acompanhamentos, orçamento de tempo e avisos locais.

### Percursos desta revisão no navegador

- Saúde: salvar apenas humor, editar, excluir e desfazer; sono e energia continuam desconhecidos. O histórico restaurou exatamente o relato editado.
- Financeiro: orçamento Estudos/EUR de 100,00, compromisso de 80,00 e margem de 20,00. Baixa de 20,00 mostrou realizado 20,00 + comprometido 60,00; estorno com motivo restaurou a conta de 1.780,00 para 1.800,00.
- Projetos: revisão de conclusão mostrou duas tarefas, dois marcos e três pré-requisitos pendentes; cancelamento preservou estado. Arquivo/restauração conservou vínculos e pendências.
- Conhecimento: prévia e importação de um documento sintético criaram uma fonte. Repetição informou zero criações e uma fonte preservada.
- Estudos: material de Inglês criado; sessão iniciada a partir dele, pausada e finalizada. Histórico registrou três segundos realizados, com material vinculado, e revisão para amanhã.
- Rotina: ocorrência marcada feita; hábito arquivado e restaurado pausado; histórico manteve a realização original.
- Mobile 390 × 844: os seis espaços mantiveram 375 px de largura útil; Saúde conservou rascunho entre módulos, descartou ao trocar contexto e protegeu o âmbito profissional. Tabelas financeiras rolaram dentro do painel; Iniciar mostrou os espaços/módulos. Dimensão temporária removida ao concluir.
- Nenhum erro de console observado nesses percursos. Dados são fictícios e os registros de avaliação são descartados ao recarregar.

### Evidência anterior preservada

A construção anterior verificou tarefas entre projeto/lista/calendário, subtarefas e conclusão protegida, automação manual/opt-in limitada/desfazer, vistas por contexto, acompanhamentos graduais e planejamento diário idempotente. Também verificou parcelas de 100/3, vínculos múltiplos sem duplicação de horas/valores, pausas excluídas do cronômetro e avisos globais com a página visível. As suítes correspondentes permanecem na regressão; esses percursos não são apresentados como novas execuções visuais.

## Limites e avaliação

A simulação reinicia ao recarregar. Não há produção, login, banco, importação real, OpenAI ou notificações com app fechado. Estados Offline/Erro/Vazio/Carregando são demonstrações de interface. Segurança depende de implementação e testes próprios antes de dados reais.

O [[../fluxos/Roteiro de avaliacao|roteiro]] orienta a avaliação. [Primeira versão privada](<../../docs/PRIMEIRA_VERSAO.md>) define o caminho entre este protótipo e a publicação. Imagens antigas em `prototipo/preview-*.jpg` mostram versões anteriores; o protótipo navegável é a referência atual.
