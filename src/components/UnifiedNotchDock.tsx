import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FolderInput,
  Grid3X3,
  Hand,
  Layers,
  Magnet,
  Moon,
  MousePointer,
  PaintBucket,
  Pencil,
  Pentagon,
  Plus,
  Redo2,
  RotateCcw,
  SlidersHorizontal,
  Spline,
  Sun,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { PLANE_BASES } from '../sketch3d/autocorrect';
import type { EngineSnapshot } from '../sketch3d/SketchEngine';
import type { MirrorAxis, PlaneType, ToolType, UnitType } from '../sketch3d/types';
import { formatLength, formatThickness, UNIT_LIST } from '../sketch3d/units';

const QUICK_SWATCHES = [
  '#f2f3f6',
  '#2b2b2e',
  '#94a3b8',
  '#ff6b35',
  '#ef4444',
  '#f59e0b',
  '#10b981',
  '#38bdf8',
  '#6366f1',
  '#ec4899',
];

type PopoverKind = 'sys' | 'layers' | 'color' | 'view' | null;

interface UnifiedNotchDockProps {
  snap: EngineSnapshot;
  layerCounts: Record<string, number>;
  drawerOpen: boolean;
  onToggleDrawer: () => void;
  activePopover: PopoverKind;
  onChangePopover: (next: PopoverKind) => void;
  onSelectTool: (t: ToolType) => void;
  onToggleMirror: () => void;
  onSetMirrorAxis: (ax: MirrorAxis) => void;
  onCreateLoft: () => void;
  onClearLoft: () => void;
  onSelectColor: (c: string) => void;
  onChangeSize: (s: number) => void;
  onChangeOffset: (o: number) => void;
  onToggleSnap: () => void;
  onToggleAutoCorrect: () => void;
  onSelectPlane: (p: PlaneType) => void;
  onSelectPersp: () => void;
  onToggleTheme: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSetUnit: (unit: UnitType) => void;
  onToggleSnapToGrid: () => void;
  onExportPng: () => void;
  onTogglePlane: () => void;
  onResetCamera: () => void;
  onClearAll: () => void;
  onAddLayer: () => void;
  onSelectActiveLayer: (id: string) => void;
  onToggleLayerVisibility: (id: string) => void;
  onRenameLayer: (id: string, name: string) => void;
  onMoveLayerOrder: (id: string, dir: 'up' | 'down') => void;
  onDeleteLayer: (id: string) => void;
  onMoveSelectedToLayer: (targetLayerId: string) => void;
}

const TOOL_GRID: Array<{
  id: ToolType;
  label: string;
  Icon: typeof Pencil;
}> = [
  { id: 'pen', label: 'Pena 3D', Icon: Pencil },
  { id: 'fill', label: 'Isi bentuk', Icon: Pentagon },
  { id: 'paint', label: 'Cat bidang (Paint)', Icon: PaintBucket },
  { id: 'loft', label: 'Loft Permukaan 3D', Icon: Spline },
  { id: 'select', label: 'Select: Grup, Ungrup, Geser & Hapus', Icon: MousePointer },
  { id: 'erase', label: 'Penghapus', Icon: Eraser },
];

function WireframeHouseIcon({ view }: { view: 'front' | 'side' | 'top' | 'persp' }) {
  if (view === 'front') {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 11L12 4L20 11" />
        <rect x="6" y="11" width="12" height="9" />
        <rect x="10.5" y="15" width="3" height="5" />
      </svg>
    );
  }
  if (view === 'side') {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 10L7 5H18L20 10" />
        <rect x="5" y="10" width="14" height="10" />
        <rect x="9" y="13" width="6" height="4" />
      </svg>
    );
  }
  if (view === 'top') {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <rect x="4" y="6" width="16" height="12" />
        <line x1="7" y1="12" x2="17" y2="12" />
        <line x1="4" y1="6" x2="7" y2="12" />
        <line x1="4" y1="18" x2="7" y2="12" />
        <line x1="20" y1="6" x2="17" y2="12" />
        <line x1="20" y1="18" x2="17" y2="12" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 10.5L8.5 5L14 10.5V19H3V10.5Z" />
      <path d="M8.5 5L15.5 5L21 10.5V17.5L14 19" />
      <line x1="14" y1="10.5" x2="21" y2="10.5" />
    </svg>
  );
}

