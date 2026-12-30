import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { STAR_SYSTEMS, getStarSystemById } from './astronomy/catalog';
import { computeHabitableZoneAU } from './astronomy/kepler';
import type {
  LiveOrbitalTelemetry,
  OrreryViewOptions,
  ProjectedLabel,
} from './astronomy/types';
import { OrreryEngine } from './scene/OrreryEngine';
import { TopNavBar } from './components/TopNavBar';
import { ControlDock } from './components/ControlDock';
import { SceneLabels } from './components/SceneLabels';

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<OrreryEngine | null>(null);

  const [activeSystemId, setActiveSystemId] = useState<string>(STAR_SYSTEMS[0].id);
  const [selectedBodyId, setSelectedBodyId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [daysPerSecond, setDaysPerSecond] = useState<number>(
    STAR_SYSTEMS[0].defaultDaysPerSecond,
  );
  const [simDays, setSimDays] = useState<number>(0);
  const [selectedTelemetry, setSelectedTelemetry] = useState<LiveOrbitalTelemetry | null>(null);
  const [allPlanetTelemetry, setAllPlanetTelemetry] = useState<Record<string, LiveOrbitalTelemetry>>(
    {},
  );
  const [labels, setLabels] = useState<ProjectedLabel[]>([]);
  const [isDockCollapsed, setIsDockCollapsed] = useState<boolean>(false);
  const [isCompareOpen, setIsCompareOpen] = useState<boolean>(false);
  const [contextLost, setContextLost] = useState<boolean>(false);

  const [viewOptions, setViewOptions] = useState<OrreryViewOptions>({
    showOrbits: true,
    showHabitableZone: true,
    showLabels: true,
    showEclipticGrid: true,
    scaleMode: 'orrery',
    cameraPreset: 'oblique',
  });

  const activeSystem = useMemo(() => getStarSystemById(activeSystemId), [activeSystemId]);
  const hzBounds = useMemo(
    () => computeHabitableZoneAU(activeSystem.star.luminositySolar),
    [activeSystem],
  );

  // Ordered focusable body IDs for Prev/Next keyboard & button stepping
  const orderedBodyIds = useMemo(
    () => [activeSystem.star.id, ...activeSystem.planets.map((p) => p.id)],
    [activeSystem],
  );

  // Mount Three.js engine once inside stable dedicated canvasMountRef
  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    const initialSystem = getStarSystemById(STAR_SYSTEMS[0].id);
    const engine = new OrreryEngine(
      mountEl,
      initialSystem,
      {
        showOrbits: true,
        showHabitableZone: true,
        showLabels: true,
        showEclipticGrid: true,
        scaleMode: 'orrery',
        cameraPreset: 'oblique',
      },
      {
        onSelectBody: (bodyId) => {
          setSelectedBodyId(bodyId);
          if (bodyId) setIsCompareOpen(false);
        },
        onTelemetryTick: (nextSimDays, nextTelemetry, nextAllTelemetry, nextLabels) => {
          setSimDays(nextSimDays);
          setSelectedTelemetry(nextTelemetry);
          setAllPlanetTelemetry(nextAllTelemetry);
          setLabels(nextLabels);
        },
        onContextLostChange: (lost) => {
          setContextLost(lost);
        },
      },
    );

    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Keep engine playback synced
  useEffect(() => {
    engineRef.current?.setPlayback(isPlaying, daysPerSecond);
  }, [isPlaying, daysPerSecond]);

  // Keep engine view options synced
  useEffect(() => {
    engineRef.current?.setViewOptions(viewOptions);
  }, [viewOptions]);

  const handleSelectSystem = useCallback((systemId: string) => {
    const nextSys = getStarSystemById(systemId);
    setActiveSystemId(nextSys.id);
    setSelectedBodyId(null);
    setSelectedTelemetry(null);
    setDaysPerSecond(nextSys.defaultDaysPerSecond);
    setIsPlaying(true);
    engineRef.current?.setPlayback(true, nextSys.defaultDaysPerSecond);
    engineRef.current?.loadSystem(nextSys, false);
  }, []);

  const handleSelectBody = useCallback((bodyId: string | null) => {
    setSelectedBodyId(bodyId);
    if (bodyId === null) {
      setSelectedTelemetry(null);
    } else {
      setIsCompareOpen(false);
    }
    engineRef.current?.focusBody(bodyId);
  }, []);

  const handleStepBody = useCallback(
    (delta: -1 | 1) => {
      const idx = selectedBodyId ? orderedBodyIds.indexOf(selectedBodyId) : -1;
      const nextIdx =
        idx === -1
          ? delta > 0
            ? 0
            : orderedBodyIds.length - 1
          : (idx + delta + orderedBodyIds.length) % orderedBodyIds.length;
      const nextId = orderedBodyIds[nextIdx];
      handleSelectBody(nextId);
    },
    [orderedBodyIds, selectedBodyId, handleSelectBody],
  );

  const handleResetView = useCallback(() => {
    setSelectedBodyId(null);
    setSelectedTelemetry(null);
    setIsCompareOpen(false);
    setViewOptions((prev) => ({ ...prev, cameraPreset: 'oblique' }));
    engineRef.current?.resetCamera();
  }, []);

  const handleResetEpoch = useCallback(() => {
    engineRef.current?.resetEpoch();
  }, []);

  const handleUpdateViewOptions = useCallback((patch: Partial<OrreryViewOptions>) => {
    setViewOptions((prev) => ({ ...prev, ...patch }));
  }, []);

  // Keyboard shortcuts: Space (play/pause), Esc (overview), H (toggle HUD), Left/Right (cycle planets)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === 'Escape') {
        if (isCompareOpen) {
          setIsCompareOpen(false);
        } else {
          handleSelectBody(null);
        }
      } else if (e.key === 'h' || e.key === 'H') {
        setIsDockCollapsed((c) => !c);
      } else if (e.key === 'ArrowRight') {
        handleStepBody(1);
      } else if (e.key === 'ArrowLeft') {
        handleStepBody(-1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSelectBody, handleStepBody, isCompareOpen]);

  return (
    <main
      className="relative w-screen h-screen overflow-hidden bg-[#05070d] select-none"
      data-system={activeSystem.id}
      data-selected-body={selectedBodyId ?? 'overview'}
      data-playing={isPlaying ? 'true' : 'false'}
    >
      {/* Dedicated isolated WebGL canvas container (never re-rendered by React HUD updates) */}
      <div
        ref={canvasMountRef}
        data-testid="orrery-canvas-container"
        className="absolute inset-0 w-full h-full"
      />

      {/* Graceful fallback if WebGL context is lost */}
      {contextLost && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#05070d]/95 p-6">
          <div className="max-w-md rounded-xl border border-slate-700 bg-[#090d16] p-6 text-center">
            <h2 className="text-lg font-semibold text-slate-100">WebGL Context Interrupted</h2>
            <p className="mt-2 text-sm text-slate-400">
              Graphics hardware temporarily reset the 3D viewport. Reload or wait a moment for the
              orrery to restore automatically.
            </p>
          </div>
        </div>
      )}

      {/* Projected 3D Labels Overlay */}
      {viewOptions.showLabels && (
        <SceneLabels labels={labels} onSelectBody={handleSelectBody} />
      )}

      {/* Minimal 3-Zone Top Observatory Bar */}
      <TopNavBar
        systems={STAR_SYSTEMS}
        activeSystem={activeSystem}
        onSelectSystem={handleSelectSystem}
        onResetView={handleResetView}
      />

      {/* Quiet System Context Sub-line (Top-Left below nav, zero pills, zero viewport occlusion) */}
      {!isDockCollapsed && (
        <div className="pointer-events-none fixed top-[60px] left-4 md:left-6 z-10 hidden sm:flex items-center gap-2 text-xs text-slate-400">
          <span className="text-slate-200 font-medium">{activeSystem.name}</span>
          <span aria-hidden="true">·</span>
          <span>{activeSystem.star.spectralType}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{activeSystem.distanceLabel}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-emerald-400/90">
            HZ {hzBounds.innerAU < 0.1 ? hzBounds.innerAU.toFixed(3) : hzBounds.innerAU.toFixed(2)}–
            {hzBounds.outerAU < 0.1 ? hzBounds.outerAU.toFixed(3) : hzBounds.outerAU.toFixed(2)} AU
          </span>
        </div>
      )}

      {/* Unified Collapsible Bottom Control Dock & Focused Orbital Telemetry Card */}
      <ControlDock
        system={activeSystem}
        selectedBodyId={selectedBodyId}
        selectedTelemetry={selectedTelemetry}
        allPlanetTelemetry={allPlanetTelemetry}
        simDays={simDays}
        isPlaying={isPlaying}
        daysPerSecond={daysPerSecond}
        viewOptions={viewOptions}
        isCollapsed={isDockCollapsed}
        isCompareOpen={isCompareOpen}
        onToggleCollapse={() => setIsDockCollapsed((c) => !c)}
        onToggleCompare={() => setIsCompareOpen((o) => !o)}
        onTogglePlay={() => setIsPlaying((p) => !p)}
        onReverseDirection={() => setDaysPerSecond((d) => -d)}
        onSetDaysPerSecond={(dps) => {
          setDaysPerSecond(dps);
          if (!isPlaying) setIsPlaying(true);
        }}
        onResetEpoch={handleResetEpoch}
        onSelectBody={handleSelectBody}
        onStepBody={handleStepBody}
        onUpdateViewOptions={handleUpdateViewOptions}
      />
    </main>
  );
}
