import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type {
  LiveOrbitalTelemetry,
  PlanetData,
  StarData,
  StarSystemData,
} from '../astronomy/types';
import { computeHabitableZoneAU } from '../astronomy/kepler';

interface OrbitalTelemetryCardProps {
  system: StarSystemData;
  selectedBodyId: string;
  telemetry: LiveOrbitalTelemetry | null;
  onClose: () => void;
  onStepBody: (delta: -1 | 1) => void;
}

function OrbitMiniPlot({
  planet,
  telemetry,
}: {
  planet: PlanetData;
  telemetry: LiveOrbitalTelemetry | null;
}) {
  const cx = 56;
  const cy = 50;
  const e = Math.min(planet.eccentricity, 0.6);
  const rx = 38;
  const ry = rx * Math.sqrt(1 - e * e);
  const focalShift = rx * e;

  const starX = cx - focalShift;
  const starY = cy;

  const nuRad = ((telemetry?.trueAnomalyDeg ?? 0) * Math.PI) / 180;
  const rNorm = (1 - e * e) / (1 + e * Math.cos(nuRad));
  const px = starX + rx * rNorm * Math.cos(nuRad);
  const py = starY - rx * rNorm * Math.sin(nuRad);

  return (
    <svg
      width="112"
      height="100"
      viewBox="0 0 112 100"
      className="shrink-0"
      role="img"
      aria-label={`Live Keplerian orbital position diagram for ${planet.name}`}
    >
      <line x1="12" y1={cy} x2="100" y2={cy} stroke="#1e293b" strokeWidth="1" />
      <line x1={starX} y1="10" x2={starX} y2="90" stroke="#1e293b" strokeWidth="1" />

      <ellipse
        cx={cx}
        cy={cy}
        rx={rx}
        ry={ry}
        fill="none"
        stroke={planet.inHabitableZone ? '#10b981' : '#475569'}
        strokeWidth="1.4"
        strokeDasharray="3 2"
      />

      <line
        x1={starX}
        y1={starY}
        x2={px}
        y2={py}
        stroke="#f59e0b"
        strokeWidth="1"
        strokeOpacity="0.65"
      />

      <circle cx={starX} cy={starY} r="3.8" fill="#fbbf24" />

      <circle
        cx={px}
        cy={py}
        r="4.2"
        fill={planet.inHabitableZone ? '#34d399' : '#f59e0b'}
        stroke="#090d16"
        strokeWidth="1.5"
      />

      <text x="103" y={cy + 3} fill="#64748b" fontSize="8" fontFamily="IBM Plex Mono, monospace">
        P
      </text>
      <text x="3" y={cy + 3} fill="#64748b" fontSize="8" fontFamily="IBM Plex Mono, monospace">
        A
      </text>
    </svg>
  );
}

function formatNumber(n: number, digits = 2): string {
  if (!Number.isFinite(n)) return '—';
  if (Math.abs(n) >= 1000) return Math.round(n).toLocaleString('en-US');
  if (Math.abs(n) < 0.01 && n !== 0) return n.toFixed(4);
  if (Math.abs(n) < 1) return n.toFixed(3);
  return n.toFixed(digits);
}

function StarTelemetryContent({ star }: { star: StarData }) {
  const hz = computeHabitableZoneAU(star.luminositySolar);
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-2.5 pt-2.5 border-t border-slate-800/80">
      <div>
        <div className="text-[11px] text-slate-400">Effective Temp</div>
        <div className="font-mono tabular-nums text-sm md:text-base font-semibold text-slate-100">
          {star.temperatureK.toLocaleString('en-US')}
          <span className="text-[11px] font-normal text-slate-400 ml-1">K</span>
        </div>
      </div>
      <div>
        <div className="text-[11px] text-slate-400">Luminosity</div>
        <div className="font-mono tabular-nums text-sm md:text-base font-semibold text-slate-100">
          {star.luminositySolar < 0.01
            ? star.luminositySolar.toFixed(5)
            : star.luminositySolar.toFixed(3)}
          <span className="text-[11px] font-normal text-slate-400 ml-1">L☉</span>
        </div>
      </div>
      <div>
        <div className="text-[11px] text-slate-400">Mass / Radius</div>
        <div className="font-mono tabular-nums text-sm md:text-base font-semibold text-slate-100">
          {star.massSolar.toFixed(2)}
          <span className="text-[11px] font-normal text-slate-400 mx-0.5">M☉</span>
          <span className="text-slate-600 mx-1">/</span>
          {star.radiusSolar.toFixed(2)}
          <span className="text-[11px] font-normal text-slate-400 ml-0.5">R☉</span>
        </div>
      </div>
      <div>
        <div className="text-[11px] text-slate-400">Habitable Zone</div>
        <div className="font-mono tabular-nums text-sm md:text-base font-semibold text-emerald-400">
          {formatNumber(hz.innerAU, 2)}–{formatNumber(hz.outerAU, 2)}
          <span className="text-[11px] font-normal text-slate-400 ml-1">AU</span>
        </div>
      </div>
    </div>
  );
}

