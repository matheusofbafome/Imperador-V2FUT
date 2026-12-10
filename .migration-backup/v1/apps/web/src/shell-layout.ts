// G6 — Layout do shell por tipo de tela. Só apresentação: nenhuma regra de dados ou permissão.
// A rota define a largura padrão; uma tela pode pedir outra com `data-page-layout` (ver web.css).
import { useCallback, useEffect, useState } from 'react';

/**
 * wide    — listas, tabelas e painéis: fluido até --layout-wide (1600px).
 * board   — calendário e Kanban: toda a largura útil.
 * split   — conteúdo + painel lateral (detalhes, Atena): até --layout-split (1440px).
 * reading — formulários, configurações e leitura: até --layout-reading (960px).
 */
export type PageLayout = 'wide' | 'reading' | 'split' | 'board';

const editor = /\/(nova|novo|editar|gerenciar|organizar|ciclo|relacoes|molde|planejar|checklist|etapa|estudo|prazo-e-horario)$/;

export function layoutForPath(pathname: string): PageLayout {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/calendario' || path === '/tarefas/calendario') return 'board';
  if (path === '/configuracoes' || path.startsWith('/configuracoes/')) return 'reading';
  if (/^\/(etapas|marcos|referencias|materias|programas)\//.test(path)) return 'reading';
  if (/^\/projetos\/moldes\/[^/]+$/.test(path)) return 'reading';
  if (editor.test(path)) return 'reading';
  if (/^\/tarefas\/vistas\//.test(path)) return 'reading';
  if (path === '/atena') return 'split';
  if (/^\/(projetos|tarefas)\/[^/]+$/.test(path) && !/^\/(projetos\/moldes|tarefas\/acompanhamentos)$/.test(path))
    return 'split';
  return 'wide';
}

const railKey = 'imperador.v1.rail';
/** Below this width the rail is always icon-only so the work area keeps its room (zoom 200%). */
const narrowQuery = '(max-width: 1023px)';

function storedCollapsed() {
  try {
    return localStorage.getItem(railKey) === 'collapsed';
  } catch {
    return false;
  }
}
function matchesNarrow() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(narrowQuery).matches
    : false;
}

/** Collapsed rail preference, remembered locally; narrow windows force the icon rail. */
export function useRailPreference() {
  const [preferred, setPreferred] = useState(storedCollapsed);
  const [narrow, setNarrow] = useState(matchesNarrow);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(narrowQuery);
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(railKey, preferred ? 'collapsed' : 'expanded');
    } catch {
      /* Preference remains valid for this session. */
    }
  }, [preferred]);
  const toggle = useCallback(() => setPreferred((value) => !value), []);
  return { collapsed: preferred || narrow, preferred, narrow, toggle };
}
