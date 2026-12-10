import type {Scope,Receipt} from '../../../data/types';
export interface LifecycleTarget {action:'archive'|'delete';kind:'project'|'task';id:string;scope:Scope;}
export interface LifecyclePreview extends LifecycleTarget {
 title:string;baseRevision:number;previewHash:string;targetVersion:number;
 counts:Array<{kind:string;action:'archive'|'delete'|'unlink'|'preserve'|'pause';count:number}>;
 dependents:Array<{relationId:string;projectId:string;name:string;relationType:string}>;
 warnings:string[];blockers:string[];
}
export interface LifecycleRequest extends LifecycleTarget {
 baseRevision:number;previewHash:string;targetVersion:number;operationId:string;
 decisions:Array<{relationId:string;choice:'keep'|'unlink'}>;
}
export interface LifecycleTransport {preview(input:LifecycleTarget):Promise<LifecyclePreview>;apply(input:LifecycleRequest):Promise<Receipt>;}
