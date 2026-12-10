import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const engine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workspace = path.resolve(engine, '../..');
const checks = path.join(engine, '.checks');
await fs.mkdir(checks, { recursive: true });
const fixture = await fs.mkdtemp(path.join(checks, 'controls-'));
const source = `
import {useState,useEffect} from 'react';
import {createRoot} from 'react-dom/client';
import {Button,TextField,TextAreaField,SelectField,CheckboxField,SwitchField,DialogModal} from '../../src/controls';
import {AtenaGuide} from '../../src/AtenaGuide';
import '../../src/engine.css';import '../../src/controls.css';import '../../src/guide.css';
function Demo(){
 const[choice,setChoice]=useState(''),[check,setCheck]=useState(false),[toggle,setToggle]=useState(false),[saved,setSaved]=useState(''),[open,setOpen]=useState(false),[locked,setLocked]=useState(false),[leaks,setLeaks]=useState(0);
 return <main><h1>Prova isolada dos controles</h1><form id="choice-form" onSubmit={e=>{e.preventDefault();setSaved('seleção')}}><label htmlFor="choice">Projeto</label><SelectField id="choice" name="choice" value={choice} onValueChange={setChoice} required options={[{value:'a',label:'Projeto A'},{value:'b',label:'Projeto B'},{value:'c',label:'Projeto indisponível',disabled:true}]}/><Button type="submit">Salvar seleção</Button></form>
 <form onSubmit={e=>{e.preventDefault();setSaved('checkbox')}}><CheckboxField id="check" name="check" label="Confirmar leitura" checked={check} onCheckedChange={setCheck} required/><Button type="submit">Salvar confirmação</Button></form>
 <form onSubmit={e=>{e.preventDefault();setSaved('switch')}}><SwitchField id="switch" name="switch" label="Ativar lembrete" checked={toggle} onCheckedChange={setToggle} required/><Button type="submit">Salvar lembrete</Button></form>
 <label htmlFor="text">Nome</label><TextField id="text" defaultValue="Rascunho preservado"/><label htmlFor="note">Observação</label><TextAreaField id="note" rows={3}/><p role="status" id="saved">{saved}</p>
 <Button id="launch" onClick={()=>{setOpen(true);setLocked(false)}}>Abrir diálogo</Button><Button disabled asChild><a id="disabled-link" href="#erro" onClick={()=>setLeaks(leaks+1)}>Indisponível</a></Button><output id="leaks" aria-label="Ações bloqueadas">{leaks}</output>
 <DialogModal open={open} onOpenChange={setOpen} title="Continuar preenchendo?" description="Seu rascunho permanece no formulário." dismissible={!locked}><Button id="continue" onClick={()=>setOpen(false)}>Continuar preenchendo</Button><label htmlFor="dialog-choice">Contexto do diálogo</label><SelectField id="dialog-choice" value="a" onValueChange={()=>{}} options={[{value:'a',label:'Pessoal'},{value:'b',label:'Profissional'}]}/><Button id="lock" onClick={()=>setLocked(true)}>Iniciar salvamento</Button>{locked&&<Button id="finish" onClick={()=>setOpen(false)}>Concluir salvamento</Button>}</DialogModal></main>
}
function GuideDemo(){const[target,setTarget]=useState(null),[open,setOpen]=useState(true),[value,setValue]=useState('');useEffect(()=>setTarget(document.getElementById('sample-field')),[]);return <><Button id="reopen" onClick={()=>setOpen(true)}>Retomar</Button><main className="guide-sample">{open&&<AtenaGuide target={target} title="Dê um nome ao seu objetivo" description="Preencha o campo real. A ação continua sob seu controle." step={2} onPause={()=>setOpen(false)} onRetry={()=>setTarget(document.getElementById('sample-field'))}/>}<label htmlFor="sample-field">Nome do projeto</label><TextField id="sample-field" aria-describedby="original-help" value={value} onChange={event=>setValue(event.target.value)}/><p id="original-help">Resultado que você escolheu.</p></main></>}
createRoot(document.getElementById('fixture-root')).render(location.pathname.includes('guide')?<GuideDemo/>:<Demo/>);
`;
const html =
  '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Prova isolada</title><style>body{margin:0;background:var(--color-bg)}main{padding:32px;max-width:640px}form{display:grid;gap:12px;margin-bottom:24px}.guide-sample{width:400px;max-width:none;padding:0;margin:160px 0 0 240px}#reopen{position:absolute;top:20px;left:20px}</style></head><body class="engine-host"><div id="fixture-root"></div><div id="previous-inert" inert><button>Controle previamente indisponível</button></div><script type="module" src="/entry.tsx"></script></body></html>';
