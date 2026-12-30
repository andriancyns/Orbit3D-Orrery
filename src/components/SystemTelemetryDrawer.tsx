import { X } from 'lucide-react';
import type { LiveOrbitalTelemetry, StarSystemData } from '../astronomy/types';

interface SystemTelemetryDrawerProps {
  system: StarSystemData;
  allPlanetTelemetry: Record<string, LiveOrbitalTelemetry>;
  selectedBodyId: string | null;
  onSelectPlanet: (planetId: string) => void;
  onClose: () => void;
}

function formatCompactAu(au: number): string {
  if (au < 0.1) return au.toFixed(4);
  if (au < 10) return au.toFixed(2);
  return au.toFixed(1);
}

function formatInsolation(flux: number): string {
  if (!Number.isFinite(flux)) return '—';
  if (flux >= 100) return `${Math.round(flux)} S⊕`;
  if (flux >= 10) return `${flux.toFixed(1)} S⊕`;
  if (flux >= 0.1) return `${flux.toFixed(2)} S⊕`;
  return `${flux.toFixed(4)} S⊕`;
}

export function SystemTelemetryDrawer({
  system,
  allPlanetTelemetry,
  selectedBodyId,
  onSelectPlanet,
  onClose,
}: SystemTelemetryDrawerProps) {
  return (
    <section
      aria-label={`${system.name} orbital telemetry cards`}
      data-testid="system-telemetry-drawer"
      className="pointer-events-auto w-full bg-[#090d16]/95 border border-slate-700/70 rounded-xl px-3.5 py-3 text-slate-100 shadow-2xl"
    >
      <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-slate-800/80">
        <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
          <h2 className="text-sm font-semibold text-slate-100">
            {system.name} Telemetry Cards
          </h2>
          <span className="text-slate-600" aria-hidden="true">
            ·
          </span>
          <span className="text-slate-400">
            {system.planets.length} worlds · Select any card to focus
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close telemetry comparison cards"
          className="p-1 text-slate-400 hover:text-slate-100 hover:bg-slate-800 rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="mt-2.5 flex items-stretch gap-2.5 overflow-x-auto orrery-scroll pb-1">
        {system.planets.map((planet) => {
          const live = allPlanetTelemetry[planet.id];
          const isSelected = selectedBodyId === planet.id;
          const progressPct = live ? Math.round(live.orbitalProgress * 100) : 0;

          return (
            <button
              key={planet.id}
              type="button"
              onClick={() => onSelectPlanet(planet.id)}
              aria-label={`Inspect ${planet.name} telemetry and focus camera`}
              className={`group text-left min-w-[200px] max-w-[220px] shrink-0 rounded-lg border px-3 py-2.5 transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
                isSelected
                  ? 'bg-slate-800/95 border-amber-500/60'
                  : 'bg-[#0c1220]/90 border-slate-800 hover:border-slate-600 hover:bg-slate-800/70'
              }`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-semibold text-slate-100 group-hover:text-amber-300 transition-colors truncate">
                  {planet.name}
                </span>
                <span
                  className={`text-[10px] font-medium whitespace-nowrap shrink-0 ${
                    planet.inHabitableZone ? 'text-emerald-400' : 'text-slate-400'
                  }`}
                >
                  {planet.inHabitableZone ? 'Habitable Zone' : planet.category}
                </span>
              </div>

              <div className="mt-2 grid grid-cols-2 gap-x-2.5 gap-y-1.5 font-mono tabular-nums">
                <div>
                  <div className="text-[10px] font-sans text-slate-500">Velocity</div>
                  <div className="text-xs font-semibold text-amber-400">
                    {live ? `${live.velocityKmS.toFixed(1)}` : '—'}
                    <span className="text-[10px] font-normal text-slate-400 ml-0.5">km/s</span>
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-slate-500">Distance</div>
                  <div className="text-xs font-semibold text-slate-200">
                    {live ? formatCompactAu(live.distanceAU) : formatCompactAu(planet.semiMajorAxisAU)}
                    <span className="text-[10px] font-normal text-slate-400 ml-0.5">AU</span>
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-slate-500">Radius / Temp</div>
                  <div className="text-[11px] text-slate-300">
                    {planet.radiusEarth.toFixed(2)} R⊕ · {planet.equilibriumTempK}K
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-slate-500">Insolation</div>
                  <div className="text-[11px] text-slate-300">
                    {live ? formatInsolation(live.insolationEarth) : '—'}
                  </div>
                </div>
              </div>

              {/* Live orbital phase progress strip */}
              <div className="mt-2 pt-1.5 border-t border-slate-800/80 flex items-center justify-between gap-2">
                <div className="h-1 flex-1 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      planet.inHabitableZone ? 'bg-emerald-400' : 'bg-amber-400'
                    }`}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <span className="font-mono tabular-nums text-[10px] text-slate-400 w-7 text-right">
                  {progressPct}%
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
