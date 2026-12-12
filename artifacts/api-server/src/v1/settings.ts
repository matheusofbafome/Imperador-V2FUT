import { readTreatmentQueue, readTreatmentHistory } from './treatments';
// G2 — Configurações transversais do proprietário (perfil, fuso, privacidade de apresentação, canais).
// Gravação somente pelo executor (recibo idempotente, evento, auditoria com origem). Leitura pura.
// A visibilidade da Atena continua em atena_settings/atena_allowed: aqui não há cópia dessa política.
import type { DomainEvent, OperationSource, OwnerSettings, Scope, SettingsCommand } from '@imperador/contracts';
import { DEFAULT_TIME_ZONE, DomainError, parseExportModules, parseHealthExportRequest, parseSearchQuery } from '@imperador/domain';
import { iso, type Queryable } from './read-model';
import { readSearch } from './search';
import { buildExport, buildHealthExport } from './export';
import { previewPortability, previewTrashPurge, previewTrashRestore, readTrash } from './portability';
import { previewDeletionImpact } from './deletion-impact';
import { previewAutomation, readAutomations } from './automations';
import { readGoals, readWeeklyReview } from './goals';

interface Row {
  display_name: string;
  time_zone: string;
  hide_finance_values: boolean;
  version: number;
  updated_at: string | Date;
}
const channels = { interface: 'active', email: 'future', push: 'future' } as const;

export async function readOwnerSettings(tx: Queryable, owner: string): Promise<OwnerSettings> {
  const ownerName =
    (await tx.query<{ name: string }>('SELECT name FROM owners WHERE id=$1', [owner])).rows[0]?.name ?? '';
  const row = (
    await tx.query<Row>(
      'SELECT display_name,time_zone,hide_finance_values,version,updated_at FROM owner_settings WHERE owner_id=$1',
      [owner],
    )
  ).rows[0];
  if (!row)
    return {
      displayName: '',
      timeZone: DEFAULT_TIME_ZONE,
      hideFinanceValues: false,
      version: 0,
      updatedAt: null,
      ownerName,
      channels,
    };
  return {
    displayName: row.display_name,
    timeZone: row.time_zone,
    hideFinanceValues: row.hide_finance_values,
    version: row.version,
    updatedAt: iso(row.updated_at),
    ownerName,
    channels,
  };
}

export async function executeSettings(
  tx: Queryable,
  owner: string,
  command: SettingsCommand,
  now: string,
  source: OperationSource,
): Promise<{
  entityId: string;
  projectId: null;
  eventType: DomainEvent['type'];
  before: unknown;
  after: unknown;
}> {
  // A IA não altera as próprias permissões nem a privacidade (11 Configurações, "Inteligência e limites").
  if (source === 'atena')
    throw new DomainError('FORBIDDEN_ACTION', 'A Atena não altera configurações do proprietário.');
  await tx.query('SELECT 1 FROM owners WHERE id=$1 FOR UPDATE', [owner]);
  const before = await readOwnerSettings(tx, owner);
  if (before.version !== command.expectedVersion)
    throw new DomainError('VERSION_CONFLICT', 'As configurações mudaram depois da leitura. Reabra para conferir.');
  await tx.query(
    `INSERT INTO owner_settings(owner_id,display_name,time_zone,hide_finance_values,version,source,created_at,updated_at)
     VALUES($1,$2,$3,$4,1,$5,$6,$6)
     ON CONFLICT(owner_id) DO UPDATE SET display_name=$2,time_zone=$3,hide_finance_values=$4,
       version=owner_settings.version+1,source=$5,updated_at=$6`,
    [owner, command.displayName, command.timeZone, command.hideFinanceValues, source, now],
  );
  const after = await readOwnerSettings(tx, owner);
  const audit = (value: OwnerSettings) => ({
    displayName: value.displayName,
    timeZone: value.timeZone,
    hideFinanceValues: value.hideFinanceValues,
    version: value.version,
  });
  return {
    // Preferência do proprietário: a entidade é o próprio proprietário (uuid).
    entityId: owner,
    projectId: null,
    eventType: 'settings.updated',
    before: before.version === 0 ? null : audit(before),
    after: audit(after),
  };
}

/** Despacho de leituras da G2 usado por store.queryOwnerData (uma única ligação no hub). */
export async function readOwnerData(tx: Queryable, owner: string, scope: Scope, input: unknown, now: Date) {
  const raw = (input ?? {}) as Record<string, unknown>;
  switch (raw.view) {
    case 'goals':
      return readGoals(tx, owner, scope, now);
    case 'weeklyReview':
      return readWeeklyReview(tx, owner, scope, raw.from === undefined ? {} : { from: raw.from }, now);
    case 'treatmentQueue':
      return readTreatmentQueue(tx, owner, scope, now);
    case 'treatmentHistory':
      return readTreatmentHistory(tx, owner, scope, raw.taskId);
    case 'automations':
      return readAutomations(tx, owner, scope);
    case 'automationPreview':
      return previewAutomation(tx, owner, scope, String(raw.id), now);
    case 'settings':
      return readOwnerSettings(tx, owner);
    case 'search':
      return readSearch(tx, owner, scope, parseSearchQuery({ q: raw.q, limit: raw.limit }));
    case 'export':
      return buildExport(tx, owner, scope, now, parseExportModules(raw.modules));
    case 'portabilityPreview':
      return previewPortability(tx, owner, scope, raw.file, now);
    case 'portabilityTrash':
      return readTrash(tx, owner, scope, raw);
    case 'portabilityRestorePreview':
      return previewTrashRestore(tx, owner, scope, String(raw.table ?? ''), String(raw.id ?? ''), now);
    case 'portabilityPurgePreview':
      return previewTrashPurge(tx, owner, scope, raw.items);
    case 'deletionImpact':
      return previewDeletionImpact(tx, owner, scope, String(raw.entity ?? ''), String(raw.id ?? ''));
    case 'healthExport':
      if (scope !== 'pessoal')
        throw new DomainError('VALIDATION_ERROR', 'A Saúde existe somente no âmbito pessoal.');
      return buildHealthExport(
        tx,
        owner,
        parseHealthExportRequest({ from: raw.from, to: raw.to, fields: raw.fields }),
        now,
      );
    default:
      throw new DomainError('VALIDATION_ERROR', 'Consulta desconhecida.');
  }
}
