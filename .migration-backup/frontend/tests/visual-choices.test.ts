import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {mountVisualChoices,type ChoiceDefinition} from '../src/features/visual-choices';
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
const definition:ChoiceDefinition={id:'fixture',selector:'select[name="choice"]',variant:'mood',options:{a:{icon:'🙂'},b:{icon:'😐'},c:{icon:'😔'}}};
const field=(attrs='',options='<option value="">Não informar</option><option value="a">Opção A</option><option value="b">Opção B</option><option value="c">Opção C</option>')=>`<label class="form-field">Escolha voluntária<select name="choice" ${attrs}>${options}</select></label>`;
function setup(markup=field(),definitions:ChoiceDefinition[]=[definition]){
 const dom=new JSDOM(`<main id="root"><form id="fixture">${markup}<button type="submit">Salvar</button></form></main>`,{url:'https://fixture.test'}),w=dom.window;
 const root=w.document.querySelector<HTMLElement>('main')!,form=w.document.querySelector<HTMLFormElement>('form')!;
 const plugin=mountVisualChoices(root,definitions);
 const source=()=>root.querySelector<HTMLSelectElement>('select')!;
 const button=(value:string)=>Array.from(root.querySelectorAll<HTMLButtonElement>('[role="radio"]')).find(b=>b.dataset.choiceValue===value)!;
 return {dom,w,root,form,plugin,source,button,group:()=>root.querySelector<HTMLElement>('[role="radiogroup"]')!,cleanup(){plugin.dispose();dom.window.close();}};
}

test('icon choices keep canonical value, optional blank and one input/change without submitting',()=>{
 const r=setup();try{
  const events:string[]=[];let submits=0;r.form.addEventListener('submit',e=>{e.preventDefault();submits++;});
  for(const name of ['input','change'])r.form.addEventListener(name,e=>{assert.equal(e.target,r.source());events.push(name);});
  assert.equal(r.source().value,'');assert.equal(r.button('').getAttribute('aria-checked'),'true');
  assert.equal(r.group().getAttribute('aria-label'),'Escolha voluntária');assert.equal(r.source().hidden,true);
  assert.equal(r.button('b').textContent?.includes('Opção B'),true);
  r.button('b').click();assert.equal(r.source().value,'b');assert.deepEqual([...new r.w.FormData(r.form)],[['choice','b']]);
  assert.deepEqual(events,['input','change']);assert.equal(submits,0);assert.equal(r.button('b').getAttribute('aria-checked'),'true');
  r.button('b').click();assert.deepEqual(events,['input','change']);
  r.button('').click();assert.equal(r.source().value,'');assert.equal(submits,0);
 }finally{r.cleanup();}
});

