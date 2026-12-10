import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowRight,
  Bell,
  BookOpen,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Command,
  Compass,
  Crosshair,
  FolderKanban,
  Gauge,
  Keyboard,
  ListTodo,
  Pause,
  Play,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Square,
  Timer,
  Wallet,
  X,
} from "lucide-react";

type Scope = "Pessoal" | "Profissional";
type Task = {
  id: number;
  title: string;
  project: string;
  time: string;
  priority: "Alta" | "Média";
  kind: string;
  duration: string;
};

const datasets: Record<
  Scope,
  {
    greeting: string;
    summary: string;
    capacity: number;
    planned: string;
    next: Task;
    tasks: Task[];
    projects: { name: string; progress: number; note: string; tone: string }[];
  }
> = {
  Profissional: {
    greeting: "Bom dia, Lucas.",
    summary: "Quarta-feira, 18 de junho · Seu dia está aberto.",
    capacity: 72,
    planned: "3h 40m de 5h 05m planejadas",
    next: {
      id: 1,
      title: "Revisar proposta comercial",
      project: "Lançamento — Aurora",
      time: "09:30",
      priority: "Alta",
      kind: "Entrega",
      duration: "50 min",
    },
    tasks: [
      { id: 1, title: "Revisar proposta comercial", project: "Lançamento — Aurora", time: "09:30", priority: "Alta", kind: "Entrega", duration: "50 min" },
      { id: 2, title: "Alinhar escopo com Marina", project: "Produto / Sprint 08", time: "11:00", priority: "Alta", kind: "Reunião", duration: "30 min" },
      { id: 3, title: "Fechar roteiro da demonstração", project: "Lançamento — Aurora", time: "14:30", priority: "Média", kind: "Foco", duration: "45 min" },
      { id: 4, title: "Enviar notas da retrospectiva", project: "Operação", time: "16:00", priority: "Média", kind: "Admin", duration: "20 min" },
    ],
    projects: [
      { name: "Lançamento — Aurora", progress: 68, note: "6 de 9 marcos", tone: "mint" },
      { name: "Produto / Sprint 08", progress: 42, note: "5 de 12 tarefas", tone: "sky" },
      { name: "Sistema de vendas", progress: 81, note: "Validação a seguir", tone: "gold" },
    ],
  },
  Pessoal: {
    greeting: "Bom dia, Lucas.",
    summary: "Quarta-feira, 18 de junho · Um dia de cada vez.",
    capacity: 48,
    planned: "2h 10m de 4h 30m planejadas",
    next: {
      id: 5,
      title: "Revisar capítulo de estatística",
      project: "Certificação em Dados",
      time: "08:45",
      priority: "Alta",
      kind: "Estudo",
      duration: "40 min",
    },
    tasks: [
      { id: 5, title: "Revisar capítulo de estatística", project: "Certificação em Dados", time: "08:45", priority: "Alta", kind: "Estudo", duration: "40 min" },
      { id: 6, title: "Pagar conta de energia", project: "Financeiro pessoal", time: "12:00", priority: "Alta", kind: "Prazo", duration: "10 min" },
      { id: 7, title: "Separar itens da viagem", project: "Viagem — Serra", time: "18:30", priority: "Média", kind: "Pessoal", duration: "30 min" },
      { id: 8, title: "Revisão FSRS: fundamentos", project: "Certificação em Dados", time: "20:00", priority: "Média", kind: "Revisão", duration: "25 min" },
    ],
    projects: [
      { name: "Certificação em Dados", progress: 54, note: "18 de 34 sessões", tone: "mint" },
      { name: "Viagem — Serra", progress: 76, note: "Roteiro em andamento", tone: "sky" },
      { name: "Reserva de emergência", progress: 31, note: "R$ 3.720 de R$ 12 mil", tone: "gold" },
    ],
  },
};

const navGroups = [
  {
    label: "Ambientes",
    items: [
      { label: "Início", icon: Compass },
      { label: "Projetos", icon: FolderKanban },
      { label: "Tarefas", icon: ListTodo },
      { label: "Calendário", icon: CalendarDays },
      { label: "Estudos", icon: BookOpen },
      { label: "Financeiro", icon: Wallet },
    ],
  },
  {
    label: "Sistema",
    items: [
      { label: "Atena", icon: Sparkles },
      { label: "Avisos", icon: Bell },
      { label: "Atividade", icon: Activity },
      { label: "Buscar", icon: Search },
      { label: "Configurações", icon: Settings2 },
    ],
  },
];

const agenda = [
  { time: "09:30", title: "Revisar proposta Aurora", detail: "Bloco de foco · 50 min", tone: "mint" },
  { time: "11:00", title: "Alinhamento de escopo", detail: "Com Marina · Meet", tone: "sky" },
  { time: "13:00", title: "Pausa para almoço", detail: "Reserva pessoal · 1 h", tone: "quiet" },
  { time: "14:30", title: "Roteiro da demonstração", detail: "Lançamento — Aurora", tone: "gold" },
];

