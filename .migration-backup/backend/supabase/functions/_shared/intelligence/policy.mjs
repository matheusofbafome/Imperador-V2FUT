// Saved owner policy. Administrative/provider configuration is a separate gate.
const scopePolicy=enabled=>({enabled,mode:'preview',maxActionsPerDay:3,allowedSourceIds:[],allowFinanceContext:false,allowHealthContext:false});
export const defaultIntelligencePolicy=()=>({enabled:false,contextAccess:'selected',scopes:{pessoal:scopePolicy(true),profissional:scopePolicy(false)}});
const plain=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const only=(value,keys)=>Object.keys(value).every(key=>keys.includes(key));
const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_:.@/-]{0,159}$/.test(value)&&!value.includes('..');
export function validateIntelligencePolicy(value){
 if(!plain(value)||!only(value,['enabled','scopes','contextAccess'])||value.contextAccess!==undefined&&!['selected','all_app'].includes(value.contextAccess)||typeof value.enabled!=='boolean'||!plain(value.scopes)||!only(value.scopes,['pessoal','profissional']))throw Error('Preferências da IA inválidas.');
 for(const scope of ['pessoal','profissional']){
  const p=value.scopes[scope];
  if(!plain(p)||!only(p,['enabled','mode','maxActionsPerDay','allowedSourceIds','allowFinanceContext','allowHealthContext'])||typeof p.enabled!=='boolean'||!['preview','create','plan'].includes(p.mode)||!Number.isInteger(p.maxActionsPerDay)||p.maxActionsPerDay<1||p.maxActionsPerDay>20||typeof p.allowFinanceContext!=='boolean'||p.allowHealthContext!==undefined&&typeof p.allowHealthContext!=='boolean'||scope==='profissional'&&p.allowHealthContext===true||!Array.isArray(p.allowedSourceIds)||p.allowedSourceIds.length>100||p.allowedSourceIds.some(x=>!id(x))||new Set(p.allowedSourceIds).size!==p.allowedSourceIds.length)throw Error('Confira autonomia, limite diário e fontes da IA.');
 }
 return value;
}
export function readIntelligencePolicy(value){
 if(value===undefined||value===null)return defaultIntelligencePolicy();
 validateIntelligencePolicy(value);return JSON.parse(JSON.stringify(value));
}
