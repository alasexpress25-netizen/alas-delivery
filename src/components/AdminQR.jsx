import React, { useState, useEffect, useCallback } from 'react';
import RestaurantLogo from '@/components/RestaurantLogo';
import { Flame, Wallet, Truck, Bike, Copy, ExternalLink, Download, Plus, Trash2, ToggleLeft, ToggleRight, ShoppingBag, Loader2, RefreshCw, Hash, UserCircle, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { useSettings } from '@/contexts/SettingsContext';
import { supabase } from '@/lib/customSupabaseClient';
import { useSalonT } from '@/lib/salonI18n';

// Default role definitions used as seed when no QR codes exist for a restaurant
const ROLE_DEFAULTS = {
  kitchen:  { icon: Flame,  iconColor: 'text-red-600',     bgColor: 'bg-red-100' },
  cashier:  { icon: Wallet, iconColor: 'text-cyan-600',    bgColor: 'bg-cyan-100' },
  delivery: { icon: Truck,  iconColor: 'text-green-600',   bgColor: 'bg-green-100' },
  driver:   { icon: Bike,   iconColor: 'text-emerald-600', bgColor: 'bg-emerald-100' },
  waiter:   { icon: Users,  iconColor: 'text-indigo-600',  bgColor: 'bg-indigo-100' },
};

const TYPE_ICONS = {
  role:    null, // uses ROLE_DEFAULTS
  table:   Hash,
  cliente: UserCircle,
};

const QR_TXT = {
  es: {
    qrClienteTitle: 'QR Cliente',
    qrDisabled: '🔴 QR deshabilitado',
    qrEnabled: '🟢 QR habilitado',
    qrDeleted: '🗑️ QR eliminado',
    linkCopied: '✅ Link copiado',
    disable: 'Deshabilitar',
    enable: 'Habilitar',
    del: 'Eliminar',
    clienteLbl: 'Cliente',
    clienteDesc: 'Acceso directo a la tienda para clientes del local',
  },
  pt: {
    qrClienteTitle: 'QR Cliente',
    qrDisabled: '🔴 QR desativado',
    qrEnabled: '🟢 QR ativado',
    qrDeleted: '🗑️ QR excluído',
    linkCopied: '✅ Link copiado',
    disable: 'Desativar',
    enable: 'Ativar',
    del: 'Excluir',
    clienteLbl: 'Cliente',
    clienteDesc: 'Acesso direto à loja para clientes do local',
  },
  en: {
    qrClienteTitle: 'Customer QR',
    qrDisabled: '🔴 QR disabled',
    qrEnabled: '🟢 QR enabled',
    qrDeleted: '🗑️ QR deleted',
    linkCopied: '✅ Link copied',
    disable: 'Disable',
    enable: 'Enable',
    del: 'Delete',
    clienteLbl: 'Customer',
    clienteDesc: 'Direct store access for in-store customers',
  },
};

// salonActive: el local tiene el módulo salón Y el dueño lo encendió. Sin eso no se muestran QR de mesas ni de mozos.
const AdminQR = ({ restaurant, salonActive = false, deliveryActive = true }) => {
  const { toast } = useToast();
  const { t, lang } = useSettings();
  const qt = QR_TXT[lang] || QR_TXT.es;
  const st = useSalonT();
  const [qrCodes, setQrCodes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState(null);

  // ── Seed default role QR codes for a new restaurant ──
  // IMPORTANT: Must be declared BEFORE fetchQrCodes (which references it) to avoid TDZ
  const seedDefaultQrCodes = useCallback(async () => {
    if (!restaurant?.id) return;
    try {
      const defaults = [
        { restaurant_id: restaurant.id, type: 'role', role_key: 'kitchen',  label: t('qr_role_kitchen'),  description: t('kitchen_qr_desc'),  enabled: true },
        { restaurant_id: restaurant.id, type: 'role', role_key: 'cashier',  label: t('qr_role_cashier'),  description: t('cashier_qr_desc'),  enabled: true },
        { restaurant_id: restaurant.id, type: 'role', role_key: 'delivery', label: t('qr_role_delivery'), description: t('delivery_qr_desc'), enabled: true },
        { restaurant_id: restaurant.id, type: 'role', role_key: 'driver',   label: t('qr_role_driver'),   description: t('driver_qr_desc'),   enabled: true },
      ];

      // Always add Cliente QR for in-store customers
      defaults.push({
        restaurant_id: restaurant.id,
        type: 'cliente',
        role_key: null,
        label: t('qr_role_cliente') || qt.clienteLbl,
        description: t('cliente_qr_desc') || qt.clienteDesc,
        enabled: true,
      });

      const { error } = await supabase.from('qr_codes').insert(defaults);
      if (error) throw error;

      // Re-fetch after seeding
      const { data: freshData } = await supabase
        .from('qr_codes')
        .select('*')
        .eq('restaurant_id', restaurant.id)
        .order('type')
        .order('created_at');

      setQrCodes(freshData || []);
    } catch (err) {
      console.error('[AdminQR] Error seeding QR codes:', err);
      toast({ variant: 'destructive', title: t('error'), description: err.message });
    }
  }, [restaurant?.id, t, toast]);

  // ── Fetch QR codes for this restaurant from DB ──
  const fetchQrCodes = useCallback(async () => {
    if (!restaurant?.id) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('qr_codes')
        .select('*')
        .eq('restaurant_id', restaurant.id)
        .order('type')
        .order('created_at');

      if (error) throw error;

      // If no QR codes exist yet, seed the default role QR codes for this restaurant
      if (!data || data.length === 0) {
        await seedDefaultQrCodes();
        return; // seedDefaultQrCodes will re-fetch
      }

      // Auto-create Cliente QR if missing for existing restaurants
      const hasClienteQr = data.some(q => q.type === 'cliente');
      if (!hasClienteQr) {
        try {
          const { data: newQr, error: insertErr } = await supabase
            .from('qr_codes')
            .insert({
              restaurant_id: restaurant.id,
              type: 'cliente',
              role_key: null,
              label: t('qr_role_cliente') || qt.clienteLbl,
              description: t('cliente_qr_desc') || qt.clienteDesc,
              enabled: true,
            })
            .select()
            .single();
          if (!insertErr && newQr) {
            data.push(newQr);
          }
        } catch (_) { /* ignore */ }
      }

      // Salón activo: el acceso de mozos es un QR de rol más (el índice único evita duplicados)
      if (salonActive && !data.some(q => q.type === 'role' && q.role_key === 'waiter')) {
        const { data: wq, error: wErr } = await supabase
          .from('qr_codes')
          .insert({ restaurant_id: restaurant.id, type: 'role', role_key: 'waiter', label: st('qr_waiter'), description: st('qr_waiter_desc'), enabled: true })
          .select()
          .single();
        if (!wErr && wq) data.push(wq);
      }

      setQrCodes(data);
    } catch (err) {
      console.error('[AdminQR] Error fetching QR codes:', err);
      toast({ variant: 'destructive', title: t('error'), description: err.message });
    } finally {
      setLoading(false);
    }
  }, [restaurant?.id, salonActive, seedDefaultQrCodes, st, t, toast]);

  useEffect(() => {
    fetchQrCodes();
  }, [fetchQrCodes]);

  // ── URL generation based on QR type ──
  const getUrl = (qr) => {
    if (qr.type === 'role' && qr.role_key) {
      return `${window.location.origin}${import.meta.env.BASE_URL}?role=${qr.role_key}&r=${restaurant.id}`;
    }
    if (qr.type === 'table' && qr.table_number != null) {
      return `${window.location.origin}${import.meta.env.BASE_URL}?mesa=${qr.table_number}&r=${restaurant.id}`;
    }
    if (qr.type === 'cliente') {
      if (restaurant.slug) return `${window.location.origin}${import.meta.env.BASE_URL}tienda/${restaurant.slug}`;
      return `${window.location.origin}${import.meta.env.BASE_URL}tienda/${restaurant.id}`;
    }
    return `${window.location.origin}${import.meta.env.BASE_URL}?r=${restaurant.id}`;
  };

  const getQrImageUrl = (qr) => {
    const url = encodeURIComponent(getUrl(qr));
    return `https://api.qrserver.com/v1/create-qr-code/?size=400x400&data=${url}&bgcolor=ffffff&color=000000&margin=10&ecc=M`;
  };

  // ── Get display info for a QR code ──
  const getQrVisuals = (qr) => {
    if (qr.type === 'role' && ROLE_DEFAULTS[qr.role_key]) {
      return ROLE_DEFAULTS[qr.role_key];
    }
    if (qr.type === 'table') {
      return { icon: Hash, iconColor: 'text-amber-600', bgColor: 'bg-amber-100' };
    }
    if (qr.type === 'cliente') {
      return { icon: UserCircle, iconColor: 'text-purple-600', bgColor: 'bg-purple-100' };
    }
    return { icon: Copy, iconColor: 'text-slate-600', bgColor: 'bg-slate-100' };
  };

  // ── Toggle enabled/disabled ──
  const handleToggle = async (qr) => {
    try {
      const { error } = await supabase
        .from('qr_codes')
        .update({ enabled: !qr.enabled })
        .eq('id', qr.id)
        .eq('restaurant_id', restaurant.id);

      if (error) throw error;

      setQrCodes(prev => prev.map(q => q.id === qr.id ? { ...q, enabled: !q.enabled } : q));
      toast({ title: qr.enabled ? qt.qrDisabled : qt.qrEnabled });
    } catch (err) {
      toast({ variant: 'destructive', title: t('error'), description: err.message });
    }
  };

  // ── Delete QR (only for table type) ──
  const handleDelete = async (qr) => {
    if (qr.type === 'role') return; // Don't allow deleting system role QRs
    try {
      const { error } = await supabase
        .from('qr_codes')
        .delete()
        .eq('id', qr.id)
        .eq('restaurant_id', restaurant.id);

      if (error) throw error;

      setQrCodes(prev => prev.filter(q => q.id !== qr.id));
      toast({ title: qt.qrDeleted });
    } catch (err) {
      toast({ variant: 'destructive', title: t('error'), description: err.message });
    }
  };

  // ── Clipboard ──
  const handleCopy = async (qr) => {
    const url = getUrl(qr);
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(url);
      } else {
        const textArea = document.createElement('textarea');
        textArea.value = url;
        textArea.style.position = 'fixed';
        textArea.style.left = '-999999px';
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand('copy');
        document.body.removeChild(textArea);
      }
      setCopiedId(qr.id);
      toast({ title: qt.linkCopied });
      setTimeout(() => setCopiedId(null), 2000);
    } catch (err) {
      toast({ variant: 'destructive', title: t('error') });
    }
  };

  const handleOpen = (qr) => {
    window.open(getUrl(qr), '_blank', 'noopener,noreferrer');
  };

  const handleDownload = async (qr) => {
    try {
      const qrUrl = getQrImageUrl(qr);
      const response = await fetch(qrUrl);
      let blob = await response.blob();
      // El QR de mesa se descarga listo para imprimir, con el mensaje para el cliente.
      if (qr.type === 'table') {
        try {
          const img = await createImageBitmap(blob);
          const W = 480; const H = 600;
          const c = document.createElement('canvas'); c.width = W; c.height = H;
          const g = c.getContext('2d');
          g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
          g.fillStyle = '#0f172a'; g.textAlign = 'center';
          g.font = 'bold 30px sans-serif'; g.fillText(st('qr_print_title'), W / 2, 52);
          g.drawImage(img, 40, 80, 400, 400);
          g.font = 'bold 34px sans-serif'; g.fillText(`${st('qr_print_table')} ${qr.table_number}`, W / 2, 530);
          g.font = '18px sans-serif'; g.fillStyle = '#475569'; g.fillText(st('qr_print_sub'), W / 2, 570);
          blob = await new Promise((res) => c.toBlob((b) => res(b || blob), 'image/png'));
        } catch { /* si falla el armado, se descarga el QR simple */ }
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `QR-${qr.label}-${restaurant.name || 'restaurant'}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      toast({ variant: 'destructive', title: t('error'), description: err.message });
    }
  };

  const truncateUrl = (url, maxLen = 45) => {
    return url.length > maxLen ? url.slice(0, maxLen) + '...' : url;
  };

  // Group QR codes by type for display
  const roleQrs = qrCodes.filter(q => q.type === 'role' && (salonActive || q.role_key !== 'waiter') && (deliveryActive || !['delivery', 'driver'].includes(q.role_key)));
  const tableQrs = salonActive
    ? qrCodes.filter(q => q.type === 'table').sort((x, y) => x.table_number - y.table_number)
    : [];
  const clienteQrs = deliveryActive ? qrCodes.filter(q => q.type === 'cliente') : [];

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-8 h-8 animate-spin text-orange-500" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Header with restaurant context */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-slate-900">{t('qr_generator') || 'Generador de QR'}</h2>
          <p className="text-sm text-slate-500">
            <span className="inline-flex items-center gap-1.5 align-middle"><RestaurantLogo logoUrl={restaurant?.logo_url} name={restaurant?.name} className="w-5 h-5" textClass="text-[10px]" ringClass="border border-slate-200" />{restaurant?.name}</span> — <span className="font-mono text-xs text-slate-400">{restaurant?.id?.slice(0, 8)}...</span>
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={fetchQrCodes} className="gap-1">
          <RefreshCw className="w-3.5 h-3.5" /> {t('refresh') || 'Actualizar'}
        </Button>
      </div>

      {/* ── Role QR Codes ── */}
      {roleQrs.length > 0 && (
        <div className="space-y-4">
          <h3 className="text-sm font-bold text-slate-700 uppercase tracking-wider">
            {t('qr_select_type') || 'QR de Roles'}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {roleQrs.map(qr => (
              <QrCard
                key={qr.id}
                qr={qr}
                visuals={getQrVisuals(qr)}
                url={getUrl(qr)}
                qrImageUrl={getQrImageUrl(qr)}
                copiedId={copiedId}
                onCopy={handleCopy}
                onOpen={handleOpen}
                onDownload={handleDownload}
                onToggle={handleToggle}
                onDelete={null}
                truncateUrl={truncateUrl}
                t={t}
                qt={qt}
              />
            ))}
          </div>
        </div>
      )}

      {/* ── Cliente QR Codes ── */}
      {clienteQrs.length > 0 && (
        <div className="space-y-4">
          <h3 className="text-sm font-bold text-slate-700 uppercase tracking-wider">{qt.qrClienteTitle}</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {clienteQrs.map(qr => (
              <QrCard
                key={qr.id}
                qr={qr}
                visuals={getQrVisuals(qr)}
                url={getUrl(qr)}
                qrImageUrl={getQrImageUrl(qr)}
                copiedId={copiedId}
                onCopy={handleCopy}
                onOpen={handleOpen}
                onDownload={handleDownload}
                onToggle={handleToggle}
                onDelete={handleDelete}
                truncateUrl={truncateUrl}
                t={t}
                qt={qt}
              />
            ))}
          </div>
        </div>
      )}

      {/* ── QR de mesas (se crean en la pestaña Mesas) ── */}
      {tableQrs.length > 0 && (
        <div className="space-y-4">
          <h3 className="text-sm font-bold text-slate-700 uppercase tracking-wider">{st('qr_tables')}</h3>
          <p className="text-xs text-slate-500">{st('qr_tables_hint')}</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {tableQrs.map(qr => (
              <QrCard
                key={qr.id}
                qr={qr}
                visuals={getQrVisuals(qr)}
                url={getUrl(qr)}
                qrImageUrl={getQrImageUrl(qr)}
                copiedId={copiedId}
                onCopy={handleCopy}
                onOpen={handleOpen}
                onDownload={handleDownload}
                onToggle={handleToggle}
                onDelete={null}
                truncateUrl={truncateUrl}
                t={t}
                qt={qt}
              />
            ))}
          </div>
        </div>
      )}

    </div>
  );
};

// ── Reusable QR Card Component ──
const QrCard = ({ qr, visuals, url, qrImageUrl, copiedId, onCopy, onOpen, onDownload, onToggle, onDelete, truncateUrl, t, qt }) => {
  const Icon = visuals.icon;

  return (
    <div className={`bg-white rounded-2xl shadow-sm border border-slate-100 p-6 space-y-4 transition-opacity ${!qr.enabled ? 'opacity-50' : ''}`}>
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className={`w-12 h-12 ${visuals.bgColor} rounded-full flex items-center justify-center`}>
            {Icon && <Icon className={`w-6 h-6 ${visuals.iconColor}`} />}
          </div>
          <div>
            <h3 className="font-bold text-slate-900">{qr.label}</h3>
            <p className="text-xs text-slate-500">{qr.description}</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {/* Toggle enabled/disabled */}
          <button onClick={() => onToggle(qr)} className="p-1.5 rounded-lg hover:bg-slate-100 transition-colors" title={qr.enabled ? qt.disable : qt.enable}>
            {qr.enabled
              ? <ToggleRight className="w-6 h-6 text-green-600" />
              : <ToggleLeft className="w-6 h-6 text-slate-400" />
            }
          </button>
          {/* Delete (only for non-role QRs) */}
          {onDelete && (
            <button onClick={() => onDelete(qr)} className="p-1.5 rounded-lg hover:bg-red-50 transition-colors text-slate-400 hover:text-red-500" title={qt.del}>
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* QR Image */}
      {qr.enabled && (
        <>
          <div className="flex justify-center">
            <img
              src={qrImageUrl}
              alt={`QR ${qr.label}`}
              className="w-48 h-48 rounded-lg border border-slate-200"
              loading="lazy"
            />
          </div>

          {/* URL */}
          <div className="bg-slate-50 rounded-lg p-2 text-center">
            <p className="text-xs text-slate-500 font-mono break-all">{truncateUrl(url)}</p>
          </div>

          {/* Buttons */}
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => onCopy(qr)} className="flex-1 gap-1 text-xs">
              <Copy className="w-3.5 h-3.5" />
              {copiedId === qr.id ? '✅' : (t('copy') || 'Copiar')}
            </Button>
            <Button variant="outline" size="sm" onClick={() => onOpen(qr)} className="flex-1 gap-1 text-xs">
              <ExternalLink className="w-3.5 h-3.5" />
              {t('open') || 'Abrir'}
            </Button>
            <Button variant="outline" size="sm" onClick={() => onDownload(qr)} className="flex-1 gap-1 text-xs">
              <Download className="w-3.5 h-3.5" />
              PNG
            </Button>
          </div>
        </>
      )}
    </div>
  );
};

export default AdminQR;
