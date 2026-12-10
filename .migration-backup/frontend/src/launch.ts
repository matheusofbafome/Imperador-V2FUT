import type { Bootstrap } from './data/types';
import { hydrate } from './data/adapter';
import { createCoordinator } from './coordinator';
import shell from './runtime/shell.html?raw';
import {mountIntelligence} from './features/configuracoes/inteligencia';
import {mountKnowledgeImport} from './features/conhecimento/importacao';
import {civilDay,installDayChangeGuard} from './day-rollover';
import {mountAssistance} from './features/assistencia';
import {mountInsights} from './features/notificacoes/insights';
import {mountArchiveLifecycle} from './features/tarefas/exclusao';
import {mountVisualChoices} from './features/visual-choices';
import {requestAssistance,readAssistance,applyAssistance,dismissAssistance,undoAssistance,assistanceHistory} from './api';
import {previewLifecycle,applyLifecycle} from './api';
import atenaLogo from './assets/atena.png';
import './features/assistencia/styles.css';
import './features/visual-choices/styles.css';
declare global {interface Window {GNProduction:{timezone:string}}}
export async function launch(initial:Bootstrap,signOut:()=>Promise<void>){
 const preferences=initial.entities.find(e=>e.kind==='runtime_preferences'&&!e.deleted)?.data;
 const requested=preferences?.value?.timezone||preferences?.timezone||'Europe/Paris';
 let timezone='Europe/Paris';try{new Intl.DateTimeFormat('en-CA',{timeZone:requested}).format();timezone=requested;}catch{/* Ignore a stale unsupported preference. */}
 const today=civilDay(new Date(),timezone);
 const {state,projects}=hydrate(initial,today);
 window.GNProduction={timezone};
 document.getElementById('root')!.innerHTML=shell;
 document.querySelectorAll<HTMLImageElement>('[data-app-logo]').forEach(image=>{image.src=atenaLogo;});
 const bridge=createCoordinator(initial,state,projects);
 const nativeInterval=window.setInterval.bind(window);
 const dayGuard=installDayChangeGuard({today,timezone,bridge,interval:nativeInterval});
 // Runtime jobs act on authenticated state and pass through the same commit coordinator.
 window.setInterval=((handler:TimerHandler,delay?:number,...args:any[])=>nativeInterval(()=>dayGuard.run(()=>{if(typeof handler==='function'){handler(...args);bridge.check();}}),delay)) as typeof window.setInterval;
 const {mountRuntime}=await import('./runtime/load');
 const context=mountRuntime({state,projects,today,bridge,signOut});
 mountIntelligence(context,bridge,undefined,atenaLogo);
 mountInsights(context,bridge,atenaLogo);
 mountKnowledgeImport(context,bridge);
 mountArchiveLifecycle(context,bridge,{preview:previewLifecycle,apply:applyLifecycle},atenaLogo);
 (context.plugins as Record<string,any>).assistance=mountAssistance(context,bridge,{request:requestAssistance,result:readAssistance,apply:applyAssistance,dismiss:dismissAssistance,undo:undoAssistance,history:assistanceHistory},atenaLogo);
 const visualChoices=mountVisualChoices(document.getElementById('root')!);
 context.renderHooks?.push(visualChoices.refresh);
 window.addEventListener('gn:password-setup',()=>context.actions['change-password']());
 context.renderHooks?.push(dayGuard.check);
 return context;
}
