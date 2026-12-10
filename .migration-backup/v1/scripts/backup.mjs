// Item 6 — Backup consistente do PGlite da V1 (servidor PARADO), com SHA-256 e manifesto.
// ARQ-07: manifesto cifrável (--encrypt-key) e retenção configurável (--prune/--retain).
//
// Backup:   node scripts/backup.mjs --source <diretório de dados> --dest <destino novo> [--no-verify] [--encrypt-key <hex64>]
// Retenção: node scripts/backup.mjs --prune <raiz de backups> --retain <n> [--encrypt-key <hex64>]
//
// Não há origem padrão: informe explicitamente o diretório. O destino deve ser novo (inexistente ou vazio)
// e ficar fora do repositório ou em pasta privada ignorada pelo Git. PostgreSQL: docs/Hospedagem.md.
import { fileURLToPath } from 'node:url';
import { backupPglite, BackupError, parseArgs, pruneBackups } from './backup-lib.mjs';

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (args.prune !== undefined || args.retain !== undefined) {
      if (!args.prune || args.retain === undefined)
        throw new BackupError('Para retenção, informe --prune <raiz> e --retain <n>.');
      const result = await pruneBackups(args.prune, Number(args.retain), { encryptKey: args['encrypt-key'] });
      console.log(`Retenção concluída: ${result.kept} backups mantidos, ${result.removed} removidos.`);
    } else {
      const manifest = await backupPglite({
        source: args.source,
        dest: args.dest,
        verify: args['no-verify'] !== true,
        encryptKey: args['encrypt-key'],
      });
      const v = manifest.verification;
      console.log(
        `Backup concluído: ${manifest.totals.files} arquivos, ${manifest.totals.bytes} bytes` +
          (args['encrypt-key'] ? ' (manifesto cifrado)' : '') +
          (v ? `, schema_version ${v.schemaVersion}, ${Object.keys(v.tables).length} tabelas verificadas.` : ' (sem verificação).'),
      );
    }
  } catch (error) {
    console.error(error instanceof BackupError ? `Backup interrompido: ${error.message}` : error);
    process.exit(1);
  }
}
