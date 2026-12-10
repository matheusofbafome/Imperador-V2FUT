# Importação seletiva autenticada

`selection.mjs` prepara e aplica somente a seleção pessoal revisada de fontes, projeto, etapas, tarefas e marcos. Não lê outros arquivos do cofre, não gera estudos ou lançamentos e não escreve SQL. A aplicação usa o mesmo `gn-api/command` da interface, com sessão do proprietário, allowlist, validação de domínio, CAS e transação.

## Pelo aplicativo privado

Em Conhecimento → Importação, escolher o JSON preparado (até 1 MiB e 100 entidades pessoais) e gerar a prévia. `POST gn-api/import/preview` usa a sessão atual, retorna hash, revisão, registros novos/idênticos/conflitantes e manifesto mínimo; não grava dados. `POST gn-api/import/apply` exige exatamente essa seleção/hash/revisão e deriva o proprietário da sessão, sem aceitar identidade no corpo.

A aplicação cria apenas identidades ausentes, preserva os vínculos completos do proprietário e nunca substitui edições, exclusões ou outro âmbito. Um lote idêntico já presente não altera a revisão. Recibos são consultados antes do CAS e da revalidação temporal; após resposta incerta, “Conferir importação” reutiliza a mesma seleção. Conflitos exigem nova prévia. O arquivo fica somente em memória e é descartado ao trocar para o contexto profissional.

O navegador confere a estrutura e a correspondência do manifesto, **não o arquivo físico do cofre**. A verificação física continua no CLI abaixo. Importar uma fonte não a autoriza automaticamente para a OpenAI. Validação e comparação são compartilhadas em `../supabase/functions/_shared/importacao/`; CLI e navegador produzem o mesmo hash da seleção. A implementação e os testes locais não comprovam implantação nem importação na nuvem.

## Validar sem rede

```powershell
node backend/importacao/selection.mjs --selection private/selecao.json --vault '<caminho do cofre canônico>' --out private/importacao-previa.json
```

Opcionalmente fornecer `--bootstrap private/bootstrap.json` para conferir uma cópia privada do bootstrap real. Sem esse parâmetro, a prévia usa banco vazio/revisão zero e não afirma que o servidor esteja vazio. `--today AAAA-MM-DD` fixa a data apenas para validação local; o servidor sempre usa sua própria data.

Os hashes dos arquivos selecionados devem continuar iguais ao manifesto. A prévia e o lote contêm dados privados: saída de arquivo permitida somente sob `private/`, fora de frontend/build. O terminal mostra apenas contagens, estado e hash da seleção. Não commitar seleção, lote, bootstrap ou recibo.

## Aplicar depois de criar o proprietário

Fornecer no ambiente do processo, sem imprimir ou salvar credenciais: `GN_IMPORT_SUPABASE_URL`, `GN_IMPORT_PUBLISHABLE_KEY` e `GN_IMPORT_ACCESS_TOKEN` (JWT de sessão autenticada do proprietário). Chave administrativa não é aceita. Não colocar esses valores em argumentos de linha de comando, documentação, histórico ou `VITE_*`.

```powershell
node backend/importacao/selection.mjs --selection private/selecao.json --vault '<caminho do cofre canônico>' --apply --journal private/importacao-recibo.json
```

O comando consulta o bootstrap autenticado, prepara novamente o lote e grava o comando exato no diário privado antes de enviar. Registros idênticos já presentes são ignorados; qualquer edição, remoção ou mudança de âmbito de uma identidade selecionada gera conflito. Não existe sobrescrita automática. O diário é criado exclusivamente para evitar substituir uma tentativa de resultado incerto.

Após falha de rede, usar `--resume` em lugar de `--apply`, com a mesma seleção e diário. A retentativa envia o comando original, inclusive revisão e ID, para recuperar o recibo antes do CAS. JWT renovado é permitido. `STALE_VERSION`, fonte alterada ou conflito exigem revisão; não apagar o diário e reaplicar cegamente. Uma nova importação sobre dados idênticos é um no-op.

O diário guarda recibo mínimo (operação, revisão e replay), nunca credenciais. O importador não cria usuário, allowlist ou sessão e não contorna uma configuração incompleta de acesso.
