// Item 6 — Restauração do PGlite da V1 para destino NOVO, com verificação de hashes, schema_version e
// contagens por tabela. Nunca apaga: com --confirm-overwrite "<caminho absoluto exato do destino>",
// o conteúdo existente é renomeado para <destino>.pre-restore-<data> antes da cópia.
// Uso: node scripts/restore.mjs --backup <diretório do backup> --dest <destino novo>
// Depois: aponte V1_DATA_DIR para o destino e inicie o servidor (não use o banco oficial para ensaios).
import { fileURLToPath } from 'node:url';
import { BackupError, parseArgs, restorePglite } from './backup-lib.mjs';

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const result = await restorePglite({
      backup: args.backup,
      dest: args.dest,
      confirmOverwrite: typeof args['confirm-overwrite'] === 'string' ? args['confirm-overwrite'] : undefined,
      encryptKey: args['encrypt-key'],
    });
    console.log(
      `Restauração verificada: ${result.files} arquivos, schema_version ${result.verification.schemaVersion}, ` +
        `${Object.keys(result.verification.tables).length} tabelas com contagens conferidas.` +
        (result.preserved ? ` Conteúdo anterior preservado em ${result.preserved}.` : ''),
    );
  } catch (error) {
    console.error(error instanceof BackupError ? `Restauração interrompida: ${error.message}` : error);
    process.exit(1);
  }
}