export function CockpitTatico() {
  const [scope, setScope] = useState<Scope>("Profissional");
  const [running, setRunning] = useState(false);
  const [seconds, setSeconds] = useState(25 * 60);
  const [completed, setCompleted] = useState<number[]>([]);
  const [filter, setFilter] = useState<"Todas" | "Alta">("Todas");
  const [proposal, setProposal] = useState<"pending" | "accepted" | "dismissed">("pending");
  const [commandOpen, setCommandOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [activeNav, setActiveNav] = useState("Início");
  const [notice, setNotice] = useState("");
  const [activeProject, setActiveProject] = useState<string | null>(null);
  const data = datasets[scope];
  const tasks = useMemo(
    () => data.tasks.filter((task) => !completed.includes(task.id) && (filter === "Todas" || task.priority === "Alta")),
    [data.tasks, completed, filter],
  );
  const clock = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  const elapsedMinutes = running ? Math.max(0, 25 - Math.ceil(seconds / 60)) : 0;

  useEffect(() => {
    if (!running) return;
    const interval = window.setInterval(() => {
      setSeconds((current) => {
        if (current <= 1) {
          setRunning(false);
          setNotice("Bloco de foco concluído. Faça uma pausa antes de continuar.");
          return 0;
        }
        return current - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [running]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen((open) => !open);
      }
      if (event.key === "Escape") setCommandOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(""), 3200);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const toggleTask = (id: number) =>
    setCompleted((items) => (items.includes(id) ? items.filter((item) => item !== id) : [...items, id]));
  const toggleTimer = () => {
    if (seconds === 0) setSeconds(25 * 60);
    setRunning((value) => !value);
  };
  const resetTimer = () => {
    setRunning(false);
    setSeconds(25 * 60);
  };
  const actions = [
    { name: "Criar uma tarefa", icon: Plus, action: () => { setActiveNav("Tarefas"); setCommandOpen(false); setNotice("A captura de tarefa está pronta para continuar."); } },
    { name: "Abrir calendário", icon: CalendarDays, action: () => { setActiveNav("Calendário"); setCommandOpen(false); } },
    { name: running ? "Pausar bloco de foco" : "Iniciar bloco de foco", icon: Timer, action: () => { toggleTimer(); setCommandOpen(false); } },
    { name: "Alternar contexto", icon: Compass, action: () => { setScope(scope === "Pessoal" ? "Profissional" : "Pessoal"); setCompleted([]); setProposal("pending"); setCommandOpen(false); } },
  ].filter((item) => item.name.toLowerCase().includes(search.toLowerCase()));

  return (
    <main className="cockpit">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=Manrope:wght@400;500;600;700;800&display=swap');
        .cockpit{--bg:#080c11;--rail:#0b1118;--panel:#101720;--panel2:#141e29;--line:#263442;--line-hi:#3a5060;--ink:#e9f0f5;--muted:#91a2ae;--quiet:#627583;--mint:#6ce5aa;--mint-dim:#143326;--sky:#79c8e8;--sky-dim:#142e3b;--gold:#e9bd71;--gold-dim:#362b1d;min-height:100vh;background:radial-gradient(ellipse 950px 500px at 62% -180px,#15372c 0%,#101a1e 42%,var(--bg) 78%);color:var(--ink);font-family:'Manrope',sans-serif;font-size:14px;line-height:1.5}
        .cockpit *{box-sizing:border-box}.cockpit button{font:inherit;color:inherit;cursor:pointer}.cockpit button:focus-visible{outline:2px solid var(--mint);outline-offset:3px}.cockpit ::selection{background:#25654d;color:#fff}
        .c-mono{font-family:'DM Mono',monospace;font-variant-numeric:tabular-nums}.c-shell{display:grid;grid-template-columns:212px minmax(0,1fr);min-height:100vh}.c-rail{position:sticky;top:0;height:100vh;display:flex;flex-direction:column;border-right:1px solid var(--line);background:linear-gradient(180deg,#0b1219 0%,#0a1016 100%);padding:18px 12px 14px}.c-brand{display:flex;align-items:center;gap:11px;padding:5px 7px 21px;border-bottom:1px solid var(--line)}.c-mark{display:grid;place-items:center;width:34px;height:34px;border:1px solid #28634d;background:#11251d;color:var(--mint);border-radius:9px}.c-brand-name{font-size:11px;font-weight:800;letter-spacing:.17em}.c-brand-meta{margin-top:3px;color:var(--quiet);font:9px 'DM Mono',monospace;letter-spacing:.12em}.c-navgroup{margin-top:21px}.c-navtitle{padding:0 10px 7px;color:#718492;font:9px 'DM Mono',monospace;letter-spacing:.16em;text-transform:uppercase}.c-nav{display:grid;gap:3px}.c-navbtn{display:flex;align-items:center;gap:10px;width:100%;min-height:36px;padding:0 10px;border:1px solid transparent;border-radius:7px;background:transparent;color:#91a2ae!important;text-align:left;font-size:11px!important;transition:background .16s,border-color .16s,color .16s}.c-navbtn:hover{background:#15212a;color:var(--ink)!important}.c-navbtn[data-active=true]{background:var(--mint-dim);border-color:#285a45;color:var(--mint)!important}.c-navbtn svg{flex:none}.c-navbadge{margin-left:auto;color:#9db1bd;font:9px 'DM Mono',monospace}.c-rail-note{margin-top:auto;padding:12px;border:1px solid var(--line);border-radius:8px;background:#101921}.c-rail-note-head{display:flex;align-items:center;gap:7px;color:#c1d1d7;font-size:9px;font-weight:700;letter-spacing:.08em}.c-rail-note p{margin:7px 0 0;color:var(--muted);font-size:10px;line-height:1.55}.c-rail-version{display:flex;justify-content:space-between;margin-top:12px;color:var(--quiet);font:8px 'DM Mono',monospace;letter-spacing:.07em}
        .c-workspace{min-width:0}.c-topbar{position:sticky;top:0;z-index:10;display:flex;align-items:center;justify-content:space-between;gap:14px;min-height:58px;padding:8px 24px;border-bottom:1px solid var(--line);background:rgba(8,12,17,.9);backdrop-filter:blur(18px)}.c-top-left,.c-top-right{display:flex;align-items:center;gap:10px}.c-presence{display:flex;align-items:center;gap:8px;padding:5px 10px;border:1px solid var(--line);border-radius:99px;background:#0d151d;color:var(--muted);font:9px 'DM Mono',monospace;letter-spacing:.04em}.c-presence-dot{width:6px;height:6px;border-radius:50%;background:var(--mint);box-shadow:0 0 0 3px #6ce5aa18}.c-hud-timer{display:flex;align-items:center;gap:8px;padding-right:12px;border-right:1px solid var(--line);color:var(--muted)}.c-hud-timer strong{color:var(--ink);font:12px 'DM Mono',monospace;letter-spacing:.08em}.c-iconbtn{display:grid;place-items:center;width:30px;height:30px;border:1px solid transparent;border-radius:7px;background:transparent;color:var(--muted)!important;transition:all .15s}.c-iconbtn:hover{border-color:var(--line-hi);background:#14202a;color:var(--ink)!important}.c-iconbtn[data-live=true]{color:var(--mint)!important}.c-tinybtn{display:grid;place-items:center;width:25px;height:25px;border:1px solid var(--line-hi);border-radius:5px;background:#13201b;color:var(--mint)!important}.c-tinybtn:hover{background:#1b3d2c}.c-scope{display:flex;gap:2px;padding:3px;border:1px solid var(--line);border-radius:8px;background:#0e151c}.c-scope button{padding:5px 10px;border:0;border-radius:5px;background:transparent;color:var(--muted);font-size:9px;font-weight:700}.c-scope button[data-active=true]{background:#20382c;color:#a5edc2;box-shadow:0 1px 2px #0006}.c-command-trigger{display:flex;align-items:center;gap:7px;height:30px;padding:0 9px;border:1px solid var(--line);border-radius:6px;background:#101821;color:var(--muted)!important;font-size:9px!important}.c-command-trigger:hover{border-color:var(--line-hi);color:var(--ink)!important}.c-kbd{padding:2px 5px;border:1px solid var(--line-hi);border-radius:4px;color:#acbac3;font:8px 'DM Mono',monospace}.c-main{max-width:1660px;margin:auto;padding:25px 26px 36px}.c-pagehead{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;margin-bottom:16px}.c-date{display:flex;align-items:center;gap:8px;color:#9aabb5;font:9px 'DM Mono',monospace;letter-spacing:.11em;text-transform:uppercase}.c-pagehead h1{margin:8px 0 3px;font-size:25px;line-height:1.15;font-weight:700;letter-spacing:-.045em}.c-pagehead p{margin:0;color:var(--muted);font-size:11px}.c-primary{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:34px;padding:0 12px;border:1px solid #4cbd88;border-radius:6px;background:var(--mint);color:#092016!important;font-size:10px!important;font-weight:800!important;transition:transform .15s,background .15s}.c-primary:hover{background:#89efba;transform:translateY(-1px)}.c-secondary{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:32px;padding:0 11px;border:1px solid var(--line-hi);border-radius:6px;background:#111923;color:#c4d2d9!important;font-size:10px!important;font-weight:600!important;transition:background .15s,border .15s}.c-secondary:hover{background:#192631;border-color:#557080}.c-tertiary{display:inline-flex;align-items:center;gap:6px;padding:5px 0;border:0;background:transparent;color:#9bb2bc!important;font-size:9px!important;font-weight:700!important}.c-tertiary:hover{color:var(--mint)!important}
        .c-overview{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:13px}.c-stat{position:relative;min-height:84px;padding:13px 14px;border:1px solid var(--line);border-radius:9px;background:linear-gradient(135deg,#121c25,#101720 72%);overflow:hidden}.c-stat:after{position:absolute;right:-19px;bottom:-25px;width:68px;height:68px;border:1px solid #ffffff09;border-radius:50%;content:""}.c-stat-label{display:flex;align-items:center;gap:7px;color:#96a8b3;font:8px 'DM Mono',monospace;letter-spacing:.09em;text-transform:uppercase}.c-stat-value{margin-top:5px;color:#edf4f6;font:700 21px 'DM Mono',monospace;letter-spacing:-.06em}.c-stat-detail{margin-top:1px;color:#7e919d;font-size:9px}.c-stat[data-tone=mint] .c-stat-label svg{color:var(--mint)}.c-stat[data-tone=sky] .c-stat-label svg{color:var(--sky)}.c-stat[data-tone=gold] .c-stat-label svg{color:var(--gold)}.c-stat[data-tone=violet] .c-stat-label svg{color:#b39af5}
        .c-board{display:grid;grid-template-columns:minmax(0,1fr) 310px;gap:13px;align-items:start}.c-center{min-width:0}.c-card{border:1px solid var(--line);border-radius:9px;background:linear-gradient(150deg,#121b24,#0f161e);box-shadow:0 12px 24px -20px #000}.c-next{position:relative;overflow:hidden;margin-bottom:17px;padding:16px 17px 15px;border-top:2px solid var(--mint)}.c-next:after{position:absolute;top:-50px;right:18px;width:170px;height:170px;border:1px solid #6ce5aa15;border-radius:50%;box-shadow:0 0 0 22px #6ce5aa05,0 0 0 44px #6ce5aa04;content:"";pointer-events:none}.c-next-top{position:relative;z-index:1;display:flex;align-items:center;gap:8px;color:#9db4a8;font:8px 'DM Mono',monospace;letter-spacing:.13em}.c-live-dot{width:6px;height:6px;border-radius:50%;background:var(--mint);box-shadow:0 0 0 3px #6ce5aa1a}.c-next-top span:last-child{margin-left:auto;color:#758995;letter-spacing:.04em}.c-next h2{position:relative;z-index:1;margin:10px 0 5px;font-size:19px;line-height:1.25;letter-spacing:-.035em}.c-next-meta{position:relative;z-index:1;display:flex;align-items:center;flex-wrap:wrap;gap:7px;color:#98aab4;font-size:9px}.c-meta-dot{color:#526571}.c-next-bottom{position:relative;z-index:1;display:flex;align-items:center;gap:8px;margin-top:14px}.c-shortcut{display:flex;align-items:center;gap:6px;margin-left:auto;color:#758893;font-size:8px}.c-panel-title{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:9px}.c-panel-heading{display:flex;align-items:center;gap:8px}.c-panel-heading h2,.c-panel-heading h3{margin:0;font-size:11px;font-weight:700;letter-spacing:-.01em}.c-panel-sub{color:#788a96;font:8px 'DM Mono',monospace;letter-spacing:.08em;text-transform:uppercase}.c-filter{display:flex;gap:2px;padding:2px;border:1px solid var(--line);border-radius:6px;background:#0d141a}.c-filter button{padding:4px 8px;border:0;border-radius:4px;background:transparent;color:#7f929e;font-size:8px;font-weight:700}.c-filter button[data-active=true]{background:#20362b;color:#a8eec1}.c-tasklist{display:grid;gap:5px}.c-taskrow{display:grid;grid-template-columns:20px 42px minmax(0,1fr) auto auto;align-items:center;gap:9px;min-height:54px;padding:7px 10px;border:1px solid #253440;border-radius:6px;background:#101820;transition:background .15s,border-color .15s,transform .15s}.c-taskrow:hover{transform:translateX(2px);border-color:#3b5260;background:#14202a}.c-check{display:grid;place-items:center;width:18px;height:18px;border:1px solid #51636d;border-radius:50%;background:transparent;color:transparent!important;transition:all .15s}.c-check:hover{border-color:var(--mint);background:#1c3b2d;color:var(--mint)!important}.c-tasktime{color:#9dcbb0;font:9px 'DM Mono',monospace}.c-tasktitle{overflow:hidden;color:#dfe9ed;font-size:10px;font-weight:700;text-overflow:ellipsis;white-space:nowrap}.c-taskproject{overflow:hidden;margin-top:2px;color:#81939e;font-size:8px;text-overflow:ellipsis;white-space:nowrap}.c-tag{padding:3px 6px;border:1px solid #344650;border-radius:4px;color:#9fb0b8;font:7px 'DM Mono',monospace;letter-spacing:.06em;text-transform:uppercase}.c-tag[data-priority=Alta]{border-color:#664d33;background:#2b2117;color:#e5bf8a}.c-tag[data-priority=Média]{border-color:#37464f;color:#9cacb4}.c-rowkind{min-width:44px;color:#788a96;text-align:right;font-size:8px}.c-empty{padding:17px;border:1px dashed #385044;border-radius:7px;background:#102018;color:#adc5b6;text-align:center;font-size:10px}.c-empty svg{color:var(--mint)}.c-empty p{margin:6px 0 0}
        .c-projects{margin-top:17px}.c-projectgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.c-project{padding:11px;border:1px solid var(--line);border-radius:7px;background:#101820;transition:border-color .15s,transform .15s}.c-project:hover{transform:translateY(-2px);border-color:#405762}.c-projectname{overflow:hidden;color:#d3dee3;font-size:9px;font-weight:700;text-overflow:ellipsis;white-space:nowrap}.c-project-top{display:flex;align-items:center;gap:7px}.c-tone-dot{width:6px;height:6px;flex:none;border-radius:50%}.c-tone-dot[data-tone=mint],.c-progress[data-tone=mint]{background:var(--mint)}.c-tone-dot[data-tone=sky],.c-progress[data-tone=sky]{background:var(--sky)}.c-tone-dot[data-tone=gold],.c-progress[data-tone=gold]{background:var(--gold)}.c-project-bottom{display:flex;align-items:baseline;justify-content:space-between;gap:7px;margin-top:10px}.c-project-percent{font:16px 'DM Mono',monospace}.c-project-note{overflow:hidden;color:#82949e;text-align:right;font-size:8px;text-overflow:ellipsis;white-space:nowrap}.c-progress-track{height:3px;margin-top:7px;border-radius:99px;background:#273640;overflow:hidden}.c-progress{height:100%;border-radius:99px;transition:width .35s}
        .c-inspector{position:sticky;top:72px;display:grid;gap:12px}.c-inspector-card{padding:13px}.c-inspector-head{display:flex;align-items:center;gap:9px;margin-bottom:11px}.c-atena-icon{display:grid;place-items:center;width:28px;height:28px;border:1px solid #315a48;border-radius:7px;background:#15281f;color:var(--mint)}.c-inspector-head strong{display:block;font-size:10px}.c-inspector-head small{display:block;margin-top:2px;color:#82958d;font:8px 'DM Mono',monospace;letter-spacing:.07em}.c-state{display:flex;align-items:center;gap:5px;margin-left:auto;color:#9fcaac;font:7px 'DM Mono',monospace;letter-spacing:.09em}.c-proposal{position:relative;padding:11px;border:1px solid #315342;border-radius:7px;background:linear-gradient(140deg,#14251d,#111a18)}.c-proposal-label{display:flex;align-items:center;gap:6px;color:#b3d8c1;font-size:9px;font-weight:700}.c-proposal p{margin:7px 0 10px;color:#9aada2;font-size:9px;line-height:1.6}.c-proposal-action{display:flex;align-items:center;gap:6px;padding:8px 0;border-top:1px solid #2b4134;border-bottom:1px solid #2b4134;color:#d3e5d9;font-size:9px;font-weight:700}.c-proposal-actions{display:flex;gap:6px;margin-top:9px}.c-proposal-actions .c-primary,.c-proposal-actions .c-secondary{flex:1;min-height:28px;padding:0 7px;font-size:8px!important}.c-proposal-result{display:flex;align-items:center;gap:7px;color:#abebc1;font-size:9px}.c-agenda{padding:13px}.c-agenda-list{position:relative;display:grid;gap:0;margin-top:12px}.c-agenda-list:before{position:absolute;top:6px;bottom:11px;left:4px;width:1px;background:#31434d;content:""}.c-agenda-item{position:relative;display:grid;grid-template-columns:39px minmax(0,1fr);gap:8px;padding:0 0 14px}.c-agenda-item:last-child{padding-bottom:0}.c-agenda-dot{position:absolute;top:4px;left:1px;width:7px;height:7px;border:1px solid currentColor;border-radius:50%;background:#111a21}.c-agenda-dot[data-tone=mint]{color:var(--mint);background:var(--mint)}.c-agenda-dot[data-tone=sky]{color:var(--sky)}.c-agenda-dot[data-tone=gold]{color:var(--gold)}.c-agenda-dot[data-tone=quiet]{color:#70828b}.c-agenda-time{padding-left:13px;color:#98aab3;font:8px 'DM Mono',monospace}.c-agenda-title{color:#c9d6dc;font-size:9px;font-weight:700}.c-agenda-detail{margin-top:2px;color:#7f929d;font-size:8px}.c-agenda-link{display:flex;align-items:center;justify-content:center;gap:6px;width:100%;height:29px;margin-top:13px;border:1px solid var(--line);border-radius:5px;background:#111a21;color:#a0b4bc!important;font-size:8px!important;font-weight:700!important}.c-agenda-link:hover{border-color:var(--line-hi);color:var(--mint)!important}.c-pulse{padding:12px 13px}.c-pulse-grid{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-top:10px}.c-pulse-stat{padding:9px;border:1px solid var(--line);border-radius:6px;background:#0e161e}.c-pulse-stat-label{display:flex;align-items:center;gap:5px;color:#8a9da7;font:7px 'DM Mono',monospace;letter-spacing:.05em}.c-pulse-value{margin-top:6px;color:#e1eaed;font:15px 'DM Mono',monospace}.c-pulse-note{margin-top:3px;color:#82958e;font-size:7px}.c-sync{display:flex;align-items:center;gap:6px;margin-top:10px;color:#879a91;font-size:8px}.c-toast{position:fixed;right:18px;bottom:18px;z-index:60;display:flex;align-items:center;gap:9px;max-width:min(390px,calc(100vw - 32px));padding:11px 13px;border:1px solid #3c7356;border-radius:7px;background:#14281e;color:#c7f2d5;box-shadow:0 12px 34px #0008;font-size:10px;animation:c-toast-in .18s ease both}.c-toast button{display:grid;place-items:center;margin-left:4px;border:0;background:transparent;color:#a9c7b4}.c-command-backdrop{position:fixed;inset:0;z-index:50;display:flex;justify-content:center;align-items:flex-start;padding:14vh 16px 20px;background:#03070bd9;backdrop-filter:blur(8px)}.c-command{width:min(510px,100%);overflow:hidden;border:1px solid #3a5360;border-radius:10px;background:#101922;box-shadow:0 32px 90px #000a}.c-command-input{display:flex;align-items:center;gap:10px;padding:0 14px;border-bottom:1px solid var(--line)}.c-command-input input{width:100%;height:48px;border:0;background:transparent;color:var(--ink);font:11px 'Manrope',sans-serif;outline:none}.c-command-input input::placeholder{color:#718490}.c-command-label{padding:10px 12px 5px;color:#71848f;font:8px 'DM Mono',monospace;letter-spacing:.12em}.c-command-option{display:flex;align-items:center;gap:9px;width:100%;height:38px;padding:0 12px;border:0;border-radius:5px;background:transparent;color:#c2d0d6!important;text-align:left;font-size:10px!important}.c-command-option:hover{background:#192a32;color:var(--mint)!important}.c-command-option svg:last-child{margin-left:auto;color:#758994}.c-command-footer{display:flex;justify-content:space-between;padding:8px 12px;border-top:1px solid var(--line);color:#71838d;font:8px 'DM Mono',monospace}.c-mobile-nav{display:none}
        @keyframes c-toast-in{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:translateY(0)}}@media(prefers-reduced-motion:reduce){.cockpit *{scroll-behavior:auto!important;animation-duration:.01ms!important;transition-duration:.01ms!important}}
        @media(max-width:1180px){.c-shell{grid-template-columns:68px minmax(0,1fr)}.c-rail{align-items:center;padding-inline:8px}.c-brand{justify-content:center;width:100%;padding-inline:0}.c-brand-copy,.c-navtitle,.c-navlabel,.c-navbadge,.c-rail-note{display:none}.c-navgroup{width:100%;margin-top:16px}.c-nav{justify-items:center}.c-navbtn{justify-content:center;width:42px;padding:0}.c-navbtn[data-active=true]{border-left-color:var(--mint)}.c-inspector{position:static}.c-board{grid-template-columns:minmax(0,1fr) 280px}.c-main{padding-inline:20px}}
        @media(max-width:900px){.c-board{grid-template-columns:minmax(0,1fr)}.c-inspector{grid-template-columns:repeat(2,minmax(0,1fr))}.c-inspector-card:first-child{grid-column:1/-1}.c-pulse{grid-column:1/-1}.c-topbar{padding-inline:16px}.c-main{padding-inline:16px}}
        @media(max-width:620px){.c-shell{display:block}.c-rail{display:none}.c-topbar{position:relative;align-items:flex-start;flex-direction:column;padding:10px 12px;gap:8px}.c-top-left{width:100%;justify-content:space-between}.c-top-right{width:100%;justify-content:space-between;gap:5px}.c-hud-timer{padding-right:7px}.c-presence{font-size:8px}.c-command-trigger{padding-inline:7px}.c-command-trigger span:first-of-type{display:none}.c-main{padding:17px 12px 25px}.c-pagehead{align-items:flex-start}.c-pagehead h1{font-size:22px}.c-pagehead p{max-width:220px}.c-pagehead .c-primary{min-height:31px;padding-inline:8px;font-size:9px!important}.c-overview{grid-template-columns:1fr 1fr;gap:7px}.c-stat{min-height:72px;padding:10px}.c-stat-value{font-size:18px}.c-board{gap:10px}.c-next{padding:13px}.c-next h2{font-size:17px}.c-next-bottom{flex-wrap:wrap}.c-shortcut{display:none}.c-taskrow{grid-template-columns:20px 38px minmax(0,1fr) auto;gap:7px;padding-inline:7px}.c-rowkind{display:none}.c-tag{font-size:7px}.c-projectgrid{grid-template-columns:1fr}.c-project{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:2px 10px}.c-project-top{grid-column:1}.c-project-bottom{grid-column:2;grid-row:1/3;margin:0}.c-progress-track{grid-column:1}.c-inspector{grid-template-columns:1fr}.c-inspector-card:first-child,.c-pulse{grid-column:auto}.c-mobile-nav{position:sticky;bottom:0;z-index:9;display:flex;justify-content:space-around;gap:3px;padding:7px 4px calc(7px + env(safe-area-inset-bottom));border-top:1px solid var(--line);background:rgba(10,16,22,.96);backdrop-filter:blur(14px)}.c-mobile-nav button{display:grid;justify-items:center;gap:3px;min-width:48px;padding:3px 5px;border:0;border-radius:5px;background:transparent;color:#91a3ae;font-size:7px}.c-mobile-nav button[data-active=true]{background:#183126;color:var(--mint)}}
      `}</style>
      <div className="c-shell">
        <aside className="c-rail" aria-label="Navegação principal">
          <div className="c-brand">
            <span className="c-mark"><Crosshair size={17} /></span>
            <span className="c-brand-copy">
              <span className="c-brand-name">IMPERADOR <span style={{ color: "var(--mint)" }}>V1.1</span></span>
              <span className="c-brand-meta">SISTEMA OPERACIONAL</span>
            </span>
          </div>
          {navGroups.map((group) => (
            <div className="c-navgroup" key={group.label}>
              <div className="c-navtitle">{group.label}</div>
              <nav className="c-nav">
                {group.items.map(({ label, icon: Icon }) => (
                  <button
                    className="c-navbtn"
                    data-active={activeNav === label}
                    key={label}
                    onClick={() => {
                      setActiveNav(label);
                      if (label === "Avisos") setNotice("Você está em dia: nenhum aviso novo.");
                      if (label === "Buscar") setCommandOpen(true);
                    }}
                    title={label}
                    aria-current={activeNav === label ? "page" : undefined}
                  >
                    <Icon size={15} strokeWidth={1.8} />
                    <span className="c-navlabel">{label}</span>
                    {label === "Tarefas" && <span className="c-navbadge">{tasks.length}</span>}
                  </button>
                ))}
              </nav>
            </div>
          ))}
          <div className="c-rail-note">
            <div className="c-rail-note-head"><ShieldCheck size={13} style={{ color: "var(--mint)" }} /> SEU DIA, SOB CONTROLE</div>
            <p>Contextos separados. Atenção no que move o dia.</p>
            <div className="c-rail-version"><span>V1.1.04</span><span>LOCAL</span></div>
          </div>
        </aside>

        <div className="c-workspace">
          <header className="c-topbar">
            <div className="c-top-left">
              <div className="c-presence"><span className="c-presence-dot" /> <span>AMBIENTE LOCAL</span></div>
              <div className="c-hud-timer">
                <Timer size={14} />
                <strong>{clock}</strong>
                <button className="c-tinybtn" onClick={toggleTimer} aria-label={running ? "Pausar foco" : "Iniciar foco"} title={running ? "Pausar foco" : "Iniciar foco"}>
                  {running ? <Pause size={11} /> : <Play size={11} fill="currentColor" />}
                </button>
                <button className="c-iconbtn" onClick={resetTimer} aria-label="Reiniciar foco" title="Reiniciar foco"><Square size={10} /></button>
              </div>
            </div>
            <div className="c-top-right">
              <div className="c-scope" role="group" aria-label="Contexto">
                {(["Pessoal", "Profissional"] as Scope[]).map((option) => (
                  <button key={option} data-active={scope === option} onClick={() => { setScope(option); setCompleted([]); setProposal("pending"); }}>
                    {option}
                  </button>
                ))}
              </div>
              <button className="c-command-trigger" onClick={() => { setCommandOpen(true); setSearch(""); }} aria-label="Abrir comandos">
                <Command size={12} /><span>Comandos</span><kbd className="c-kbd">⌘ K</kbd>
              </button>
              <button className="c-iconbtn" onClick={() => setNotice("Você está em dia: nenhum aviso novo.")} aria-label="Avisos" title="Avisos"><Bell size={15} /></button>
              <button className="c-iconbtn" onClick={() => setNotice(`Contexto ${scope.toLowerCase()} protegido e isolado.`)} aria-label="Segurança do contexto" title="Contexto local protegido"><ShieldCheck size={15} /></button>
            </div>
          </header>

          <main className="c-main">
            <header className="c-pagehead">
              <div>
                <div className="c-date"><span className="c-presence-dot" /> QUARTA-FEIRA · 18 JUN 2025 <span style={{ color: "var(--quiet)" }}> / </span> {scope.toUpperCase()}</div>
                <h1>{data.greeting}</h1>
                <p>{data.summary} <span style={{ color: "var(--ink)" }}>Vamos avançar em {scope.toLowerCase()}.</span></p>
              </div>
              <button className="c-primary" onClick={() => { setActiveNav("Tarefas"); setCommandOpen(true); setSearch(""); }}>
                <Plus size={13} /> Nova tarefa
              </button>
            </header>

            <section className="c-overview" aria-label="Resumo do dia">
              <article className="c-stat" data-tone="mint">
                <div className="c-stat-label"><FolderKanban size={13} /> Projetos em curso</div>
                <div className="c-stat-value">03</div>
                <div className="c-stat-detail">No contexto {scope.toLowerCase()}</div>
              </article>
              <article className="c-stat" data-tone="sky">
                <div className="c-stat-label"><ListTodo size={13} /> Fila de tarefas</div>
                <div className="c-stat-value">{String(tasks.length).padStart(2, "0")}</div>
                <div className="c-stat-detail">Abertas para hoje</div>
              </article>
              <article className="c-stat" data-tone="gold">
                <div className="c-stat-label"><Gauge size={13} /> Capacidade</div>
                <div className="c-stat-value">{data.capacity}<span style={{ fontSize: 11, color: "var(--muted)" }}>%</span></div>
                <div className="c-stat-detail">Ritmo sustentável</div>
              </article>
              <article className="c-stat" data-tone="violet">
                <div className="c-stat-label"><Clock3 size={13} /> Foco registrado</div>
                <div className="c-stat-value">{String(elapsedMinutes).padStart(2, "0")}<span style={{ fontSize: 10, color: "var(--muted)" }}> min</span></div>
                <div className="c-stat-detail">{running ? "Bloco em andamento" : "Pronto para começar"}</div>
              </article>
            </section>

            <div className="c-board">
              <div className="c-center">
                <article className="c-card c-next">
                  <div className="c-next-top"><span className="c-live-dot" /> PRÓXIMA AÇÃO <span>01 / {String(data.tasks.length).padStart(2, "0")}</span></div>
                  <h2>{data.next.title}</h2>
                  <div className="c-next-meta">
                    <FolderKanban size={12} /> {data.next.project}
                    <span className="c-meta-dot">·</span><Clock3 size={11} /> {data.next.duration}
                    <span className="c-tag" data-priority={data.next.priority}>{data.next.priority}</span>
                  </div>
                  <div className="c-next-bottom">
                    <button className="c-primary" onClick={toggleTimer}>
                      {running ? <Pause size={13} /> : <Play size={13} fill="currentColor" />}
                      {running ? "PAUSAR FOCO" : "INICIAR FOCO"}
                      <span className="c-mono" style={{ opacity: .72 }}>{clock}</span>
                    </button>
                    <button className="c-secondary" onClick={() => toggleTask(data.next.id)}>
                      {completed.includes(data.next.id) ? <CheckCircle2 size={13} /> : <Check size={13} />}
                      {completed.includes(data.next.id) ? "Reabrir tarefa" : "Concluir"}
                    </button>
                    <span className="c-shortcut"><Keyboard size={12} /> atalho <kbd className="c-kbd">F</kbd></span>
                  </div>
                </article>

                <section aria-labelledby="queue-title">
                  <div className="c-panel-title">
                    <div className="c-panel-heading">
                      <h2 id="queue-title">Fila de prioridades</h2>
                      <span className="c-panel-sub">{String(tasks.length).padStart(2, "0")} abertas</span>
                    </div>
                    <div className="c-filter" role="group" aria-label="Filtrar prioridades">
                      {(["Todas", "Alta"] as const).map((item) => (
                        <button key={item} data-active={filter === item} onClick={() => setFilter(item)}>
                          {item === "Todas" ? "Todas" : "Alta prioridade"}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="c-tasklist">
                    {tasks.map((task) => (
                      <article key={task.id} className="c-taskrow">
                        <button className="c-check" aria-label={`Concluir ${task.title}`} onClick={() => toggleTask(task.id)}><Check size={11} /></button>
                        <span className="c-tasktime">{task.time}</span>
                        <div style={{ minWidth: 0 }}>
                          <div className="c-tasktitle">{task.title}</div>
                          <div className="c-taskproject">{task.project} · {task.duration}</div>
                        </div>
                        <span className="c-tag" data-priority={task.priority}>{task.priority}</span>
                        <span className="c-rowkind">{task.kind}</span>
                      </article>
                    ))}
                    {tasks.length === 0 && (
                      <div className="c-empty"><CheckCircle2 size={19} /><p>Fila limpa. As prioridades deste contexto foram concluídas.</p></div>
                    )}
                  </div>
                </section>

                <section className="c-projects" aria-labelledby="projects-title">
                  <div className="c-panel-title">
                    <div className="c-panel-heading">
                      <h2 id="projects-title">Projetos em movimento</h2>
                      <span className="c-panel-sub">03 ativos</span>
                    </div>
                    <button className="c-tertiary" onClick={() => setActiveNav("Projetos")}>Ver projetos <ArrowRight size={12} /></button>
                  </div>
                  <div className="c-projectgrid">
                    {data.projects.map((project) => (
                      <button key={project.name} className="c-project" onClick={() => { setActiveProject(activeProject === project.name ? null : project.name); setActiveNav("Projetos"); }} aria-pressed={activeProject === project.name}>
                        <span className="c-project-top"><span className="c-tone-dot" data-tone={project.tone} /><span className="c-projectname">{project.name}</span></span>
                        <span className="c-project-bottom"><span className="c-project-percent">{project.progress}%</span><span className="c-project-note">{activeProject === project.name ? "Selecionado" : project.note}</span></span>
                        <span className="c-progress-track"><span className="c-progress" data-tone={project.tone} style={{ width: `${project.progress}%` }} /></span>
                      </button>
                    ))}
                  </div>
                </section>
                <nav className="c-mobile-nav" aria-label="Navegação rápida">
                  {navGroups[0].items.slice(0, 5).map(({ label, icon: Icon }) => (
                    <button key={label} data-active={activeNav === label} onClick={() => setActiveNav(label)}><Icon size={16} />{label}</button>
                  ))}
                </nav>
              </div>

              <aside className="c-inspector" aria-label="Painel de acompanhamento">
                <section className="c-card c-inspector-card">
                  <div className="c-inspector-head">
                    <span className="c-atena-icon"><Sparkles size={14} /></span>
                    <span><strong>Atena</strong><small>ASSISTENTE DE CONTEXTO</small></span>
                    <span className="c-state"><span className="c-presence-dot" /> ATIVA</span>
                  </div>
                  <div className="c-proposal">
                    {proposal === "pending" ? (
                      <>
                        <div className="c-proposal-label"><Activity size={13} /> Uma janela boa para foco</div>
                        <p>Sua manhã está sem reuniões até 11h. Esta prioridade cabe em um bloco de {data.next.duration}.</p>
                        <div className="c-proposal-action"><ArrowRight size={12} style={{ color: "var(--mint)" }} /> Reservar tempo para {data.next.kind.toLowerCase()}</div>
                        <div className="c-proposal-actions">
                          <button className="c-primary" onClick={() => setProposal("accepted")}><Check size={11} /> Confirmar</button>
                          <button className="c-secondary" onClick={() => setProposal("dismissed")}>Agora não</button>
                        </div>
                      </>
                    ) : (
                      <div className="c-proposal-result">
                        {proposal === "accepted" ? <CheckCircle2 size={15} /> : <X size={15} />}
                        <span>{proposal === "accepted" ? "Proposta confirmada por você." : "Proposta dispensada."}</span>
                        <button className="c-tertiary" onClick={() => setProposal("pending")}>Desfazer</button>
                      </div>
                    )}
                  </div>
                </section>

                <section className="c-card c-agenda">
                  <div className="c-panel-title">
                    <div className="c-panel-heading"><h3>Hoje no radar</h3><span className="c-panel-sub">QUA · 18 JUN</span></div>
                    <button className="c-iconbtn" onClick={() => setActiveNav("Calendário")} aria-label="Abrir calendário"><CalendarDays size={14} /></button>
                  </div>
                  <div className="c-agenda-list">
                    {agenda.map((item) => (
                      <div className="c-agenda-item" key={item.time}>
                        <span className="c-agenda-dot" data-tone={item.tone} />
                        <span className="c-agenda-time">{item.time}</span>
                        <div><div className="c-agenda-title">{item.title}</div><div className="c-agenda-detail">{item.detail}</div></div>
                      </div>
                    ))}
                  </div>
                  <button className="c-agenda-link" onClick={() => setActiveNav("Calendário")}><CalendarDays size={12} /> Abrir calendário completo <ChevronRight size={12} /></button>
                </section>

                <section className="c-card c-pulse">
                  <div className="c-panel-title">
                    <div className="c-panel-heading"><h3>Pulso do dia</h3></div>
                    <span className="c-panel-sub">EM TEMPO REAL</span>
                  </div>
                  <div className="c-pulse-grid">
                    <div className="c-pulse-stat">
                      <div className="c-pulse-stat-label"><CheckCircle2 size={11} /> CONCLUÍDAS</div>
                      <div className="c-pulse-value">{String(completed.length).padStart(2, "0")} <span style={{ color: "var(--quiet)", fontSize: 9 }}>/ {data.tasks.length}</span></div>
                      <div className="c-pulse-note">{completed.length ? "Ritmo consistente" : "Seu primeiro passo está pronto"}</div>
                    </div>
                    <div className="c-pulse-stat">
                      <div className="c-pulse-stat-label"><Timer size={11} /> BLOCO ATUAL</div>
                      <div className="c-pulse-value">{running ? clock : "— —"}</div>
                      <div className="c-pulse-note">{running ? "Foco em andamento" : "Nenhum bloco ativo"}</div>
                    </div>
                  </div>
                  <div className="c-sync"><span className="c-presence-dot" /> Contexto {scope.toLowerCase()} · alterações locais</div>
                </section>
              </aside>
            </div>
          </main>
        </div>
      </div>

      {notice && <div className="c-toast" role="status" aria-live="polite"><CheckCircle2 size={15} />{notice}<button onClick={() => setNotice("")} aria-label="Fechar aviso"><X size={13} /></button></div>}

      {commandOpen && (
        <div className="c-command-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setCommandOpen(false); }}>
          <section className="c-command" role="dialog" aria-modal="true" aria-label="Comandos do Imperador">
            <div className="c-command-input">
              <Search size={15} style={{ color: "var(--mint)" }} />
              <input autoFocus value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar ou executar um comando..." />
              <button className="c-iconbtn" onClick={() => setCommandOpen(false)} aria-label="Fechar comandos"><X size={14} /></button>
            </div>
            <div className="c-command-label">{search ? "RESULTADOS" : "AÇÕES RÁPIDAS"}</div>
            <div style={{ padding: "2px 6px 7px" }}>
              {actions.length ? actions.map(({ name, icon: Icon, action }) => (
                <button key={name} className="c-command-option" onClick={action}><Icon size={14} />{name}<ArrowRight size={12} /></button>
              )) : <p style={{ margin: "12px", color: "var(--muted)", fontSize: 10 }}>Nenhum comando corresponde à busca.</p>}
            </div>
            <footer className="c-command-footer"><span>ESC fechar <span style={{ margin: "0 7px", color: "var(--line-hi)" }}>·</span> Ctrl K alternar</span><span>IMPERADOR / {scope.toUpperCase()}</span></footer>
          </section>
        </div>
      )}
    </main>
  );
}
