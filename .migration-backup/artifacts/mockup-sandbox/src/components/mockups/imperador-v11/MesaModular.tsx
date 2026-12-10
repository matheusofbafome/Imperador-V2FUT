import { useState, useEffect } from "react";
import {
  Activity, ArrowUpRight, Bell, CalendarDays, Check, ChevronDown,
  ChevronLeft, ChevronRight, CircleHelp, Command, CreditCard, Flame, FolderKanban,
  LayoutGrid, ListTodo, Moon, MoreHorizontal, Pause, Play, Plus, Search, Send,
  Settings2, Sparkles, Timer, Wallet, X, BookOpen, Zap,
} from "lucide-react";

type Scope = "Pessoal" | "Profissional";

const modules = [
  { name: "Início", icon: LayoutGrid }, { name: "Projetos", icon: FolderKanban },
  { name: "Tarefas", icon: ListTodo }, { name: "Calendário", icon: CalendarDays },
  { name: "Estudos", icon: BookOpen }, { name: "Financeiro", icon: Wallet },
  { name: "Pomodoro", icon: Timer },
];

const agenda = [
  { time: "09:00", title: "Revisar proposta comercial", sub: "Projeto Atlas · 45 min", color: "#7c9cff", done: true },
  { time: "10:30", title: "Bloco de foco", sub: "Landing page · 50 min", color: "#ecad62", done: false },
  { time: "13:00", title: "Alinhamento com Marina", sub: "Equipe · 30 min", color: "#b59aff", done: false },
  { time: "15:15", title: "Revisão de sistemas", sub: "Estudos · 25 min", color: "#65d7b0", done: false },
];

