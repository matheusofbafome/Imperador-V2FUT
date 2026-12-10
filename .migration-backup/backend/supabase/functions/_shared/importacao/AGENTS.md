# Importação seletiva pelo aplicativo

Herdar o contrato de `backend/importacao/AGENTS.md`, na raiz do projeto.

- Compartilhar a validação pura com a CLI. Arquivos do cofre e credenciais não entram neste diretório.
- Receber seleção preparada pessoal com no máximo 100 entidades; nunca aceitar SQL, proprietário, operações financeiras, sessões realizadas ou acesso a caminhos do servidor.
- Prévia somente lê. Aplicação exige o mesmo hash e revisão; contexto atual é obtido pela sessão autenticada. Conferir recibo antes do CAS para recuperar resposta perdida.
- Criar somente identidades ausentes. Dados idênticos são preservados; qualquer edição, remoção ou mudança de âmbito vira conflito, sem sobrescrita.
- Validar o lote completo e conservar todos os vínculos do proprietário. O manifesto declara a origem; só a ferramenta local pode verificar o hash contra o arquivo físico.
- Testes usam fontes e projetos sintéticos. Resultado e erro HTTP nunca incluem credenciais, conteúdo de outros âmbitos ou SQL.
