import React, { useState } from 'react';
import StaffPushBar from '@/components/StaffPushBar';
import { logoutPush } from '@/lib/onesignal';
import { LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useSettings } from '@/contexts/SettingsContext';
import AdminDelivery from './AdminDelivery';
import RestaurantLogo from '@/components/RestaurantLogo';

const DeliveryPanel = ({ onLogout, restaurant }) => {
  const handleLogout = async () => { await logoutPush(); onLogout?.(); };
  const { t } = useSettings();

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-20 md:pb-10">
      <StaffPushBar role="delivery" restaurantId={restaurant?.id} />
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center bg-white border border-white/80 p-4 sm:p-6 rounded-3xl surface-satin gap-4">
        <div className="flex items-center gap-4">
          <RestaurantLogo logoUrl={restaurant?.logo_url} name={restaurant?.name} className="w-14 h-14 sm:w-16 sm:h-16" textClass="text-2xl" />
          <div>
            <h1 className="text-xl sm:text-3xl font-extrabold text-slate-900">{t('qr_role_delivery')}</h1>
            <p className="text-slate-500 text-xs sm:text-sm">{restaurant?.name}</p>
          </div>
          <div className="flex flex-col items-center pl-3 border-l border-slate-200">
            <img src={`${import.meta.env.BASE_URL}icons/icon-192x192.png`} alt="Alas Delivery" className="w-7 h-7 rounded-full object-cover border border-slate-100" />
            <span className="text-[8px] font-bold text-orange-600 uppercase tracking-widest mt-0.5">Alas Delivery</span>
          </div>
        </div>
        
          <Button 
            variant="ghost" 
            onClick={handleLogout}
            className="justify-start sm:justify-center text-red-600 hover:bg-red-50 w-full sm:w-auto"
          >
            <LogOut className="w-5 h-5 mr-2 sm:mr-0" />
            <span className="sm:hidden">{t('logout')}</span>
          </Button>
        </div>

      {/* Delivery Content */}
      <div className="bg-white border border-white/80 p-4 sm:p-6 rounded-3xl surface-satin">
        <AdminDelivery restaurant={restaurant} isAdmin={false} />
      </div>
    </div>
  );
};

export default DeliveryPanel;