test('keyboard roves through enabled options without using color or icon as the accessible label',()=>{
 const r=setup(field('', '<option value="a">Opção A</option><option value="b" disabled>Opção B</option><option value="c">Opção C</option>'));
 try{r.button('a').focus();r.button('a').dispatchEvent(new r.w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
  assert.equal(r.source().value,'c');assert.equal(r.w.document.activeElement,r.button('c'));assert.equal(r.root.querySelectorAll('[role="radio"][tabindex="0"]').length,1);
  r.button('c').dispatchEvent(new r.w.KeyboardEvent('keydown',{key:'Home',bubbles:true,cancelable:true}));assert.equal(r.source().value,'a');
  r.button('a').dispatchEvent(new r.w.KeyboardEvent('keydown',{key:'End',bubbles:true,cancelable:true}));assert.equal(r.source().value,'c');
  assert.equal(r.button('c').querySelector('.vn-choice-icon')?.getAttribute('aria-hidden'),'true');
 }finally{r.cleanup();}
});

test('Atena style programmatic filling and form reset synchronize without additional change events',async()=>{
 const r=setup(field('', '<option value="a" selected>Opção A</option><option value="b">Opção B</option>'));let changes=0;r.form.addEventListener('change',()=>changes++);
 try{r.source().value='b';await tick();assert.equal(r.button('b').getAttribute('aria-checked'),'true');assert.equal(changes,0);
  r.source().selectedIndex=0;await tick();assert.equal(r.button('a').getAttribute('aria-checked'),'true');
  r.button('b').click();assert.equal(changes,1);r.form.reset();await tick();assert.equal(r.source().value,'a');assert.equal(r.button('a').getAttribute('aria-checked'),'true');assert.equal(changes,1);
  r.source().focus();assert.equal(r.w.document.activeElement,r.button('a'));
 }finally{r.cleanup();}
});

test('required validation focuses a visible choice without assuming a value or submitting',()=>{
 const r=setup(field('required','<option value="" disabled selected>Escolha</option><option value="a">Opção A</option><option value="b">Opção B</option>'));
 try{assert.equal(r.form.reportValidity(),false);assert.equal(r.source().value,'');assert.equal(r.group().getAttribute('aria-invalid'),'true');assert.equal(r.w.document.activeElement,r.button('a'));assert.equal(r.button('').disabled,true);
  r.button('b').click();assert.equal(r.form.checkValidity(),true);assert.equal(r.group().getAttribute('aria-invalid'),'false');
 }finally{r.cleanup();}
});

test('fieldset disabled and option changes preserve native constraints and return unknown lists to native select',async()=>{
 const r=setup(`<fieldset disabled>${field()}</fieldset>`);try{
  assert.equal(r.button('b').disabled,true);r.button('b').click();assert.equal(r.source().value,'');
  r.root.querySelector('fieldset')!.disabled=false;await tick();assert.equal(r.button('b').disabled,false);
  const added=r.w.document.createElement('option');added.value='unknown';added.textContent='New dynamic option';r.source().append(added);await tick();
  assert.equal(r.root.querySelector('[role="radiogroup"]'),null);assert.equal(r.source().hidden,false);assert.equal(r.source().getAttribute('aria-hidden'),null);
  added.remove();await tick();assert.ok(r.root.querySelector('[role="radiogroup"]'));
 }finally{r.cleanup();}
});

test('change that recreates capture fields preserves value and focus on the replacement choice',()=>{
 const r=setup();try{
  r.form.addEventListener('change',()=>{const value=r.source().value;r.form.innerHTML=field('',`<option value="">Não informar</option><option value="a"${value==='a'?' selected':''}>Opção A</option><option value="b"${value==='b'?' selected':''}>Opção B</option>`);});
  const previous=r.button('b');previous.focus();previous.click();assert.equal(previous.isConnected,false);assert.equal(r.source().value,'b');assert.equal(r.w.document.activeElement,r.button('b'));assert.equal(r.button('b').getAttribute('aria-checked'),'true');
 }finally{r.cleanup();}
});

test('dynamic forms mount once, external labels focus choices and dispose restores controls',async()=>{
 const r=setup('<label for="choice-id"><strong>Tipo</strong></label><select name="choice" id="choice-id"><option value="a">A</option><option value="b">B</option></select>');
 try{assert.equal(r.group().getAttribute('aria-label'),'Tipo');r.root.querySelector('strong')!.click();assert.equal(r.w.document.activeElement,r.button('a'));
  r.plugin.refresh();assert.equal(r.root.querySelectorAll('[role="radiogroup"]').length,1);
  r.form.innerHTML=field();await tick();assert.equal(r.root.querySelectorAll('[role="radiogroup"]').length,1);
  const source=r.source();r.plugin.dispose();assert.equal(source.hidden,false);assert.equal(Object.hasOwn(source,'value'),false);assert.equal(Object.hasOwn(source,'focus'),false);assert.equal(r.root.querySelector('.vn-choice-field'),null);
  source.value='b';await tick();assert.equal(r.root.querySelector('[role="radiogroup"]'),null);
 }finally{r.cleanup();}
});

test('custom labels are rendered as text, extra catalog options are harmless and energy uses a decorative meter',()=>{
 const r=setup(field('', '<option value="a">Low</option><option value="b">High</option>'),[{...definition,options:{a:{icon:'energy-1',label:'<b>Baixa</b>'},b:{icon:'energy-5'},unused:{icon:'🙂'}}}]);
 try{assert.equal(r.button('a').querySelector('b'),null);assert.match(r.button('a').textContent!,/<b>Baixa<\/b>/);assert.equal(r.button('a').querySelector('svg')?.getAttribute('aria-hidden'),'true');assert.equal(r.root.querySelectorAll('[role="radio"]').length,2);}finally{r.cleanup();}
});

test('multiple, oversized, grouped and uncatalogued selects are left native',()=>{
 for(const markup of [field('multiple'),field('', '<optgroup label="Grupo"><option value="a">A</option><option value="b">B</option></optgroup>'),field('', '<option value="a">A</option>'),'<select name="unmapped"><option>A</option><option>B</option></select>']){
  const r=setup(markup);try{assert.equal(r.root.querySelector('[role="radiogroup"]'),null);assert.equal(r.source().hidden,false);}finally{r.cleanup();}
 }
});
