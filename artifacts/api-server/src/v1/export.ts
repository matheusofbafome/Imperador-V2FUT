// G2 — exportação verificável dos dados do proprietário, por âmbito, e exportação SELETIVA da Saúde.
// Tudo é montado em memória e devolvido na resposta HTTP: nada é gravado no disco do servidor
// (requisito do modo hospedado futuro, Vercel Function + Supabase).
// Segredos nunca entram: tabelas de credenciais/sessões/autenticação são excluídas por nome e colunas com
// hash/token/segredo são removidas; conteúdo binário (bytea) também fica de fora. O manifesto lista tudo isso.
import { createHash } from 'node:crypto';
import type { ExportFile, ExportManifest, ExportModule, ExportVerification, Scope } from '@imperador/contracts';
import { canonicalJson, inspectExport, type HealthExportRequest } from '@imperador/domain';
import type { Queryable } from './read-model';

/** Tabelas que podem conter segredos ou dados de sessão: nunca exportadas. */
const DENY_TABLE = /(credential|session|secret|token|auth|throttle|password|mfa|totp|api_?key)|^(hosted_|local_)/i;
const DOMAIN_SESSION_TABLES = new Set(['study_sessions', 'study_session_corrections', 'focus_sessions']);
/** Colunas sensíveis removidas de qualquer tabela exportada. */
const DENY_COLUMN = /(token|secret|password|credential|totp|mfa|salt|api_?key|cipher|encrypted|nonce)/i;
/** Estudos e Saúde pertencem ao Pessoal; Finanças também existe no Profissional. */
const PERSONAL_ONLY = /^(health_|study_)/;
/** Preferências do proprietário (sem âmbito) incluídas em toda exportação. */
const OWNER_TABLES = ['owner_settings', 'scheduling_policies', 'atena_settings', 'study_settings'];
const CANONICALIZATION = 'JSON de "data" com chaves ordenadas, sem espaços, UTF-8 (canonicalJson do domínio).';
const identifier = /^[a-z_][a-z0-9_]*$/;
export const exportTableAllowed = (table: string, scope: Scope) => identifier.test(table) && (!DENY_TABLE.test(table) || DOMAIN_SESSION_TABLES.has(table)) && !(scope === 'profissional' && PERSONAL_ONLY.test(table));
export const exportColumnAllowed = (name: string, type: string) => !DENY_COLUMN.test(name) && type !== 'bytea';
export const exportOwnerTable = (table: string) => OWNER_TABLES.includes(table) || table === 'mutation_audit';

export function exportModule(table: string): ExportModule {
  if (/^(project|followup)/.test(table)) return 'projects';
  if (/^task/.test(table)) return 'tasks';
  if (/^study_/.test(table)) return 'studies';
  if (/^finance_/.test(table)) return 'finance';
  if (/^(calendar_|day_plan|scheduling_|notice)/.test(table)) return 'calendar';
  if (/^focus_/.test(table)) return 'focus';
  if (/^knowledge_/.test(table)) return 'library';
  if (table === 'goals') return 'goals';
  if (/^automation/.test(table)) return 'automations';
  if (/(_settings$|^onboarding_)/.test(table)) return 'settings';
  return 'history';
}

/** Conservative connected-record closure: includes parents, children and IDs inside domain JSON.
 * Owner/scope are boundaries, never graph edges. Selection metadata makes added dependencies visible. */
