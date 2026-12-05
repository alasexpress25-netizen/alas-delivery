import React from 'react';
import { Button } from '@/components/ui/button';
import { LogOut } from 'lucide-react';
import { useAuth } from '@/contexts/SupabaseAuthContext';

// Provisorio (Fase 2): confirma la sesión del mozo. El panel real se arma en la Fase 4.
const WaiterPanel = ({ onLogout, restaurant }) => {
  const { user } = useAuth();
  const meta = user?.app_metadata || {};
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 text-white">
      <h1 className="text-2xl font-bold">{restaurant?.name} · Mozo</h1>
      <p className="text-slate-400 text-sm">Sesión iniciada (waiter_id: {meta.waiter_id})</p>
      <Button variant="outline" onClick={onLogout} className="text-slate-300 border-slate-600">
        <LogOut className="w-4 h-4 mr-2" /> Salir
      </Button>
    </div>
  );
};

export default WaiterPanel;
