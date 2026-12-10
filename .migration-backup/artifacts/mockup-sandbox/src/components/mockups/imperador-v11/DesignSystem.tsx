import { useState } from "react";
import {
  Activity, ArrowDownLeft, ArrowUpRight, Bell, Check, Command,
  Crosshair, Eye, Layers3, Moon, MoreHorizontal, Pause, Play, Plus, Search,
  Settings2, Sparkles, Sun, Timer, Wallet, X,
} from "lucide-react";

const modules = [
  { name: "Início", color: "#65e6a1", code: "01" },
  { name: "Projetos", color: "#78a9ff", code: "02" },
  { name: "Tarefas", color: "#e6bd68", code: "03" },
  { name: "Calendário", color: "#c89bff", code: "04" },
  { name: "Estudos", color: "#ff9879", code: "05" },
  { name: "Financeiro", color: "#58d4c2", code: "06" },
  { name: "Pomodoro e Lazer", color: "#f48bc0", code: "07" },
  { name: "Atena", color: "#d3dd8a", code: "08" },
];

const cls = (...values: string[]) => values.filter(Boolean).join(" ");
const basePanel = "rounded-xl border border-[#28332f] bg-[#121916]";

function SectionTitle({ n, title, detail }: { n: string; title: string; detail: string }) {
  return (
    <div className="mb-5 flex items-end justify-between gap-4">
      <div className="flex items-baseline gap-3">
        <span className="font-mono text-[10px] tracking-[.16em] text-[#62d997]">{n}</span>
        <h2 className="text-lg font-semibold tracking-[-.03em] text-[#e7eee9]">{title}</h2>
      </div>
      <span className="hidden text-[11px] text-[#77837c] sm:block">{detail}</span>
    </div>
  );
}

function Swatch({ name, hex, note, onClick }: { name: string; hex: string; note: string; onClick?: () => void }) {
  return (
    <button onClick={onClick} className="group min-w-0 text-left" title={`Copiar ${hex}`}>
      <span className="mb-2 block h-12 rounded-lg border border-white/10 transition-transform group-hover:-translate-y-0.5" style={{ background: hex }} />
      <span className="block truncate text-xs font-medium text-[#dce5df]">{name}</span>
      <span className="font-mono text-[10px] text-[#75827a]">{hex} · {note}</span>
    </button>
  );
}

