import React, { useState, useEffect } from 'react';

// Logo del negocio (redondo). Si no hay logo o falla la carga, muestra la inicial del nombre.
// Se usa al lado del nombre del local en todos los paneles.
const RestaurantLogo = ({ logoUrl, name, className = 'w-10 h-10', textClass = 'text-base', ringClass = 'border-2 border-slate-200' }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [logoUrl]);

  if (logoUrl && !failed) {
    return (
      <img
        src={logoUrl}
        alt={name || ''}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${className} ${ringClass} rounded-full object-cover bg-white shrink-0`}
      />
    );
  }
  const initial = (name || '?').trim().charAt(0).toUpperCase() || '?';
  return (
    <span
      aria-hidden="true"
      className={`${className} ${textClass} rounded-full shrink-0 inline-flex items-center justify-center font-bold bg-gradient-to-br from-orange-500 to-amber-500 text-white`}
    >
      {initial}
    </span>
  );
};

export default RestaurantLogo;
