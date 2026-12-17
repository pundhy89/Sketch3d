import type { EngineSnapshot } from '../sketch3d/SketchEngine';
import type { AxisLock, TransformMode } from '../sketch3d/types';

interface SelectionBarProps {
  snap: EngineSnapshot;
  onSelectAll: () => void;
  onGroup: () => void;
  onUngroup: () => void;
  onDuplicate: () => void;
  onSetTransform: (m: Exclude<TransformMode, null>) => void;
  onToggleDeep: () => void;
  onDelete: () => void;
  onSetAxis: (a: AxisLock) => void;
  onOpenLayersForMove: () => void;
}

export function SelectionBar({
  snap,
  onSelectAll,
  onGroup,
  onUngroup,
  onDuplicate,
  onSetTransform,
  onToggleDeep,
  onDelete,
  onSetAxis,
  onOpenLayersForMove,
}: SelectionBarProps) {
  if (snap.tool !== 'select') return null;

  const hasSel = snap.selectedCount > 0;

  return (
    <div
      className="fixed left-1/2 z-25 flex max-w-[calc(100vw-24px)] -translate-x-1/2 flex-col items-center gap-1.5 pointer-events-none"
      style={{ top: 'calc(var(--sat) + 10px)' }}
    >
      <div className="no-scrollbar pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-[16px] border border-white/70 bg-white/65 p-1 text-[#1e2028] backdrop-blur-xl backdrop-saturate-150 shadow-[0_12px_34px_rgba(15,23,42,0.18),0_0_0_1px_rgba(255,255,255,0.3),inset_0_1px_1px_rgba(255,255,255,0.95)]">
        <button
          type="button"
          disabled={!hasSel}
          onClick={onGroup}
          className="h-8 shrink-0 rounded-[10px] bg-black/[0.05] px-2.5 text-xs font-semibold whitespace-nowrap hover:bg-black/[0.09] disabled:opacity-30"
        >
          Grup
        </button>
        <button
          type="button"
          disabled={!hasSel}
          onClick={onUngroup}
          className="h-8 shrink-0 rounded-[10px] bg-black/[0.05] px-2.5 text-xs font-semibold whitespace-nowrap hover:bg-black/[0.09] disabled:opacity-30"
        >
          Ungrup
        </button>
        <button
          type="button"
          disabled={!hasSel}
          onClick={() => onSetTransform('move')}
          className={`h-8 shrink-0 rounded-[10px] px-2.5 text-xs font-semibold whitespace-nowrap disabled:opacity-30 ${
            snap.xf === 'move'
              ? 'bg-[#ff6b35] text-white shadow-sm'
              : 'bg-black/[0.05] hover:bg-black/[0.09]'
          }`}
        >
          Geser
        </button>
        <button
          type="button"
          disabled={!hasSel}
          onClick={onDelete}
          className="h-8 shrink-0 rounded-[10px] bg-black/[0.05] px-2.5 text-xs font-semibold text-[#dc2626] whitespace-nowrap hover:bg-[#ef4444]/12 disabled:opacity-30"
        >
          Hapus
        </button>

        <div className="mx-0.5 h-5 w-px shrink-0 bg-black/10" />

        <button
          type="button"
          onClick={onSelectAll}
          className="h-8 shrink-0 rounded-[10px] bg-black/[0.05] px-2.5 text-xs font-semibold whitespace-nowrap hover:bg-black/[0.09]"
        >
          Semua
        </button>
        <button
          type="button"
          disabled={!hasSel}
          onClick={onDuplicate}
          className="h-8 shrink-0 rounded-[10px] bg-black/[0.05] px-2.5 text-xs font-semibold whitespace-nowrap hover:bg-black/[0.09] disabled:opacity-30"
        >
          Duplikat
        </button>
        <button
          type="button"
          disabled={!hasSel}
          onClick={() => onSetTransform('rotate')}
          className={`h-8 shrink-0 rounded-[10px] px-2.5 text-xs font-semibold whitespace-nowrap disabled:opacity-30 ${
            snap.xf === 'rotate'
              ? 'bg-[#ff6b35] text-white shadow-sm'
              : 'bg-black/[0.05] hover:bg-black/[0.09]'
          }`}
        >
          Putar
        </button>
        <button
          type="button"
          disabled={!hasSel}
          onClick={() => onSetTransform('scale')}
          className={`h-8 shrink-0 rounded-[10px] px-2.5 text-xs font-semibold whitespace-nowrap disabled:opacity-30 ${
            snap.xf === 'scale'
              ? 'bg-[#ff6b35] text-white shadow-sm'
              : 'bg-black/[0.05] hover:bg-black/[0.09]'
          }`}
        >
          Skala
        </button>
        <button
          type="button"
          disabled={!hasSel}
          onClick={onOpenLayersForMove}
          className="h-8 shrink-0 rounded-[10px] bg-black/[0.05] px-2.5 text-xs font-semibold whitespace-nowrap hover:bg-black/[0.09] disabled:opacity-30"
        >
          Pindah Layer
        </button>
        <button
          type="button"
          onClick={onToggleDeep}
          className={`h-8 shrink-0 rounded-[10px] px-2.5 text-xs font-semibold whitespace-nowrap ${
            snap.deep
              ? 'bg-[#ff6b35] text-white shadow-sm'
              : 'bg-black/[0.05] hover:bg-black/[0.09]'
          }`}
        >
          Anggota
        </button>
      </div>

      {snap.xf && hasSel && (
        <div className="pointer-events-auto flex items-center gap-1 rounded-[13px] border border-white/70 bg-white/68 p-1 text-[#1e2028] backdrop-blur-xl backdrop-saturate-150 shadow-[0_10px_26px_rgba(15,23,42,0.18),0_0_0_1px_rgba(255,255,255,0.3),inset_0_1px_1px_rgba(255,255,255,0.95)]">
          {(
            [
              { id: null, label: 'Bebas', colorClass: 'text-[#1e2028]' },
              { id: 'x', label: 'X', colorClass: 'text-[#dc2626]' },
              { id: 'y', label: 'Y', colorClass: 'text-[#16a34a]' },
              { id: 'z', label: 'Z', colorClass: 'text-[#2563eb]' },
            ] as const
          ).map((ax) => {
            const active = snap.axis === ax.id;
            return (
              <button
                key={ax.label}
                type="button"
                onClick={() => onSetAxis(ax.id)}
                className={`h-7 rounded-lg px-2.5 text-xs font-bold whitespace-nowrap ${
                  active
                    ? 'bg-[#ff6b35] text-white shadow-sm'
                    : `bg-black/[0.05] ${ax.colorClass}`
                }`}
              >
                {ax.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
