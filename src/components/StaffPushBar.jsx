import React from 'react';
import PushAlertsBanner from '@/components/PushAlertsBanner';

// Franja de avisos push para cocina, caja, delivery y repartidor.
// El dispositivo se asocia a "<rol>_<local>": todos los equipos de ese puesto en ese local reciben el mismo aviso.
const StaffPushBar = ({ role, restaurantId }) => {
  if (!role || !restaurantId) return null;
  return (
    <div className="rounded-xl overflow-hidden mb-3">
      <PushAlertsBanner externalId={`${role}_${restaurantId}`} tags={{ role, restaurant_id: restaurantId }} />
    </div>
  );
};

export default StaffPushBar;
