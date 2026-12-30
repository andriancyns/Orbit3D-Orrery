import type { ProjectedLabel } from '../astronomy/types';

interface SceneLabelsProps {
  labels: ProjectedLabel[];
  onSelectBody: (bodyId: string) => void;
}

export function SceneLabels({ labels, onSelectBody }: SceneLabelsProps) {
  if (labels.length === 0) return null;

  return (
    <div
      aria-label="Celestial body viewport markers"
      className="pointer-events-none fixed inset-0 z-10 overflow-hidden"
    >
      {labels.map((label) => {
        if (!label.visible) return null;
        return (
          <button
            key={label.id}
            type="button"
            onClick={() => onSelectBody(label.id)}
            aria-label={`Focus ${label.name}`}
            style={{
              transform: `translate3d(${Math.round(label.x)}px, ${Math.round(label.y)}px, 0) translate(-50%, -100%)`,
            }}
            className={`pointer-events-auto absolute top-0 left-0 px-1.5 py-0.5 text-[11px] font-medium tracking-wide rounded transition-opacity whitespace-nowrap focus-visible:outline-2 focus-visible:outline-amber-400 ${
              label.isSelected
                ? 'bg-[#090d16]/95 text-amber-300 border border-amber-500/60'
                : label.isStar
                  ? 'bg-[#090d16]/80 text-amber-200/90 hover:text-amber-100'
                  : label.inHabitableZone
                    ? 'bg-[#090d16]/80 text-emerald-300/90 hover:text-emerald-100'
                    : 'bg-[#090d16]/75 text-slate-300/90 hover:text-slate-100'
            }`}
          >
            {label.name}
          </button>
        );
      })}
    </div>
  );
}
