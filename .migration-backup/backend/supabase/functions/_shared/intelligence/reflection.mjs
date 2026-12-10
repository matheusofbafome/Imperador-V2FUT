import {readIntelligencePolicy} from './policy.mjs';
const bytes=value=>new TextEncoder().encode(value).length;
export const eligibleReflection=source=>!!source&&source.reflectionEligible===true&&['quotation','authorial'].includes(source.reflectionType)&&typeof source.description==='string'&&!!source.description.trim()&&bytes(source.description)<=600&&!source.archived&&!source.archived_at&&!['saude','profissional'].includes(source.area)&&!['health','medical'].includes(source.sensitivity)&&source.containsHealthData!==true&&(source.reflectionType!=='quotation'||typeof source.reference==='string'&&!!source.reference.trim());

// Revalidated when creating AND displaying a selection. No generated quote,
// diagnosis, religious judgment, health inference or new task is produced here.
export function resolveReflection(snapshot,{sourceId,sourceVersion,date},{ownerId,today}={}){
 if(!snapshot||snapshot.ownerId!==ownerId||date!==today||!/^\d{4}-\d{2}-\d{2}$/.test(today||''))return null;
 const prefs=snapshot.entities.filter(r=>!r.deleted&&r.kind==='runtime_preferences'&&r.scope==='pessoal');
 if(prefs.length!==1||prefs[0].data.hidePhrase||prefs[0].data.routineInspirationHidden)return null;
 let policy;try{policy=readIntelligencePolicy(prefs[0].data.intelligence);}catch{return null;}
 if(!policy.enabled||!policy.scopes.pessoal.enabled||!policy.scopes.pessoal.allowedSourceIds.includes(sourceId))return null;
 const row=snapshot.entities.find(r=>!r.deleted&&r.kind==='source'&&r.id===sourceId&&r.scope==='pessoal');
 if(!row||row.version!==sourceVersion||!eligibleReflection({...row.data,area:row.area||row.data.area})||row.ownerId&&row.ownerId!==ownerId||row.owner_id&&row.owner_id!==ownerId)return null;
 return {date,sourceId,sourceVersion,text:row.data.description,sourceName:row.data.name,origin:typeof row.data.origin==='string'?row.data.origin.slice(0,160):'Cadastro manual',reference:typeof row.data.reference==='string'?row.data.reference.slice(0,600):'',classification:row.data.reflectionType,method:'ai_selection'};
}
