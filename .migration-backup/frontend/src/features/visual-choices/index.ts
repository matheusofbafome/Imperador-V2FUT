import {visualChoiceDefinitions} from './catalog';

export interface ChoiceDefinition {
 id:string;
 selector:string;
 label?:string;
 variant?:'mood'|'compact'|'default';
 options:Record<string,{icon:string;label?:string}>;
}
export interface VisualChoices {refresh():void;dispose():void;}
interface ChoiceState {
 select:HTMLSelectElement; definition:ChoiceDefinition; wrapper:HTMLDivElement; group:HTMLDivElement;
 error:HTMLParagraphElement; label:HTMLLabelElement|null; controls:Map<string,HTMLButtonElement>;
 original:{hidden:boolean;tabIndex:string|null;ariaHidden:string|null}; restore:()=>void; signature:string;
 invalidShown:boolean;
}

/** Progressive presentation only: the original select remains the canonical form control. */
export function mountVisualChoices(root:HTMLElement,definitions:ChoiceDefinition[]=visualChoiceDefinitions):VisualChoices {
 const doc=root.ownerDocument,win=doc.defaultView!;
 const states=new Map<HTMLSelectElement,ChoiceState>();
 let disposed=false,refreshing=false,queued=false,sequence=0;
 let pendingFocus:{definition:ChoiceDefinition;formId:string;name:string;id:string}|null=null;
 const selects=()=>Array.from(root.querySelectorAll<HTMLSelectElement>('select'));
 const includes=(select:HTMLSelectElement)=>root.contains(select);
 const disabled=(select:HTMLSelectElement)=>select.matches(':disabled');
 const definitionFor=(select:HTMLSelectElement)=>definitions.find(d=>select.matches(d.selector));
 const setAttr=(element:Element,name:string,value:string)=>{if(element.getAttribute(name)!==value)element.setAttribute(name,value);};
 const restoreAttr=(element:Element,name:string,value:string|null)=>value===null?element.removeAttribute(name):element.setAttribute(name,value);
 const mapped=(definition:ChoiceDefinition,option:HTMLOptionElement)=>definition.options[option.value]||(option.value===''?{icon:'—'}:null);
 const labelText=(label:HTMLLabelElement|null)=>{if(!label)return '';const copy=label.cloneNode(true) as HTMLElement;copy.querySelectorAll('select,input,textarea,button').forEach(control=>control.remove());return copy.textContent?.trim()||'';};
 function valid(select:HTMLSelectElement,definition:ChoiceDefinition){
  const options=Array.from(select.options),values=options.filter(o=>o.value!=='');
  return !select.multiple&&select.size<=1&&!select.querySelector('optgroup')&&values.length>=2&&values.length<=6&&options.length<=7
   &&new Set(options.map(o=>o.value)).size===options.length&&options.every(o=>!!mapped(definition,o))
   &&(!select.hidden||states.has(select))&&!select.closest('.atena-window');
 }
 function schedule(){if(disposed||queued)return;queued=true;queueMicrotask(()=>{queued=false;refresh();});}
 function icon(code:string){
  const span=doc.createElement('span');span.className='vn-choice-icon';span.setAttribute('aria-hidden','true');
  const match=/^energy-([1-5])$/.exec(code);
  if(!match){span.textContent=code;return span;}
  const ns='http://www.w3.org/2000/svg',svg=doc.createElementNS(ns,'svg');
  svg.setAttribute('viewBox','0 0 40 24');svg.setAttribute('focusable','false');svg.setAttribute('aria-hidden','true');
  svg.classList.add('vn-energy-icon');
  const shell=doc.createElementNS(ns,'rect');shell.setAttribute('x','1');shell.setAttribute('y','3');shell.setAttribute('width','34');shell.setAttribute('height','18');shell.setAttribute('rx','3');shell.setAttribute('fill','#fff');shell.setAttribute('stroke','currentColor');shell.setAttribute('stroke-width','2');svg.append(shell);
  const cap=doc.createElementNS(ns,'rect');cap.setAttribute('x','36');cap.setAttribute('y','8');cap.setAttribute('width','3');cap.setAttribute('height','8');cap.setAttribute('rx','1');cap.setAttribute('fill','currentColor');svg.append(cap);
  for(let n=0;n<5;n++){const bar=doc.createElementNS(ns,'rect');bar.setAttribute('x',String(5+n*5.5));bar.setAttribute('y','7');bar.setAttribute('width','4');bar.setAttribute('height','10');bar.setAttribute('rx','1');bar.setAttribute('fill',n<Number(match[1])?'currentColor':'#dce4e9');svg.append(bar);}
  span.append(svg);return span;
 }
 function enabledButtons(state:ChoiceState){return Array.from(state.controls.values()).filter(b=>!b.disabled&&!b.hidden);}
 function focusChoice(state:ChoiceState){const button=state.controls.get(state.select.value);(button&&!button.disabled&&!button.hidden?button:enabledButtons(state)[0])?.focus();}
 function choose(state:ChoiceState,value:string,moveFocus=false){
  const {select,definition}=state,option=Array.from(select.options).find(o=>o.value===value);
  if(disposed||!includes(select)||disabled(select)||!option||option.disabled||option.hidden)return;
  if(select.value===value){if(moveFocus)focusChoice(state);return;}
  const focused=state.wrapper.contains(doc.activeElement);
  const identity={definition,formId:select.form?.id||'',name:select.name,id:select.id};
  select.value=value;
  select.dispatchEvent(new win.Event('input',{bubbles:true}));
  select.dispatchEvent(new win.Event('change',{bubbles:true}));
  if((focused||moveFocus)&&!includes(select))pendingFocus=identity;
  refresh();
  if(moveFocus&&includes(select)){const current=states.get(select);if(current)focusChoice(current);}
 }
 function render(state:ChoiceState){
  const {select,definition,group}=state;
  const options=Array.from(select.options);
  group.dataset.choiceCount=String(options.length);
  const signature=JSON.stringify(options.map(o=>[o.value,o.textContent,o.disabled,o.hidden]));
  if(state.signature!==signature){
   const hadFocus=group.contains(doc.activeElement);state.signature=signature;state.controls.clear();group.replaceChildren();
   for(const option of options){
    const visual=mapped(definition,option)!;
    const button=doc.createElement('button');button.type='button';button.className='vn-choice';button.setAttribute('role','radio');
    button.dataset.choiceValue=option.value;button.hidden=option.hidden;
    const caption=doc.createElement('span');caption.className='vn-choice-label';caption.textContent=visual.label||option.textContent?.trim()||option.value;
    const check=doc.createElement('span');check.className='vn-choice-check';check.textContent='✓';check.setAttribute('aria-hidden','true');
    button.append(icon(visual.icon),caption,check);
    button.addEventListener('click',()=>choose(state,option.value));
    button.addEventListener('keydown',event=>{
     const usable=enabledButtons(state),index=usable.indexOf(button);let next=-1;
     if(event.key==='ArrowRight'||event.key==='ArrowDown')next=(index+1)%usable.length;
     else if(event.key==='ArrowLeft'||event.key==='ArrowUp')next=(index-1+usable.length)%usable.length;
     else if(event.key==='Home')next=0;else if(event.key==='End')next=usable.length-1;
     if(next<0||!usable.length)return;event.preventDefault();choose(state,usable[next].dataset.choiceValue!,true);
    });
    state.controls.set(option.value,button);group.append(button);
   }
   if(hadFocus)queueMicrotask(()=>{if(includes(select)&&states.get(select)===state)focusChoice(state);});
  }
  const inert=disabled(select);setAttr(group,'aria-disabled',String(inert));setAttr(group,'aria-required',String(select.required));
  let tabbable:HTMLButtonElement|undefined;
  for(const option of options){const button=state.controls.get(option.value)!;button.disabled=inert||option.disabled;button.hidden=option.hidden;
   const checked=select.selectedIndex>=0&&select.value===option.value;setAttr(button,'aria-checked',String(checked));
   button.tabIndex=-1;if(checked&&!button.disabled&&!button.hidden)tabbable=button;
  }
  (tabbable||enabledButtons(state)[0])?.setAttribute('tabindex','0');
  const invalid=state.invalidShown&&!select.validity.valid;setAttr(group,'aria-invalid',String(invalid));
  state.error.hidden=!invalid;if(invalid){const message=select.validationMessage||'Escolha uma opção.';if(state.error.textContent!==message)state.error.textContent=message;}else if(state.invalidShown)state.invalidShown=false;
  const title=definition.label||select.getAttribute('aria-label')||labelText(state.label)||select.name;
  setAttr(group,'aria-label',title);
  const described=[select.getAttribute('aria-describedby'),invalid?state.error.id:null].filter(Boolean).join(' ');
  if(described)setAttr(group,'aria-describedby',described);else group.removeAttribute('aria-describedby');
 }
 function enhance(select:HTMLSelectElement,definition:ChoiceDefinition){
  const label=select.closest('label')||select.labels?.[0]||null;
  const wrappingLabel=label?.contains(select)?label:null;
  // An implicit label wrapping several controls cannot be rewritten safely.
  if(wrappingLabel&&wrappingLabel.querySelectorAll('input,select,textarea,button').length!==1)return;
  const wrapper=doc.createElement('div');wrapper.className='vn-choice-field';wrapper.dataset.choiceId=definition.id;
  wrapper.dataset.variant=definition.variant||'default';wrapper.dataset.selectName=select.name;
  const group=doc.createElement('div');group.className='vn-choice-group';group.setAttribute('role','radiogroup');group.dataset.variant=definition.variant||'default';
  const error=doc.createElement('p');error.className='vn-choice-error';error.id=`vn-choice-error-${++sequence}`;error.hidden=true;error.setAttribute('role','alert');
  const original={hidden:select.hidden,tabIndex:select.getAttribute('tabindex'),ariaHidden:select.getAttribute('aria-hidden')};
  const anchor=wrappingLabel||select;anchor.before(wrapper);wrapper.append(anchor,group,error);
  select.hidden=true;select.tabIndex=-1;select.setAttribute('aria-hidden','true');select.dataset.vnChoiceSource='';
  const state:ChoiceState={select,definition,wrapper,group,error,label,controls:new Map(),original,restore:()=>{},signature:'',invalidShown:false};
  states.set(select,state);
  // Per-instance bridges catch programmatic fills without changing global DOM prototypes.
  const restoreProperties:(()=>void)[]=[];
  for(const property of ['value','selectedIndex'] as const){
   const own=Object.getOwnPropertyDescriptor(select,property),native=Object.getOwnPropertyDescriptor(win.HTMLSelectElement.prototype,property);
   if(!own&&native?.get&&native.set){Object.defineProperty(select,property,{configurable:true,enumerable:native.enumerable,get(){return native.get!.call(this);},set(value){native.set!.call(this,value);schedule();}});restoreProperties.push(()=>{delete (select as any)[property];});}
  }
  const ownFocus=Object.getOwnPropertyDescriptor(select,'focus');
  if(!ownFocus){Object.defineProperty(select,'focus',{configurable:true,value:()=>focusChoice(state)});restoreProperties.push(()=>{delete (select as any).focus;});}
  const onLabel=(event:MouseEvent)=>{const target=event.target;if(target instanceof win.Element&&label?.contains(target)&&!target.closest('a,button,input,select,textarea,[contenteditable]')){event.preventDefault();focusChoice(state);}};
  label?.addEventListener('click',onLabel);
  state.restore=()=>{restoreProperties.forEach(fn=>fn());label?.removeEventListener('click',onLabel);};
  render(state);
 }
 function remove(state:ChoiceState){
  states.delete(state.select);state.restore();state.select.hidden=state.original.hidden;
  restoreAttr(state.select,'tabindex',state.original.tabIndex);restoreAttr(state.select,'aria-hidden',state.original.ariaHidden);delete state.select.dataset.vnChoiceSource;
  const anchor=state.label?.parentElement===state.wrapper?state.label:state.select;
  if(state.wrapper.parentNode){state.wrapper.before(anchor);state.wrapper.remove();}
 }
 function refresh(){
  if(disposed||refreshing)return;refreshing=true;
  try{
   for(const state of Array.from(states.values()))if(!includes(state.select)||definitionFor(state.select)!==state.definition||!valid(state.select,state.definition))remove(state);
   for(const select of selects()){const definition=definitionFor(select);if(!definition||!valid(select,definition))continue;const state=states.get(select);if(state)render(state);else enhance(select,definition);}
   if(pendingFocus){const wanted=pendingFocus;pendingFocus=null;const replacement=Array.from(states.values()).find(s=>s.definition===wanted.definition&&(wanted.id?s.select.id===wanted.id:s.select.name===wanted.name&&(s.select.form?.id||'')===wanted.formId));if(replacement)focusChoice(replacement);}
  }finally{refreshing=false;}
 }
 const onField=(event:Event)=>{const state=states.get(event.target as HTMLSelectElement);if(state)render(state);};
 const onInvalid=(event:Event)=>{const state=states.get(event.target as HTMLSelectElement);if(!state)return;event.preventDefault();state.invalidShown=true;render(state);focusChoice(state);};
 const onReset=()=>schedule();
 root.addEventListener('input',onField);root.addEventListener('change',onField);root.addEventListener('invalid',onInvalid,true);root.addEventListener('reset',onReset);
 const observer=new win.MutationObserver(records=>{
  if(records.some(record=>!(record.target instanceof win.Element&&record.target.closest('.vn-choice-group,.vn-choice-error'))))schedule();
 });
 observer.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['disabled','required','selected','hidden','multiple','size','label','aria-label','aria-describedby']});
 function dispose(){if(disposed)return;disposed=true;observer.disconnect();root.removeEventListener('input',onField);root.removeEventListener('change',onField);root.removeEventListener('invalid',onInvalid,true);root.removeEventListener('reset',onReset);for(const state of Array.from(states.values()))remove(state);win.removeEventListener('pagehide',dispose);}
 win.addEventListener('pagehide',dispose,{once:true});refresh();return {refresh,dispose};
}
