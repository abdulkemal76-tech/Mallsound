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
 *
 * v111 — mode ringan anti-panas: dibatasi 30fps, loop BERHENTI total saat
 * jeda dan amplitudo sudah mereda (dulu requestAnimationFrame jalan
 * 60fps selamanya selama pemutar terbuka), dan berhenti saat kanvas
 * tidak terlihat di layar (IntersectionObserver).
 */
export const SpectrumVisualizer: React.FC<SpectrumVisualizerProps> = ({
  isPlaying,
  height = 56,
  barCount = 32,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playingRef = useRef(isPlaying);
  const kickRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    playingRef.current = isPlaying;
    kickRef.current?.();
  }, [isPlaying]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let running = false;
    let visible = true;
    let lastFrame = 0;
    let last = performance.now();
    // Amplitudo saat ini — naik halus saat putar, mereda saat jeda.
    let amp = playingRef.current ? 1 : 0.06;

    const render = (now: number) => {
      if (!visible) {
        running = false;
        return;
      }
      // Batasi 30fps — gerakan gelombang lambat tidak butuh 60fps.
      if (now - lastFrame < 33) {
        animId = requestAnimationFrame(render);
        return;
      }
      lastFrame = now;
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

      // Jeda dan sudah mereda penuh: berhenti total, jangan bakar CPU
      // menggambar garis diam 60x/detik. Loop dibangunkan lagi oleh
      // kick() saat lagu diputar atau kanvas terlihat lagi.
      if (!playingRef.current && amp <= 0.065) {
        running = false;
        return;
      }
      animId = requestAnimationFrame(render);
    };

    const kick = () => {
      if (!running && visible) {
        running = true;
        last = performance.now();
        lastFrame = 0;
        animId = requestAnimationFrame(render);
      }
    };
    kickRef.current = kick;

    const io = new IntersectionObserver(
      (entries) => {
        visible = entries[0]?.isIntersecting ?? true;
        if (visible) kick();
      },
      { threshold: 0.05 }
    );
    io.observe(canvas);
    kick();

    return () => {
      cancelAnimationFrame(animId);
      io.disconnect();
      kickRef.current = null;
    };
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
