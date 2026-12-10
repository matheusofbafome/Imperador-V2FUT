import { useState, useEffect } from "react";
import {
  Activity, ArrowRight, Bell, CalendarDays, Check, ChevronLeft, ChevronRight,
  FolderKanban, LayoutGrid, ListTodo, Pause, Play, Plus, Search, Sparkles,
  WalletCards, X, BookOpen, Settings2, Timer, Sun,
} from "lucide-react";

type Scope = "Pessoal" | "Profissional";
type Item = { title: string; time: string; tag: string; done?: boolean; color: string };

const weekDays = [
  { day: "SEG", date: "12" }, { day: "TER", date: "13" }, { day: "QUA", date: "14" },
  { day: "QUI", date: "15" }, { day: "SEX", date: "16" }, { day: "SÁB", date: "17" },
  { day: "DOM", date: "18" },
];

const dayContent: Record<Scope, { focus: string; subtitle: string; tasks: Item[]; agenda: Item[] }> = {
  Profissional: {
    focus: "Fechar a proposta do Atlas",
    subtitle: "Um passo decisivo para tirar o projeto do papel.",
    tasks: [
      { title: "Revisar escopo e premissas", time: "30 min", tag: "Atlas", color: "terra" },
      { title: "Enviar proposta para a Marina", time: "Até 16h", tag: "Prioridade alta", color: "blue" },
      { title: "Preparar pauta da conversa", time: "15 min", tag: "Reunião", color: "sage", done: true },
    ],
    agenda: [
      { title: "Planejamento semanal", time: "09:00 — 09:30", tag: "Pessoal", color: "sage" },
      { title: "Bloco de criação · Atlas", time: "10:00 — 12:00", tag: "Foco", color: "terra" },
      { title: "Almoço sem tela", time: "12:30 — 13:30", tag: "Pausa", color: "stone" },
      { title: "Conversa com Marina", time: "15:00 — 15:45", tag: "Atlas", color: "blue" },
    ],
  },
  Pessoal: {
    focus: "Criar espaço para estudar",
    subtitle: "Uma hora bem protegida vale mais que uma tarde dispersa.",
    tasks: [
      { title: "Revisar cartões de neurociência", time: "20 min", tag: "FSRS", color: "blue" },
      { title: "Resolver exercícios de estatística", time: "40 min", tag: "Estudos", color: "terra" },
      { title: "Separar material para amanhã", time: "10 min", tag: "Preparação", color: "sage", done: true },
    ],
    agenda: [
      { title: "Café da manhã com calma", time: "08:00 — 08:45", tag: "Ritmo", color: "sage" },
      { title: "Estudo · Neurociência", time: "09:00 — 10:00", tag: "Foco", color: "blue" },
      { title: "Caminhada no parque", time: "12:00 — 12:40", tag: "Lazer", color: "terra" },
      { title: "Revisões espaçadas", time: "16:00 — 16:25", tag: "FSRS", color: "blue" },
    ],
  },
};

const modules = [
  { label: "Projetos", detail: "4 em andamento", icon: FolderKanban, tint: "m-sage" },
  { label: "Tarefas", detail: "8 abertas", icon: ListTodo, tint: "m-terra" },
  { label: "Estudos", detail: "12 revisões hoje", icon: BookOpen, tint: "m-blue" },
  { label: "Financeiro", detail: "Fluxo do mês", icon: WalletCards, tint: "m-gold" },
  { label: "Pomodoro", detail: "Foco em blocos", icon: Timer, tint: "m-lilac" },
  { label: "Atena", detail: "Pensar junto", icon: Sparkles, tint: "m-rose" },
];

