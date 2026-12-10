# Função: projetos

Herdar as instruções do frontend. Modelo central: `agent.md`, seções 3 a 5, na raiz.

- Criar/editar nome, descrição, objetivo e regras; exibir marcos, tarefas e projetos vinculados.
- Diferenciar hierarquia, dependência e relação informativa. O backend valida ciclos, proprietário e âmbito.
- O piloto Aeroespacial é um exemplo de conteúdo; não codificar universidade, idioma, cidade ou duração na lógica.
- Inglês B2, Espanhol C2, finanças e mudança são projetos vinculados do cenário. Sem datas inventadas ou requisito oficial presumido.
- Arquivar projeto arquiva suas tarefas, sem excluí-las ou concluir dependências. A prévia do backend mostra o impacto; para projetos dependentes, exigir escolha de manter o vínculo pendente ou desvincular, preservando o outro projeto. Regra vigente de 26/11/2026.
- Aceite: a tarefa criada dentro do projeto aparece na lista global e no calendário quando datada, conservando o mesmo ID.

## Contrato funcional aprofundado

- Fonte de design: `design/modulos/02 Projetos.md` na raiz; IDs P01–P23 estáveis. Referências em `design/fluxos/Referencias - tarefas e projetos.md`.
- Preservar a identidade Windows XP aprovada; aprofundar comportamento sem trocar paleta, molduras ou linguagem visual por referências concorrentes.
- Separar catálogo e espaço do projeto. O detalhe contém Visão geral, Trabalho, Marcos, Relações, Cronograma e Fontes.
- Trabalho reutiliza Lista/Quadro e editor de tarefas. Seções organizam conteúdo do projeto principal; não são estados de tarefa nem criam dependência.
- Excluir seção exige destino dos itens; não apagar tarefas. Tarefas apenas relacionadas continuam identificadas como vínculos, sem trocar seu projeto principal.
- Marcos têm critério/evidência e conclusão explícita; porcentagem de tarefas não conclui marco ou projeto.
- Cronograma é projeção de prazos, marcos e blocos existentes. Item abre o registro específico; sem datas, mostrar lacuna em vez de duração inventada.
- Progresso expõe denominador e evita dupla contagem de subtarefas; cancelar/arquivar não conta como trabalho concluído.
- Modelos copiam estrutura revisada com novos IDs; datas oficiais, conclusões e evidências não viram fatos do novo projeto por herança.
- Arquivo e exclusão passam pelo gateway de ciclo de vida. Excluir o projeto inteiro só é oferecido após arquivo e confirma os registros removidos/preservados; finanças e estudos compartilhados conservam seus fatos. Dependência de projeto arquivado permanece pendente, mesmo se ele havia sido concluído.
- Restaurar o projeto não restaura suas tarefas automaticamente. Exclusão remove da operação sem restauração na interface; não prometer purga física de históricos, recibos ou backups.
- Aceite adicional: P17/P18 preservam status/prazos, P19 usa os mesmos IDs do módulo Tarefas, P20 mantém origem/retorno e P23 não duplica obrigações existentes.
- O protótipo demonstra apenas interações verificadas com dados sintéticos; estes requisitos não autorizam produção, banco, contas ou publicação.

## Contexto e meta da V1

- Portfólio/Revisão são globais; ao abrir projeto, a esquerda mostra nome, meta, Resultado, Etapas e ações, Marcos, Relações e Referências, com Voltar aos projetos. Não duplicar essas abas no corpo.
- Trocar de sistema conserva projeto e submódulo, inclusive retorno por link; contexto pessoal/profissional permanece uma fronteira distinta.
- Meta pode ser ausente, dia, mês ou ano. Mês/ano não recebem um dia fictício no campo de prazo. Regras comuns em `contratos/context.mjs` na raiz.
- Alterar a data/projeto da tarefa, a data do marco ou o fim do programa apresenta o aviso imediatamente, antes de salvar, sem apagar o rascunho. Datas além da meta exigem ajustar ou confirmar exceção com motivo; mudar a data desmarca a confirmação anterior, preservando o motivo digitado. Alterar a meta do projeto é permitido e expõe itens afetados à revisão.
- Atraso indica necessidade de decisão e possível efeito no projeto; não comprova inviabilidade, atraso oficial ou domínio insuficiente.
- Criar ação na etapa usa o editor progressivo e estado A fazer. A flag de estudos pode criar matéria/programa/primeira tarefa sem sair do contexto ou duplicar entidades.
