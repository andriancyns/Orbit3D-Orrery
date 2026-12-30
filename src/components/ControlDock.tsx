import {
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import { TIME_PRESETS } from '../astronomy/catalog';
import { formatSimDate, formatTimeScale } from '../astronomy/kepler';
import type {
  LiveOrbitalTelemetry,
  OrreryViewOptions,
  StarSystemData,
} from '../astronomy/types';
import { OrbitalTelemetryCard } from './OrbitalTelemetryCard';
import { SystemTelemetryDrawer } from './SystemTelemetryDrawer';

interface ControlDockProps {
  system: StarSystemData;
  selectedBodyId: string | null;
  selectedTelemetry: LiveOrbitalTelemetry | null;
  allPlanetTelemetry: Record<string, LiveOrbitalTelemetry>;
  simDays: number;
  isPlaying: boolean;
  daysPerSecond: number;
  viewOptions: OrreryViewOptions;
  isCollapsed: boolean;
  isCompareOpen: boolean;
  onToggleCollapse: () => void;
  onToggleCompare: () => void;
  onTogglePlay: () => void;
  onReverseDirection: () => void;
  onSetDaysPerSecond: (dps: number) => void;
  onResetEpoch: () => void;
  onSelectBody: (bodyId: string | null) => void;
  onStepBody: (delta: -1 | 1) => void;
  onUpdateViewOptions: (patch: Partial<OrreryViewOptions>) => void;
}

/** Map logarithmic slider [0..100] <-> [0.02 .. 400] days/sec */
const MIN_LOG = Math.log10(0.02);
const MAX_LOG = Math.log10(400);

function speedToSlider(absDaysPerSec: number): number {
  const clamped = Math.max(0.02, Math.min(400, absDaysPerSec));
  return ((Math.log10(clamped) - MIN_LOG) / (MAX_LOG - MIN_LOG)) * 100;
}

function sliderToSpeed(sliderVal: number): number {
  const t = Math.max(0, Math.min(100, sliderVal)) / 100;
  return Math.pow(10, MIN_LOG + t * (MAX_LOG - MIN_LOG));
}

export function ControlDock({
  system,
  selectedBodyId,
  selectedTelemetry,
  allPlanetTelemetry,
  simDays,
  isPlaying,
  daysPerSecond,
  viewOptions,
  isCollapsed,
  isCompareOpen,
  onToggleCollapse,
  onToggleCompare,
  onTogglePlay,
  onReverseDirection,
  onSetDaysPerSecond,
  onResetEpoch,
  onSelectBody,
  onStepBody,
  onUpdateViewOptions,
}: ControlDockProps) {
  const direction = daysPerSecond < 0 ? -1 : 1;
  const absSpeed = Math.abs(daysPerSecond);
  const { dateLabel, elapsedLabel } = formatSimDate(simDays);

  return (
    <div className="pointer-events-none fixed bottom-3 left-1/2 -translate-x-1/2 z-20 w-[min(1120px,96vw)] flex flex-col items-center gap-2">
      {/* Multi-World Telemetry Comparison Drawer OR Single-Body Focused Telemetry Card */}
      {!isCollapsed && isCompareOpen && (
        <SystemTelemetryDrawer
          system={system}
          allPlanetTelemetry={allPlanetTelemetry}
          selectedBodyId={selectedBodyId}
          onSelectPlanet={(planetId) => {
            onToggleCompare();
            onSelectBody(planetId);
          }}
          onClose={onToggleCompare}
        />
      )}

      {!isCollapsed && !isCompareOpen && selectedBodyId && (
        <OrbitalTelemetryCard
          system={system}
          selectedBodyId={selectedBodyId}
          telemetry={selectedTelemetry}
          onClose={() => onSelectBody(null)}
          onStepBody={onStepBody}
        />
      )}

      {/* Collapse / Expand Tab */}
      <button
        type="button"
        onClick={onToggleCollapse}
        aria-expanded={!isCollapsed}
        className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-slate-300 hover:text-slate-50 bg-[#090d16]/94 border border-slate-700/70 rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
      >
        {isCollapsed ? (
          <>
            <ChevronUp className="w-3.5 h-3.5" />
            <span>Show Controls</span>
          </>
        ) : (
          <>
            <ChevronDown className="w-3.5 h-3.5" />
            <span>Hide Controls</span>
          </>
        )}
      </button>

      {/* Main Unified Control Dock */}
      {!isCollapsed && (
        <section
          aria-label="Orrery playback and navigation controls"
          className="pointer-events-auto w-full bg-[#090d16]/94 border border-slate-700/70 rounded-xl px-3 py-2.5 flex flex-col gap-2 shadow-2xl"
        >
          {/* Row 1: Playback, Time-Scale Scrubber, Epoch Readout & Layer Toggles */}
          <div className="flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-3 gap-y-2">
            {/* Playback & Speed Group */}
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pause simulation' : 'Play simulation'}
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-amber-300"
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={onReverseDirection}
                aria-label={direction < 0 ? 'Switch to forward time' : 'Reverse time direction'}
                title={direction < 0 ? 'Reversing time' : 'Forward time'}
                className={`inline-flex items-center justify-center w-8 h-8 rounded-lg border transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                  direction < 0
                    ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                    : 'bg-slate-800/80 border-slate-700/70 text-slate-300 hover:text-slate-100'
                }`}
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
              </button>

              {/* Logarithmic Time-Scale Scrubber */}
              <div className="flex items-center gap-2 pl-1">
                <label htmlFor="time-scale-slider" className="sr-only">
                  Time scale playback speed
                </label>
                <input
                  id="time-scale-slider"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(speedToSlider(absSpeed))}
                  onChange={(e) => {
                    const nextAbs = sliderToSpeed(Number(e.target.value));
                    onSetDaysPerSecond(direction * nextAbs);
                  }}
                  className="orrery-slider w-24 sm:w-28"
                />
                <span
                  data-testid="time-scale-readout"
                  className="font-mono tabular-nums text-xs font-medium text-amber-400 w-16 text-right whitespace-nowrap"
                >
                  {isPlaying ? formatTimeScale(daysPerSecond) : 'Paused'}
                </span>
              </div>

              {/* Speed Presets */}
              <div className="hidden md:flex items-center gap-1 pl-1 border-l border-slate-800">
                {TIME_PRESETS.map((preset) => {
                  const isMatch = Math.abs(absSpeed - preset.daysPerSecond) / preset.daysPerSecond < 0.15;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onSetDaysPerSecond(direction * preset.daysPerSecond)}
                      className={`px-2 py-1 text-[11px] font-mono tabular-nums rounded transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                        isMatch
                          ? 'bg-slate-700 text-amber-300'
                          : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/80'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Epoch Readout + View Options */}
            <div className="flex flex-wrap items-center gap-2 ml-auto">
              <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-slate-300">
                <span data-testid="epoch-date">{dateLabel}</span>
                <span className="text-slate-600" aria-hidden="true">
                  ·
                </span>
                <span className="text-slate-400">{elapsedLabel}</span>
                <button
                  type="button"
                  onClick={onResetEpoch}
                  aria-label="Reset simulation date to epoch"
                  title="Reset epoch to Jan 01, 2026"
                  className="p-1 text-slate-400 hover:text-slate-100 rounded transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="h-4 w-px bg-slate-800 hidden sm:block" aria-hidden="true" />

              {/* Compact Layer Toggles */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-pressed={viewOptions.showOrbits}
                  onClick={() => onUpdateViewOptions({ showOrbits: !viewOptions.showOrbits })}
                  className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    viewOptions.showOrbits
                      ? 'bg-slate-800 text-slate-100 border border-slate-600/80'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  Orbits
                </button>
                <button
                  type="button"
                  aria-pressed={viewOptions.showHabitableZone}
                  onClick={() =>
                    onUpdateViewOptions({ showHabitableZone: !viewOptions.showHabitableZone })
                  }
                  className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    viewOptions.showHabitableZone
                      ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-700/60'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  HZ Band
                </button>
                <button
                  type="button"
                  aria-pressed={viewOptions.showLabels}
                  onClick={() => onUpdateViewOptions({ showLabels: !viewOptions.showLabels })}
                  className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    viewOptions.showLabels
                      ? 'bg-slate-800 text-slate-100 border border-slate-600/80'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  Labels
                </button>
                <button
                  type="button"
                  aria-pressed={viewOptions.cameraPreset === 'top-down'}
                  onClick={() => {
                    const nextPreset =
                      viewOptions.cameraPreset === 'oblique' ? 'top-down' : 'oblique';
                    onUpdateViewOptions({ cameraPreset: nextPreset });
                    if (selectedBodyId) onSelectBody(null);
                  }}
                  className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    viewOptions.cameraPreset === 'top-down'
                      ? 'bg-slate-800 text-amber-300 border border-amber-500/50'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {viewOptions.cameraPreset === 'top-down' ? 'Top-Down' : '3D View'}
                </button>
                <button
                  type="button"
                  aria-pressed={viewOptions.scaleMode === 'proportional'}
                  onClick={() =>
                    onUpdateViewOptions({
                      scaleMode: viewOptions.scaleMode === 'orrery' ? 'proportional' : 'orrery',
                    })
                  }
                  className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    viewOptions.scaleMode === 'proportional'
                      ? 'bg-amber-950/70 text-amber-300 border border-amber-700/60'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {viewOptions.scaleMode === 'orrery' ? 'Orrery Scale' : 'True Ratio'}
                </button>
                <button
                  type="button"
                  aria-pressed={isCompareOpen}
                  onClick={onToggleCompare}
                  className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    isCompareOpen
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                      : 'text-slate-300 hover:text-slate-100 hover:bg-slate-800/70 border border-slate-700/70'
                  }`}
                >
                  Telemetry Cards
                </button>
              </div>
            </div>
          </div>

          {/* Row 2: Celestial Body Focus Strip */}
          <div className="pt-2 border-t border-slate-800/80 flex items-center gap-1.5 overflow-x-auto orrery-scroll pb-0.5">
            <button
              type="button"
              onClick={() => onSelectBody(null)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                selectedBodyId === null
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 border border-transparent'
              }`}
            >
              Overview
            </button>

            <button
              type="button"
              onClick={() => onSelectBody(system.star.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                selectedBodyId === system.star.id
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                  : 'text-slate-300 hover:text-slate-100 hover:bg-slate-800/70 border border-transparent'
              }`}
            >
              {system.star.name}
            </button>

            <span className="h-3.5 w-px bg-slate-800 shrink-0 mx-0.5" aria-hidden="true" />

            {system.planets.map((planet) => {
              const isSelected = selectedBodyId === planet.id;
              return (
                <button
                  key={planet.id}
                  type="button"
                  onClick={() => onSelectBody(planet.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                    isSelected
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                      : planet.inHabitableZone
                        ? 'text-emerald-300/90 hover:text-emerald-200 hover:bg-slate-800/70 border border-transparent'
                        : 'text-slate-300 hover:text-slate-100 hover:bg-slate-800/70 border border-transparent'
                  }`}
                >
                  {planet.name}
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
