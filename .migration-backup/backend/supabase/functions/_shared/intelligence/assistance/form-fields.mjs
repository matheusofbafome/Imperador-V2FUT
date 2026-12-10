// Current form values are declared input. inputOnly fields can inform guidance,
// but are never a target for model-generated autofill or a domain write.
const text=max=>({type:'text',max}),ref=kind=>({type:'reference',kind}),refs=kind=>({type:'references',kind});
const fact=(max=160)=>({...text(max),inputOnly:true});
const facts=(count=12,max=160)=>({type:'texts',count,max,inputOnly:true});
export const FORM_FIELDS={
 task:{title:text(160),description:text(4000),project:ref('project'),section:ref('project_section'),studySubjectId:ref('study_subject'),date:fact(40),plannedDate:fact(40),plannedTime:fact(20),estimate:fact(20),priority:fact(40),status:fact(40),dueType:fact(40),dueTime:fact(20),planningFlexible:fact(10),waitingReason:fact(1000),labels:facts(20),dependsOn:facts(20),studyGoal:text(300),studyTargetLevel:fact(100),studyDays:facts(7,20),studyMinutes:fact(20),studyStartDate:fact(40),studyEndDate:fact(40),studyTime:fact(20)},
 project:{name:text(160),goal:text(3000),criteria:text(3000),description:text(3000),lifecycle:fact(40),targetDate:fact(40),targetMonth:fact(20),targetYear:fact(10),goalPrecision:fact(40)},
 project_section:{name:text(100),project:{...ref('project'),inputOnly:true}},
 project_relation:{from:{...ref('project'),inputOnly:true},to:{...ref('project'),inputOnly:true},type:{type:'enum',values:['depends_on','parent_of','related_to'],inputOnly:true}},
 project_references:{project:{...ref('project'),inputOnly:true},sourceIds:{...refs('source'),inputOnly:true}},
 followup:{title:text(160),source:fact(3000),intervalDays:fact(20),nextCheckDate:fact(40),expectedDate:fact(40),project:{...ref('project'),inputOnly:true}},
 milestone:{title:text(160),criteria:text(2000),date:fact(40),evidence:fact(3000),done:fact(10),project:{...ref('project'),inputOnly:true}},
 checklist:{text:text(160),task:{...ref('task'),inputOnly:true}},
 study_subject:{name:text(80),goal:text(200),projectIds:refs('project')},
 study_material:{title:text(140),notes:text(2000),subject:ref('study_subject'),reference:fact(2000)},
 study_review:{title:text(140),subject:ref('study_subject'),date:fact(40)},
 study_program:{title:text(160),targetLevel:fact(160),minutes:fact(20),time:fact(20),startDate:fact(40),endDate:fact(40),days:facts(7,20)},
 study_schedule:{topic:text(160),subject:{...ref('study_subject'),inputOnly:true},day:facts(7,20),date:fact(40),minutes:fact(20),time:fact(20),startDate:fact(40),endDate:fact(40)},
 study_session:{topic:fact(160),note:fact(4000),subject:{...ref('study_subject'),inputOnly:true},date:fact(40),minutes:fact(20)},
 finance_obligation:{title:text(140),direction:{type:'enum',values:['pay','receive'],inputOnly:true},categoryId:ref('finance_category'),projectIds:refs('project'),amount:fact(80),currency:fact(20),date:fact(40),mode:fact(40),count:fact(20)},
 finance_account:{name:text(120),nickname:text(120),bank:fact(160),type:fact(60),currency:fact(20),opening:fact(80),date:fact(40)},
 finance_category:{name:text(120),direction:fact(40)},
 finance_budget:{category:{...ref('finance_category'),inputOnly:true},currency:fact(20),month:fact(20),amount:fact(80)},
 finance_settlement:{obligation:{...ref('finance_obligation'),inputOnly:true},account:{...ref('finance_account'),inputOnly:true},amount:fact(80),currency:fact(20),date:fact(40)},
 finance_transfer:{from:{...ref('finance_account'),inputOnly:true},to:{...ref('finance_account'),inputOnly:true},amount:fact(80),currency:fact(20),date:fact(40)},
 routine:{title:text(100),description:text(1000),kind:{type:'enum',values:['habit','routine'],inputOnly:true},steps:{type:'texts',max:160,count:6},minutes:fact(20),day:fact(40),time:fact(20),weekdays:facts(7,20)},
 health_task:{title:text(160)},
 health_checkin:{mood:fact(40),energy:fact(40),sleep:fact(40),factors:facts(20,160),date:fact(40),note:fact(4000)},
 health_factor:{name:fact(160)},
 source:{name:text(160),description:text(5000),projectIds:refs('project')},
 source_document:{source:{...ref('source'),inputOnly:true},documentState:fact(100),evidence:fact(3000),validUntil:fact(40)},
 day_context:{text:fact(4000),availableFrom:fact(20),availableTo:fact(20),project:{...ref('project'),inputOnly:true},mode:fact(40),maxActions:fact(20),includeBacklog:fact(10)},
 postpone:{date:fact(40),time:fact(20),originKind:fact(40),originId:fact(160)}
};
export const FORM_KIND=Object.fromEntries(Object.keys(FORM_FIELDS).map(k=>[k,k==='health_task'?'task':k==='study_session'?'study_log':['project_relation','project_references','checklist','finance_settlement','finance_transfer','source_document','day_context','postpone'].includes(k)?null:k]));
export const PERSONAL_FORM_KINDS=new Set(Object.keys(FORM_FIELDS).filter(k=>k.startsWith('health_')||k.startsWith('study_')||k==='routine'));
export const FORM_COMMIT_KINDS=Object.fromEntries(Object.keys(FORM_FIELDS).map(kind=>[kind,({project_relation:['project_relation'],project_references:['project','source'],checklist:['task'],study_schedule:['study_schedule','study_plan','active_focus'],finance_obligation:['finance_obligation','finance_series'],finance_settlement:['finance_operation','finance_transaction','finance_obligation'],finance_transfer:['finance_operation','finance_transaction'],source_document:['source'],day_context:['day_context'],postpone:['followup','routine_occurrence']})[kind]||[FORM_KIND[kind]]]));
