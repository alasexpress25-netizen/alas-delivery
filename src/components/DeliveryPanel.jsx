import React, { useState } from 'react';
import RestaurantLogo from '@/components/RestaurantLogo';
import StaffPushBar from '@/components/StaffPushBar';
import { logoutPush } from '@/lib/onesignal';
import { Truck, LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useSettings } from '@/contexts/SettingsContext';
import AdminDelivery from './AdminDelivery';

const DeliveryPanel = ({ onLogout, restaurant }) => {
  const handleLogout = async () => { await logoutPush(); onLogout?.(); };
  const { t } = useSettings();

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-20 md:pb-10">
      <StaffPushBar role="delivery" restaurantId={restaurant?.id} />
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center bg-white p-4 sm:p-6 rounded-2xl shadow-sm gap-4">
        <div className="flex items-center gap-4">
          <div className="bg-blue-600 text-white p-3 rounded-full">
            <Truck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl sm:text-3xl font-bold text-slate-900">{t('qr_role_delivery')}</h1>
            <p className="text-slate-500 text-xs sm:text-sm flex items-center gap-1.5"><RestaurantLogo logoUrl={restaurant?.logo_url} name={restaurant?.name} className="w-5 h-5" textClass="text-[10px]" ringClass="border border-slate-200" /><span>{restaurant?.name}</span></p>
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
      <div className="bg-white p-4 sm:p-6 rounded-2xl shadow-sm">
        <AdminDelivery restaurant={restaurant} isAdmin={false} />
      </div>
    </div>
  );
};

export default DeliveryPanel;
