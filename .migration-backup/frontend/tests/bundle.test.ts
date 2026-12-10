import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';
import {JSDOM} from 'jsdom';
test('built browser bundle initializes the same seven systems without CommonJS or require branches',async()=>{
 const built:any=await build({configFile:false,root:fileURLToPath(new URL('./fixtures/',import.meta.url)),logLevel:'silent',build:{write:false,sourcemap:false}});
 const code=built.output.filter((o:any)=>o.type==='chunk').map((o:any)=>o.code).join('\n');
 assert.doesNotMatch(code,/module\.exports|require\(['"]/);
 const dom=new JSDOM('<body><div id="root"></div></body>',{url:'https://private.test',runScripts:'outside-only',pretendToBeVisual:true});const w=dom.window as any;
 w.scrollTo=()=>{};w.setInterval=()=>0;w.setTimeout=()=>0;w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 w.eval(code);const ctx=w.__TEST_CONTEXT__;assert.ok(ctx);assert.equal(dom.window.document.querySelectorAll('#workspace-taskbar [data-space]').length,7);
 for(const route of ['dashboard','tarefas','projetos','calendario','estudos','financas','rotina','saude','conhecimento']){ctx.navigate(route);assert.ok(dom.window.document.getElementById('main')!.textContent!.trim());}
 assert.ok(w.GNPlanningDomain.busySlots);assert.ok(w.GNStudySystemLogic);assert.ok(w.GNContext);dom.window.close();
});
