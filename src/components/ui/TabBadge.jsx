import React from 'react';

// Globito rojo con el número de pendientes, estilo WhatsApp. No muestra nada si el número es 0.
// La key={count} hace que "salte" cada vez que cambia el número, así se nota que llegó algo nuevo.
const TabBadge = ({ count, className = '' }) => {
  const n = Number(count) || 0;
  if (n <= 0) return null;
  return (
    <span
      key={n}
      aria-label={`${n}`}
      className={`inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full bg-red-500 text-white text-[11px] font-bold leading-none tabular-nums shadow-sm animate-in zoom-in-50 duration-200 ${className}`}
    >
      {n > 99 ? '99+' : n}
    </span>
  );
};

export default TabBadge;
