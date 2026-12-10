# Importação da seleção preparada

Herdar `../AGENTS.md` e as regras do frontend. O contrato e a validação autoritativa ficam em `backend/importacao` e `gn-api`.

- Ler apenas o JSON escolhido pelo usuário, até 1 MiB. Nunca buscar o cofre, carregar assets privados ou pedir JWT/chaves.
- Enviar somente schemaVersion, scope, entities e manifesto mínimo `{scope,sources:[{id,path,sha256}]}`. Não alterar os dados das entidades.
- Prévia autenticada precede aplicação. Mostrar contagens, registros, conflitos e avisos reais do servidor; escapar todos os valores.
- O módulo `import` integra o descriptor de Conhecimento em produção. Validar acesso real pela barra → menu lateral → arquivo → prévia/aplicação com runtime e feature montados; teste isolado da feature não comprova que o módulo está acessível.
- Hash no manifesto é declaração de origem. O navegador não confirma o arquivo físico do Obsidian; a conferência física continua no CLI.
- Aplicar somente no âmbito pessoal e pela API autenticada, usando `bridge.runServerAction`. Não inserir fontes, projetos ou tarefas diretamente no estado.
- Preservar seleção/hash/revisão exatos após resposta incerta. Conflito exige nova prévia; jamais sobrescrever edições humanas.
- Arquivo e prévia permanecem em memória. Descartar ao trocar para o contexto profissional; nenhuma persistência em storage/logs.
- A origem importada não habilita automaticamente envio à OpenAI. Reimportação idêntica não duplica entidades.
