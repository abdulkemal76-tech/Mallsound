import React, { useEffect, useRef } from 'react';

interface SpectrumVisualizerProps {
  isPlaying: boolean;
  height?: number;
  barCount?: number;
}

/**
 * Animasi visual dekoratif (bukan analisis audio).
 * Batang-batangnya bergerak lembut mengikuti status putar: naik-turun halus
 * saat lagu diputar, mereda jadi garis rendah saat jeda.
 * Sengaja TIDAK membaca analyser audio: audio lagu YouTube diputar lewat
 * iframe dan tidak bisa disadap, jadi data frekuensi yang lama selalu kosong.
 */
export const SpectrumVisualizer: React.FC<SpectrumVisualizerProps> = ({
  isPlaying,
  height = 56,
  barCount = 32,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playingRef = useRef(isPlaying);

  useEffect(() => {
    playingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let last = performance.now();
    // Amplitudo saat ini — naik halus saat putar, mereda saat jeda.
    let amp = playingRef.current ? 1 : 0.06;

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const target = playingRef.current ? 1 : 0.06;
      amp += (target - amp) * Math.min(1, dt * 3);

      const width = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, width, h);

      const gap = 3;
      const barWidth = Math.max(2, (width - gap * (barCount - 1)) / barCount);
      const t = now / 1000;

      for (let i = 0; i < barCount; i++) {
        // Dua gelombang sinus lambat yang saling susul — gerakannya tenang,
        // tidak meniru detak lagu (karena memang bukan dari audio).
        const wave =
          0.5 +
          0.5 * Math.sin(t * 1.6 + i * 0.85) * 0.6 +
          0.5 * Math.sin(t * 0.9 + i * 0.35) * 0.4;
        const normalized = 0.06 + amp * Math.max(0, wave) * 0.94;
        const barHeight = Math.max(3, normalized * (h - 4));
        const x = i * (barWidth + gap);
        const y = h - barHeight;

        ctx.fillStyle = playingRef.current
          ? 'rgba(245, 158, 11, 0.9)'
          : 'rgba(148, 163, 184, 0.25)';
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, 2);
        ctx.fill();
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, [barCount]);

  return (
    <canvas
      ref={canvasRef}
      width={280}
      height={height}
      className="w-full block"
      aria-label="Animasi visual dekoratif"
    />
  );
};
