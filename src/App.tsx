import { useEffect, useRef, useState } from 'react';
import { BottomRightFootnote } from './components/BottomRightFootnote';
import { OrbitPad } from './components/OrbitPad';
import { SelectionBar } from './components/SelectionBar';
import { UnifiedNotchDock } from './components/UnifiedNotchDock';
import { SketchEngine, type EngineSnapshot } from './sketch3d/SketchEngine';

const INITIAL_SNAPSHOT: EngineSnapshot = {
  tool: 'pen',
  plane: 'front',
  activeView: 'front',
  guideShape: 'plane',
  brushStyle: 'tube',
  theme: 'dark',
  mirrorEnabled: false,
  mirrorAxis: 'x',
  loftQueueCount: 0,
  offset: 0,
  color: '#f2f3f6',
  size: 0.065,
  showPlane: true,
  snap: true,
  snapToGrid: false,
  autoCorrect: true,
  deep: false,
  xf: null,
  axis: null,
  unit: 'cm',
  canUndo: false,
  canRedo: false,
  hasStrokes: false,
  selectedCount: 0,
  selectedGroupCount: 0,
  selectedColor: null,
  layers: [{ id: 'layer-1', name: 'Layer 1', visible: true }],
  activeLayerId: 'layer-1',
  footnote: null,
  snapDot: null,
  marquee: { visible: false, left: 0, top: 0, width: 0, height: 0 },
  toast: null,
  contextLost: false,
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<SketchEngine | null>(null);

  const [snap, setSnap] = useState<EngineSnapshot>(INITIAL_SNAPSHOT);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [activePopover, setActivePopover] = useState<'sys' | 'layers' | 'color' | 'view' | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new SketchEngine(canvas, (next) => setSnap(next));
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const layerCounts = engineRef.current?.getLayerStrokeCounts() ?? {};

  return (
    <div className="relative h-full w-full overflow-hidden bg-[var(--paper)]">
      {/* Lembar kerja 3D */}
      <canvas ref={canvasRef} className="sketch-canvas" />

      {snap.contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--paper)]/95 p-6 text-center">
          <div className="max-w-xs rounded-2xl border border-white/85 bg-[rgba(255,255,255,0.92)] p-5 text-[#1e2028] shadow-xl">
            <h2 className="text-base font-bold">Tampilan 3D Terhenti</h2>
            <p className="mt-1.5 text-xs text-[#1e2028]/65">
              Konteks grafis perangkat sedang disegarkan. Muat ulang halaman jika tampilan belum pulih.
            </p>
          </div>
        </div>
      )}

      {/* Gabungan Menu Bar Laci (bisa disembunyikan ke kiri) */}
      <UnifiedNotchDock
        snap={snap}
        layerCounts={layerCounts}
        drawerOpen={drawerOpen}
        onToggleDrawer={() => setDrawerOpen((v) => !v)}
        activePopover={activePopover}
        onChangePopover={setActivePopover}
        onSelectTool={(t) => engineRef.current?.setTool(t)}
        onToggleMirror={() => engineRef.current?.toggleMirror()}
        onSetMirrorAxis={(ax) => engineRef.current?.setMirrorAxis(ax)}
        onCreateLoft={() => engineRef.current?.createLoftSurface()}
        onClearLoft={() => engineRef.current?.clearLoftQueue()}
        onSelectColor={(c) => engineRef.current?.setColor(c)}
        onChangeSize={(s) => engineRef.current?.setSize(s)}
        onChangeOffset={(o) => engineRef.current?.setOffset(o)}
        onToggleSnap={() => engineRef.current?.toggleSnap()}
        onToggleAutoCorrect={() => engineRef.current?.toggleAutoCorrect()}
        onSelectPlane={(p) => engineRef.current?.setPlane(p)}
        onSelectPersp={() => engineRef.current?.setPerspView()}
        onToggleTheme={() => engineRef.current?.toggleTheme()}
        onUndo={() => engineRef.current?.undo()}
        onRedo={() => engineRef.current?.redo()}
        onSetUnit={(u) => engineRef.current?.setUnit(u)}
        onToggleSnapToGrid={() => engineRef.current?.toggleSnapToGrid()}
        onExportPng={() => engineRef.current?.exportPNG()}
        onTogglePlane={() => engineRef.current?.toggleShowPlane()}
        onResetCamera={() => engineRef.current?.resetCamera()}
        onClearAll={() => engineRef.current?.clearAll()}
        onAddLayer={() => engineRef.current?.addLayer()}
        onSelectActiveLayer={(id) => engineRef.current?.setActiveLayer(id)}
        onToggleLayerVisibility={(id) => engineRef.current?.toggleLayerVisibility(id)}
        onRenameLayer={(id, name) => engineRef.current?.renameLayer(id, name)}
        onMoveLayerOrder={(id, dir) => engineRef.current?.moveLayerOrder(id, dir)}
        onDeleteLayer={(id) => engineRef.current?.deleteLayer(id)}
        onMoveSelectedToLayer={(id) => engineRef.current?.moveSelectedToLayer(id)}
      />

      <SelectionBar
        snap={snap}
        onSelectAll={() => engineRef.current?.selectAll()}
        onGroup={() => engineRef.current?.groupSelected()}
        onUngroup={() => engineRef.current?.ungroupSelected()}
        onDuplicate={() => engineRef.current?.duplicateSelected()}
        onSetTransform={(m) => engineRef.current?.setTransformMode(m)}
        onToggleDeep={() => engineRef.current?.toggleDeepMode()}
        onDelete={() => engineRef.current?.deleteSelected()}
        onSetAxis={(a) => engineRef.current?.setAxis(a)}
        onOpenLayersForMove={() => {
          setDrawerOpen(true);
          setActivePopover('layers');
        }}
      />

      {/* Joystick Putar Transparan Putih */}
      <OrbitPad onOrbitDelta={(dx, dy) => engineRef.current?.orbitDelta(dx, dy)} />

      {/* Catatan kaki paling bawah */}
      <BottomRightFootnote
        snap={snap}
        onOpenLayers={() => {
          setDrawerOpen(true);
          setActivePopover((prev) => (prev === 'layers' ? null : 'layers'));
        }}
      />

      {/* Marquee selection rectangle */}
      {snap.marquee.visible && (
        <div
          className="pointer-events-none fixed z-10 border-[1.5px] border-dashed border-[var(--accent)] bg-[var(--accent-soft)]"
          style={{
            left: `${snap.marquee.left}px`,
            top: `${snap.marquee.top}px`,
            width: `${snap.marquee.width}px`,
            height: `${snap.marquee.height}px`,
          }}
        />
      )}

      {/* Snap indicator dot */}
      {snap.snapDot && (
        <div
          className={`pointer-events-none fixed z-10 shadow-[0_0_0_2px_rgba(255,255,255,0.85)] ${
            snap.snapDot.kind === 'v'
              ? '-ml-[11px] -mt-[11px] h-[22px] w-[22px] rounded-full border-[3px] border-[var(--accent)]'
              : snap.snapDot.kind === 'g'
              ? '-ml-[7px] -mt-[7px] h-[14px] w-[14px] rounded-[2px] border-[2.5px] border-[#10b981]'
              : '-ml-[8px] -mt-[8px] h-[16px] w-[16px] rotate-45 rounded-[3px] border-[2.5px] border-[var(--accent)]'
          }`}
          style={{
            left: `${snap.snapDot.sx}px`,
            top: `${snap.snapDot.sy}px`,
          }}
        />
      )}

      {/* Initial empty canvas onboarding hint */}
      {!snap.hasStrokes && (
        <div className="pointer-events-none fixed left-1/2 top-[42%] z-10 w-[min(78vw,340px)] -translate-x-1/2 -translate-y-1/2 text-center text-sm leading-relaxed text-[var(--muted)]">
          Gambar di bidang 3D, gunakan joystick atau dua jari untuk memutar kamera
          <br />
          <span className="text-xs opacity-80">
            (Ketuk objek di Select untuk grup, geser, hapus &amp; cek volume di catatan kaki)
          </span>
        </div>
      )}

      {/* Toast message */}
      {snap.toast && (
        <div
          key={snap.toast.key}
          className="pointer-events-none fixed left-1/2 z-40 -translate-x-1/2 whitespace-nowrap rounded-full border border-white/75 bg-white/75 px-3.5 py-1.5 text-xs font-semibold text-[#1e2028] backdrop-blur-xl shadow-[0_10px_28px_rgba(15,23,42,0.18),inset_0_1px_1px_rgba(255,255,255,0.95)]"
          style={{ bottom: 'calc(var(--sab) + 54px)' }}
        >
          {snap.toast.text}
        </div>
      )}
    </div>
  );
}
