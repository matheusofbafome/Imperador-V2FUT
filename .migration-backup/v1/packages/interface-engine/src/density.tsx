import { createContext, useContext, type ReactNode } from 'react';

export type EngineDensity = 'default' | 'compact';
export interface EngineProviderProps {
  density: EngineDensity;
  children: ReactNode;
}
const DensityContext = createContext<EngineDensity>('default');

/** CSS geometry and chart options share the same scoped density. */
export function EngineProvider({ density, children }: EngineProviderProps) {
  return (
    <DensityContext.Provider value={density}>
      <div className="engine engine-host" data-engine-density={density}>
        {children}
      </div>
    </DensityContext.Provider>
  );
}

export function useEngineDensity(): EngineDensity {
  return useContext(DensityContext);
}
