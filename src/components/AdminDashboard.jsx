import PinSettings from '@/components/PinSettings';
import { reconnectHandler, useReconnectRefresh } from '@/hooks/useReconnectRefresh';
import LogoUploader from '@/components/LogoUploader';
import AdminModules from '@/components/AdminModules';
import PushDevicesCard from '@/components/PushDevicesCard';
import React, { useState, useEffect, useRef } from 'react';
import { Bell, Check, Clock, TrendingUp, Utensils, FileText, Truck, Settings, Save, Lock, RefreshCw, User, Mail, Phone, Eye, EyeOff, Pencil, ShieldCheck, X, MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';
import { useSettings } from '@/contexts/SettingsContext';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import ChangeAccountEmailDialog from '@/components/ChangeAccountEmailDialog';

const DASH_TXT = {
  es: {
    savedTitle: 'Configuración actualizada',
    savedDesc: 'Los datos del restaurante se guardaron correctamente.',
    saveError: 'Error al guardar',
    sectionTitle: 'Configuración General del Negocio',
    sectionDesc: 'Gestioná la información pública y de seguridad de tu negocio',
    editBtn: 'Editar Configuración',
    cancelBtn: 'Cancelar',
    saveBtn: 'Guardar',
    modulesTitle: 'Módulos',
    contactTitle: 'Datos de Contacto',
    businessName: 'Nombre del Negocio',
    emailLabel: 'Email (Acceso y Mercado Pago)',
    phoneLabel: 'Teléfono',
    addressLabel: 'Dirección del Local',
    addressPh: 'Av. Ejemplo 123, Ciudad',
    paymentsTitle: 'Pagos y Seguridad',
    pixLabel: 'Clave Pix',
    pixKeyPh: 'CPF, CNPJ, email, teléfono o clave aleatoria',
    pixHolderPh: 'Titular del Pix',
    aliasLabel: 'Alias de Transferencia',
    aliasPh: 'MI.ALIAS.MP',
    noteTitle: 'Nota:',
    noteBody: 'Los cambios impactan inmediatamente en la base de datos y en la tienda online. El PIN de Acceso Maestro permite el ingreso a todas las áreas administrativas.',
  },
  pt: {
    savedTitle: 'Configuração atualizada',
    savedDesc: 'Os dados do negócio foram salvos corretamente.',
    saveError: 'Erro ao salvar',
    sectionTitle: 'Configuração Geral do Negócio',
    sectionDesc: 'Gerencie as informações públicas e de segurança do seu negócio',
    editBtn: 'Editar Configuração',
    cancelBtn: 'Cancelar',
    saveBtn: 'Salvar',
    modulesTitle: 'Módulos',
    contactTitle: 'Dados de Contato',
    businessName: 'Nome do Negócio',
    emailLabel: 'E-mail (Acesso e Mercado Pago)',
    phoneLabel: 'Telefone',
    addressLabel: 'Endereço do Local',
    addressPh: 'Av. Exemplo 123, Cidade',
    paymentsTitle: 'Pagamentos e Segurança',
    pixLabel: 'Chave Pix',
    pixKeyPh: 'CPF, CNPJ, e-mail, telefone ou chave aleatória',
    pixHolderPh: 'Titular do Pix',
    aliasLabel: 'Alias de Transferência',
    aliasPh: 'MEU.ALIAS.MP',
    noteTitle: 'Nota:',
    noteBody: 'As alterações entram em vigor imediatamente no banco de dados e na loja online. O PIN de Acesso Mestre permite entrar em todas as áreas administrativas.',
  },
  en: {
    savedTitle: 'Settings updated',
    savedDesc: 'Business details were saved successfully.',
    saveError: 'Error saving',
    sectionTitle: 'General Business Settings',
    sectionDesc: 'Manage your business public info and security',
    editBtn: 'Edit Settings',
    cancelBtn: 'Cancel',
    saveBtn: 'Save',
    modulesTitle: 'Modules',
    contactTitle: 'Contact Details',
    businessName: 'Business Name',
    emailLabel: 'Email (Login & Mercado Pago)',
    phoneLabel: 'Phone',
    addressLabel: 'Business Address',
    addressPh: '123 Example Ave, City',
    paymentsTitle: 'Payments & Security',
    pixLabel: 'Pix Key',
    pixKeyPh: 'CPF, CNPJ, email, phone or random key',
    pixHolderPh: 'Pix Account Holder',
    aliasLabel: 'Transfer Alias',
    aliasPh: 'MY.ALIAS.MP',
    noteTitle: 'Note:',
    noteBody: 'Changes take effect immediately in the database and online store. The Master Access PIN grants access to all administrative areas.',
  },
};

const AdminDashboard = ({ notifications, restaurant, onNotificationRead, entitlements, onEntitlementsReload, onGoSubscribe }) => {
  const { toast } = useToast();
  const { t, lang, formatTime } = useSettings();
  const dt = DASH_TXT[lang] || DASH_TXT.es;
  const { refreshRestaurant, user } = useAuth();
  const [emailDialogOpen, setEmailDialogOpen] = useState(false);
  const [deliveryCounts, setDeliveryCounts] = useState({
    pending: 0,
    preparing: 0,
    on_way: 0
  });

  // Estado para la configuración del restaurante
  const [settings, setSettings] = useState({
    name: '',
    email: '',
    phone: '',
    address: '',
    transfer_alias: '',
    pix_key: '',
    pix_holder: ''
  });

  const [isSaving, setIsSaving] = useState(false);
  const [isEditing, setIsEditMode] = useState(false);
  const hasInitialized = useRef(false);

  // Estados para mostrar/ocultar campos sensibles
  const [showPin, setShowPin] = useState(false);
  const [showEmail, setShowEmail] = useState(false);
  const [showName, setShowName] = useState(false);
  const [showAlias, setShowAlias] = useState(false);

  useEffect(() => {
     if(restaurant && !isEditing) {
       fetchDeliveryStats();

       // Cargar datos solo si no estamos editando para no perder cambios ni foco
       setSettings({
         name: restaurant.name || '',
         email: restaurant.email || '',
         phone: restaurant.phone || '',
         address: restaurant.address || '',
         transfer_alias: restaurant.transfer_alias || '',
         pix_key: restaurant.pix_key || '',
         pix_holder: restaurant.pix_holder || ''
       });

       hasInitialized.current = true;
     }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurant, isEditing]); // Al agregar isEditing aquí, evitamos que el effect sobrescriba mientras escribes

  useEffect(() => {
    if (!restaurant?.id) return;

    // Suscripción a cambios en pedidos para actualizar contadores en tiempo real
    const channel = supabase
      .channel(`dashboard_delivery_${restaurant.id}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'delivery_orders', filter: `restaurant_id=eq.${restaurant.id}` },
        () => {
          fetchDeliveryStats();
        }
      )
      .subscribe(reconnectHandler(() => fetchDeliveryStats()));

    return () => { supabase.removeChannel(channel); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurant?.id]);

  useReconnectRefresh(() => { if (restaurant?.id) fetchDeliveryStats(); });

  const fetchDeliveryStats = async () => {
      const { data, error } = await supabase
        .from('delivery_orders')
        .select('status')
        .eq('restaurant_id', restaurant.id)
        .in('status', ['pending', 'preparing', 'out_for_delivery']);
      
      if(error) {
          console.error('[AdminDashboard] Error fetching delivery stats:', error);
          return;
      }
      
      if(data) {
          const counts = data.reduce((acc, order) => {
              if (order.status === 'pending') acc.pending++;
              else if (order.status === 'preparing') acc.preparing++;
              else if (order.status === 'out_for_delivery') acc.on_way++;
              return acc;
          }, { pending: 0, preparing: 0, on_way: 0 });
          
          setDeliveryCounts(counts);
      }
  };

  const handleSaveSettings = async () => {
    if (!restaurant?.id) return;

    setIsSaving(true);
    try {
      const { error } = await supabase
        .from('restaurants')
        .update({
          name: settings.name,
          phone: settings.phone,
          address: settings.address,
          transfer_alias: settings.transfer_alias,
          pix_key: (settings.pix_key || '').trim() || null,
          pix_holder: (settings.pix_holder || '').trim() || null
        })
        .eq('id', restaurant.id);

      if (error) throw error;

      // Refrescar el objeto restaurant en el contexto global
      await refreshRestaurant();

      toast({
        title: dt.savedTitle,
        description: dt.savedDesc,
      });
      setIsEditMode(false);
    } catch (error) {
      console.error('Error saving settings:', error);
      toast({
        variant: "destructive",
        title: dt.saveError,
        description: error.message
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    // Restaurar valores originales
    setSettings({
      name: restaurant.name || '',
      email: restaurant.email || '',
      phone: restaurant.phone || '',
      address: restaurant.address || '',
      transfer_alias: restaurant.transfer_alias || '',
         pix_key: restaurant.pix_key || '',
         pix_holder: restaurant.pix_holder || ''
    });
    setIsEditMode(false);
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Card: Estado del Servicio */}
        <div className="bg-gradient-to-br from-slate-900 to-slate-950 text-white rounded-3xl border border-slate-800/90 surface-satin-dark p-6 relative overflow-hidden">
            <div className="absolute top-0 right-0 p-32 bg-orange-500/10 rounded-full -mr-16 -mt-16 blur-3xl"></div>
            <h3 className="text-lg font-bold mb-4 flex items-center gap-2 relative z-10">
                <TrendingUp className="w-5 h-5 text-emerald-400" /> {t('service_status')}
            </h3>
            <div className="relative z-10">
                <p className="text-slate-400 text-sm mb-1">{t('active_alerts')}</p>
                <p className="text-5xl font-extrabold tabular-nums">{notifications.length}</p>
            </div>
        </div>

        {/* Card: Estado Delivery */}
        <div className="bg-white rounded-3xl surface-satin border border-slate-200/80 p-6 relative overflow-hidden">
            <h3 className="text-lg font-bold mb-4 flex items-center gap-2 text-slate-900">
                <Truck className="w-5 h-5 text-orange-500" /> {t('delivery_status')}
            </h3>
            <div className="space-y-2.5">
                <div className="flex justify-between items-center">
                    <p className="text-slate-600 text-sm">{t('delivery_pending')}</p>
                    <p className="text-xl font-extrabold text-amber-600 tabular-nums">{deliveryCounts.pending}</p>
                </div>
                <div className="flex justify-between items-center">
                    <p className="text-slate-600 text-sm">{t('delivery_preparing')}</p>
                    <p className="text-xl font-extrabold text-orange-600 tabular-nums">{deliveryCounts.preparing}</p>
                </div>
                <div className="flex justify-between items-center">
                    <p className="text-slate-600 text-sm">{t('delivery_on_way')}</p>
                    <p className="text-xl font-extrabold text-sky-600 tabular-nums">{deliveryCounts.on_way}</p>
                </div>
            </div>
        </div>
      </div>

      {/* Restaurant Settings Full Width Section */}
      <div className="bg-white rounded-3xl surface-satin border border-slate-200/80 overflow-hidden">
        {/* Settings Header */}
        <div className="px-6 py-5 border-b border-slate-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-slate-50/70">
            <div className="flex items-center gap-4">
                <div className="p-2.5 bg-gradient-to-b from-sky-50 to-sky-100 border border-sky-200/80 rounded-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_2px_0_#bae6fd]">
                    <ShieldCheck className="w-6 h-6 text-sky-600" />
                </div>
                <div>
                    <h3 className="text-lg font-bold text-slate-900">{dt.sectionTitle}</h3>
                    <p className="text-sm text-slate-500">{dt.sectionDesc}</p>
                </div>
            </div>
            {!isEditing ? (
                <Button
                    onClick={() => setIsEditMode(true)}
                    variant="outline"
                    className="text-slate-700"
                >
                    <Pencil className="w-4 h-4 mr-2" /> {dt.editBtn}
                </Button>
            ) : (
                <div className="flex gap-2">
                    <Button
                        onClick={handleCancel}
                        variant="ghost"
                        className="text-slate-500"
                    >
                        {dt.cancelBtn}
                    </Button>
                    <Button
                        onClick={handleSaveSettings}
                        disabled={isSaving}
                        className="btn-3d-dark border-0 text-white min-w-[120px]"
                    >
                        {isSaving ? <RefreshCw className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}
                        {dt.saveBtn}
                    </Button>
                </div>
            )}
        </div>

        <div className="p-8">
            <h4 className="text-xs font-bold text-slate-400 uppercase tracking-[0.2em] mb-4">{dt.modulesTitle}</h4>
            <AdminModules restaurant={restaurant} entitlements={entitlements} onReload={onEntitlementsReload} onGoSubscribe={onGoSubscribe} />
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-12">
                {/* DATOS DE CONTACTO */}
                <div className="space-y-6">
                    <h4 className="text-xs font-bold text-slate-400 uppercase tracking-[0.2em]">{dt.contactTitle}</h4>

                    <div className="space-y-4">
                        <LogoUploader restaurant={restaurant} />
                        {/* Nombre */}
                        <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-slate-500 uppercase">{dt.businessName}</label>
                            <div className="relative group">
                                <Utensils className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                <input
                                    type={(!showName && !isEditing) ? "password" : "text"}
                                    value={settings.name}
                                    readOnly={!isEditing}
                                    onChange={(e) => setSettings(prev => ({...prev, name: e.target.value}))}
                                    className={`w-full pl-10 pr-10 py-2.5 rounded-xl text-sm transition-all border ${isEditing ? 'bg-white border-blue-200 focus:ring-2 focus:ring-blue-100 outline-none' : 'bg-slate-50 border-transparent cursor-default'}`}
                                />
                                {!isEditing && (
                                    <button onClick={() => setShowName(!showName)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-300 hover:text-slate-500 p-1">
                                        {showName ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Email (sincronizado con cuenta de acceso y Mercado Pago) */}
                        <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                                <label className="text-xs font-semibold text-slate-500 uppercase">{dt.emailLabel}</label>
                                {!user?.app_metadata?.staff && (
                                    <button
                                        type="button"
                                        onClick={() => setEmailDialogOpen(true)}
                                        className="text-xs font-semibold text-blue-600 hover:text-blue-800 hover:underline"
                                    >
                                        {t('change_email_btn') || 'Cambiar email'}
                                    </button>
                                )}
                            </div>
                            <div className="relative group">
                                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                <input
                                    type={!showEmail ? "password" : "email"}
                                    value={restaurant?.email || settings.email}
                                    readOnly
                                    className="w-full pl-10 pr-10 py-2.5 rounded-xl text-sm transition-all border bg-slate-50 border-transparent cursor-default text-slate-700"
                                />
                                <button type="button" onClick={() => setShowEmail(!showEmail)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-300 hover:text-slate-500 p-1">
                                    {showEmail ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                            </div>
                        </div>

                        {/* Teléfono */}
                        <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-slate-500 uppercase">{dt.phoneLabel}</label>
                            <div className="relative group">
                                <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                <input
                                    type="text"
                                    value={settings.phone}
                                    readOnly={!isEditing}
                                    onChange={(e) => setSettings(prev => ({...prev, phone: e.target.value}))}
                                    className={`w-full pl-10 py-2.5 rounded-xl text-sm transition-all border ${isEditing ? 'bg-white border-blue-200 focus:ring-2 focus:ring-blue-100 outline-none' : 'bg-slate-50 border-transparent cursor-default'}`}
                                    placeholder="+54 11 1234 5678"
                                />
                            </div>
                        </div>

                        {/* Dirección */}
                        <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-slate-500 uppercase">{dt.addressLabel}</label>
                            <div className="relative group">
                                <MapPin className="absolute left-3 top-3 w-4 h-4 text-slate-400" />
                                <input
                                    type="text"
                                    value={settings.address}
                                    readOnly={!isEditing}
                                    onChange={(e) => setSettings(prev => ({...prev, address: e.target.value}))}
                                    className={`w-full pl-10 py-2.5 rounded-xl text-sm transition-all border ${isEditing ? 'bg-white border-blue-200 focus:ring-2 focus:ring-blue-100 outline-none' : 'bg-slate-50 border-transparent cursor-default'}`}
                                    placeholder={dt.addressPh}
                                />
                            </div>
                        </div>
                    </div>
                </div>

                {/* PAGOS Y SEGURIDAD */}
                <div className="space-y-6">
                    <h4 className="text-xs font-bold text-slate-400 uppercase tracking-[0.2em]">{dt.paymentsTitle}</h4>

                    <div className="space-y-4">
                        {/* Pix */}
                        <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-slate-500 uppercase">{dt.pixLabel}</label>
                            <input
                                type="text"
                                value={settings.pix_key}
                                readOnly={!isEditing}
                                onChange={(e) => setSettings(prev => ({...prev, pix_key: e.target.value}))}
                                className={`w-full px-4 py-2.5 rounded-xl text-sm transition-all border ${isEditing ? 'bg-white border-blue-200 focus:ring-2 focus:ring-blue-100 outline-none' : 'bg-slate-50 border-transparent cursor-default'}`}
                                placeholder={dt.pixKeyPh}
                            />
                            <input
                                type="text"
                                value={settings.pix_holder}
                                readOnly={!isEditing}
                                onChange={(e) => setSettings(prev => ({...prev, pix_holder: e.target.value}))}
                                className={`w-full px-4 py-2.5 rounded-xl text-sm transition-all border ${isEditing ? 'bg-white border-blue-200 focus:ring-2 focus:ring-blue-100 outline-none' : 'bg-slate-50 border-transparent cursor-default'}`}
                                placeholder={dt.pixHolderPh}
                            />
                        </div>
                        {/* Alias */}
                        <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-slate-500 uppercase">{dt.aliasLabel}</label>
                            <div className="relative group">
                                <RefreshCw className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                <input
                                    type={(!showAlias && !isEditing) ? "password" : "text"}
                                    value={settings.transfer_alias}
                                    readOnly={!isEditing}
                                    onChange={(e) => setSettings(prev => ({...prev, transfer_alias: e.target.value}))}
                                    className={`w-full pl-10 pr-10 py-2.5 rounded-xl text-sm transition-all border ${isEditing ? 'bg-white border-blue-200 focus:ring-2 focus:ring-blue-100 outline-none' : 'bg-slate-50 border-transparent cursor-default'}`}
                                    placeholder={dt.aliasPh}
                                />
                                {!isEditing && (
                                    <button onClick={() => setShowAlias(!showAlias)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-300 hover:text-slate-500 p-1">
                                        {showAlias ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* PINs por perfil (hasheados en servidor) */}
                        <PinSettings />

                        {/* Info Note */}
                        <div className="mt-8 bg-blue-50/50 border border-blue-100 p-4 rounded-2xl relative">
                            <div className="flex gap-3">
                                <div className="mt-0.5">
                                    <Bell className="w-4 h-4 text-blue-500" />
                                </div>
                                <p className="text-xs leading-relaxed text-blue-700">
                                    <strong className="block mb-1">{dt.noteTitle}</strong>
                                    {dt.noteBody}
                                </p>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
      </div>

      {/* Estado de avisos en dispositivos por puesto */}
      <PushDevicesCard restaurantId={restaurant?.id} />
      <ChangeAccountEmailDialog open={emailDialogOpen} onOpenChange={setEmailDialogOpen} />
    </div>
  );
};

export default AdminDashboard;
