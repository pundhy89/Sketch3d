import { Box, Layers, Ruler } from 'lucide-react';
import { forwardRef } from 'react';
import type { EngineSnapshot } from '../sketch3d/SketchEngine';
import { formatLength, formatVolume } from '../sketch3d/units';

interface BottomRightFootnoteProps {
  snap: EngineSnapshot;
  onOpenLayers: () => void;
}

export const BottomRightFootnote = forwardRef<HTMLDivElement, BottomRightFootnoteProps>(
  function BottomRightFootnote({ snap, onOpenLayers }, ref) {
    const info = snap.footnote;
    const activeLayer = snap.layers.find((l) => l.id === snap.activeLayerId);

    const layerSummary = info
      ? info.layerNames.length <= 1
        ? info.layerNames[0] || 'Layer 1'
        : `${info.layerNames[0]} (+${info.layerNames.length - 1})`
      : activeLayer?.name || 'Layer 1';

    return (
      <div
        ref={ref}
        className="fixed bottom-2 left-1/2 z-20 flex max-w-[calc(100vw-16px)] -translate-x-1/2 flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-[16px] border border-white/70 bg-white/65 px-3.5 py-1.5 text-[#1e2028] backdrop-blur-xl backdrop-saturate-150 shadow-[0_12px_32px_rgba(15,23,42,0.18),0_0_0_1px_rgba(255,255,255,0.3),inset_0_1px_1px_rgba(255,255,255,0.95)]"
        style={{ bottom: 'calc(var(--sab) + 8px)' }}
      >
        <button
          type="button"
          onClick={onOpenLayers}
          title="Buka pengaturan layer"
          className="flex items-center gap-1.5 text-xs font-semibold text-[#1e2028] hover:opacity-80"
        >
          <Layers className="h-3.5 w-3.5 shrink-0 text-[#ff6b35]" />
          <span className="max-w-[130px] truncate">Layer: {layerSummary}</span>
        </button>

        {info ? (
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1e2028]">
              <Box className="h-3.5 w-3.5 shrink-0 text-[#0284c7]" />
              <span className="whitespace-nowrap">
                Volume:{' '}
                <span className="font-mono-num font-bold">
                  {formatVolume(info.volumeCubicMeters, snap.unit)}
                </span>
              </span>
            </div>

            {info.isSingleLine && info.lineLengthMeters !== null ? (
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1e2028]">
                <Ruler className="h-3.5 w-3.5 shrink-0 text-[#1e2028]/55" />
                <span className="whitespace-nowrap">
                  Panjang:{' '}
                  <span className="font-mono-num font-bold">
                    {formatLength(info.lineLengthMeters, snap.unit)}
                  </span>
                </span>
              </div>
            ) : info.diameterMeters !== null ? (
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1e2028]">
                <Ruler className="h-3.5 w-3.5 shrink-0 text-[#1e2028]/55" />
                <span className="whitespace-nowrap">
                  Ø{' '}
                  <span className="font-mono-num font-bold">
                    {formatLength(info.diameterMeters, snap.unit)}
                  </span>
                </span>
              </div>
            ) : info.totalLengthMeters !== null && info.totalLengthMeters > 0 ? (
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1e2028]">
                <Ruler className="h-3.5 w-3.5 shrink-0 text-[#1e2028]/55" />
                <span className="whitespace-nowrap">
                  Keliling:{' '}
                  <span className="font-mono-num font-bold">
                    {formatLength(info.totalLengthMeters, snap.unit)}
                  </span>
                </span>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#1e2028]/60">
            <Box className="h-3.5 w-3.5 shrink-0 text-[#0284c7]/80" />
            <span className="whitespace-nowrap">
              Volume: <span className="font-mono-num font-semibold text-[#1e2028]">—</span>
            </span>
          </div>
        )}
      </div>
    );
  }
);
