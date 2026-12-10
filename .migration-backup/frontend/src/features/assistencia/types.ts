import type {Scope,Entity,Receipt} from '../../data/types';

export type Purpose='form_assist'|'guided_plan';
export type PlanKind='project'|'project_section'|'task'|'study_subject';
export interface Reference {kind:string;id:string;version:number|null;}
export interface Suggestion {id:string;field:string;value:string|string[];reason:string;references:Reference[];}
export interface NextStep {id:string;intent:string;target:Reference;label:string;reason:string;}
export interface PlanItem {id:string;kind:PlanKind;name:string;description:string|null;goal:string|null;criteria:string|null;project:Reference|null;section:Reference|null;subject:Reference|null;reason:string;references:Reference[];}
export interface Proposal {version:1;purpose:Purpose;message:string;suggestions:Suggestion[];nextSteps:NextStep[];plan:PlanItem[];questions:string[];requiresReview?:boolean;expiresAt:string;}
export interface AssistanceResult {jobId:string|null;purpose:Purpose;status:string;requestHash:string;proposal:Proposal|null;replayed:boolean;retryAfterSeconds?:number;rateLimitReason?:string;continuationState?:'next_step'|'question'|'sufficient';}
export interface FormRequest {purpose:'form_assist';requestId:string;scope:Scope;references:Reference[];trigger:'field_completed'|'opened'|'saved';form:{kind:string;instanceId:string;entityId:string|null;entityVersion:number|null;fields:Record<string,string|string[]>};requestedFields:string[];committedOperationId?:string;committedEntity?:Reference;}
export interface GuidedRequest {purpose:'guided_plan';requestId:string;scope:Scope;references:Reference[];request:string;allowedKinds:PlanKind[];previousJobIds?:string[];}
export type AssistanceRequest=FormRequest|GuidedRequest;
export interface ApplyResult {status:string;receipt?:Receipt;entities?:Entity[];created?:Reference[];jobId?:string;}
export interface HistoryJob {id:string;scope:Scope;status:'applied'|'undone'|'expired';createdAt:string;created:Reference[];canUndo:boolean;}
export interface ConversationTurn {jobId:string;request:string|null;message:string;questions:string[];createdAt:string;contextUsable:boolean;}
export interface AssistanceHistory {jobs:HistoryJob[];conversations?:Array<{scope:Scope;turns:ConversationTurn[]}>;}
export interface Transport {request(input:AssistanceRequest):Promise<AssistanceResult>;result(jobId:string):Promise<AssistanceResult>;apply(jobId:string,selectedItemIds:string[]):Promise<ApplyResult>;dismiss(jobId:string):Promise<unknown>;undo?(jobId:string):Promise<unknown>;history?():Promise<AssistanceHistory>;}