function selectModules(file: ExportFile, modules: ExportModule[]): ExportFile {
  const nodes = Object.entries(file.data).flatMap(([table, rows]) => rows.map((row) => ({table,row:row as Record<string,unknown>})));
  const identities = new Map<string,number[]>();
  for (const [i,n] of nodes.entries()) for (const field of ['id','operation_id']) {
    const id=n.row[field]; if (typeof id==='string') identities.set(id,[...(identities.get(id)??[]),i]);
  }
  const edges = nodes.map(()=>new Set<number>());
  const visit = (value:unknown, ids:Set<string>, key='') => {
    if (/^(owner_?id|actor_?id|credential_?id)$/i.test(key)) return;
    if (typeof value==='string' && identities.has(value)) ids.add(value);
    else if (Array.isArray(value)) value.forEach(v=>visit(v,ids,key));
    else if (value && typeof value==='object') Object.entries(value).forEach(([k,v])=>visit(v,ids,k));
  };
  for (const [i,n] of nodes.entries()) { const refs=new Set<string>(); visit(n.row,refs);
    for (const id of refs) for (const other of identities.get(id)??[]) { edges[i]!.add(other); edges[other]!.add(i); }
  }
  const selected=new Set<number>(); const queue:number[]=[];
  for (const [i,n] of nodes.entries()) if (modules.includes(exportModule(n.table)) || n.table==='workspace_revisions') { selected.add(i);queue.push(i); }
  for(let p=0;p<queue.length;p++) for(const other of edges[queue[p]!]!) if(!selected.has(other)){selected.add(other);queue.push(other);}
  const data:Record<string,unknown[]>={}; const dependencies:Record<string,number>={};
  for(const [i,n] of nodes.entries()) if(selected.has(i)) { (data[n.table]??=[]).push(n.row); if(!modules.includes(exportModule(n.table)) && n.table!=='workspace_revisions') dependencies[n.table]=(dependencies[n.table]??0)+1; }
  const counts=Object.fromEntries(Object.entries(data).map(([table,rows])=>[table,rows.length]));
  return {data,manifest:{...file.manifest,kind:'modules',modules,dependencies,counts,total:Object.values(counts).reduce((a,b)=>a+b,0),sha256:sha256(canonicalJson(data))}};
}

export const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

interface ColumnRow {
  table_name: string;
  column_name: string;
  data_type: string;
}
async function schemaVersion(tx: Queryable) {
  return (await tx.query<{ version: number }>('SELECT version FROM schema_version WHERE singleton=true')).rows[0]?.version ?? 0;
}
async function columns(tx: Queryable) {
  const rows = (
    await tx.query<ColumnRow>(
      `SELECT c.table_name, c.column_name, c.data_type FROM information_schema.columns c
       JOIN information_schema.tables t ON t.table_schema=c.table_schema AND t.table_name=c.table_name
       WHERE c.table_schema='public' AND t.table_type='BASE TABLE' ORDER BY c.table_name, c.ordinal_position`,
    )
  ).rows;
  const byTable = new Map<string, ColumnRow[]>();
  for (const row of rows) byTable.set(row.table_name, [...(byTable.get(row.table_name) ?? []), row]);
  return byTable;
}

function finish(
  kind: ExportManifest['kind'],
  scope: Scope,
  owner: string,
  version: number,
  now: Date,
  data: Record<string, unknown[]>,
  excluded: ExportManifest['excluded'],
  selection?: ExportManifest['selection'],
): ExportFile {
  const counts = Object.fromEntries(Object.entries(data).map(([table, rows]) => [table, rows.length]));
  const manifest: ExportManifest = {
    format: 'imperador-v1-export',
    formatVersion: 1,
    kind,
    scope,
    schemaVersion: version,
    exportedAt: now.toISOString(),
    ownerId: owner,
    counts,
    total: Object.values(counts).reduce((sum, count) => sum + count, 0),
    algorithm: 'sha256',
    sha256: sha256(canonicalJson(data)),
    canonicalization: CANONICALIZATION,
    excluded,
    ...(selection ? { selection } : {}),
  };
  return { manifest, data };
}

/** Exporta todas as tabelas com owner_id + scope do âmbito pedido, mais as preferências do proprietário. */
export async function buildExport(tx: Queryable, owner: string, scope: Scope, now: Date, modules?: ExportModule[]): Promise<ExportFile> {
  const byTable = await columns(tx);
  const data: Record<string, unknown[]> = {};
  const excludedTables: string[] = [];
  const excludedColumns: Record<string, string[]> = {};
  for (const [table, cols] of byTable) {
    const names = cols.map((col) => col.column_name);
    const scoped = names.includes('owner_id') && names.includes('scope');
    const ownerLevel = exportOwnerTable(table) && names.includes('owner_id');
    if (!scoped && !ownerLevel) continue;
    if (!exportTableAllowed(table, scope)) {
      excludedTables.push(table);
      continue;
    }
    const dropped = cols
      .filter((col) => !exportColumnAllowed(col.column_name, col.data_type))
      .map((col) => col.column_name);
    if (dropped.length) excludedColumns[table] = dropped;
    const order = names.includes('id') ? 't.id' : 't::text';
    const audit = table === 'mutation_audit';
    const rows = (
      await tx.query<{ row: Record<string, unknown> }>(
        `SELECT to_jsonb(t) - $${scoped || audit ? 3 : 2}::text[] AS row FROM "${table}" t
         WHERE t.owner_id=$1${scoped ? ' AND t.scope=$2' : audit ? ' AND EXISTS(SELECT 1 FROM command_receipts c WHERE c.owner_id=t.owner_id AND c.operation_id=t.operation_id AND c.scope=$2)' : ''} ORDER BY ${order}`,
        scoped || audit ? [owner, scope, dropped] : [owner, dropped],
      )
    ).rows.map((item) => item.row);
    data[table] = rows;
  }
  const file = finish('scope', scope, owner, await schemaVersion(tx), now, data, {
    tables: excludedTables.sort(),
    columns: excludedColumns,
  });
  return modules?.length ? selectModules(file, modules) : file;
}

