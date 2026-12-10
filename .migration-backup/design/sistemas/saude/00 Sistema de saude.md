# Sistema de Saúde

Propósito: registrar voluntariamente como estou e consultar o que relatei. Contrato detalhado em [[../../modulos/09 Saude e humor]].

| Módulo | Decisão ou ação |
|---|---|
| Central | Consultar os últimos sete dias e abrir um registro. |
| Registro | Informar humor ou outro campo opcional; corrigir o mesmo relato. |
| Histórico | Filtrar período, humor e fator; editar, excluir ou exportar a seleção. |
| Fatores | Criar, renomear e arquivar tags sem apagar relatos antigos. |
| Privacidade | Escolher visibilidade de notas e lembrete ao abrir este espaço. |

O resumo diário usa o último valor informado de cada campo (humor, energia e sono) naquele dia. A tela explica que os valores podem vir de relatos diferentes. Um relato posterior só de humor não apaga o sono antes informado; zero continua válido e dias ausentes ficam vazios. Média de sono considera no máximo um valor informado por dia, sem medição ou inferência clínica. O histórico conserva todos os registros originais.

Fluxo principal: Central → Novo registro → informar ao menos um campo → Salvar → Histórico. Edição preserva ID e instante original; uma alteração posterior impede desfazer a versão antiga. Exclusão requer confirmação e oferece desfazer local.

Exportar apresenta uma prévia do alcance e gera JSON no computador. Notas pessoais só entram se escolhidas explicitamente. O período e filtros ativos definem os registros exportados; não há envio a serviço externo.

“Planejar cuidado” abre a criação compartilhada de tarefa em branco. Relatos não são anexados, e nada altera prioridades automaticamente. Saúde não oferece IA, diagnóstico, recomendações médicas, sensores ou integração com prontuário.

O lembrete opcional aparece ao abrir o espaço e não comprova aviso com aplicativo fechado. Preferências e relatos duram somente esta sessão fictícia. A primeira versão privada precisará de persistência e autorização verificadas antes de receber dados reais.
