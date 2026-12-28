import { lazy } from 'react';

const loaders = {
  '/': () => import('@/pages/home'),
  '/geral': () => import('@/pages/general'),
  '/projetos': () => import('@/pages/projects'),
  '/tarefas': () => import('@/pages/tasks'),
  '/tratamento': () => import('@/pages/treatments'),
  '/calendario': () => import('@/pages/calendar'),
  '/estudos': () => import('@/pages/studies'),
  '/financeiro': () => import('@/pages/finance'),
  '/foco': () => import('@/pages/focus'),
  '/atena': () => import('@/pages/atena'),
  '/avisos': () => import('@/pages/notices'),
  '/atividade': () => import('@/pages/activity'),
  '/buscar': () => import('@/pages/search'),
  '/configuracoes': () => import('@/pages/settings'),
} as const;

export type RoutePath = keyof typeof loaders;

export const lazyRoute = (path: RoutePath) => lazy(loaders[path]);

export function preloadRoute(path: string): void {
  const loader = (loaders as Record<string, (() => Promise<unknown>) | undefined>)[path];
  if (loader) void loader().catch(() => undefined);
}
