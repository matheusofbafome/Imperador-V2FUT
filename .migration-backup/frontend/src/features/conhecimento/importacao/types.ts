import type {Receipt} from '../../../data/types';
export interface ImportSelection {
 schemaVersion:1;scope:'pessoal';entities:Record<string,unknown>[];
 manifest:{scope:'pessoal';sources:Array<{id:string;path:string;sha256:string}>};
}
export interface ImportPreview {
 schemaVersion:1;selectionHash:string;baseRevision:number;status:string;
 summary:{selected:number;create:number;unchanged:number;conflicts:number;links:number;warnings:number};
 records:Array<{kind:string;id:string;title:string;state:'new'|'unchanged'|'conflict'}>;
 sources:Array<{id:string;path:string;sha256:string}>;
 warnings:Array<{code:string;message:string}>;canApply:boolean;
}
export interface ImportRequest {selection:ImportSelection;selectionHash:string;baseRevision:number;}
export type ImportResult=Receipt&{status:'imported'|'already_present'};
