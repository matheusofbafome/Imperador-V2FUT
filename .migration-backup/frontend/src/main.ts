import './runtime/styles.css';
import './production.css';
import { configured, supabase, bootstrap, ApiFailure } from './api';
import appLogo from './assets/atena.png';
const root=document.getElementById('root')!;
const safe=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
let loading=false,mounted=false,passwordSetup=['recovery','invite'].includes(new URLSearchParams(location.hash.slice(1)).get('type')||'');
function authFrame(content:string){root.innerHTML=`<main class="auth-desktop"><section class="auth-window" aria-labelledby="auth-heading"><header class="auth-title">Gerenciador Neural</header><div class="auth-body"><img class="app-logo auth-logo" src="${appLogo}" width="72" height="72" alt="" aria-hidden="true">${content}</div></section></main>`;}
function login(message=''){
 const otp=import.meta.env.VITE_AUTH_METHOD==='otp';
 authFrame(`<h1 id="auth-heading">Seu espaço privado</h1><p>Entre com a conta autorizada.</p><form id="login-form"><label>E-mail<input name="email" type="email" required autocomplete="username" autofocus></label>${otp?'':`<label>Senha<input name="password" type="password" required autocomplete="current-password"></label>`}<p class="auth-error" id="auth-error" role="alert">${safe(message)}</p><button class="xp-button primary" type="submit">${otp?'Receber código':'Entrar'}</button></form><p class="auth-foot">Não há cadastro público. A permissão é conferida no servidor.</p>`);
 document.getElementById('login-form')!.addEventListener('submit',async event=>{
  event.preventDefault();if(loading||!supabase)return;loading=true;const form=event.target as HTMLFormElement,fd=new FormData(form),button=form.querySelector('button')!;button.disabled=true;const email=String(fd.get('email')).trim();
  try{if(otp){const {error}=await supabase.auth.signInWithOtp({email,options:{shouldCreateUser:false}});if(error)throw error;verify(email);}else{const {error}=await supabase.auth.signInWithPassword({email,password:String(fd.get('password'))});form.reset();if(error)throw error;await enter();}}
  catch{document.getElementById('auth-error')!.textContent='Não foi possível entrar. Confira os dados e tente novamente.';}finally{loading=false;button.disabled=false;}
 });
}
function verify(email:string){authFrame(`<h1 id="auth-heading">Código de acesso</h1><p>Se a conta estiver autorizada, confira o código recebido por e-mail.</p><form id="verify-form"><label>Código<input name="token" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,10}" required autofocus></label><p id="auth-error" class="auth-error" role="alert"></p><button class="xp-button primary">Entrar</button></form>`);document.getElementById('verify-form')!.addEventListener('submit',async event=>{event.preventDefault();if(!supabase)return;const form=event.target as HTMLFormElement;const {error}=await supabase.auth.verifyOtp({email,token:String(new FormData(form).get('token')),type:'email'});form.reset();if(error){document.getElementById('auth-error')!.textContent='Código inválido ou expirado.';return;}await enter();});}
async function enter(){
 if(mounted||!supabase)return;
 authFrame('<h1 id="auth-heading">Abrindo seu espaço…</h1><p role="status">Conferindo sessão e permissão.</p>');
 try{
  const {data,error}=await supabase.auth.getUser();if(error||!data.user){login();return;}
  const initial=await bootstrap();if(initial.schemaVersion!==1)throw Error('Versão incompatível.');
  const {launch}=await import('./launch');mounted=true;const context=await launch(initial,async()=>{await supabase!.auth.signOut({scope:'local'});location.replace(location.pathname);});if(passwordSetup)context.actions['change-password']();
 }catch(error){mounted=false;if(error instanceof ApiFailure&&[401,403].includes(error.status)){await supabase.auth.signOut({scope:'local'});login('Esta conta não tem acesso a este aplicativo.');}else{authFrame('<h1 id="auth-heading">Não foi possível abrir sua conta.</h1><p>Seus registros permanecem no servidor. Tente novamente quando a conexão estiver disponível.</p><button id="auth-retry" class="xp-button primary">Tentar novamente</button><button id="auth-exit" class="xp-button">Sair</button>');document.getElementById('auth-retry')!.onclick=()=>void enter();document.getElementById('auth-exit')!.onclick=async()=>{await supabase!.auth.signOut({scope:'local'});login();};}}
}
if(!configured)authFrame('<h1 id="auth-heading">Conexão não configurada</h1><p>O endereço e a chave pública do serviço precisam ser definidos no ambiente de implantação.</p>');
else{void enter();supabase!.auth.onAuthStateChange(event=>{if(event==='PASSWORD_RECOVERY'){passwordSetup=true;if(mounted)window.dispatchEvent(new Event('gn:password-setup'));}if(event==='SIGNED_OUT'&&mounted){root.replaceChildren();location.replace(location.pathname);}});}
