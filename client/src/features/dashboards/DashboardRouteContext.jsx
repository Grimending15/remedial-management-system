import { createContext, useContext } from 'react';

const DashboardRouteContext = createContext(null);

export function DashboardRouteProvider({ value, children }) {
  return (
    <DashboardRouteContext.Provider value={value}>
      {children}
    </DashboardRouteContext.Provider>
  );
}

export function useDashboardRoute() {
  const context = useContext(DashboardRouteContext);
  if (!context) {
    throw new Error('Dashboard route context is only available inside DashboardShell');
  }
  return context;
}

export function useModuleRoute(module) {
  const { segments, navigateTo } = useDashboardRoute();
  const isActive = segments[0] === module;
  const route = isActive ? segments.slice(1) : [];
  return {
    action: route[0] || null,
    id: route[1] || null,
    route,
    isActive,
    goTo: (...parts) => navigateTo(module, ...parts),
    back: () => navigateTo(module),
  };
}