export function EstudioEditorial() {
  const [scope, setScope] = useState<Scope>("Profissional");
  const [selectedDay, setSelectedDay] = useState(2);
  const [activeNav, setActiveNav] = useState("Início");
  const [tasks, setTasks] = useState(dayContent.Profissional.tasks);
  const [running, setRunning] = useState(false);
  const [seconds, setSeconds] = useState(25 * 60);
  const [showTimer, setShowTimer] = useState(false);
  const [notice, setNotice] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const current = dayContent[scope];

  useEffect(() => {
    if (!running) return;
    const interval = window.setInterval(() => setSeconds((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(interval);
  }, [running]);

  useEffect(() => {
    setTasks(current.tasks);
    setChecked({});
  }, [scope]);

  const toggleTask = (index: number) => {
    setChecked((value) => ({ ...value, [String(index)]: !value[String(index)] }));
    setNotice(checked[String(index)] ? "Tarefa reaberta" : "Prioridade concluída");
    window.setTimeout(() => setNotice(""), 1800);
  };
  const time = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

  return (
    <div className="ee-shell">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=DM+Sans:wght@400;500;600;700&family=Newsreader:opsz,wght@6..72,400;6..72,500&display=swap');
        .ee-shell{--ink:#23372f;--muted:#7d8980;--line:#e8e7df;--paper:#f7f6f0;--panel:#fcfbf7;--sage:#dce7dd;--terracotta:#bd755c;min-height:100vh;background:var(--paper);color:var(--ink);font-family:'DM Sans',sans-serif;display:flex;font-size:13px;position:relative;overflow:hidden}
        .ee-shell *{box-sizing:border-box}.ee-sidebar{width:244px;flex:none;border-right:1px solid var(--line);padding:27px 18px 20px;display:flex;flex-direction:column;background:#f4f3ed}
        .ee-brand{display:flex;align-items:center;gap:11px;padding:0 9px;margin-bottom:43px}.ee-mark{width:31px;height:31px;border-radius:50%;background:#284438;display:grid;place-items:center;color:#f3f1e9;font-family:Newsreader,serif;font-size:18px}.ee-brand strong{font-size:15px;letter-spacing:-.04em}.ee-brand small{display:block;color:#89928b;font-size:10px;letter-spacing:.12em;margin-top:2px}
        .ee-section-label{font-size:9px;text-transform:uppercase;letter-spacing:.16em;color:#9ba29b;font-weight:700;padding:0 10px;margin:0 0 10px}.ee-context{margin:0 6px 27px;background:#e9e9df;border-radius:9px;padding:4px;display:flex}.ee-context button{flex:1;border:0;background:transparent;color:#7c877f;border-radius:6px;font:600 11px 'DM Sans';padding:8px 3px;cursor:pointer}.ee-context button.active{background:#fbfaf5;color:var(--ink);box-shadow:0 1px 3px #263a3014}
        .ee-nav{display:grid;gap:3px}.ee-nav button{height:38px;border:0;background:transparent;color:#6f7b73;border-radius:7px;text-align:left;display:flex;align-items:center;gap:12px;padding:0 11px;font:500 12px 'DM Sans';cursor:pointer;transition:.18s}.ee-nav button:hover{background:#ebece5;color:var(--ink)}.ee-nav button.active{background:#e5e9df;color:#294637;font-weight:700}.ee-nav svg{width:16px;height:16px;stroke-width:1.7}.ee-nav .nav-count{margin-left:auto;font:10px 'DM Mono';color:#9aa39a}
        .ee-sidebar-bottom{margin-top:auto}.ee-weekly{margin:0 5px 22px;border-top:1px solid var(--line);padding:18px 7px 0}.ee-weekly-head{display:flex;justify-content:space-between;color:#758078;font-size:10px;margin-bottom:10px}.ee-weekly-head b{color:#354a3d;font-weight:600}.ee-mini-bar{height:4px;background:#e2e3da;border-radius:4px;overflow:hidden}.ee-mini-bar span{display:block;width:68%;height:100%;background:#78937c;border-radius:4px}.ee-profile{display:flex;align-items:center;gap:10px;padding:11px 8px 0;border-top:1px solid var(--line)}.ee-avatar{width:29px;height:29px;border-radius:50%;background:#d9c8b3;color:#69513e;display:grid;place-items:center;font:12px Newsreader}.ee-profile strong{font-size:11px;display:block}.ee-profile small{font-size:10px;color:#8a938b}
        .ee-main{flex:1;min-width:0;overflow:auto}.ee-topbar{height:74px;display:flex;align-items:center;justify-content:space-between;padding:0 clamp(22px,5.2vw,82px);border-bottom:1px solid var(--line)}.ee-breadcrumb{display:flex;align-items:center;gap:9px;color:#8c958d;font-size:11px}.ee-breadcrumb b{color:#48594d;font-weight:600}.ee-top-actions{display:flex;align-items:center;gap:8px}.ee-icon-button{width:34px;height:34px;border:1px solid transparent;border-radius:50%;display:grid;place-items:center;color:#77837b;background:transparent;cursor:pointer;position:relative}.ee-icon-button:hover{background:#eeeee7;border-color:#e6e5dd}.ee-icon-button svg{width:16px;height:16px}.ee-dot{position:absolute;width:5px;height:5px;background:#c47b61;border-radius:100%;top:7px;right:7px}.ee-search-pill{border:1px solid var(--line);background:transparent;color:#929a91;border-radius:6px;padding:8px 10px;display:flex;align-items:center;gap:9px;font-size:10px;cursor:pointer}.ee-search-pill kbd{font:9px 'DM Mono';border:1px solid #e2e1d9;border-radius:3px;padding:2px 4px}
        .ee-content{max-width:1110px;margin:0 auto;padding:39px clamp(22px,5.2vw,82px) 60px}.ee-date-row{display:flex;justify-content:space-between;align-items:center;margin-bottom:24px}.ee-eyebrow{font-size:10px;letter-spacing:.13em;text-transform:uppercase;color:#869188;font-weight:700}.ee-day-switch{display:flex;align-items:center;gap:16px;color:#77837a;font:10px 'DM Mono'}.ee-day-switch button{border:0;background:none;color:#8d978e;padding:3px;cursor:pointer}.ee-day-switch button:hover{color:#34483b}.ee-day-switch svg{width:14px;height:14px}
        .ee-week{display:flex;gap:7px;margin-bottom:35px}.ee-week button{border:0;background:transparent;color:#9aa199;flex:1;min-width:35px;padding:8px 3px 9px;border-radius:8px;cursor:pointer;transition:background .2s}.ee-week button span{font-size:9px;letter-spacing:.06em;display:block;margin-bottom:6px}.ee-week button b{font:12px 'DM Mono';font-weight:400;color:#57665a}.ee-week button:hover{background:#eeeee6}.ee-week button.selected{background:#294538;color:#f4f4ec}.ee-week button.selected b{color:#f8f6ed}.ee-week button.selected span{color:#c5d1c3}
        .ee-focus{position:relative;min-height:203px;background:#e7ebe1;border-radius:10px;padding:30px 35px 28px;overflow:hidden;display:flex;justify-content:space-between;align-items:center;margin-bottom:18px}.ee-focus:after{content:'';position:absolute;width:240px;height:240px;border:1px solid #d6dfd3;border-radius:50%;right:9%;top:-104px;box-shadow:0 0 0 28px #e7ebe1,0 0 0 29px #dbe3d9,0 0 0 58px #e7ebe1,0 0 0 59px #dbe3d9;opacity:.7;pointer-events:none}.ee-focus-copy{position:relative;z-index:1;max-width:590px}.ee-focus-kicker{display:flex;gap:8px;align-items:center;text-transform:uppercase;letter-spacing:.14em;color:#718475;font-size:9px;font-weight:700;margin-bottom:15px}.ee-focus-kicker i{width:6px;height:6px;border-radius:50%;background:#b8785e;display:block}.ee-focus h1{font:400 clamp(29px,3.35vw,43px)/1.1 Newsreader,serif;letter-spacing:-.035em;color:#294438;margin:0 0 11px}.ee-focus p{color:#718078;margin:0;font-size:12px}.ee-focus-go{position:relative;z-index:1;width:42px;height:42px;border:1px solid #cbd5c8;border-radius:50%;background:#f1f2eb;color:#49614f;display:grid;place-items:center;cursor:pointer;transition:.2s}.ee-focus-go:hover{background:#294538;color:#fff;transform:translateX(2px)}.ee-focus-go svg{width:17px}
        .ee-capacity{display:flex;align-items:center;gap:14px;padding:10px 3px 27px;border-bottom:1px solid var(--line);margin-bottom:29px}.ee-capacity-label{font-size:10px;color:#77847a;white-space:nowrap}.ee-capacity-track{height:3px;background:#e4e3dc;flex:1;border-radius:4px;position:relative;overflow:hidden}.ee-capacity-track span{display:block;height:100%;width:62%;background:#829a82;border-radius:4px}.ee-capacity-value{color:#728079;font:10px 'DM Mono';white-space:nowrap}
        .ee-columns{display:grid;grid-template-columns:1fr 1fr;gap:clamp(24px,4.5vw,66px);margin-bottom:35px}.ee-column-head{height:28px;display:flex;justify-content:space-between;align-items:flex-start;border-bottom:1px solid var(--line);margin-bottom:4px}.ee-column-head h2{font-size:11px;letter-spacing:.02em;margin:0;color:#405247;font-weight:700}.ee-column-head button{font-size:10px;color:#9aa199;border:0;background:none;cursor:pointer}.ee-column-head button:hover{color:#31493a}.ee-task{display:flex;align-items:center;gap:11px;padding:12px 0;border-bottom:1px solid #eeede7}.ee-check{width:15px;height:15px;border:1px solid #c9cec4;background:transparent;border-radius:50%;flex:none;display:grid;place-items:center;cursor:pointer;color:white}.ee-check.done{background:#718a74;border-color:#718a74}.ee-check svg{width:9px;height:9px;stroke-width:2.5}.ee-task-copy{flex:1;min-width:0}.ee-task-title{font-size:11px;color:#435348;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ee-task-title.done{text-decoration:line-through;color:#9ba39b}.ee-task-meta{font:9px 'DM Mono';color:#a0a69f;margin-top:4px}.ee-tag{font-size:9px;padding:4px 7px;border-radius:4px;white-space:nowrap}.ee-tag.terra{color:#9c624d;background:#f1e3dc}.ee-tag.blue{color:#5d7683;background:#e3ebed}.ee-tag.sage{color:#617660;background:#e6ece2}.ee-tag.stone{color:#77766c;background:#ebeae3}.ee-agenda-item{display:grid;grid-template-columns:84px 9px 1fr;gap:10px;align-items:start;padding:12px 0;border-bottom:1px solid #eeede7}.ee-time{color:#8b958d;font:9px 'DM Mono';padding-top:2px;white-space:nowrap}.ee-agenda-dot{width:7px;height:7px;border-radius:50%;margin-top:4px;background:#9aaf9b}.ee-agenda-dot.terra{background:#c28268}.ee-agenda-dot.blue{background:#819daa}.ee-agenda-dot.stone{background:#b6b2a5}.ee-agenda-title{color:#45564a;font-size:11px}.ee-agenda-tag{font-size:9px;color:#a0a69f;margin-top:4px}
        .ee-module-row{border-top:1px solid var(--line);padding-top:22px}.ee-module-heading{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px}.ee-module-heading h2{font-size:11px;margin:0;color:#45564a}.ee-module-heading span{color:#a0a69f;font-size:10px}.ee-modules{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px}.ee-module{border:1px solid var(--line);border-radius:8px;background:#fbfaf6;text-align:left;padding:13px 12px 12px;cursor:pointer;transition:.18s;min-width:0}.ee-module:hover{border-color:#cbd5c7;background:#f1f2eb;transform:translateY(-2px)}.ee-module-icon{width:27px;height:27px;border-radius:7px;display:grid;place-items:center;margin-bottom:11px}.ee-module-icon svg{width:14px;height:14px;stroke-width:1.8}.m-sage{background:#e5ece2;color:#607b63}.m-terra{background:#f1e5df;color:#a06b56}.m-blue{background:#e4ebed;color:#63808c}.m-gold{background:#efebdc;color:#96804f}.m-lilac{background:#eae8e0;color:#777965}.m-rose{background:#f0e6e0;color:#a16f5b}.ee-module strong{display:block;font-size:10px;color:#48564c;font-weight:600}.ee-module small{display:block;color:#9aa199;font-size:9px;margin-top:4px;white-space:nowrap}
        .ee-footer-note{display:flex;align-items:center;gap:7px;color:#a2a79e;font-size:9px;margin-top:22px}.ee-footer-note svg{width:12px;height:12px;color:#96a48f}.ee-toast{position:fixed;right:24px;bottom:24px;background:#294538;color:#f5f4ec;padding:11px 16px;border-radius:7px;font-size:11px;box-shadow:0 8px 25px #28392c24;z-index:10;animation:ee-in .22s ease-out}@keyframes ee-in{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:translateY(0)}}
        .ee-overlay{position:fixed;inset:0;background:#20342d55;z-index:20;display:grid;place-items:center;padding:20px}.ee-modal{background:#faf9f4;border:1px solid #e6e4dc;border-radius:12px;width:min(390px,100%);padding:24px;box-shadow:0 20px 60px #23372f30}.ee-modal-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:23px}.ee-modal-top h3{font:400 23px Newsreader;margin:0;color:#294438}.ee-modal-top button{border:0;background:none;color:#8c958d;cursor:pointer}.ee-timer-dial{width:168px;height:168px;border-radius:50%;border:1px solid #dce1d7;margin:0 auto 22px;display:grid;place-items:center;position:relative}.ee-timer-dial:before{content:'';position:absolute;inset:8px;border-radius:50%;border:3px solid #e4e7df;border-top-color:#738d76;transform:rotate(-30deg)}.ee-timer-dial span{font:30px 'DM Mono';color:#344b3d}.ee-timer-label{text-align:center;color:#828d83;font-size:11px;margin-bottom:20px}.ee-timer-controls{display:flex;justify-content:center;gap:9px}.ee-timer-controls button{border:1px solid var(--line);background:transparent;color:#55675a;border-radius:7px;padding:10px 18px;font:600 11px 'DM Sans';cursor:pointer}.ee-timer-controls button.primary{background:#294538;color:#f7f5ed;border-color:#294538}.ee-timer-controls button:hover{filter:brightness(.96)}
        .ee-search{width:min(500px,100%);border:1px solid #e6e4dc;background:#faf9f4;border-radius:10px;padding:10px;box-shadow:0 20px 60px #23372f30}.ee-search input{width:100%;padding:12px 10px;border:0;border-bottom:1px solid var(--line);outline:0;background:transparent;font:13px 'DM Sans';color:#314638}.ee-search p{color:#939b92;font-size:10px;margin:13px 8px 5px}
        @media(max-width:950px){.ee-sidebar{width:206px}.ee-content{padding-left:32px;padding-right:32px}.ee-modules{grid-template-columns:repeat(3,minmax(0,1fr))}}
        @media(max-width:700px){.ee-shell{display:block}.ee-sidebar{width:auto;height:auto;padding:14px 16px;border-right:0;border-bottom:1px solid var(--line);display:block}.ee-brand{margin:0 0 13px;padding:0 3px}.ee-brand small{display:none}.ee-context{position:absolute;right:16px;top:14px;width:156px;margin:0}.ee-section-label,.ee-nav:not(.mobile-nav),.ee-sidebar-bottom{display:none}.ee-nav.mobile-nav{display:flex;overflow:auto;gap:4px}.ee-nav.mobile-nav button{flex:none;width:auto;height:34px;padding:0 9px;font-size:10px}.ee-nav.mobile-nav svg{width:14px}.ee-topbar{height:54px;padding:0 18px}.ee-search-pill{border:0;padding:7px}.ee-search-pill kbd{display:none}.ee-content{padding:25px 18px 40px}.ee-date-row{margin-bottom:18px}.ee-week{gap:3px;margin-bottom:24px}.ee-week button{padding:8px 2px}.ee-focus{min-height:173px;padding:25px 21px}.ee-focus:after{right:-4%;opacity:.5}.ee-focus h1{font-size:31px;max-width:290px}.ee-focus p{font-size:11px;max-width:255px;line-height:1.5}.ee-focus-go{width:36px;height:36px;flex:none;margin-left:8px}.ee-columns{grid-template-columns:1fr;gap:24px;margin-bottom:29px}.ee-agenda-item{grid-template-columns:84px 8px 1fr}.ee-modules{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.ee-module{padding:11px}.ee-date-row .ee-day-switch{gap:8px}.ee-footer-note{line-height:1.5}}
      `}</style>
      <aside className="ee-sidebar">
        <div className="ee-brand"><div className="ee-mark">i</div><div><strong>imperador</strong><small>SEU SISTEMA PESSOAL</small></div></div>
        <div className="ee-section-label">Seu espaço</div>
        <div className="ee-context">
          {(["Pessoal", "Profissional"] as Scope[]).map((value) => <button key={value} className={scope === value ? "active" : ""} onClick={() => setScope(value)}>{value}</button>)}
        </div>
        <div className="ee-section-label">Acompanhar</div>
        <nav className="ee-nav">
          {[
            { label: "Início", icon: LayoutGrid }, { label: "Projetos", icon: FolderKanban, count: "4" },
            { label: "Tarefas", icon: ListTodo, count: "8" }, { label: "Calendário", icon: CalendarDays },
            { label: "Estudos", icon: BookOpen, count: "12" }, { label: "Financeiro", icon: WalletCards },
          ].map(({ label, icon: Icon, count }) => <button key={label} className={activeNav === label ? "active" : ""} onClick={() => { setActiveNav(label); setNotice(`${label} selecionado`); window.setTimeout(() => setNotice(""), 1600); }}><Icon />{label}{count && <span className="nav-count">{count}</span>}</button>)}
        </nav>
        <div className="ee-sidebar-bottom">
          <div className="ee-weekly"><div className="ee-weekly-head"><span>Ritmo da semana</span><b>68%</b></div><div className="ee-mini-bar"><span /></div></div>
          <div className="ee-nav">
            <button onClick={() => setShowTimer(true)}><Timer />Pomodoro e Lazer</button>
            <button onClick={() => setNotice("Atena está pronta para pensar com você")}><Sparkles />Atena</button>
            <button onClick={() => setNotice("Atividade recente: proposta Atlas atualizada")}><Activity />Atividade</button>
          </div>
          <div className="ee-profile"><div className="ee-avatar">LM</div><div><strong>Lucas Martins</strong><small>Plano pessoal</small></div><button className="ee-icon-button" aria-label="Configurações" onClick={() => setNotice("Configurações") }><Settings2 /></button></div>
        </div>
      </aside>
      <main className="ee-main">
        <header className="ee-topbar">
          <div className="ee-breadcrumb"><span>Imperador</span><ChevronRight size={13} /><b>{activeNav}</b></div>
          <div className="ee-top-actions">
            <button className="ee-search-pill" onClick={() => setSearchOpen(true)}><Search size={13} />Buscar<span> <kbd>⌘ K</kbd></span></button>
            <button className="ee-icon-button" aria-label="Avisos" onClick={() => setNotice("Você está em dia. Nenhum aviso urgente.")}><Bell /><i className="ee-dot" /></button>
            <button className="ee-icon-button" aria-label="Adicionar" onClick={() => setNotice("Nova tarefa pronta para ser criada")}><Plus /></button>
          </div>
        </header>
        <div className="ee-content">
          <div className="ee-date-row">
            <div><div className="ee-eyebrow">Quarta-feira, 14 de maio</div></div>
            <div className="ee-day-switch"><button aria-label="Dia anterior" onClick={() => setSelectedDay((d) => Math.max(0, d - 1))}><ChevronLeft /></button><span>SEMANA 20</span><button aria-label="Próximo dia" onClick={() => setSelectedDay((d) => Math.min(6, d + 1))}><ChevronRight /></button></div>
          </div>
          <div className="ee-week" aria-label="Selecionar dia">
            {weekDays.map((item, index) => <button key={item.date} className={selectedDay === index ? "selected" : ""} onClick={() => setSelectedDay(index)}><span>{item.day}</span><b>{item.date}</b></button>)}
          </div>
          <section className="ee-focus">
            <div className="ee-focus-copy"><div className="ee-focus-kicker"><i /> FOCO DO DIA <span>·</span>{scope.toUpperCase()}</div><h1>{current.focus}</h1><p>{current.subtitle}</p></div>
            <button className="ee-focus-go" aria-label="Abrir próxima ação" onClick={() => { setShowTimer(true); setRunning(true); }}><ArrowRight /></button>
          </section>
          <div className="ee-capacity"><span className="ee-capacity-label">Capacidade do dia</span><div className="ee-capacity-track"><span /></div><span className="ee-capacity-value">5h 10m de 8h</span></div>
          <section className="ee-columns">
            <div>
              <div className="ee-column-head"><h2>Prioridades</h2><button onClick={() => setNotice("Todas as prioridades do dia")}>Ver todas <ArrowRight size={11} /></button></div>
              {tasks.map((item, index) => <div className="ee-task" key={item.title}><button className={`ee-check ${item.done || checked[String(index)] ? "done" : ""}`} onClick={() => toggleTask(index)} aria-label={`Concluir ${item.title}`}>{(item.done || checked[String(index)]) && <Check />}</button><div className="ee-task-copy"><div className={`ee-task-title ${item.done || checked[String(index)] ? "done" : ""}`}>{item.title}</div><div className="ee-task-meta">{item.time}</div></div><span className={`ee-tag ${item.color}`}>{item.tag}</span></div>)}
            </div>
            <div>
              <div className="ee-column-head"><h2>Cronograma do dia</h2><button onClick={() => setActiveNav("Calendário")}>Abrir calendário <ArrowRight size={11} /></button></div>
              {current.agenda.map((item) => <div className="ee-agenda-item" key={item.title}><span className="ee-time">{item.time}</span><i className={`ee-agenda-dot ${item.color}`} /><div><div className="ee-agenda-title">{item.title}</div><div className="ee-agenda-tag">{item.tag}</div></div></div>)}
            </div>
          </section>
          <section className="ee-module-row">
            <div className="ee-module-heading"><h2>Acesso rápido</h2><span>O essencial, sempre à mão</span></div>
            <div className="ee-modules">
              {modules.map(({ label, detail, icon: Icon, tint }) => <button className="ee-module" key={label} onClick={() => label === "Pomodoro" ? setShowTimer(true) : (setActiveNav(label), setNotice(label === "Atena" ? "Atena está pronta para pensar com você" : `${label} aberto`), window.setTimeout(() => setNotice(""), 1700))}><span className={`ee-module-icon ${tint}`}><Icon /></span><strong>{label}</strong><small>{detail}</small></button>)}
            </div>
          </section>
          <div className="ee-footer-note"><Sun /> Um dia de cada vez. Seu ritmo também é progresso.</div>
        </div>
      </main>
      {notice && <div className="ee-toast" role="status">{notice}</div>}
      {showTimer && <div className="ee-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowTimer(false); }}><section className="ee-modal" role="dialog" aria-modal="true" aria-label="Pomodoro"><div className="ee-modal-top"><h3>Um bloco de foco</h3><button onClick={() => { setShowTimer(false); setRunning(false); }} aria-label="Fechar"><X size={17} /></button></div><div className="ee-timer-dial"><span>{time}</span></div><div className="ee-timer-label">{running ? "Você está no seu bloco. Proteja esse espaço." : "25 minutos para uma coisa de cada vez."}</div><div className="ee-timer-controls"><button onClick={() => { setRunning(false); setSeconds(25 * 60); }}>Reiniciar</button><button className="primary" onClick={() => setRunning((value) => !value)}>{running ? <><Pause size={13} /> Pausar</> : <><Play size={13} /> Começar foco</>}</button></div></section></div>}
      {searchOpen && <div className="ee-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) setSearchOpen(false); }}><section className="ee-search" role="dialog" aria-label="Buscar no Imperador"><input autoFocus placeholder="Buscar tarefas, projetos, estudos..." onKeyDown={(event) => { if (event.key === "Escape") setSearchOpen(false); }} /><p>Digite para encontrar qualquer coisa no seu espaço.</p></section></div>}
    </div>
  );
}