await fs.writeFile(path.join(fixture, 'entry.tsx'), source);
await fs.writeFile(path.join(fixture, 'index.html'), html);
await fs.writeFile(path.join(fixture, 'guide.html'), html);
let server, browser;
try {
  server = await createServer({
    configFile: false,
    root: fixture,
    cacheDir: path.join(fixture, '.vite'),
    resolve: { dedupe: ['react', 'react-dom'] },
    server: { host: '127.0.0.1', port: 0, fs: { allow: [workspace] } },
    optimizeDeps: {
      include: [
        'react',
        'react-dom/client',
        'react/jsx-dev-runtime',
        'lucide-react',
        '@floating-ui/react',
        '@radix-ui/react-select',
        '@radix-ui/react-checkbox',
        '@radix-ui/react-switch',
        '@radix-ui/react-dialog',
        '@radix-ui/react-slot',
      ],
    },
  });
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && /not focusable/i.test(message.text()))
      errors.push(message.text());
  });
  // Cold Vite start (fresh cacheDir, dependency pre-bundling) can exceed the 5 s action budget;
  // only the first load gets more time, every assertion keeps the strict default.
  await page.goto(origin, { timeout: 60000 });
  await page.getByRole('button', { name: 'Salvar seleção' }).click();
  await page.getByText('Escolha uma opção.', { exact: true }).waitFor();
  assert.equal(
    await page.locator('#choice').evaluate((element) => element === document.activeElement),
    true,
  );
  await page.locator('#choice').press('Enter');
  await page.getByRole('listbox').waitFor();
  assert.deepEqual(
    (
      await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze()
    ).violations.map((item) => item.id),
    [],
  );
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  assert.match(await page.locator('#choice').textContent(), /Projeto B/);
  await page.getByRole('button', { name: 'Salvar seleção' }).click();
  assert.equal(await page.locator('#saved').textContent(), 'seleção');
  assert.equal(await page.locator('#fixture-root').getAttribute('inert'), null);
  await page.getByRole('button', { name: 'Salvar confirmação' }).click();
  await page.getByText('Marque esta opção para continuar.').waitFor();
  assert.equal(
    await page.locator('#check').evaluate((element) => element === document.activeElement),
    true,
  );
  await page.locator('#check').press('Space');
  await page.getByRole('button', { name: 'Salvar confirmação' }).click();
  assert.equal(await page.locator('#saved').textContent(), 'checkbox');
  await page.getByRole('button', { name: 'Salvar lembrete' }).click();
  await page.getByText('Ative esta opção para continuar.').waitFor();
  assert.equal(
    await page.locator('#switch').evaluate((element) => element === document.activeElement),
    true,
  );
  await page.locator('#switch').press('Space');
  await page.getByRole('button', { name: 'Salvar lembrete' }).click();
  assert.equal(await page.locator('#saved').textContent(), 'switch');
  await page.locator('#disabled-link').dispatchEvent('click');
  assert.equal(await page.locator('#leaks').textContent(), '0');
  await page.locator('#launch').click();
  await page.getByRole('dialog').waitFor();
  assert.equal(
    await page.locator('#continue').evaluate((element) => element === document.activeElement),
    true,
  );
  assert.deepEqual(
    (
      await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze()
    ).violations.map((item) => item.id),
    [],
  );
  await page.locator('#dialog-choice').click();
  await page.getByRole('option', { name: 'Profissional', exact: true }).click();
  assert.equal(
    await page.getByRole('dialog').evaluate((element) => element.closest('[inert]') !== null),
    false,
  );
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  assert.equal(
    await page.locator('#launch').evaluate((element) => element === document.activeElement),
    true,
  );
  assert.equal(await page.locator('#fixture-root').getAttribute('inert'), null);
  assert.equal(await page.locator('#previous-inert').getAttribute('inert'), '');
  await page.locator('#launch').click();
  await page.locator('#lock').click();
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('dialog').count(), 1);
  await page.mouse.click(2, 2);
  assert.equal(await page.getByRole('dialog').count(), 1);
  await page.locator('#finish').click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  assert.equal(await page.locator('#text').inputValue(), 'Rascunho preservado');
  await page.goto(`${origin}/guide.html`);
  await page.locator('[data-guide-layout="floating"]').waitFor();
  const overlap = () =>
    page.evaluate(() => {
      const a = document.querySelector('[data-guide-layout]').getBoundingClientRect(),
        b = document.getElementById('sample-field').getBoundingClientRect();
      return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    });
  assert.equal(await overlap(), false);
  await page.locator('#sample-field').fill('Projeto de prova');
  await page.keyboard.press('Escape');
  await page.locator('[data-guide-layout]').waitFor({ state: 'detached' });
  assert.equal(
    await page.locator('#sample-field').getAttribute('aria-describedby'),
    'original-help',
  );
  assert.equal(await page.locator('#sample-field').getAttribute('data-guide-active'), null);
  assert.equal(
    await page.locator('#sample-field').evaluate((element) => element === document.activeElement),
    true,
  );
  await page.locator('#reopen').click();
  await page.setViewportSize({ width: 960, height: 900 });
  await page.locator('[data-guide-layout="dock"]').waitFor();
  assert.equal(await overlap(), false);
  await page.locator('#sample-field').focus();
  await page.keyboard.press('Shift+Tab');
  assert.match(await page.locator(':focus').innerText(), /Pausar guia/);
  await page.keyboard.press('Enter');
  await page.locator('[data-guide-layout]').waitFor({ state: 'detached' });
  assert.equal(
    await page.locator('#sample-field').evaluate((element) => element === document.activeElement),
    true,
  );
  await page.locator('#reopen').click();
  await page.setViewportSize({ width: 1440, height: 900 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
  await page.locator('[data-guide-layout="dock"]').waitFor();
  await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
  const field = await page.locator('#sample-field').elementHandle();
  await field.evaluate((element) => element.remove());
  await page.locator('[data-guide-state="target_unavailable"]').waitFor();
  assert.equal(
    await field.evaluate((element) => element.getAttribute('aria-describedby')),
    'original-help',
  );
  assert.equal(await field.evaluate((element) => element.getAttribute('data-guide-active')), null);
  assert.deepEqual(errors, []);
  console.log(
    'Browser do motor: Select/Checkbox/Switch required, teclado, asChild disabled, modal e menu aninhado, Axe, restauração de inert/foco e guia 1440/960/zoom/remoção passaram.',
  );
} finally {
  await browser?.close();
  await server?.close();
  const resolved = path.resolve(fixture);
  if (!resolved.startsWith(path.resolve(checks) + path.sep))
    throw new Error('Diretório de prova fora do pacote.');
  await fs.rm(resolved, { recursive: true, force: true });
}
