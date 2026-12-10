// Public V1 wire contract. Kept local so the frontend build has no parent-directory dependency.
export type Scope = 'pessoal' | 'profissional';
export type RecordData = Record<string, any>;
export interface EntityDraft { id: string; kind: string; scope: Scope; area: string; data: RecordData; }
export interface Entity extends EntityDraft { version: number; deleted: boolean; updatedAt: string; }
export interface Change { op: 'put' | 'delete'; kind: string; id: string; expectedVersion: number | null; data?: RecordData; }
export interface FinanceIntent { type: 'settle' | 'transfer' | 'reverse' | 'cancel'; id: string; input: {obligationId?: string; accountId?: string; cents?: number; date?: string; from?: string; to?: string; transactionId?: string; reason?: string}; }
export interface Command { operationId: string; baseRevision: number; scope: Scope; changes: Change[]; finance?: FinanceIntent[]; reason?: string; automation?:boolean; }
export type AutomationReason='ready'|'unconfigured'|'disabled'|'missing_key'|'pricing_expired'|'budget_exhausted'|'uncertain_usage'|'unverified'|'provider_error'|'unavailable'|'policy_disabled';
export interface AutomationAvailability {available:boolean;reason:AutomationReason;checkedAt:string;validUntil:string;lastConfirmedAt:string|null;manualEvaluationAllowed?:boolean;scopes:Record<Scope,{available:boolean;reason:AutomationReason}>;}
export interface SchedulerStatus {mode:'deterministic-study'|'deterministic-core';configured:boolean;enabled:boolean;healthy:boolean;lastRunAt:string|null;lastSuccessAt:string|null;lastStatus:string;lastErrorCode:string|null;}
export interface IntelligenceScopePolicy {enabled:boolean;mode:'preview'|'create'|'plan';maxActionsPerDay:number;allowedSourceIds:string[];allowFinanceContext:boolean;allowHealthContext?:boolean;}
export interface IntelligencePolicy {enabled:boolean;contextAccess?:'selected'|'all_app';scopes:Record<Scope,IntelligenceScopePolicy>;}
export interface IntelligenceAction {id:string;type:string;title:string|null;reason:string;priority:string|null;taskId:string|null;projectId:string|null;plannedDate:string|null;plannedTime:string|null;primary?:{kind:string;id:string;version:number}|null;references?:Array<{kind:string;id:string;version:number}>;}
export interface IntelligenceJob {id:string;scope:Scope;status:string;createdAt:string;summary:string;actions:IntelligenceAction[];canApply:boolean;canUndo:boolean;}
export interface ReflectionSelection {date:string;sourceId:string;sourceVersion:number;text:string;sourceName:string;origin:string;reference:string;classification:'quotation'|'authorial';method:'ai_selection';}
export interface IntelligenceView {reflection?:ReflectionSelection|null;configured:boolean;enabled:boolean;state:string;month:string;spentMicrousd:number;reservedMicrousd:number;admissionLimitMicrousd:number;hardLimitMicrousd:number;jobs:IntelligenceJob[];}
export interface Bootstrap { schemaVersion: 1; revision: number; serverTime: string; entities: Entity[]; capabilities: {private: true; openai: boolean;scheduler?:SchedulerStatus;automationAvailability?:AutomationAvailability};intelligence?:IntelligenceView; }
export interface ContextWarning {code: string; kind?: string; id?: string; projectId?: string; field?: string; value?: string; message: string; fingerprint?: string; acknowledged?: boolean;}
export interface Receipt { operationId: string; revision: number; entities: Entity[]; replayed: boolean; warnings?: ContextWarning[]; }
export interface ApiError { error: {code: string; message: string; revision?: number; details?: {warnings: ContextWarning[]}}; }
export interface GoalException {confirmed: true; kind: 'task'|'milestone'|'study_program'; projectId: string; projectVersion: string; recordVersion: string; taskVersion?: string; fingerprint: string; reason: string; confirmedAt: string;}
export interface ProjectGoal {targetPrecision?: 'day'|'month'|'year'; targetDate?: string; targetMonth?: string; targetYear?: string;}
export interface StudyProgram {id: string; area: 'pessoal'|'estudos'; subject: string; project: string; section?: string; title: string; targetLevel?: string; startDate: string; endDate?: string; days: number[]; minutes: number; time?: string; active?: boolean; status?: 'active'|'paused'|'completed'|'cancelled'; activeTaskId?: string; lastGeneratedDate?: string; goalException?: GoalException;}
