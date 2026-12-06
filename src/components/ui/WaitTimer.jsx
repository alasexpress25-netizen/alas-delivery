import React, { useState, useEffect } from 'react';
import { Clock } from 'lucide-react';

// Cronómetro de espera de una mesa (mm:ss). Pasa a rojo y titila cuando supera `redAfterMin` minutos.
// tone: 'dark' para paneles oscuros (mozo), 'light' para fondos claros (caja).
// Lleva su propio reloj de 1 s: solo se redibuja este chip, no toda la lista de mesas.
const WaitTimer = ({ since, redAfterMin = 5, tone = 'dark', className = '' }) => {
  const start = since ? new Date(since).getTime() : NaN;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (Number.isNaN(start)) return undefined;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [start]);

  if (Number.isNaN(start)) return null;
  const secs = Math.max(0, Math.floor((now - start) / 1000));
  const mm = Math.floor(secs / 60);
  const ss = String(secs % 60).padStart(2, '0');
  const late = secs >= redAfterMin * 60;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
        late ? 'bg-red-600 text-white animate-pulse' : tone === 'light' ? 'bg-slate-200 text-slate-700' : 'bg-slate-700/70 text-slate-200'
      } ${className}`}
    >
      <Clock className="w-3 h-3" />{mm}:{ss}
    </span>
  );
};

export default WaitTimer;
