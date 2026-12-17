import { useRef, useState } from 'react';

interface OrbitPadProps {
  onOrbitDelta: (dx: number, dy: number) => void;
}

export function OrbitPad({ onOrbitDelta }: OrbitPadProps) {
  const padRef = useRef<HTMLDivElement>(null);
  const pointerIdRef = useRef<number | null>(null);
  const lastRef = useRef<{ x: number; y: number } | null>(null);
  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });

  return (
    <div
      ref={padRef}
      title="Putar kamera 3D"
      aria-label="Joystick putar kamera"
      onPointerDown={(e) => {
        pointerIdRef.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        lastRef.current = { x: e.clientX, y: e.clientY };
        e.preventDefault();
      }}
      onPointerMove={(e) => {
        if (pointerIdRef.current !== e.pointerId || !padRef.current || !lastRef.current) {
          return;
        }
        const rect = padRef.current.getBoundingClientRect();
        let dx = e.clientX - (rect.left + rect.width / 2);
        let dy = e.clientY - (rect.top + rect.height / 2);
        const dist = Math.hypot(dx, dy);
        const maxR = rect.width * 0.28;
        if (dist > maxR) {
          dx = (dx / dist) * maxR;
          dy = (dy / dist) * maxR;
        }
        setKnobOffset({ x: dx, y: dy });
        onOrbitDelta((e.clientX - lastRef.current.x) * 1.1, (e.clientY - lastRef.current.y) * 1.1);
        lastRef.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={(e) => {
        if (pointerIdRef.current === e.pointerId) {
          pointerIdRef.current = null;
          lastRef.current = null;
          setKnobOffset({ x: 0, y: 0 });
        }
      }}
      onPointerCancel={(e) => {
        if (pointerIdRef.current === e.pointerId) {
          pointerIdRef.current = null;
          lastRef.current = null;
          setKnobOffset({ x: 0, y: 0 });
        }
      }}
      className="fixed right-3 z-20 grid h-[78px] w-[78px] touch-none place-items-center rounded-full border border-white/70 bg-white/22 backdrop-blur-md shadow-[0_10px_28px_rgba(15,23,42,0.18),0_0_0_1px_rgba(255,255,255,0.28),inset_0_1px_2px_rgba(255,255,255,0.85)] bottom-[calc(var(--sab)+56px)] md:bottom-[calc(var(--sab)+18px)]"
    >
      <div
        className="pointer-events-none h-[34px] w-[34px] rounded-full border border-white/90 bg-white/55 shadow-[0_4px_14px_rgba(15,23,42,0.16),inset_0_1px_1px_rgba(255,255,255,0.95)]"
        style={{ transform: `translate(${knobOffset.x}px, ${knobOffset.y}px)` }}
      />
      <span className="pointer-events-none absolute -bottom-[17px] left-0 right-0 text-center text-[10px] font-semibold text-[var(--muted)]">
        putar
      </span>
    </div>
  );
}