export function DesignSystem() {
  const [scope, setScope] = useState<"Pessoal" | "Profissional">("Pessoal");
  const [isDark, setIsDark] = useState(true);
  const [activeTab, setActiveTab] = useState("Visão geral");
  const [toggle, setToggle] = useState(true);
  const [running, setRunning] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [selectedModule, setSelectedModule] = useState("Início");
  const notify = (message: string) => { setNotice(message); window.setTimeout(() => setNotice(""), 2200); };
  const copy = (value: string) => { void navigator.clipboard?.writeText(value); notify(`${value} copiado`); };
  const tabs = ["Visão geral", "Tokens", "Componentes"];

  return (
    <main className="min-h-screen bg-[#0b100e] text-[#e4ece6]" style={{ fontFamily: "'DM Sans', sans-serif" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=DM+Sans:wght@400;500;600;700&family=Manrope:wght@500;600;700;800&display=swap');
        .ds-grid { background-image: linear-gradient(rgba(131,160,142,.035) 1px, transparent 1px),linear-gradient(90deg,rgba(131,160,142,.035) 1px,transparent 1px); background-size: 36px 36px; }
        .ds-enter { animation: ds-enter .48s cubic-bezier(.2,.7,.2,1) both; }
        @keyframes ds-enter { from { opacity:0; transform:translateY(9px) } to { opacity:1; transform:translateY(0) } }
        .mono { font-family: 'DM Mono', monospace; }
        button, input, select { font: inherit; }
      `}</style>
      <div className="pointer-events-none fixed inset-0 ds-grid opacity-70" />
      <div className="relative mx-auto max-w-[1440px] px-4 pb-16 sm:px-7 lg:px-10">
        <header className="flex min-h-[72px] items-center justify-between border-b border-[#25302b]">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-[#4aa977]/50 bg-[#153223] text-[#6fe0a0]"><Crosshair size={17} /></div>
            <div className="leading-tight">
              <div className="font-[Manrope] text-[13px] font-extrabold tracking-[.08em] text-[#e9f0eb]">IMPERADOR <span className="text-[#63d997]">V1.1</span></div>
              <div className="mono mt-1 text-[9px] tracking-[.14em] text-[#76847b]">SISTEMA DE DESIGN · SPEC 01.24</div>
            </div>
          </div>
          <div className="hidden items-center gap-1 rounded-lg border border-[#28332f] bg-[#111714] p-1 sm:flex">
            {(["Pessoal", "Profissional"] as const).map(s => <button key={s} onClick={() => setScope(s)} className={cls("rounded-md px-3 py-1.5 text-xs transition-colors", scope === s ? "bg-[#24372c] text-[#8de9b2]" : "text-[#7d8981] hover:text-white")}>{s}</button>)}
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden rounded-full border border-[#284c38] bg-[#13251a] px-2.5 py-1 font-mono text-[9px] tracking-wider text-[#75dda0] md:inline-flex"><span className="mr-1.5 mt-[3px] h-1.5 w-1.5 rounded-full bg-[#69dc98]" />SISTEMA ATIVO</span>
            <button onClick={() => setIsDark(!isDark)} title="Alternar superfície" className="rounded-lg border border-[#28332f] p-2 text-[#94a097] hover:bg-[#1a241f]">{isDark ? <Sun size={15} /> : <Moon size={15} />}</button>
            <button onClick={() => notify("Preferências do sistema abertas")} className="rounded-lg border border-[#28332f] p-2 text-[#94a097] hover:bg-[#1a241f]"><Settings2 size={15} /></button>
          </div>
        </header>

        <section className="ds-enter relative overflow-hidden border-b border-[#25302b] py-9 sm:py-12">
          <div className="absolute right-8 top-8 hidden rotate-90 font-mono text-[9px] tracking-[.3em] text-[#46544b] md:block">PRECISÃO · CLAREZA · AUTONOMIA</div>
          <div className="mb-4 flex items-center gap-2 font-mono text-[10px] tracking-[.16em] text-[#70d99b]"><span className="h-px w-7 bg-[#70d99b]" />LINGUAGEM DE INTERFACE / {scope.toUpperCase()}</div>
          <h1 className="max-w-3xl font-[Manrope] text-4xl font-semibold leading-[1.03] tracking-[-.055em] text-[#edf3ee] sm:text-6xl">Cada decisão visual<br /><span className="text-[#6cdf9d]">tem uma medida.</span></h1>
          <div className="mt-5 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
            <p className="max-w-xl text-sm leading-6 text-[#9aa69e]">Uma biblioteca viva para operar projetos, tempo, estudos e capital com a mesma clareza de um instrumento bem calibrado.</p>
            <div className="mono flex gap-6 text-[10px] text-[#829087]"><span>BUILD <b className="text-[#d6e0d9]">1.1.08</b></span><span>GRID <b className="text-[#d6e0d9]">04 PX</b></span><span>IDIOMA <b className="text-[#d6e0d9]">PT-BR</b></span></div>
          </div>
        </section>

        <nav className="sticky top-0 z-20 -mx-4 flex items-center justify-between border-b border-[#25302b] bg-[#0b100e]/95 px-4 backdrop-blur sm:-mx-7 sm:px-7 lg:-mx-10 lg:px-10">
          <div className="flex gap-5">
            {tabs.map((tab, i) => <button key={tab} onClick={() => {setActiveTab(tab); document.getElementById(i === 1 ? "tokens" : i === 2 ? "components" : "overview")?.scrollIntoView({behavior:"smooth", block:"start"});}} className={cls("relative py-4 text-xs transition-colors", activeTab === tab ? "text-[#b9f2ce]" : "text-[#7d8981] hover:text-[#dbe5de]")}>{tab}{activeTab === tab && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#65d995]" />}</button>)}
          </div>
          <button onClick={() => setCommandOpen(true)} className="flex items-center gap-2 rounded-md border border-[#28332f] px-2.5 py-1.5 text-[10px] text-[#8d9991] hover:border-[#53745f] hover:text-[#dce7df]"><Search size={12} /> <span className="hidden sm:inline">Buscar no sistema</span><kbd className="mono rounded border border-[#35413a] px-1 py-0.5">⌘ K</kbd></button>
        </nav>

        <div id="overview" className="scroll-mt-16 grid gap-10 py-9 lg:grid-cols-[210px_1fr]">
          <aside className="hidden lg:block">
            <div className="sticky top-20">
              <div className="mono mb-3 text-[9px] tracking-[.16em] text-[#5f6f65]">MAPA DO SISTEMA</div>
              <div className="space-y-1">
                {modules.map(m => <button key={m.name} onClick={() => {setSelectedModule(m.name); document.getElementById("components")?.scrollIntoView({behavior:"smooth"});}} className={cls("flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left text-xs transition-colors", selectedModule === m.name ? "bg-[#19251e] text-[#d9e5dc]" : "text-[#7e8b82] hover:bg-[#141b17] hover:text-white")}><span className="mono text-[9px] opacity-60">{m.code}</span><span className="h-1.5 w-1.5 rounded-full" style={{background:m.color}} />{m.name}</button>)}
              </div>
              <div className="mt-8 border-t border-[#25302b] pt-4">
                <div className="mono mb-3 text-[9px] tracking-[.16em] text-[#5f6f65]">ATALHOS</div>
                <button onClick={() => setCommandOpen(true)} className="flex w-full items-center gap-2 py-2 text-xs text-[#829087] hover:text-[#dfe8e2]"><Command size={13} /> Paleta de comandos</button>
                <button onClick={() => notify("Avisos: tudo em dia")} className="flex w-full items-center gap-2 py-2 text-xs text-[#829087] hover:text-[#dfe8e2]"><Bell size={13} /> Avisos <span className="ml-auto rounded bg-[#203127] px-1.5 text-[9px] text-[#8ce1aa]">2</span></button>
              </div>
            </div>
          </aside>

          <div className="min-w-0 space-y-11">
            <section id="tokens" className="scroll-mt-20 ds-enter">
              <SectionTitle n="01 / TOKENS" title="Cor & identidade" detail="Cores semânticas acompanham o contexto, não decoram." />
              <div className={cls(basePanel, "p-4 sm:p-5")}>
                <div className="mb-4 flex items-center justify-between"><div className="mono text-[9px] tracking-[.15em] text-[#718077]">PALETA BASE · OBSIDIANA / EMERALD</div><button onClick={() => copy("#0b100e")} className="text-[#829087] hover:text-[#73e1a0]"><Layers3 size={14} /></button></div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Swatch name="Obsidiana" hex="#0B100E" note="base" onClick={() => copy("#0B100E")} />
                  <Swatch name="Carvão" hex="#121916" note="surface" onClick={() => copy("#121916")} />
                  <Swatch name="Linha" hex="#28332F" note="border" onClick={() => copy("#28332F")} />
                  <Swatch name="Emerald" hex="#65E6A1" note="primária" onClick={() => copy("#65E6A1")} />
                </div>
                <div className="mt-6 border-t border-[#28332f] pt-4">
                  <div className="mono mb-3 text-[9px] tracking-[.15em] text-[#718077]">ACENTOS SEMÂNTICOS / MÓDULOS V1.1</div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
                    {modules.map(m => <button key={m.name} onClick={() => copy(m.color)} className="flex items-center gap-2 rounded-md py-1.5 text-left text-xs text-[#9ba79f] hover:bg-[#19221d]"><span className="h-2.5 w-2.5 rounded-sm" style={{background:m.color}} />{m.name}<span className="mono ml-auto text-[9px] text-[#65736a]">{m.color}</span></button>)}
                  </div>
                </div>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className={cls(basePanel, "p-4")}>
                  <div className="mb-3 flex items-center justify-between"><span className="mono text-[9px] tracking-[.14em] text-[#718077]">ELEVAÇÃO · OBSIDIANA</span><Moon size={14} className="text-[#8a9a90]" /></div>
                  <div className="grid grid-cols-3 gap-2">{["Nível 00","Nível 01","Nível 02"].map((x,i)=><div key={x} className="rounded-lg border p-3" style={{background:["#0b100e","#121916","#1a231e"][i],borderColor:["#202b25","#2b3931","#36473b"][i]}}><span className="block text-[10px] text-[#aab7ae]">{x}</span><span className="mono mt-2 block text-[9px] text-[#66756b]">surface/{i}</span></div>)}</div>
                </div>
                <div className={cls(basePanel, "p-4")}>
                  <div className="mb-3 flex items-center justify-between"><span className="mono text-[9px] tracking-[.14em] text-[#718077]">ELEVAÇÃO · PAPER</span><Sun size={14} className="text-[#e6bd68]" /></div>
                  <div className="grid grid-cols-3 gap-2">{["Nível 00","Nível 01","Nível 02"].map((x,i)=><div key={x} className="rounded-lg border p-3 text-[#203027]" style={{background:["#dfe8e1","#f0f4f0","#ffffff"][i],borderColor:["#cad8ce","#d6e0d8","#e0e9e2"][i]}}><span className="block text-[10px]">{x}</span><span className="mono mt-2 block text-[9px] opacity-60">surface/{i}</span></div>)}</div>
                </div>
              </div>
            </section>

            <section className="ds-enter">
              <SectionTitle n="02 / TIPOGRAFIA" title="Contraste com propósito" detail="Manrope para decisão · DM Sans para leitura · DM Mono para medida." />
              <div className={cls(basePanel, "grid gap-6 p-5 md:grid-cols-[1.1fr_.9fr]")}>
                <div><div className="mono mb-3 text-[9px] tracking-[.15em] text-[#718077]">ESCALA / MANROPE</div><div className="space-y-3"><div className="font-[Manrope] text-3xl font-bold tracking-[-.05em]">Próxima ação.</div><div className="font-[Manrope] text-xl font-semibold tracking-[-.035em]">Clareza antes de velocidade</div><div className="text-sm text-[#aab5ad]">Toda tarefa tem um próximo passo observável.</div><div className="text-xs leading-5 text-[#7e8b82]">Texto auxiliar: contexto suficiente para decidir, sem competir com a ação principal.</div></div></div>
                <div className="border-t border-[#28332f] pt-5 md:border-l md:border-t-0 md:pl-6 md:pt-0"><div className="mono mb-3 text-[9px] tracking-[.15em] text-[#718077]">MÉTRICAS / TABULAR MONO</div><div className="space-y-3">{[["FOCO HOJE","03:42:18"],["CAIXA PREVISTO","R$ 8.420,50"],["CONCLUSÃO","72,4%"]].map(([l,v])=><div key={l} className="flex items-center justify-between border-b border-[#28332f] pb-2"><span className="mono text-[9px] tracking-wider text-[#758279]">{l}</span><span className="mono text-sm tabular-nums text-[#cce4d4]">{v}</span></div>)}</div></div>
              </div>
            </section>

            <section>
              <SectionTitle n="03 / GEOMETRIA" title="Ritmo & forma" detail="Uma grade curta para decisões sem ruído." />
              <div className="grid gap-3 md:grid-cols-[1.2fr_.8fr]">
                <div className={cls(basePanel, "p-4")}><div className="mono mb-4 text-[9px] tracking-[.15em] text-[#718077]">ESCALA DE ESPAÇAMENTO · BASE 4 PX</div><div className="space-y-2">{[4,8,12,16,24,32,48].map(v=><button onClick={() => copy(`${v}px`)} key={v} className="group flex w-full items-center gap-3 text-left"><span className="mono w-8 text-[9px] text-[#79877e]">{String(v).padStart(2,"0")}</span><span className="h-2 rounded-sm bg-[#55c986] transition-opacity group-hover:opacity-70" style={{width:`${Math.min(v*2,100)}px`}}/><span className="mono text-[9px] text-[#65736a]">{v*4} / {v}px</span></button>)}</div></div>
                <div className={cls(basePanel, "p-4")}><div className="mono mb-4 text-[9px] tracking-[.15em] text-[#718077]">RAIOS DE BORDA</div><div className="grid grid-cols-2 gap-3">{[{n:"Sutil",r:4},{n:"Padrão",r:8},{n:"Painel",r:12},{n:"Pílula",r:999}].map(x=><button key={x.n} onClick={() => copy(`${x.r}px`)} className="flex h-[62px] flex-col items-center justify-center gap-1 border border-[#3b4a40] bg-[#1a241e] hover:border-[#73d99b]" style={{borderRadius:x.r}}><span className="text-[10px] text-[#b9c6bd]">{x.n}</span><span className="mono text-[9px] text-[#748178]">{x.r}px</span></button>)}</div></div>
              </div>
            </section>

            <section id="components" className="scroll-mt-20">
              <SectionTitle n="04 / CONTROLES" title="Ações & campos" detail="Feedback claro para cada intenção." />
              <div className="grid gap-3 lg:grid-cols-2">
                <div className={cls(basePanel, "p-4 sm:p-5")}><div className="mono mb-4 text-[9px] tracking-[.15em] text-[#718077]">BOTÕES · PRIORIDADE DE AÇÃO</div>
                  <div className="flex flex-wrap gap-2"><button onClick={() => notify("Ação principal executada")} className="inline-flex items-center gap-2 rounded-md bg-[#65df98] px-3.5 py-2 text-xs font-semibold text-[#0d1a12] transition hover:bg-[#8aefb1]"><Plus size={14}/> Nova tarefa</button><button onClick={() => notify("Alterações salvas")} className="rounded-md border border-[#46564b] bg-[#1a241e] px-3.5 py-2 text-xs font-medium text-[#d5e0d8] hover:border-[#78b28a]">Salvar alterações</button><button onClick={() => notify("Ação secundária")} className="rounded-md px-3.5 py-2 text-xs text-[#98a69d] hover:bg-[#1d2922] hover:text-white">Agora não</button><button onClick={() => notify("Item removido")} className="rounded-md border border-[#633d39] px-3.5 py-2 text-xs text-[#f2a294] hover:bg-[#3a211e]">Excluir item</button></div>
                  <div className="mt-5 grid gap-3 sm:grid-cols-2"><label className="text-[10px] text-[#859289]">TÍTULO DA TAREFA<input className="mt-1.5 w-full rounded-md border border-[#344139] bg-[#0e1411] px-3 py-2.5 text-xs text-[#dce6df] outline-none placeholder:text-[#5f6c63] focus:border-[#65d995]" placeholder="Ex.: Revisar proposta da Aurora" /></label><label className="text-[10px] text-[#859289]">PROJETO<select defaultValue="aurora" className="mt-1.5 w-full rounded-md border border-[#344139] bg-[#0e1411] px-3 py-2.5 text-xs text-[#dce6df] outline-none focus:border-[#65d995]"><option value="aurora">Produto Aurora</option><option>Plano de estudos</option><option>Financeiro pessoal</option></select></label></div>
                  <div className="mt-4 flex items-center justify-between border-t border-[#28332f] pt-4"><div><div className="text-xs text-[#d3ddd6]">Lembretes inteligentes</div><div className="mt-1 text-[10px] text-[#78857c]">Avisar antes de um prazo importante</div></div><button aria-pressed={toggle} onClick={() => setToggle(!toggle)} className={cls("relative h-5 w-9 rounded-full transition-colors", toggle ? "bg-[#55ce87]" : "bg-[#39453d]")}><span className={cls("absolute top-[3px] h-3.5 w-3.5 rounded-full bg-[#e9f2eb] transition-transform", toggle ? "translate-x-[18px]" : "translate-x-[3px]")} /></button></div>
                </div>
                <div className={cls(basePanel, "p-4 sm:p-5")}><div className="mono mb-4 text-[9px] tracking-[.15em] text-[#718077]">NAVEGAÇÃO · ESTADO SELECIONADO</div><div className="flex gap-1 rounded-lg border border-[#28332f] bg-[#0e1411] p-1">{["Visão geral","Lista","Kanban"].map(t=><button key={t} onClick={() => setActiveTab(t)} className={cls("flex-1 rounded-md px-2 py-2 text-[10px] transition-colors",activeTab===t?"bg-[#27392e] text-[#9be7b7]":"text-[#7e8b82] hover:text-white")}>{t}</button>)}</div><div className="mt-4 rounded-lg border border-dashed border-[#344139] bg-[#0e1411] p-4"><div className="flex items-center gap-2 text-xs text-[#d5e0d8]"><Command size={14} className="text-[#65d995]"/> Paleta de comandos <kbd className="mono ml-auto rounded border border-[#36443b] px-1.5 py-1 text-[9px] text-[#86938a]">⌘ K</kbd></div><div className="mt-2 text-[10px] leading-4 text-[#78857c]">Acesso rápido a Buscar, Projetos, Tarefas e configurações.</div><button onClick={() => setCommandOpen(true)} className="mt-3 rounded-md border border-[#3a493f] px-3 py-1.5 text-[10px] text-[#9aaba0] hover:bg-[#1b2920]">Abrir demonstração</button></div><div className="mt-4 flex items-center justify-between border-t border-[#28332f] pt-3"><span className="text-[10px] text-[#78857c]">Estado de execução</span><button onClick={() => setRunning(!running)} className="flex items-center gap-2 rounded-md bg-[#18231c] px-3 py-2 text-[10px] text-[#9be7b7]">{running?<Pause size={13}/>:<Play size={13}/>} {running?"Pausar foco":"Iniciar foco"}</button></div></div>
              </div>
            </section>

            <section>
              <SectionTitle n="05 / DADOS" title="Telemetria & contexto" detail="Sinais legíveis em um relance." />
              <div className="grid gap-3 sm:grid-cols-3">
                {[["CAPACIDADE DO DIA","6h 20m","de 8h disponíveis","+1h 12m", "#65d995"],["PROJETOS ATIVOS","04","2 marcos nesta semana","82%", "#78a9ff"],["REVISÕES HOJE","18","Estudos · próximo bloco 14:30","12 / 18", "#ff9879"]].map((x,i)=><div key={x[0]} className={cls(basePanel,"relative overflow-hidden p-4")}><div className="absolute right-4 top-4 text-[#68766d]">{i===0?<Activity size={15}/>:i===1?<Crosshair size={15}/>:<Eye size={15}/>}</div><div className="mono text-[9px] tracking-[.14em] text-[#78867d]">{x[0]}</div><div className="mono mt-4 text-2xl tabular-nums tracking-[-.04em] text-[#e0e9e2]">{x[1]}</div><div className="mt-1 text-[10px] text-[#829087]">{x[2]}</div><div className="mt-4 h-1 overflow-hidden rounded bg-[#27332b]"><div className="h-full rounded" style={{width:x[3],background:x[4]}}/></div><div className="mono mt-2 text-[9px]" style={{color:x[4]}}>{x[3]} <span className="text-[#69766e]">· ritmo previsto</span></div></div>)}
              </div>
              <div className={cls(basePanel, "mt-3 divide-y divide-[#28332f]")}>
                <div className="flex flex-wrap items-center gap-3 p-3.5"><span className="h-1.5 w-1.5 rounded-full bg-[#f0bd65]"/><span className="rounded border border-[#604d2e] bg-[#302617] px-2 py-1 text-[9px] font-medium text-[#e7bf74]">ALTA</span><div className="min-w-0 flex-1"><div className="truncate text-xs text-[#d7e1d9]">Fechar escopo da entrega Aurora</div><div className="mt-1 text-[10px] text-[#78857c]">Produto Aurora <span className="px-1 text-[#4f5c53]">/</span> Hoje, 16:00</div></div><span className="mono text-[10px] text-[#718077]">45 min</span><MoreHorizontal size={15} className="text-[#76837a]"/></div>
                <div className="flex flex-wrap items-center gap-3 p-3.5"><span className="h-1.5 w-1.5 rounded-full bg-[#65d995]"/><span className="rounded border border-[#315640] bg-[#162a1d] px-2 py-1 text-[9px] font-medium text-[#83dfa4]">EM CURSO</span><div className="min-w-0 flex-1"><div className="truncate text-xs text-[#d7e1d9]">Revisar capítulo de inferência</div><div className="mt-1 text-[10px] text-[#78857c]">Estudos · Estatística <span className="px-1 text-[#4f5c53]">/</span> Bloco atual</div></div><span className="mono text-[10px] text-[#718077]">25 min</span><MoreHorizontal size={15} className="text-[#76837a]"/></div>
              </div>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <div className={cls(basePanel,"p-4")}><div className="mb-3 flex items-center justify-between"><span className="mono text-[9px] tracking-[.14em] text-[#718077]">CALENDÁRIO / COMPROMISSOS</span><span className="text-[10px] text-[#758279]">QUA · 12 JUN</span></div><div className="flex gap-2"><div className="w-11 shrink-0 border-r border-[#344139] pr-2 text-right"><span className="mono text-[10px] text-[#7b8980]">14:30</span></div><div className="flex-1 rounded-r-md border-l-2 border-[#c89bff] bg-[#211b2a] px-3 py-2"><div className="text-xs text-[#e2d4f4]">Revisão de Estatística</div><div className="mt-1 text-[10px] text-[#9888a7]">Estudos · 50 min</div></div></div><div className="mt-2 flex gap-2"><div className="w-11 shrink-0 border-r border-[#344139] pr-2 text-right"><span className="mono text-[10px] text-[#7b8980]">16:00</span></div><div className="flex-1 rounded-r-md border-l-2 border-[#78a9ff] bg-[#182336] px-3 py-2"><div className="text-xs text-[#d5e1f4]">Alinhamento de produto</div><div className="mt-1 text-[10px] text-[#8599b7]">Profissional · 30 min</div></div></div></div>
                <div className={cls(basePanel,"p-4")}><div className="mb-3 flex items-center justify-between"><span className="mono text-[9px] tracking-[.14em] text-[#718077]">ESTUDOS / FSRS</span><span className="rounded-full border border-[#754533] bg-[#302018] px-2 py-1 text-[9px] text-[#f2ae83]">18 para revisar</span></div><div className="flex items-center gap-3 rounded-lg border border-[#3c3026] bg-[#1c1712] p-3"><div className="flex h-8 w-8 items-center justify-center rounded-md bg-[#442d1f] text-[#f3ae7c]"><Timer size={15}/></div><div className="flex-1"><div className="text-xs text-[#e5d9ce]">Inferência Bayesiana</div><div className="mt-1 text-[10px] text-[#968274]">Próxima revisão · 14:30</div></div><span className="mono rounded border border-[#604535] px-2 py-1 text-[9px] text-[#eab089]">DUE</span></div><div className="mt-3 flex gap-1">{[0,1,2,3,4].map(i=><span key={i} className={cls("h-1 flex-1 rounded",i<3?"bg-[#dd9d6d]":"bg-[#392d24]")}/>)}</div></div>
              </div>
              <div className={cls(basePanel, "mt-3 flex flex-wrap items-center gap-3 p-3.5")}><div className="flex h-8 w-8 items-center justify-center rounded-md bg-[#193229] text-[#68dca0]"><Wallet size={15}/></div><div className="min-w-0 flex-1"><div className="text-xs text-[#dce6df]">Transferência · Aluguel</div><div className="mt-1 text-[10px] text-[#78857c]">12 jun · Moradia <span className="px-1 text-[#4f5c53]">/</span> Conta principal</div></div><span className="flex items-center gap-1 text-[10px] text-[#ec9f90]"><ArrowUpRight size={12}/> saída</span><span className="mono text-sm tabular-nums text-[#e4ece6]">− R$ 2.180,00</span></div>
            </section>

            <section>
              <SectionTitle n="06 / ATENA" title="Proposta com confirmação" detail="Atena sugere. A pessoa decide." />
              <div className="relative overflow-hidden rounded-xl border border-[#43533c] bg-[#151d17] p-4 sm:p-5">
                <div className="absolute right-0 top-0 h-32 w-32 rounded-full bg-[#76c98a]/[.04] blur-2xl"/>
                <div className="relative flex items-start gap-3"><div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#456446] bg-[#203124] text-[#a3e58e]"><Sparkles size={17}/></div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="text-xs font-semibold text-[#dfe9df]">Atena propõe um ajuste no seu dia</span><span className="mono rounded border border-[#3d563e] px-1.5 py-0.5 text-[8px] tracking-wider text-[#94cf8d]">PROPOSTA</span></div><p className="mt-2 max-w-2xl text-xs leading-5 text-[#a6b3a7]">Há 40 minutos livres entre a revisão de Estatística e o alinhamento do produto. Quer reservar esse intervalo para concluir o marco “Validação do protótipo”?</p>
                  <div className="mt-4 grid gap-2 rounded-lg border border-[#303d31] bg-[#101611] p-3 sm:grid-cols-3"><div><div className="mono text-[8px] tracking-wider text-[#70806f]">AÇÃO</div><div className="mt-1 text-[10px] text-[#cbd8cb]">Criar bloco de foco</div></div><div><div className="mono text-[8px] tracking-wider text-[#70806f]">HORÁRIO</div><div className="mono mt-1 text-[10px] text-[#cbd8cb]">15:10 — 15:50</div></div><div><div className="mono text-[8px] tracking-wider text-[#70806f]">ESCOPO</div><div className="mt-1 text-[10px] text-[#cbd8cb]">Profissional · Aurora</div></div></div>
                  <div className="mt-4 flex flex-wrap items-center gap-2">{confirmed ? <span className="inline-flex items-center gap-2 rounded-md border border-[#356345] bg-[#193324] px-3 py-2 text-[10px] text-[#94e8af]"><Check size={13}/> Bloco adicionado ao calendário</span> : <><button onClick={() => setConfirmed(true)} className="inline-flex items-center gap-2 rounded-md bg-[#6bdd98] px-3 py-2 text-[10px] font-semibold text-[#102016] hover:bg-[#8df0af]"><Check size={13}/> Confirmar proposta</button><button onClick={() => notify("Proposta dispensada")} className="rounded-md px-3 py-2 text-[10px] text-[#8e9b8f] hover:bg-[#253027]">Dispensar</button></>}<span className="ml-auto text-[9px] text-[#68776a]">Nenhuma alteração sem sua confirmação.</span></div>
                </div></div>
              </div>
            </section>
            <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[#25302b] pt-5 text-[10px] text-[#65736a]"><span className="mono tracking-[.1em]">IMPERADOR V1.1 / DESIGN SYSTEM</span><span>Feito para operar com intenção. <span className="text-[#77dca0]">●</span> {scope}</span><button onClick={() => window.scrollTo({top:0,behavior:"smooth"})} className="hover:text-[#b8c8bd]">Voltar ao topo ↑</button></footer>
          </div>
        </div>
      </div>

      {commandOpen && <div className="fixed inset-0 z-50 flex items-start justify-center bg-[#050806]/80 px-4 pt-[18vh] backdrop-blur-sm" onClick={() => setCommandOpen(false)}><div className="w-full max-w-lg overflow-hidden rounded-xl border border-[#3b4b40] bg-[#121916] shadow-2xl shadow-black/50" onClick={e => e.stopPropagation()}><div className="flex items-center gap-3 border-b border-[#28332f] px-4"><Search size={16} className="text-[#75d99d]"/><input autoFocus value={query} onChange={e=>setQuery(e.target.value)} placeholder="Buscar módulo, ação ou projeto..." className="h-12 flex-1 bg-transparent text-sm text-[#e1ebe3] outline-none placeholder:text-[#68766d]"/><button onClick={()=>setCommandOpen(false)} className="rounded border border-[#344139] p-1 text-[#819087]"><X size={13}/></button></div><div className="p-2"><div className="mono px-2 py-2 text-[9px] tracking-wider text-[#65736a]">ACESSO RÁPIDO</div>{["Início","Projetos","Tarefas","Calendário","Estudos","Financeiro","Buscar tudo"].filter(t=>t.toLowerCase().includes(query.toLowerCase())).map((t,i)=><button key={t} onClick={()=>{setSelectedModule(t);setCommandOpen(false);notify(`${t} selecionado`)}} className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-xs text-[#b8c5bc] hover:bg-[#213027] hover:text-[#b8f0ca]"><span className="mono w-5 text-[9px] text-[#688171]">{String(i+1).padStart(2,"0")}</span>{t}<ArrowDownLeft size={13} className="ml-auto text-[#65736a]"/></button>)}</div><div className="border-t border-[#28332f] px-4 py-2 text-[9px] text-[#68766d]">↑↓ navegar <span className="mx-2">·</span> enter abrir <span className="float-right">ESC fechar</span></div></div></div>}
      {notice && <div className="fixed bottom-5 right-5 z-[60] flex items-center gap-2 rounded-lg border border-[#42664e] bg-[#17241b] px-4 py-3 text-xs text-[#b9edc8] shadow-xl"><Check size={14}/>{notice}</div>}
    </main>
  );
}
