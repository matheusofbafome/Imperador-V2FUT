# Domínio do Imperador

Regras puras executáveis em `src/`: validação de comandos, IDs, limites, versões/intenção e projeções de tarefas. `selectTasks` e `groupTasksByStatus` selecionam os mesmos registros; não persistem, clonam ou alteram situação.

Tarefa avulsa tem projectId null. Criação aceita campo omitido e normaliza para null; movimento exige campo explícito, inclusive null para desvincular. Projeto informado deve ser validado pelo executor na mesma transação e no mesmo dono/âmbito. Atividade pertence à tarefa; seu projeto atual é derivado. Avanço exige registro e conclusão exige comando explícito. Onboarding exige o vínculo real do percurso, mesmo com avulsas disponíveis fora dele.

O catálogo e a modelagem futuros estão em [docs/V1.md](../../../docs/V1.md), seção Expansão de domínio. FSRS, dinheiro exato, capacidade e recorrência RFC 5545 ainda não são operações executáveis. Não exportar DTOs especulativos como contratos locais prontos.

Continuidade de negócio: [mapa dos fluxos anteriores](../../../design/v1/Continuidade%20funcional.md). Novos casos de uso devem recuperar regras e exceções já especificadas antes de definir interfaces ou contratos. Nenhum import de implementação legada é necessário ou permitido.


Planejamento tipado implementado: prioridade opcional, prazo civil obrigatório, minutos inteiros opcionais, subtarefa de um nível no mesmo projeto e dependências por âmbito. O grafo inclui a obrigação pai→filho e recusa ciclos mistos. Bloqueios governam novos avanços/conclusões e correções; reabrir um pré-requisito não reescreve fatos históricos dos dependentes. Calendário é projeção somente de leitura. Próxima ação do projeto usa prioridade/prazo/posição dentre tarefas elegíveis; raízes e subtarefas têm contagens distintas. Contrato e curadoria: [Tarefas e visões](../../../design/v1/Tarefas%20e%20visoes.md).

Acompanhamento separa espera e tarefa: frequência 3/5/7/15/30 dias, data de checagem e limite externo opcional. O fuso é Europe/Madrid; o intervalo usa dias civis, com geração suspensa no fim de semana. A confirmação de checagem calcula a próxima data; nunca conclui o assunto por tempo. Datas antigas nulas permanecem legíveis, mas execução exige regularização. O parser mantém o hash de pedidos antigos para recuperação; a validação obrigatória ocorre após verificar o recibo, na transação.
