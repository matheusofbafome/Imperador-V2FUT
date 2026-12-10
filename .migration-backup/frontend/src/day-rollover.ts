type DayBridge={paused:boolean;requestDayChange:(date:string)=>void;canReloadForDayChange:()=>boolean};
type GuardOptions={today:string;timezone:string;bridge:DayBridge;now?:()=>Date;reload?:()=>void;interval?:typeof window.setInterval};
const installed=new WeakMap<Window,()=>void>();
export function civilDay(date:Date,timezone:string){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
 const field=(name:string)=>parts.find(p=>p.type===name)!.value;
 return `${field('year')}-${field('month')}-${field('day')}`;
}
/** Detect before dated runtime callbacks, plus while visible with no interaction.
 * Never reload automatically: drafts, dialogs, measured time and recovery remain
 * in this window until an explicit update is both requested and safe.
 */
export function installDayChangeGuard({today,timezone,bridge,now=()=>new Date(),reload=()=>location.reload(),interval=window.setInterval.bind(window)}:GuardOptions){
 installed.get(window)?.();
 let pending='',stopped=false,node:HTMLElement|undefined;
 const listeners:Array<()=>void>=[];
 function paint(){
  if(!pending||stopped)return;
  if(!node?.isConnected){node=document.createElement('section');node.id='day-change-notice';node.className='production-connection';node.setAttribute('aria-label','Mudança de dia');
   const text=document.createElement('p');text.dataset.dayChangeText='';text.setAttribute('role','status');
   const button=document.createElement('button');button.type='button';button.className='xp-button primary';button.dataset.action='day-change-update';button.textContent='Atualizar para o novo dia';
   button.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();check();if(bridge.canReloadForDayChange())reload();else paint();});
   node.append(text,button);(document.getElementById('root')||document.body).prepend(node);
  }
  const safe=bridge.canReloadForDayChange();
  node.querySelector<HTMLElement>('[data-day-change-text]')!.textContent=`O dia mudou para ${pending}. As automações locais do dia anterior foram pausadas. ${safe?'Você pode atualizar a página.':'Conclua ou cancele a edição aberta e revise qualquer medição antes de atualizar. Nada foi recarregado.'}`;
  // Keep the button reachable; safety is checked again on click, even after async saves.
  node.querySelector('button')!.setAttribute('aria-disabled',String(!safe));
 }
 function check(){if(stopped)return;const current=civilDay(now(),timezone);if(current!==today){pending=current;bridge.requestDayChange(current);paint();}}
 const on=(target:Window|Document,name:string,handler:EventListener,capture=false)=>{target.addEventListener(name,handler,capture);listeners.push(()=>target.removeEventListener(name,handler,capture));};
 on(document,'visibilitychange',()=>{if(document.visibilityState==='visible')check();},true);
 on(window,'focus',check,true);
 for(const event of ['click','submit','input','change','close'])on(document,event,check,true);
 // Use the original interval, never the runtime wrapper that this guard suspends.
 const id=interval(check,30000);
 const dispose=()=>{stopped=true;window.clearInterval(id);listeners.forEach(fn=>fn());node?.remove();if(installed.get(window)===dispose)installed.delete(window);};
 installed.set(window,dispose);check();
 return {check,dispose,run(callback:()=>void){check();if(!bridge.paused)callback();}};
}