export function UnifiedNotchDock({
  snap,
  layerCounts,
  drawerOpen,
  onToggleDrawer,
  activePopover,
  onChangePopover,
  onSelectTool,
  onToggleMirror,
  onSetMirrorAxis,
  onCreateLoft,
  onClearLoft,
  onSelectColor,
  onChangeSize,
  onChangeOffset,
  onToggleSnap,
  onToggleAutoCorrect,
  onSelectPlane,
  onSelectPersp,
  onToggleTheme,
  onUndo,
  onRedo,
  onSetUnit,
  onToggleSnapToGrid,
  onExportPng,
  onTogglePlane,
  onResetCamera,
  onClearAll,
  onAddLayer,
  onSelectActiveLayer,
  onToggleLayerVisibility,
  onRenameLayer,
  onMoveLayerOrder,
  onDeleteLayer,
  onMoveSelectedToLayer,
}: UnifiedNotchDockProps) {
  const dockRef = useRef<HTMLDivElement>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [editingLayerId, setEditingLayerId] = useState<string | null>(null);
  const [draftLayerName, setDraftLayerName] = useState('');

  useEffect(() => {
    if (!activePopover) {
      setConfirmClear(false);
      return;
    }
    const handleOutside = (e: PointerEvent) => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
        onChangePopover(null);
        setConfirmClear(false);
      }
    };
    window.addEventListener('pointerdown', handleOutside);
    return () => window.removeEventListener('pointerdown', handleOutside);
  }, [activePopover, onChangePopover]);

  const togglePop = (kind: Exclude<PopoverKind, null>) => {
    setConfirmClear(false);
    onChangePopover(activePopover === kind ? null : kind);
  };

  const isCustomColor = !QUICK_SWATCHES.some(
    (c) => c.toLowerCase() === snap.color.toLowerCase()
  );

  const viewShortLabel =
    snap.activeView === 'persp' ? '3D' : PLANE_BASES[snap.activeView].label;

  const glassPanelClass =
    'border border-white/70 bg-white/65 backdrop-blur-xl backdrop-saturate-150 text-[#1e2028] shadow-[0_14px_38px_rgba(15,23,42,0.2),0_0_0_1px_rgba(255,255,255,0.3),inset_0_1px_1px_rgba(255,255,255,0.95),inset_0_-1px_1px_rgba(255,255,255,0.35)]';

  const glassPopoverClass =
    'border border-white/75 bg-white/78 backdrop-blur-xl backdrop-saturate-150 text-[#1e2028] shadow-[0_18px_44px_rgba(15,23,42,0.22),0_0_0_1px_rgba(255,255,255,0.35),inset_0_1px_1px_rgba(255,255,255,0.95)]';

  const glassBtnIdle =
    'border-white/60 bg-white/45 text-[#1e2028]/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)] hover:bg-white/75 hover:text-[#1e2028]';

  return (
    <div
      ref={dockRef}
      className="pointer-events-none fixed left-0 top-1/2 z-30 flex -translate-y-1/2 items-center select-none"
    >
      <div
        className={`pointer-events-auto relative flex items-center transition-transform duration-300 ease-out ${
          drawerOpen ? 'translate-x-0' : '-translate-x-[76px]'
        }`}
      >
        {/* Translucent White Glass Dynamic-Notch Edge Drawer */}
        <div
          className={`relative flex w-[82px] flex-col items-center gap-1 rounded-r-[22px] border-l-0 px-1.5 py-2.5 ${glassPanelClass}`}
        >
          {/* Top concave fillet ear curve */}
          <svg
            aria-hidden="true"
            viewBox="0 0 18 18"
            className="pointer-events-none absolute -top-[17px] left-0 h-[18px] w-[18px]"
          >
            <path d="M0,0 L0,18 L18,18 A18,18 0 0,1 0,0 Z" fill="rgba(255,255,255,0.65)" />
          </svg>

          {/* Bottom concave fillet ear curve */}
          <svg
            aria-hidden="true"
            viewBox="0 0 18 18"
            className="pointer-events-none absolute -bottom-[17px] left-0 h-[18px] w-[18px]"
          >
            <path d="M0,18 L0,0 L18,0 A18,18 0 0,0 0,18 Z" fill="rgba(255,255,255,0.65)" />
          </svg>

          {/* Integrated Drawer Pull-Tab Handle — always peeks out cleanly when collapsed */}
          <button
            type="button"
            onClick={() => {
              if (drawerOpen) onChangePopover(null);
              onToggleDrawer();
            }}
            title={drawerOpen ? 'Sembunyikan menu laci' : 'Buka menu laci'}
            aria-label={drawerOpen ? 'Sembunyikan menu laci' : 'Buka menu laci'}
            className="absolute -right-[26px] top-1/2 grid h-16 w-[26px] -translate-y-1/2 place-items-center rounded-r-2xl border border-l-0 border-white/75 bg-white/65 text-[#1e2028]/80 backdrop-blur-xl shadow-[6px_6px_18px_rgba(15,23,42,0.2),inset_0_1px_1px_rgba(255,255,255,0.95)] transition hover:bg-white/85 hover:text-[#1e2028] active:scale-95"
          >
            {drawerOpen ? (
              <ChevronLeft className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
          </button>

          {/* Section 1: Menu/Opsi, Layer, Undo, Redo */}
          <div className="grid grid-cols-2 gap-1">
            <button
              type="button"
              onClick={() => togglePop('sys')}
              title="Menu, Tema, Satuan & Opsi"
              aria-label="Menu dan Opsi"
              className={`grid h-8 w-8 place-items-center rounded-full border transition active:scale-90 ${
                activePopover === 'sys'
                  ? 'border-[#ff6b35] bg-[#ff6b35]/18 text-[#e05220] shadow-[0_2px_10px_rgba(255,107,53,0.28)]'
                  : glassBtnIdle
              }`}
            >
              <SlidersHorizontal className="h-[15px] w-[15px]" />
            </button>

            <button
              type="button"
              onClick={() => togglePop('layers')}
              title="Kelola Layer"
              aria-label="Kelola Layer"
              className={`relative grid h-8 w-8 place-items-center rounded-full border transition active:scale-90 ${
                activePopover === 'layers'
                  ? 'border-[#ff6b35] bg-[#ff6b35]/18 text-[#e05220] shadow-[0_2px_10px_rgba(255,107,53,0.28)]'
                  : glassBtnIdle
              }`}
            >
              <Layers className="h-[15px] w-[15px]" />
              <span className="font-mono-num absolute -bottom-0.5 -right-0.5 grid h-3.5 min-w-[14px] place-items-center rounded-full bg-[#ff6b35] px-0.5 text-[9px] font-bold text-white shadow-sm">
                {snap.layers.length}
              </span>
            </button>

            <button
              type="button"
              onClick={onUndo}
              disabled={!snap.canUndo}
              title="Urungkan (Ctrl+Z)"
              aria-label="Urungkan"
              className={`grid h-8 w-8 place-items-center rounded-full border transition active:scale-90 disabled:opacity-30 ${glassBtnIdle}`}
            >
              <Undo2 className="h-[15px] w-[15px]" />
            </button>

            <button
              type="button"
              onClick={onRedo}
              disabled={!snap.canRedo}
              title="Ulangi (Ctrl+Shift+Z)"
              aria-label="Ulangi"
              className={`grid h-8 w-8 place-items-center rounded-full border transition active:scale-90 disabled:opacity-30 ${glassBtnIdle}`}
            >
              <Redo2 className="h-[15px] w-[15px]" />
            </button>
          </div>

          <div className="my-0.5 h-px w-12 bg-white/55" />

          {/* Section 2: Drawing & Editing Tools + Mirror */}
          <div className="grid grid-cols-2 gap-1">
            {TOOL_GRID.map(({ id, label, Icon }) => {
              const active = snap.tool === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    onSelectTool(id);
                    onChangePopover(null);
                  }}
                  title={label}
                  aria-label={label}
                  className={`grid h-8 w-8 place-items-center rounded-full border-2 transition active:scale-90 ${
                    active
                      ? 'border-[#ff6b35] bg-[#ff6b35]/18 text-[#e05220] shadow-[0_2px_12px_rgba(255,107,53,0.3)]'
                      : glassBtnIdle
                  }`}
                >
                  <Icon className="h-[15px] w-[15px]" />
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => {
                onSelectTool('hand');
                onChangePopover(null);
              }}
              title="Putar / Kamera"
              aria-label="Putar atau Kamera"
              className={`grid h-8 w-8 place-items-center rounded-full border-2 transition active:scale-90 ${
                snap.tool === 'hand'
                  ? 'border-[#ff6b35] bg-[#ff6b35]/18 text-[#e05220] shadow-[0_2px_12px_rgba(255,107,53,0.3)]'
                  : glassBtnIdle
              }`}
            >
              <Hand className="h-[15px] w-[15px]" />
            </button>

            {/* Mirror inside unified Tools border */}
            <button
              type="button"
              onClick={onToggleMirror}
              title="Cermin (Mirror Simetri)"
              aria-label="Cermin"
              className={`grid h-8 w-8 place-items-center rounded-full border-2 transition active:scale-90 ${
                snap.mirrorEnabled
                  ? 'border-[#0ea5e9] bg-[#0ea5e9]/18 text-[#0284c7] shadow-[0_2px_10px_rgba(14,165,233,0.28)]'
                  : glassBtnIdle
              }`}
            >
              <FlipHorizontal2 className="h-[15px] w-[15px]" />
            </button>
          </div>

          <div className="my-0.5 h-px w-12 bg-white/55" />

          {/* Section 3: Color (●), Eye View, Auto Correct (A above Magnet) */}
          <div className="grid grid-cols-2 gap-1">
            <button
              type="button"
              onClick={() => togglePop('color')}
              title="Warna, Tebal & Kedalaman Garis"
              aria-label="Warna, Tebal dan Kedalaman Garis"
              className={`grid h-8 w-8 place-items-center rounded-full border-2 transition active:scale-90 ${
                activePopover === 'color'
                  ? 'border-[#ff6b35] bg-[#ff6b35]/18'
                  : glassBtnIdle
              }`}
            >
              <span
                className="h-4 w-4 rounded-full border border-white/80 shadow-sm"
                style={{ backgroundColor: snap.color }}
              />
            </button>

            {/* Auto Correct "A" directly ABOVE Magnet */}
            <button
              type="button"
              onClick={onToggleAutoCorrect}
              title="Auto Correct (A): Garis lurus, bidang & lingkaran sempurna"
              aria-label="Auto Correct"
              className={`relative grid h-8 w-8 place-items-center rounded-full border-2 transition active:scale-90 ${
                snap.autoCorrect
                  ? 'border-[#10b981] bg-[#10b981]/18 text-[#059669] shadow-[0_2px_10px_rgba(16,185,129,0.25)]'
                  : glassBtnIdle
              }`}
            >
              <span className="text-[13px] font-bold leading-none">A</span>
            </button>

            {/* View Switcher using Eye icon */}
            <button
              type="button"
              onClick={() => togglePop('view')}
              title={`Pandangan: ${viewShortLabel}`}
              aria-label="Pandangan"
              className={`grid h-8 w-8 place-items-center rounded-full border-2 transition active:scale-90 ${
                activePopover === 'view'
                  ? 'border-[#ff6b35] bg-[#ff6b35]/18 text-[#e05220]'
                  : glassBtnIdle
              }`}
            >
              <Eye className="h-[15px] w-[15px]" />
            </button>

            {/* Magnet directly BELOW "A" */}
            <button
              type="button"
              onClick={onToggleSnap}
              title="Magnet (Snap titik & tepi)"
              aria-label="Magnet"
              className={`grid h-8 w-8 place-items-center rounded-full border-2 transition active:scale-90 ${
                snap.snap
                  ? 'border-[#ff6b35] bg-[#ff6b35]/18 text-[#e05220] shadow-[0_2px_10px_rgba(255,107,53,0.25)]'
                  : glassBtnIdle
              }`}
            >
              <Magnet className="h-[15px] w-[15px]" />
            </button>
          </div>
        </div>

        {/* Inline contextual mini-pill for Mirror Axis / Loft action */}
        {drawerOpen && !activePopover && (snap.tool === 'loft' || snap.mirrorEnabled) && (
          <div className={`ml-9 flex flex-col gap-1.5 rounded-[14px] p-2 ${glassPopoverClass}`}>
            {snap.tool === 'loft' && (
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold text-[#0284c7]">
                  Loft {snap.loftQueueCount}
                </span>
                <button
                  type="button"
                  onClick={onClearLoft}
                  disabled={snap.loftQueueCount === 0}
                  className="rounded-lg bg-white/60 px-2 py-1 text-[10px] font-semibold disabled:opacity-35"
                >
                  Reset
                </button>
                <button
                  type="button"
                  onClick={onCreateLoft}
                  disabled={snap.loftQueueCount < 2}
                  className="rounded-lg bg-[#ff6b35] px-2 py-1 text-[10px] font-bold text-white disabled:opacity-35"
                >
                  Buat
                </button>
              </div>
            )}
            {snap.mirrorEnabled && (
              <div className="flex items-center gap-1">
                <span className="text-[10px] font-semibold text-[#0284c7] mr-0.5">
                  Cermin:
                </span>
                {(['x', 'y', 'z'] as const).map((ax) => (
                  <button
                    key={ax}
                    type="button"
                    onClick={() => onSetMirrorAxis(ax)}
                    className={`h-6 w-6 rounded-md text-[10px] font-bold uppercase ${
                      snap.mirrorAxis === ax
                        ? 'bg-[#0ea5e9] text-white'
                        : 'bg-white/60 text-[#1e2028]/75'
                    }`}
                  >
                    {ax}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Translucent White Glass Arrow Popovers */}
        {drawerOpen && activePopover === 'sys' && (
          <div className={`relative ml-9 flex w-[250px] flex-col gap-1 rounded-[16px] p-2.5 self-start mt-1 ${glassPopoverClass}`}>
            <span className="absolute -left-[5px] top-4 h-3 w-3 rotate-45 border-b border-l border-white/75 bg-white/80" />
            <div className="flex items-center justify-between px-1.5 pb-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#1e2028]/55">
                Pengaturan &amp; Opsi
              </span>
              <button
                type="button"
                onClick={() => onChangePopover(null)}
                aria-label="Tutup menu"
                className="grid h-6 w-6 place-items-center rounded-md text-[#1e2028]/55 hover:bg-white/60"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

          <div className="rounded-xl bg-black/[0.04] p-2">
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-[#1e2028]/65">
              <span>Satuan Ukuran</span>
              <span className="font-mono-num text-[#ff6b35]">{snap.unit}</span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {UNIT_LIST.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => onSetUnit(u.id)}
                  className={`h-7 rounded-lg text-[11px] font-semibold transition ${
                    snap.unit === u.id
                      ? 'bg-[#ff6b35] text-white shadow-sm'
                      : 'bg-white/80 text-[#1e2028]/80 hover:bg-white'
                  }`}
                >
                  {u.short}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleSnapToGrid}
            className="flex items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium text-[#1e2028] hover:bg-black/[0.05]"
          >
            <span className="flex items-center gap-2">
              <Grid3X3 className="h-4 w-4 text-[#1e2028]/60" />
              <span>Snap to Grid</span>
            </span>
            <span
              className={`grid h-4 w-4 place-items-center rounded border ${
                snap.snapToGrid
                  ? 'border-[#ff6b35] bg-[#ff6b35] text-white'
                  : 'border-black/25 text-transparent'
              }`}
            >
              <Check className="h-3 w-3" />
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            className="flex items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium text-[#1e2028] hover:bg-black/[0.05]"
          >
            <span className="flex items-center gap-2">
              {snap.theme === 'dark' ? (
                <Moon className="h-4 w-4 text-[#ff6b35]" />
              ) : (
                <Sun className="h-4 w-4 text-[#d97706]" />
              )}
              <span>Tema Kanvas</span>
            </span>
            <span className="rounded bg-black/[0.06] px-1.5 py-0.5 text-[10px] font-semibold">
              {snap.theme === 'dark' ? 'Gelap' : 'Terang'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onTogglePlane();
              onChangePopover(null);
            }}
            className="flex items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium text-[#1e2028] hover:bg-black/[0.05]"
          >
            <span>{snap.showPlane ? 'Sembunyikan Grid' : 'Tampilkan Grid'}</span>
            <span
              className={`h-2 w-2 rounded-full ${
                snap.showPlane ? 'bg-[#10b981]' : 'bg-black/20'
              }`}
            />
          </button>

          <button
            type="button"
            onClick={() => {
              onResetCamera();
              onChangePopover(null);
            }}
            className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-[#1e2028] hover:bg-black/[0.05]"
          >
            <RotateCcw className="h-4 w-4 text-[#1e2028]/60" />
            <span>Reset Kamera</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onExportPng();
              onChangePopover(null);
            }}
            className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-[#1e2028] hover:bg-black/[0.05]"
          >
            <Download className="h-4 w-4 text-[#1e2028]/60" />
            <span>Simpan Gambar (PNG)</span>
          </button>

          <div className="my-0.5 h-px bg-black/10" />

          <button
            type="button"
            onClick={() => {
              if (!confirmClear) {
                setConfirmClear(true);
                return;
              }
              onClearAll();
              setConfirmClear(false);
              onChangePopover(null);
            }}
            className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-[#dc2626] hover:bg-[#ef4444]/10"
          >
            <Trash2 className="h-4 w-4" />
            <span>{confirmClear ? 'Yakin? Ketuk lagi' : 'Hapus Semua'}</span>
          </button>
          </div>
        )}

        {drawerOpen && activePopover === 'layers' && (
          <div className={`relative ml-9 flex max-h-[68vh] w-[264px] flex-col rounded-[16px] self-start mt-1 ${glassPopoverClass}`}>
            <span className="absolute -left-[5px] top-4 h-3 w-3 rotate-45 border-b border-l border-white/75 bg-white/80" />
          <div className="flex items-center justify-between border-b border-black/10 px-3 py-2.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold">Layers</span>
              <span className="font-mono-num text-[11px] text-[#1e2028]/50">
                {snap.layers.length}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onAddLayer}
                className="flex h-7 items-center gap-1 rounded-lg bg-[#ff6b35] px-2 text-[11px] font-semibold text-white active:scale-95"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Tambah</span>
              </button>
              <button
                type="button"
                onClick={() => onChangePopover(null)}
                aria-label="Tutup panel layer"
                className="grid h-7 w-7 place-items-center rounded-lg text-[#1e2028]/55 hover:bg-black/[0.06]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {snap.selectedCount > 0 && (
            <div className="border-b border-black/10 bg-[#ff6b35]/12 px-3 py-1.5 text-[11px] font-medium text-[#1e2028]">
              {snap.selectedCount} objek dipilih — ketuk ikon pindah pada layer tujuan
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-1.5">
            <div className="flex flex-col gap-1">
              {snap.layers.map((layer, idx) => {
                const isActive = layer.id === snap.activeLayerId;
                const isEditing = editingLayerId === layer.id;
                const objCount = layerCounts[layer.id] || 0;
                const canMoveHere =
                  snap.selectedCount > 0 &&
                  snap.footnote?.primaryLayerId !== layer.id;

                return (
                  <div
                    key={layer.id}
                    className={`flex items-center gap-1 rounded-xl border p-1 transition ${
                      isActive
                        ? 'border-[#ff6b35]/50 bg-[#ff6b35]/12'
                        : 'border-transparent hover:bg-black/[0.04]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onToggleLayerVisibility(layer.id)}
                      aria-label={layer.visible ? 'Sembunyikan layer' : 'Tampilkan layer'}
                      className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${
                        layer.visible
                          ? 'bg-white text-[#1e2028] shadow-sm'
                          : 'text-[#1e2028]/35'
                      }`}
                    >
                      {layer.visible ? (
                        <Eye className="h-3.5 w-3.5" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5" />
                      )}
                    </button>

                    {isEditing ? (
                      <div className="flex min-w-0 flex-1 items-center gap-1">
                        <input
                          type="text"
                          value={draftLayerName}
                          autoFocus
                          onChange={(e) => setDraftLayerName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              if (draftLayerName.trim()) {
                                onRenameLayer(layer.id, draftLayerName.trim());
                              }
                              setEditingLayerId(null);
                            } else if (e.key === 'Escape') {
                              setEditingLayerId(null);
                            }
                          }}
                          className="h-7 min-w-0 flex-1 rounded-md border border-[#ff6b35] bg-white px-1.5 text-xs font-semibold text-[#1e2028] outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (draftLayerName.trim()) {
                              onRenameLayer(layer.id, draftLayerName.trim());
                            }
                            setEditingLayerId(null);
                          }}
                          className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-[#ff6b35] text-white"
                        >
                          <Check className="h-3 w-3" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSelectActiveLayer(layer.id)}
                        className="flex min-w-0 flex-1 flex-col px-1 text-left"
                      >
                        <span
                          className={`truncate text-xs font-semibold ${
                            layer.visible ? 'text-[#1e2028]' : 'text-[#1e2028]/40 line-through'
                          }`}
                        >
                          {layer.name}
                        </span>
                        <span className="text-[10px] text-[#1e2028]/55">
                          <span className="font-mono-num">{objCount}</span> objek
                          {isActive ? ' · Aktif' : ''}
                        </span>
                      </button>
                    )}

                    {!isEditing && (
                      <div className="flex shrink-0 items-center">
                        {canMoveHere && (
                          <button
                            type="button"
                            onClick={() => onMoveSelectedToLayer(layer.id)}
                            title="Pindah ke layer ini"
                            className="grid h-7 w-7 place-items-center rounded-md bg-[#ff6b35] text-white"
                          >
                            <FolderInput className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingLayerId(layer.id);
                            setDraftLayerName(layer.name);
                          }}
                          title="Ubah nama"
                          className="grid h-7 w-6 place-items-center rounded-md text-[#1e2028]/55 hover:bg-black/[0.06]"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => onMoveLayerOrder(layer.id, 'up')}
                          className="grid h-7 w-6 place-items-center rounded-md text-[#1e2028]/55 hover:bg-black/[0.06] disabled:opacity-25"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === snap.layers.length - 1}
                          onClick={() => onMoveLayerOrder(layer.id, 'down')}
                          className="grid h-7 w-6 place-items-center rounded-md text-[#1e2028]/55 hover:bg-black/[0.06] disabled:opacity-25"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={snap.layers.length <= 1}
                          onClick={() => onDeleteLayer(layer.id)}
                          className="grid h-7 w-6 place-items-center rounded-md text-[#dc2626] hover:bg-[#ef4444]/10 disabled:opacity-25"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            </div>
          </div>
        )}

        {drawerOpen && activePopover === 'color' && (
          <div className={`relative ml-9 flex w-[240px] flex-col gap-3 rounded-[16px] p-3 self-end mb-6 ${glassPopoverClass}`}>
            <span className="absolute -left-[5px] bottom-10 h-3 w-3 rotate-45 border-b border-l border-white/75 bg-white/80" />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#1e2028]/60">
              Warna, Tebal &amp; Kedalaman
            </span>
            <input
              type="color"
              aria-label="Warna kustom"
              value={isCustomColor ? snap.color : '#ff6b35'}
              onChange={(e) => onSelectColor(e.target.value)}
              className="color-picker-dot h-6 w-6"
            />
          </div>

          <div className="grid grid-cols-5 gap-2">
            {QUICK_SWATCHES.map((c) => {
              const active = snap.color.toLowerCase() === c.toLowerCase();
              return (
                <button
                  key={c}
                  type="button"
                  aria-label={c}
                  onClick={() => onSelectColor(c)}
                  className={`h-7 w-7 rounded-full border-2 border-white transition ${
                    active
                      ? 'shadow-[0_0_0_3px_#ff6b35]'
                      : 'shadow-[0_0_0_1px_rgba(0,0,0,0.22)]'
                  }`}
                  style={{ backgroundColor: c }}
                />
              );
            })}
          </div>

          <div className="h-px bg-black/10" />

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="text-[#1e2028]/65">Tebal Garis</span>
              <span className="font-mono-num text-[#1e2028]">
                {formatThickness(snap.size, snap.unit)}
              </span>
            </div>
            <input
              type="range"
              min={0.015}
              max={0.5}
              step={0.005}
              value={snap.size}
              onChange={(e) => onChangeSize(Number(e.target.value))}
              className="sketch-range w-full"
            />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="text-[#1e2028]/65">Kedalaman</span>
              <div className="flex items-center gap-1.5">
                <span className="font-mono-num text-[#1e2028]">
                  {formatLength(snap.offset, snap.unit)}
                </span>
                {Math.abs(snap.offset) > 0.001 && (
                  <button
                    type="button"
                    onClick={() => onChangeOffset(0)}
                    className="rounded bg-black/[0.06] px-1.5 py-0.5 text-[10px] font-semibold text-[#ff6b35]"
                  >
                    0
                  </button>
                )}
              </div>
            </div>
            <input
              type="range"
              min={-4}
              max={4}
              step={0.05}
              value={snap.offset}
              onChange={(e) => onChangeOffset(Number(e.target.value))}
              className="sketch-range w-full"
            />
          </div>
          </div>
        )}

        {/* View Popover with Wireframe House Line Icons */}
        {drawerOpen && activePopover === 'view' && (
          <div className={`relative ml-9 flex flex-col gap-1.5 rounded-[16px] p-2 self-end mb-1 ${glassPopoverClass}`}>
            <span className="absolute -left-[5px] bottom-5 h-3 w-3 rotate-45 border-b border-l border-white/75 bg-white/80" />
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'front', label: 'Depan' },
                  { id: 'side', label: 'Samping' },
                  { id: 'top', label: 'Atas' },
                ] as const
              ).map((v) => (
                <button
                  key={v.id}
                  type="button"
                  title={`Pandangan ${v.label}`}
                  aria-label={`Pandangan ${v.label}`}
                  onClick={() => {
                    onSelectPlane(v.id);
                    onChangePopover(null);
                  }}
                  className={`grid h-10 w-10 place-items-center rounded-xl border transition active:scale-95 ${
                    snap.activeView === v.id
                      ? 'border-[#ff6b35] bg-[#ff6b35] text-white shadow-sm'
                      : 'border-white/70 bg-white/50 text-[#1e2028] hover:bg-white/80'
                  }`}
                >
                  <WireframeHouseIcon view={v.id} />
                </button>
              ))}
              <button
                type="button"
                title="Pandangan 3D"
                aria-label="Pandangan 3D"
                onClick={() => {
                  onSelectPersp();
                  onChangePopover(null);
                }}
                className={`grid h-10 w-10 place-items-center rounded-xl border transition active:scale-95 ${
                  snap.activeView === 'persp'
                    ? 'border-[#ff6b35] bg-[#ff6b35] text-white shadow-sm'
                    : 'border-white/70 bg-white/50 text-[#1e2028] hover:bg-white/80'
                }`}
              >
                <WireframeHouseIcon view="persp" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
