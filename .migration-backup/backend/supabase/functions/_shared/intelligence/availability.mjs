const reasons=new Set(['ready','unconfigured','disabled','missing_key','pricing_expired','budget_exhausted','uncertain_usage','unverified','provider_error','unavailable','policy_disabled']);
/** Authenticated diagnostic only. A past valid inference is an observation, not an uptime promise. */
export function automationAvailability(raw,{hasKey=false,now=Date.now()}={}){
 const fresh=Number.isFinite(Date.parse(raw?.checkedAt))&&Date.parse(raw.checkedAt)<=now+1000&&Date.parse(raw.validUntil)>now&&Date.parse(raw.validUntil)<=Date.parse(raw.checkedAt)+180000;
 const reason=!hasKey?'missing_key':fresh&&reasons.has(raw?.reason)?raw.reason:'unavailable';
 const confirmed=Number.isFinite(Date.parse(raw?.lastConfirmedAt))&&Date.parse(raw.lastConfirmedAt)<=now+1000;
 const available=reason==='ready'&&raw?.available===true&&confirmed;
 const scopes=Object.fromEntries(['pessoal','profissional'].map(scope=>{
  const item=raw?.scopes?.[scope];return [scope,{available:available&&item?.available===true&&item?.reason==='ready',reason:available&&reasons.has(item?.reason)?item.reason:reason}];
 }));
 return {available,reason,checkedAt:fresh?raw.checkedAt:new Date(now).toISOString(),validUntil:fresh?raw.validUntil:new Date(now+180000).toISOString(),lastConfirmedAt:confirmed?raw.lastConfirmedAt:null,manualEvaluationAllowed:hasKey&&fresh&&['ready','unverified','provider_error'].includes(reason)&&raw?.manualEvaluationAllowed===true,scopes};
}
