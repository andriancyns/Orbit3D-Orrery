import type { StarSystemData } from '../astronomy/types';

interface TopNavBarProps {
  systems: StarSystemData[];
  activeSystem: StarSystemData;
  onSelectSystem: (systemId: string) => void;
  onResetView: () => void;
}

export function TopNavBar({
  systems,
  activeSystem,
  onSelectSystem,
  onResetView,
}: TopNavBarProps) {
  return (
    <header className="pointer-events-auto fixed top-0 left-0 right-0 z-20 flex items-center justify-between gap-4 md:gap-8 px-4 md:px-6 py-3 bg-[#070a12]/90 border-b border-slate-800/80">
      {/* Zone 1: Single-line brand wordmark */}
      <span className="text-base md:text-lg font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
        Kepler Orrery
      </span>

      {/* Zone 2: Star system navigation (clean select on mobile, horizontal nav on desktop) */}
      <div className="md:hidden flex-1 flex justify-center min-w-0">
        <label htmlFor="mobile-system-select" className="sr-only">
          Select Star System
        </label>
        <select
          id="mobile-system-select"
          value={activeSystem.id}
          onChange={(e) => onSelectSystem(e.target.value)}
          className="w-full max-w-[165px] px-2.5 py-1.5 text-xs font-medium text-amber-400 bg-[#0d1320] border border-amber-500/40 rounded-md focus-visible:outline-2 focus-visible:outline-amber-400"
        >
          {systems.map((sys) => (
            <option key={sys.id} value={sys.id} className="bg-[#090d16] text-slate-100">
              {sys.shortName}
            </option>
          ))}
        </select>
      </div>

      <nav
        aria-label="Star Systems"
        className="hidden md:flex items-center gap-2 min-w-0 py-0.5"
      >
        {systems.map((sys) => {
          const isActive = sys.id === activeSystem.id;
          return (
            <button
              key={sys.id}
              type="button"
              onClick={() => onSelectSystem(sys.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`px-3 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400 focus-visible:outline-offset-2 ${
                isActive
                  ? 'bg-slate-800/95 text-amber-400 border border-amber-500/40'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50 border border-transparent'
              }`}
            >
              {sys.shortName}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Primary action */}
      <button
        type="button"
        onClick={onResetView}
        className="px-3 md:px-4 py-1.5 text-xs md:text-sm font-medium text-slate-100 bg-slate-800/95 hover:bg-slate-700 border border-slate-700/80 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400 focus-visible:outline-offset-2"
      >
        Reset View
      </button>
    </header>
  );
}