export function OrbitalTelemetryCard({
  system,
  selectedBodyId,
  telemetry,
  onClose,
  onStepBody,
}: OrbitalTelemetryCardProps) {
  const isStar = selectedBodyId === system.star.id;
  const planet = isStar ? null : system.planets.find((p) => p.id === selectedBodyId) ?? null;

  if (!isStar && !planet) return null;

  return (
    <section
      aria-label={`Orbital telemetry for ${isStar ? system.star.name : planet!.name}`}
      data-testid="orbital-telemetry-card"
      className="pointer-events-auto w-full max-w-[820px] bg-[#090d16]/94 border border-slate-700/70 rounded-xl px-4 py-2.5 text-slate-100 shadow-2xl"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <h2 className="text-base font-semibold tracking-tight text-slate-50 truncate">
              {isStar ? system.star.name : planet!.name}
            </h2>
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <span>{isStar ? `Spectral ${system.star.spectralType}` : planet!.designation}</span>
              <span aria-hidden="true">·</span>
              <span>{isStar ? `${system.star.ageGyr} Gyr` : planet!.category}</span>
              {!isStar && planet!.inHabitableZone && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-400 font-medium">Habitable Zone</span>
                </>
              )}
              {!isStar && planet!.discoveryYear && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Discovered {planet!.discoveryYear}</span>
                </>
              )}
            </div>
          </div>
          <p className="mt-0.5 text-xs text-slate-300/90 leading-snug max-w-2xl truncate">
            {isStar ? system.star.summary : planet!.summary}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onStepBody(-1)}
            aria-label="Previous celestial body"
            className="p-1.5 text-slate-300 hover:text-slate-50 hover:bg-slate-800 rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onStepBody(1)}
            aria-label="Next celestial body"
            className="p-1.5 text-slate-300 hover:text-slate-50 hover:bg-slate-800 rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close telemetry and return to overview"
            className="p-1.5 text-slate-400 hover:text-slate-50 hover:bg-slate-800 rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {isStar ? (
        <div className="mt-3">
          <StarTelemetryContent star={system.star} />
        </div>
      ) : (
        <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center gap-4">
          <div className="hidden sm:block">
            <OrbitMiniPlot planet={planet!} telemetry={telemetry} />
          </div>
          <div className="flex-1 grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-2">
            <div>
              <div className="text-[11px] text-slate-400">Orbital Velocity</div>
              <div
                data-testid="telemetry-velocity"
                className="font-mono tabular-nums text-sm md:text-base font-semibold text-amber-400"
              >
                {telemetry ? telemetry.velocityKmS.toFixed(2) : '—'}
                <span className="text-[11px] font-normal text-slate-400 ml-1">km/s</span>
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Heliocentric Dist</div>
              <div
                data-testid="telemetry-distance"
                className="font-mono tabular-nums text-sm md:text-base font-semibold text-slate-100"
              >
                {telemetry ? formatNumber(telemetry.distanceAU, 3) : '—'}
                <span className="text-[11px] font-normal text-slate-400 ml-1">AU</span>
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">True Anomaly</div>
              <div
                data-testid="telemetry-anomaly"
                className="font-mono tabular-nums text-sm md:text-base font-semibold text-slate-100"
              >
                {telemetry ? telemetry.trueAnomalyDeg.toFixed(1) : '—'}
                <span className="text-[11px] font-normal text-slate-400 ml-0.5">°</span>
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Orbital Period</div>
              <div className="font-mono tabular-nums text-sm md:text-base font-semibold text-slate-100">
                {planet!.orbitalPeriodDays >= 700
                  ? `${(planet!.orbitalPeriodDays / 365.25).toFixed(2)}`
                  : `${formatNumber(planet!.orbitalPeriodDays, 2)}`}
                <span className="text-[11px] font-normal text-slate-400 ml-1">
                  {planet!.orbitalPeriodDays >= 700 ? 'yr' : 'd'}
                </span>
              </div>
            </div>

            <div>
              <div className="text-[11px] text-slate-400">Radius / Mass</div>
              <div className="font-mono tabular-nums text-xs md:text-sm font-medium text-slate-200">
                {planet!.radiusEarth.toFixed(2)} R⊕ · {formatNumber(planet!.massEarth, 2)} M⊕
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Eccentricity</div>
              <div className="font-mono tabular-nums text-xs md:text-sm font-medium text-slate-200">
                e = {planet!.eccentricity.toFixed(4)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Temp / Insolation</div>
              <div className="font-mono tabular-nums text-xs md:text-sm font-medium text-slate-200">
                {planet!.equilibriumTempK} K ·{' '}
                {telemetry
                  ? telemetry.insolationEarth >= 10
                    ? `${telemetry.insolationEarth.toFixed(1)} S⊕`
                    : telemetry.insolationEarth >= 0.05
                      ? `${telemetry.insolationEarth.toFixed(2)} S⊕`
                      : `${telemetry.insolationEarth.toFixed(4)} S⊕`
                  : '—'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Tilt / Inclination</div>
              <div className="font-mono tabular-nums text-xs md:text-sm font-medium text-slate-200">
                {planet!.axialTiltDeg.toFixed(1)}° / {planet!.inclinationDeg.toFixed(2)}°
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
