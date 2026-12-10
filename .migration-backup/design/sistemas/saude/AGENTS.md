# Sistema de Saúde

Herdar `../AGENTS.md`. Fonte funcional: `../../modulos/09 Saude e humor.md`.

- Central, Registro, Histórico, Fatores e Privacidade formam um espaço independente.
- Campos voluntários; desconhecido não equivale a zero. Vários relatos por dia permanecem separados.
- Resumo usa o último relato de cada dia, explicando o critério. Não diagnosticar nem inferir causalidade.
- Histórico filtra período, humor e fator. Exportação local exclui notas por padrão.
- Tarefa de cuidado só é criada por ação explícita, em formulário vazio. Nenhum texto íntimo é copiado automaticamente.
- Alterações de registro têm controle de versão e desfazer protegido contra edição posterior. Contexto profissional não expõe relatos.
- Preservar visual XP, acessibilidade e separação entre simulação local e persistência futura.