export function MesaModular() {
  const [scope, setScope] = useState<Scope>("Profissional");
  const [active, setActive] = useState("Início");
  const [running, setRunning] = useState(false);
  const [seconds, setSeconds] = useState(25 * 60);
  const [prompt, setPrompt] = useState("");
  const [sent, setSent] = useState(false);
  const [done, setDone] = useState(false);
  const [notice, setNotice] = useState(false);
  const [, setWeek] = useState(0);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setSeconds((v) => Math.max(v - 1, 0)), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  const time = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  const sendPrompt = () => { if (prompt.trim()) { setSent(true); setPrompt(""); window.setTimeout(() => setSent(false), 2800); } };

  return (
    <div className="mesa-root min-h-screen overflow-hidden text-slate-100">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=Manrope:wght@400;500;600;700;800&display=swap');
        .mesa-root { --bg:#0b1019; --panel:#111a27; --line:rgba(184,204,235,.10); --muted:#8290a6; --blue:#86a5ff; background:radial-gradient(ellipse at 48% -20%,#1c2b48 0%,#101827 38%,#0b1019 76%); font-family:Manrope, sans-serif; }
        .mesa-root * { box-sizing:border-box; }
        .mono { font-family:'DM Mono',monospace; }
        .glass { background:linear-gradient(145deg,rgba(25,37,55,.90),rgba(15,23,35,.88)); border:1px solid var(--line); box-shadow:0 18px 50px rgba(0,0,0,.18),inset 0 1px 0 rgba(255,255,255,.035); }
        .topnav { background:rgba(12,18,28,.76); border:1px solid rgba(192,207,231,.12); backdrop-filter:blur(22px); box-shadow:0 12px 42px rgba(0,0,0,.25); }
        .tile { transition:transform .22s ease,border-color .22s ease,background .22s ease; }
        .tile:hover { transform:translateY(-2px); border-color:rgba(151,177,255,.22); }
        .nav-pill { transition:all .18s ease; }
        .nav-pill:hover { color:#e5edff; background:rgba(255,255,255,.06); }
        .meter { background:conic-gradient(#8daaff 0deg 224deg,rgba(133,157,197,.13) 224deg 360deg); }
        .soft-grid { background-image:linear-gradient(rgba(162,185,221,.025) 1px,transparent 1px),linear-gradient(90deg,rgba(162,185,221,.025) 1px,transparent 1px); background-size:32px 32px; }
        @keyframes appear { from { opacity:0; transform:translateY(8px) } to { opacity:1; transform:translateY(0) } }
        .reveal { animation:appear .55s both; } .delay-1{animation-delay:.08s}.delay-2{animation-delay:.16s}.delay-3{animation-delay:.24s}
        button { cursor:pointer; }
      `}</style>
      <div className="soft-grid fixed inset-0 pointer-events-none opacity-70" />
      <header className="relative z-20 mx-auto flex w-full max-w-[1480px] items-center justify-between px-5 pt-5 lg:px-10">
        <div className="topnav flex w-full items-center justify-between rounded-[18px] px-4 py-3 md:px-5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#dbe6ff] text-[#15213a] shadow-[0_0_28px_rgba(116,151,255,.18)]"><Command size={18}/></div>
            <div className="leading-tight"><div className="text-[13px] font-extrabold tracking-[.04em]">IMPERADOR <span className="text-[#91aaff]">V1.1</span></div><div className="mt-1 text-[9px] tracking-[.2em] text-slate-500">MESA DE COMANDO</div></div>
          </div>
          <nav className="hidden items-center gap-1 lg:flex">
            {modules.map(({name,icon:Icon}) => <button key={name} onClick={()=>setActive(name)} className={`nav-pill flex items-center gap-2 rounded-lg px-3 py-2 text-[11px] font-semibold ${active===name?"bg-[#849fff]/15 text-[#b6c7ff]":"text-slate-400"}`}><Icon size={14}/>{name}</button>)}
          </nav>
          <div className="flex items-center gap-2">
            <div className="hidden rounded-xl border border-white/[.08] bg-white/[.025] p-1 sm:flex">
              {(["Pessoal","Profissional"] as Scope[]).map(s=><button key={s} onClick={()=>setScope(s)} className={`rounded-lg px-3 py-1.5 text-[10px] font-bold transition ${scope===s?"bg-[#263551] text-[#d9e3ff] shadow":"text-slate-500 hover:text-slate-300"}`}>{s}</button>)}
            </div>
            <button aria-label="Buscar" className="rounded-xl p-2 text-slate-400 hover:bg-white/[.06] hover:text-white"><Search size={17}/></button>
            <button onClick={()=>setNotice(!notice)} aria-label="Avisos" className="relative rounded-xl p-2 text-slate-400 hover:bg-white/[.06] hover:text-white"><Bell size={17}/><i className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#f0b76d]"/></button>
            <button aria-label="Configurações" className="hidden rounded-xl p-2 text-slate-400 hover:bg-white/[.06] hover:text-white sm:block"><Settings2 size={17}/></button>
            <div className="ml-1 flex h-8 w-8 items-center justify-center rounded-full border border-[#8ca9ff]/30 bg-[#243550] text-[10px] font-bold text-[#c8d7ff]">LM</div>
          </div>
        </div>
        {notice && <div className="absolute right-10 top-[76px] z-30 w-72 rounded-2xl border border-white/10 bg-[#151f2e] p-4 shadow-2xl"><div className="mb-2 flex justify-between text-xs font-bold">Avisos <button onClick={()=>setNotice(false)}><X size={14}/></button></div><p className="text-xs leading-5 text-slate-400">A etapa “Protótipo navegável” vence amanhã. Reserve um bloco de foco?</p><button onClick={()=>{setNotice(false);setActive("Tarefas")}} className="mt-3 text-[11px] font-bold text-[#9cb4ff]">Ver tarefa →</button></div>}
      </header>
      <main className="relative mx-auto max-w-[1480px] px-5 pb-10 pt-9 lg:px-10 lg:pt-11">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4 reveal">
          <div><div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.2em] text-[#899ab4]"><span className="h-1.5 w-1.5 rounded-full bg-[#71d9ae] shadow-[0_0_10px_#71d9ae]"/> QUARTA-FEIRA, 18 DE JUNHO <span className="text-slate-700">/</span> {scope.toUpperCase()}</div>
            <h1 className="text-[32px] font-semibold leading-tight tracking-[-.05em] text-[#e9effc] sm:text-[40px]">Bom dia, Lucas<span className="text-[#8daaff]">.</span></h1>
            <p className="mt-1.5 text-[12px] text-slate-400">Um dia de cada vez. Aqui está o que merece sua atenção.</p></div>
          <button onClick={()=>setActive("Calendário")} className="flex items-center gap-2 rounded-xl border border-white/[.09] bg-white/[.025] px-3.5 py-2.5 text-[11px] font-semibold text-slate-300 hover:bg-white/[.06]"><CalendarDays size={14} className="text-[#91aaff]"/> Hoje <ChevronDown size={13}/></button>
        </div>
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <article className="glass tile reveal relative overflow-hidden rounded-[22px] p-5 sm:p-6 lg:col-span-7">
            <div className="pointer-events-none absolute -right-8 -top-24 h-64 w-64 rounded-full bg-[#5579de]/10 blur-[70px]"/>
            <div className="relative flex items-center justify-between"><div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.17em] text-slate-400"><Zap size={13} className="text-[#91aaff]"/> Próxima ação</div><button className="rounded-lg p-1.5 text-slate-500 hover:bg-white/5 hover:text-white"><MoreHorizontal size={17}/></button></div>
            <div className="relative mt-5 flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
              <div className="max-w-[430px]"><div className="mb-3 flex items-center gap-2"><span className="rounded-md border border-[#8ba7ff]/20 bg-[#8ba7ff]/10 px-2 py-1 text-[9px] font-bold uppercase tracking-[.11em] text-[#a9bdff]">Projeto Atlas</span><span className="text-[10px] text-slate-500">· 45 min</span></div>
                <h2 className="text-[22px] font-semibold leading-[1.25] tracking-[-.035em] text-[#edf2ff] sm:text-[25px]">Fechar estrutura da proposta comercial</h2>
                <p className="mt-2 text-[11px] leading-5 text-slate-400">A etapa final depende desta entrega. Marina já deixou comentários no documento.</p>
                <div className="mt-5 flex flex-wrap gap-2"><button onClick={()=>setDone(!done)} className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-[11px] font-bold transition ${done?"bg-[#1d4038] text-[#9ee6c5]":"bg-[#dce6ff] text-[#17233e] hover:bg-white"}`}>{done?<><Check size={14}/> Concluída</>:<><Check size={14}/> Marcar como feita</>}</button><button onClick={()=>setActive("Tarefas")} className="rounded-xl border border-white/10 px-4 py-2.5 text-[11px] font-semibold text-slate-300 hover:bg-white/[.05]">Abrir tarefa</button></div>
              </div>
              <div className="flex shrink-0 items-center gap-4 rounded-2xl border border-white/[.07] bg-[#0d1420]/70 p-4 sm:flex-col sm:gap-2 sm:border-0 sm:bg-transparent sm:p-0">
                <div className="meter relative flex h-[92px] w-[92px] items-center justify-center rounded-full p-[5px]">
                  <div className="flex h-full w-full flex-col items-center justify-center rounded-full bg-[#111a27]"><span className="mono text-[18px] font-medium tracking-[-.06em]">{time}</span><span className="mt-0.5 text-[8px] uppercase tracking-[.13em] text-slate-500">FOCO</span></div>
                </div><button onClick={()=>setRunning(!running)} className="flex items-center gap-2 rounded-xl bg-[#263958] px-3.5 py-2.5 text-[10px] font-bold text-[#d4e0ff] hover:bg-[#30486d] sm:w-full sm:justify-center">{running?<Pause size={13}/>:<Play size={13} fill="currentColor"/>}{running?"Pausar":"Começar foco"}</button>
              </div>
            </div>
            <div className="relative mt-6 flex items-center gap-2 border-t border-white/[.06] pt-4 text-[10px] text-slate-500"><Flame size={13} className="text-[#ecad62]"/> Você já completou <b className="text-slate-300">2 blocos</b> de foco hoje <span className="ml-auto mono text-[9px]">01h 40m</span></div>
          </article>
          <article className="glass tile reveal delay-1 rounded-[22px] p-5 lg:col-span-5">
            <div className="flex items-center justify-between"><div><div className="text-[10px] font-bold uppercase tracking-[.17em] text-slate-400">Projetos em movimento</div><div className="mt-1 text-[10px] text-slate-600">Seu progresso, sem ruído</div></div><button onClick={()=>setActive("Projetos")} className="text-[10px] font-bold text-[#9eb5ff] hover:text-white">Ver todos <ChevronRight size={12} className="inline"/></button></div>
            <div className="mt-5 space-y-[17px]">
              {[{name:"Atlas · Nova experiência",label:"Em andamento",pct:68,color:"#91aaff"},{name:"Oficina · Lançamento",label:"No ritmo",pct:42,color:"#e7b369"},{name:"Certificação em produto",label:"Pessoal",pct:81,color:"#68d7b2"}].map(p=><div key={p.name}><div className="mb-2 flex items-center justify-between"><div><div className="text-[11px] font-semibold text-slate-200">{p.name}</div><div className="mt-0.5 text-[9px] text-slate-500">{p.label}</div></div><span className="mono text-[11px]" style={{color:p.color}}>{p.pct}%</span></div><div className="h-[4px] overflow-hidden rounded-full bg-white/[.07]"><div className="h-full rounded-full" style={{width:`${p.pct}%`,background:p.color}}/></div></div>)}
            </div>
            <div className="mt-5 flex items-center gap-2 rounded-xl bg-[#0d1420]/75 px-3 py-2.5"><Activity size={13} className="text-[#71d9ae]"/><span className="text-[9px] text-slate-400">3 projetos avançaram esta semana</span><span className="ml-auto text-[9px] font-bold text-[#75d5b1]">+12%</span></div>
          </article>

          <article className="glass tile reveal delay-1 rounded-[22px] p-5 lg:col-span-7">
            <div className="mb-4 flex items-center justify-between"><div><div className="text-[10px] font-bold uppercase tracking-[.17em] text-slate-400">Seu dia, em blocos</div><div className="mt-1 text-[10px] text-slate-600">Quarta, 18 jun · 4 compromissos</div></div><div className="flex items-center gap-1"><button onClick={()=>setWeek(week-1)} className="rounded-lg p-1.5 text-slate-500 hover:bg-white/[.06]"><ChevronLeft size={15}/></button><button onClick={()=>setWeek(week+1)} className="rounded-lg p-1.5 text-slate-500 hover:bg-white/[.06]"><ChevronRight size={15}/></button><button onClick={()=>setActive("Calendário")} className="ml-1 rounded-lg border border-white/[.08] px-2.5 py-1.5 text-[9px] font-semibold text-slate-400 hover:text-white">Semana</button></div></div>
            <div className="space-y-1">
              {agenda.map((item,i)=><button key={item.time} onClick={()=>setActive("Calendário")} className={`group flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition hover:bg-white/[.035] ${i===0?"opacity-60":""}`}><span className="mono w-10 text-[10px] text-slate-500">{item.time}</span><span className="h-8 w-[2px] rounded-full" style={{background:item.color}}/><span className="min-w-0 flex-1"><span className="block truncate text-[10px] font-semibold text-slate-200">{item.title}</span><span className="mt-0.5 block text-[9px] text-slate-500">{item.sub}</span></span>{item.done?<span className="rounded-full border border-[#71d9ae]/20 bg-[#71d9ae]/10 p-1 text-[#71d9ae]"><Check size={11}/></span>:<span className="hidden text-[9px] text-slate-600 group-hover:block">Abrir</span>}</button>)}
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-white/[.06] pt-3"><span className="text-[9px] text-slate-500">Próximo bloco livre <b className="ml-1 text-slate-300">16:00 — 17:30</b></span><button onClick={()=>setActive("Calendário")} className="flex items-center gap-1 text-[9px] font-semibold text-[#9db5ff]"><Plus size={12}/> Novo bloco</button></div>
          </article>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-5">
            <article className="glass tile reveal delay-2 rounded-[22px] p-5">
              <div className="flex items-center justify-between"><div className="text-[10px] font-bold uppercase tracking-[.15em] text-slate-400">Estudos · FSRS</div><BookOpen size={15} className="text-[#75d7b2]"/></div><div className="mt-5 flex items-end gap-2"><span className="mono text-[36px] leading-none tracking-[-.08em] text-[#e5f4ef]">18</span><span className="mb-1 text-[10px] text-slate-500">revisões hoje</span></div><div className="mt-3 flex items-center justify-between"><span className="text-[9px] text-slate-500">11 prontas · 7 novas</span><span className="rounded-md bg-[#5cd2a2]/10 px-2 py-1 text-[9px] font-bold text-[#75d7b2]">+4</span></div><button onClick={()=>setActive("Estudos")} className="mt-4 w-full rounded-lg border border-white/[.08] py-2 text-[9px] font-bold text-slate-300 hover:bg-white/[.05]">Iniciar revisão <ChevronRight size={12} className="ml-1 inline"/></button>
            </article>
            <article className="glass tile reveal delay-3 rounded-[22px] p-5">
              <div className="flex items-center justify-between"><div className="text-[10px] font-bold uppercase tracking-[.15em] text-slate-400">Financeiro</div><Wallet size={15} className="text-[#e9b66d]"/></div><div className="mt-5 text-[9px] text-slate-500">Saldo projetado · junho</div><div className="mono mt-1 text-[25px] tracking-[-.06em] text-[#f1f2ed]">R$ 8.420<span className="text-[16px]">,50</span></div><div className="mt-3 flex items-center gap-1.5 text-[9px]"><ArrowUpRight size={12} className="text-[#72d8ad]"/><span className="font-bold text-[#72d8ad]">12,8%</span><span className="text-slate-500">vs. mês passado</span></div><div className="mt-4 flex h-8 items-end gap-1">{[32,45,38,60,52,68,48,77,58,88,67,100].map((v,i)=><div key={i} className="flex-1 rounded-t-[3px]" style={{height:`${v}%`,background:i===11?"#d9ad70":"rgba(217,173,112,.27)"}}/>)}</div><button onClick={()=>setActive("Financeiro")} className="mt-3 text-[9px] font-bold text-[#e7bd7d]">Ver fluxo de caixa <ChevronRight size={12} className="inline"/></button>
            </article>
          </div>
        </section>
        <section className="glass reveal delay-3 relative mt-4 overflow-hidden rounded-[20px] p-4 sm:px-5">
          <div className="pointer-events-none absolute -left-8 top-0 h-28 w-56 bg-[#8065c9]/10 blur-[55px]"/>
          <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="flex shrink-0 items-center gap-3 sm:w-[235px]"><div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#a68bff]/20 bg-[#8c72dc]/10 text-[#b9a5ff]"><Sparkles size={17}/></div><div><div className="text-[11px] font-bold text-slate-200">Atena <span className="ml-1 rounded bg-[#b49dff]/10 px-1.5 py-0.5 text-[8px] font-bold text-[#b49dff]">ASSISTENTE</span></div><div className="mt-0.5 text-[9px] text-slate-500">{sent?"Pedido enviado para análise":"Inteligência transversal, sob seu comando"}</div></div></div>
            <div className="flex min-w-0 flex-1 items-center rounded-xl border border-white/[.08] bg-[#0b111b]/65 p-1.5 focus-within:border-[#9e88ef]/40"><input value={prompt} onChange={e=>setPrompt(e.target.value)} onKeyDown={e=>e.key==="Enter"&&sendPrompt()} placeholder="Peça à Atena para organizar, planejar ou encontrar algo..." className="min-w-0 flex-1 bg-transparent px-3 py-2 text-[11px] text-slate-200 outline-none placeholder:text-slate-600"/><button onClick={sendPrompt} aria-label="Enviar para Atena" className="flex h-8 w-9 items-center justify-center rounded-lg bg-[#a28be7] text-[#1b1730] transition hover:bg-[#c0afff]"><Send size={14}/></button></div>
            <button onClick={()=>setPrompt("O que merece minha atenção hoje?")} className="hidden items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-2 text-[9px] text-slate-500 hover:bg-white/[.04] hover:text-slate-300 md:flex"><CircleHelp size={12}/> Sugestões</button>
          </div>
        </section>
        <footer className="flex flex-wrap items-center justify-between gap-3 px-1 pt-5 text-[9px] text-slate-600"><span>IMPERADOR · <span className="text-slate-500">{scope}</span> · Um sistema para fazer o que importa.</span><div className="flex items-center gap-4"><button onClick={()=>setActive("Atividade")} className="hover:text-slate-300">Atividade</button><button onClick={()=>setActive("Configurações")} className="hover:text-slate-300">Preferências</button><span className="mono">V1.1.0</span></div></footer>
      </main>
      <div className="fixed bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-2xl border border-white/[.12] bg-[#121b29]/90 p-1.5 shadow-[0_16px_55px_rgba(0,0,0,.45)] backdrop-blur-xl lg:hidden">
        {modules.slice(0,5).map(({name,icon:Icon})=><button title={name} key={name} onClick={()=>setActive(name)} className={`flex h-10 w-11 items-center justify-center rounded-xl ${active===name?"bg-[#819dff]/20 text-[#b8c8ff]":"text-slate-500 hover:text-slate-200"}`}><Icon size={17}/></button>)}
        <button onClick={()=>setScope(scope==="Pessoal"?"Profissional":"Pessoal")} title="Trocar contexto" className="flex h-10 w-11 items-center justify-center rounded-xl text-[#d4bd91]"><Moon size={16}/></button>
      </div>
    </div>
  );
}
