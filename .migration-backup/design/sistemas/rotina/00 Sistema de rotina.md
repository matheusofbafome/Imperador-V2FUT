# Sistema de Rotina

Estado: protótipo local com dados fictícios, sem IA ou execução com o aplicativo fechado. Rotina ocupa seu próprio espaço XP; Saúde permanece independente. Ações e contratos em [[../../modulos/05 Rotina e espiritualidade]].

| Módulo | Responsabilidade | Fluxo disponível |
|---|---|---|
| Central | Práticas do dia | Feito, Adiar, Pular e acesso à ocorrência; atualizar sem duplicar. |
| Hábitos | Regras simples | Criar/editar, pausar/retomar, arquivar e restaurar. |
| Sequências | Passos em conjunto | Mesma gestão de regras, com checklist próprio em cada ocorrência. |
| Histórico | O que foi registrado | Marcações e adiamentos, filtro de período e abertura da ocorrência original. |
| Inspiração | Reflexão opcional | Texto demonstrativo, trocar, guardar e ocultar; sem criação de tarefa por inferência. |
| Revisão | Ajustar a prática | Resumo de sete dias com base explícita e conflitos locais que levam à ocorrência. |

## Percurso completo

1. Cadastrar um hábito ou uma sequência com dias, duração e horário opcional.
2. Conferir a ocorrência de hoje; marcar somente o que foi realizado. Sequência exige seus passos antes de concluir.
3. Adiar apenas a ocorrência escolhida. Dia original, duração e passos permanecem; o novo horário é validado.
4. Consultar o Histórico e desfazer uma alteração compatível. Edição posterior ou conflito impede reversão silenciosa.
5. Revisar a semana para decidir ajustes. Editar regra preserva hoje já criado e histórico; vale para o futuro pendente.
6. Pausar ou arquivar suspende o futuro pendente sem apagar IDs. Restaurar a regra a deixa pausada; Retomar revalida disponibilidade antes de voltar a gerar.

## Conexões e limites

[[../estudos/00 Sistema de estudos|Estudos]], tarefas e blocos pessoais ocupam o mesmo tempo local. Salvar uma regra verifica a janela demonstrativa de até oito semanas; apenas as próximas ocorrências da janela de geração são materializadas. Alterar Estudo também consulta a repetição de Rotina. Novos períodos deverão ser revalidados; não há calendário externo conectado.

Ocorrência adiada conserva sua chave regra + dia de origem. O resumo semanal usa esse dia de origem; adiados podem continuar pendentes e não devem ser somados como categorias exclusivas. Feito, pulado, pendente e retirado são estados distintos.

Arquivo, pausa e edição não eliminam ocorrências realizadas ou puladas. Registros retirados ficam fora da agenda, mas sua identidade e referências permanecem. Retomar não gera dívida retroativa. Não há ranking, gamificação, inferência clínica ou obrigação espiritual.

[[../../fluxos/Acompanhamentos e plano do dia|Acompanhamentos e Meu dia]] são mecanismos próprios: hábito não abre uma tarefa global a cada repetição. Inspiração usa somente reflexões autorais fictícias; fontes religiosas reais permanecem fora desta demonstração.