/** Exportação seletiva da Saúde: só o período e os campos escolhidos; lacunas continuam ausentes (nunca zero). */
export async function buildHealthExport(
  tx: Queryable,
  owner: string,
  request: HealthExportRequest,
  now: Date,
): Promise<ExportFile> {
  const columnsByField = {
    mood: 'mood',
    energy: 'energy',
    sleepMinutes: 'sleep_minutes',
    trainingMinutes: 'training_minutes',
    note: 'note',
  } as const;
  const checkinFields = request.fields.filter((field): field is keyof typeof columnsByField => field !== 'factors');
  const data: Record<string, unknown[]> = {};
  if (checkinFields.length) {
    const rows = (
      await tx.query<Record<string, unknown>>(
        `SELECT id, to_char(date,'YYYY-MM-DD') AS date, recorded_at, ${checkinFields.map((f) => columnsByField[f]).join(', ')}
         FROM health_checkins WHERE owner_id=$1 AND scope='pessoal' AND deleted_at IS NULL
         AND date BETWEEN $2::date AND $3::date ORDER BY date, recorded_at, id`,
        [owner, request.from, request.to],
      )
    ).rows;
    data.checkins = rows
      .map((row) => {
        const item: Record<string, unknown> = {
          id: row.id,
          date: row.date,
          recordedAt: new Date(row.recorded_at as string).toISOString(),
        };
        let informed = false;
        for (const field of checkinFields) {
          const value = row[columnsByField[field]];
          if (value === null || value === '') continue;
          item[field] = value;
          informed = true;
        }
        return informed ? item : null;
      })
      .filter((item) => item !== null);
  }
  if (request.fields.includes('factors')) {
    data.factors = (
      await tx.query<Record<string, unknown>>(
        `SELECT id, name, description, archived_at IS NOT NULL AS archived FROM health_factors
         WHERE owner_id=$1 AND scope='pessoal' ORDER BY lower(name), id`,
        [owner],
      )
    ).rows;
    data.factorDays = (
      await tx.query<Record<string, unknown>>(
        `SELECT factor_id AS "factorId", to_char(date,'YYYY-MM-DD') AS date, present FROM health_factor_days
         WHERE owner_id=$1 AND scope='pessoal' AND cleared_at IS NULL AND date BETWEEN $2::date AND $3::date
         ORDER BY date, factor_id`,
        [owner, request.from, request.to],
      )
    ).rows;
  }
  return finish(
    'health-selective',
    'pessoal',
    owner,
    await schemaVersion(tx),
    now,
    data,
    { tables: [], columns: {} },
    { from: request.from, to: request.to, fields: request.fields },
  );
}

/** Verificador: confere contagens, total e SHA-256 do manifesto contra o conteúdo do arquivo. */
export function verifyExport(file: unknown): ExportVerification {
  const { problems, canonical, declared } = inspectExport(file);
  if (declared && canonical && sha256(canonical) !== declared)
    problems.push('SHA-256 divergente: o conteúdo foi alterado depois da exportação.');
  return { ok: problems.length === 0, problems };
}

/** Nome sugerido do arquivo para Content-Disposition (sem dados pessoais). */
export function exportFileName(file: ExportFile): string {
  const stamp = file.manifest.exportedAt.slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
  return file.manifest.kind === 'health-selective'
    ? `imperador-saude-${stamp}.json`
    : `imperador-${file.manifest.scope}-${stamp}.json`;
}
