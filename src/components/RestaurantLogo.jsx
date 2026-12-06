import React, { useState, useEffect } from 'react';

// Logo del negocio (redondo). Si no hay logo o falla la carga, muestra la inicial del nombre.
// Se usa al lado del nombre del local en todos los paneles.
const RestaurantLogo = ({ logoUrl, name, className = 'w-10 h-10', textClass = 'text-base', ringClass = 'border-2 border-white/90' }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [logoUrl]);

  if (logoUrl && !failed) {
    return (
      <img
        src={logoUrl}
        alt={name || ''}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${className} ${ringClass} rounded-full object-cover bg-white shrink-0 shadow-[0_6px_16px_-4px_rgba(15,23,42,0.28)]`}
      />
    );
  }
  const initial = (name || '?').trim().charAt(0).toUpperCase() || '?';
  return (
    <span
      aria-hidden="true"
      className={`${className} ${textClass} ${ringClass} rounded-full shrink-0 inline-flex items-center justify-center font-extrabold bg-gradient-to-b from-orange-400 to-orange-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_4px_0_#9a3412,0_10px_20px_-6px_rgba(234,88,12,0.45)]`}
    >
      {initial}
    </span>
  );
};

export default RestaurantLogo;
