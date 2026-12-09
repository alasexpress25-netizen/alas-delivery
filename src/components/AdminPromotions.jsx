import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Gift, Ticket, Mail, Users, Plus, Trash2, Check, Copy, Send,
  Pause, Play, Search, RefreshCw, Award, AlertTriangle, ExternalLink, Sparkles
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { useSettings } from '@/contexts/SettingsContext';
import { usePromotionsT } from '@/lib/promotionsI18n';

const DEFAULT_SETTINGS = {
  loyalty_enabled: false,
  purchases_required: 5,
  reward_discount_type: 'percent',
  reward_discount_value: 0,
  reward_min_order: 0,
  reward_valid_days: 30,
  reward_repeat: true,
  tiers: [],
};

const EMPTY_COUPON = {
  code: '',
  title: '',
  description: '',
  discount_type: 'percent',
  discount_value: '10',
  min_order_amount: '0',
  max_uses: '',
  per_customer_limit: '1',
  min_purchases_required: '0',
  expires_at: '',
};

const EMPTY_CAMPAIGN = {
  subject: '',
  body: '',
  couponId: '',
  targetFilter: 'all_opted_in',
  minPurchases: '1',
  sendPush: true,
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const AdminPromotions = ({ restaurant }) => {
  const { toast } = useToast();
  const { t, lang, formatDateTime } = useSettings();
  const pt = usePromotionsT();

  const [subTab, setSubTab] = useState('loyalty');
  const [loading, setLoading] = useState(true);
  const [migrationMissing, setMigrationMissing] = useState(false);

  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [savingSettings, setSavingSettings] = useState(false);

  const [coupons, setCoupons] = useState([]);
  const [couponForm, setCouponForm] = useState(EMPTY_COUPON);
  const [savingCoupon, setSavingCoupon] = useState(false);

  const [customers, setCustomers] = useState([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerFilter, setCustomerFilter] = useState('all');

  const [campaigns, setCampaigns] = useState([]);
  const [campaignForm, setCampaignForm] = useState(EMPTY_CAMPAIGN);
  const [sendingCampaign, setSendingCampaign] = useState(false);
  const [lastSendInfo, setLastSendInfo] = useState(null);

  const [redemptionsCount, setRedemptionsCount] = useState(0);
  const [verifyCodeInput, setVerifyCodeInput] = useState('');
  const [verifyResult, setVerifyResult] = useState(null);
  const [verifyingCode, setVerifyingCode] = useState(false);

  const currencyPrefix = restaurant?.country === 'BR' ? 'R$' : '$';
  const fmtAmount = (val) => `${currencyPrefix}${Number(val || 0).toFixed(2)}`;

  const loadAll = useCallback(async () => {
    if (!restaurant?.id) return;
    setLoading(true);
    try {
      const [setRes, coupRes, custRes, campRes, redRes] = await Promise.all([
        supabase
          .from('promo_settings')
          .select('*')
          .eq('restaurant_id', restaurant.id)
          .maybeSingle(),
        supabase
          .from('promo_coupons')
          .select('*')
          .eq('restaurant_id', restaurant.id)
          .order('created_at', { ascending: false }),
        supabase
          .from('delivery_customers')
          .select('*')
          .eq('restaurant_id', restaurant.id)
          .order('purchase_count', { ascending: false })
          .order('created_at', { ascending: false }),
        supabase
          .from('promo_campaigns')
          .select('*')
          .eq('restaurant_id', restaurant.id)
          .order('created_at', { ascending: false })
          .limit(30),
        supabase
          .from('promo_coupon_redemptions')
          .select('id', { count: 'exact', head: true })
          .eq('restaurant_id', restaurant.id),
      ]);

      const missingTable = [setRes, coupRes, campRes, redRes].some(
        (r) => r.error && (r.error.code === '42P01' || String(r.error.message || '').includes('does not exist'))
      );

      if (missingTable) {
        setMigrationMissing(true);
      } else {
        setMigrationMissing(false);
      }

      if (setRes.data) {
        setSettings({
          loyalty_enabled: setRes.data.loyalty_enabled ?? true,
          purchases_required: setRes.data.purchases_required ?? 5,
          reward_discount_type: setRes.data.reward_discount_type || 'percent',
          reward_discount_value: setRes.data.reward_discount_value ?? 15,
          reward_min_order: setRes.data.reward_min_order ?? 0,
          reward_valid_days: setRes.data.reward_valid_days ?? 30,
          reward_repeat: setRes.data.reward_repeat ?? true,
          tiers: Array.isArray(setRes.data.tiers) ? setRes.data.tiers : [],
        });
      }

      if (coupRes.data) setCoupons(coupRes.data);
      if (custRes.data) setCustomers(custRes.data);
      if (campRes.data) setCampaigns(campRes.data);
      if (typeof redRes.count === 'number') setRedemptionsCount(redRes.count);
    } catch (err) {
      console.error('[AdminPromotions] loadAll error:', err);
    } finally {
      setLoading(false);
    }
  }, [restaurant?.id]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    if (!restaurant?.id) return;
    setSavingSettings(true);
    try {
      const cleanTiers = (settings.tiers || [])
        .map((tier) => ({
          purchases: Math.max(1, parseInt(tier.purchases, 10) || 1),
          discount_type: tier.discount_type === 'fixed' ? 'fixed' : 'percent',
          discount_value: Math.max(0, Number(tier.discount_value) || 0),
          min_order: Math.max(0, Number(tier.min_order) || 0),
          valid_days: Math.max(1, parseInt(tier.valid_days, 10) || 30),
          title: String(tier.title || '').trim(),
        }))
        .filter((tier) => tier.discount_value > 0);

      const payload = {
        restaurant_id: restaurant.id,
        loyalty_enabled: Boolean(settings.loyalty_enabled),
        purchases_required: Math.max(1, parseInt(settings.purchases_required, 10) || 5),
        reward_discount_type: settings.reward_discount_type === 'fixed' ? 'fixed' : 'percent',
        reward_discount_value: Math.max(0, Number(settings.reward_discount_value) || 0),
        reward_min_order: Math.max(0, Number(settings.reward_min_order) || 0),
        reward_valid_days: Math.max(1, parseInt(settings.reward_valid_days, 10) || 30),
        reward_repeat: Boolean(settings.reward_repeat),
        tiers: cleanTiers,
        updated_at: new Date().toISOString(),
      };

      const { error } = await supabase
        .from('promo_settings')
        .upsert(payload, { onConflict: 'restaurant_id' });

      if (error) throw error;
      setSettings((prev) => ({ ...prev, tiers: cleanTiers }));
      toast({ title: pt('settings_saved') });
    } catch (err) {
      toast({ variant: 'destructive', title: t('error'), description: err.message });
    } finally {
      setSavingSettings(false);
    }
  };

  const addTier = () => {
    setSettings((prev) => ({
      ...prev,
      tiers: [
        ...(prev.tiers || []),
        { purchases: 3, discount_type: 'percent', discount_value: 10, min_order: 0, valid_days: 30, title: '' },
      ],
    }));
  };

  const updateTier = (idx, field, val) => {
    setSettings((prev) => ({
      ...prev,
      tiers: (prev.tiers || []).map((item, i) => (i === idx ? { ...item, [field]: val } : item)),
    }));
  };

  const removeTier = (idx) => {
    setSettings((prev) => ({
      ...prev,
      tiers: (prev.tiers || []).filter((_, i) => i !== idx),
    }));
  };

  const handleCreateCoupon = async (e) => {
    e.preventDefault();
    if (!restaurant?.id) return;
    const code = couponForm.code.trim().toUpperCase().replace(/\s+/g, '');
    const value = Number(couponForm.discount_value);
    if (code.length < 2 || !Number.isFinite(value) || value <= 0) {
      toast({
        variant: 'destructive',
        title: t('error'),
        description: lang === 'pt'
          ? 'Preencha um código e valor de desconto válidos.'
          : lang === 'en'
            ? 'Enter a valid code and discount value.'
            : 'Completá código y valor de descuento válidos.',
      });
      return;
    }

    setSavingCoupon(true);
    try {
      const payload = {
        restaurant_id: restaurant.id,
        code,
        title: couponForm.title.trim() || code,
        description: couponForm.description.trim(),
        discount_type: couponForm.discount_type === 'fixed' ? 'fixed' : 'percent',
        discount_value: couponForm.discount_type === 'percent' ? Math.min(value, 100) : value,
        min_order_amount: Math.max(0, Number(couponForm.min_order_amount) || 0),
        max_uses: couponForm.max_uses ? Math.max(1, parseInt(couponForm.max_uses, 10)) : null,
        per_customer_limit: Math.max(1, parseInt(couponForm.per_customer_limit, 10) || 1),
        min_purchases_required: Math.max(0, parseInt(couponForm.min_purchases_required, 10) || 0),
        expires_at: couponForm.expires_at ? new Date(couponForm.expires_at).toISOString() : null,
        is_active: true,
        source: 'manual',
      };

      const { data, error } = await supabase
        .from('promo_coupons')
        .insert(payload)
        .select('*')
        .single();

      if (error) throw error;
      setCoupons((prev) => [data, ...prev]);
      setCouponForm(EMPTY_COUPON);
      toast({ title: pt('coupon_created') });
    } catch (err) {
      toast({ variant: 'destructive', title: t('error'), description: err.message });
    } finally {
      setSavingCoupon(false);
    }
  };

  const toggleCouponActive = async (coupon) => {
    try {
      const { error } = await supabase
        .from('promo_coupons')
        .update({ is_active: !coupon.is_active })
        .eq('id', coupon.id);
      if (error) throw error;
      setCoupons((prev) => prev.map((c) => (c.id === coupon.id ? { ...c, is_active: !c.is_active } : c)));
      toast({ title: pt('coupon_toggled') });
    } catch (err) {
      toast({ variant: 'destructive', title: t('error'), description: err.message });
    }
  };

  const deleteCoupon = async (id) => {
    if (!window.confirm(pt('confirm_delete_coupon'))) return;
    try {
      const { error } = await supabase.from('promo_coupons').delete().eq('id', id);
      if (error) throw error;
      setCoupons((prev) => prev.filter((c) => c.id !== id));
      toast({ title: pt('coupon_deleted') });
    } catch (err) {
      toast({ variant: 'destructive', title: t('error'), description: err.message });
    }
  };

  const optedInEmailCustomers = useMemo(() => {
    const seen = new Set();
    return customers.filter((c) => {
      if (!c.is_registered || !c.promo_consent || !c.email) return false;
      const em = String(c.email).trim().toLowerCase();
      if (!EMAIL_RE.test(em) || seen.has(em)) return false;
      seen.add(em);
      return true;
    });
  }, [customers]);

  const targetRecipients = useMemo(() => {
    if (campaignForm.targetFilter === 'min_purchases') {
      const minP = Math.max(0, parseInt(campaignForm.minPurchases, 10) || 0);
      return optedInEmailCustomers.filter((c) => (c.purchase_count || 0) >= minP);
    }
    return optedInEmailCustomers;
  }, [optedInEmailCustomers, campaignForm.targetFilter, campaignForm.minPurchases]);

  const handleSendCampaign = async (e) => {
    e.preventDefault();
    if (!restaurant?.id) return;
    if (!campaignForm.subject.trim() || !campaignForm.body.trim()) {
      toast({
        variant: 'destructive',
        title: t('error'),
        description: lang === 'pt'
          ? 'Preencha assunto e mensagem.'
          : lang === 'en'
            ? 'Enter subject and message.'
            : 'Completá asunto y mensaje.',
      });
      return;
    }

    setSendingCampaign(true);
    setLastSendInfo(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://fpiocfqsroszjgesleat.supabase.co';
      const storeUrl = restaurant?.slug ? `${window.location.origin}/tienda.html?slug=${encodeURIComponent(restaurant.slug)}` : null;

      const resp = await fetch(`${supabaseUrl}/functions/v1/promotions-api`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({
          action: 'send_promotion',
          restaurantId: restaurant.id,
          subject: campaignForm.subject.trim(),
          body: campaignForm.body.trim(),
          couponId: campaignForm.couponId || null,
          targetFilter: campaignForm.targetFilter,
          minPurchases: parseInt(campaignForm.minPurchases, 10) || 0,
          sendEmail: true,
          sendPush: Boolean(campaignForm.sendPush),
          storeUrl,
        }),
      });

      const result = await resp.json().catch(() => ({}));
      if (!resp.ok || !result.ok) {
        throw new Error(result.error || 'No se pudo enviar la promoción (verificá que promotions-api esté desplegada en Supabase).');
      }

      setLastSendInfo({
        ...result,
        emails: targetRecipients.map((c) => String(c.email).trim().toLowerCase()),
        subject: campaignForm.subject.trim(),
        body: campaignForm.body.trim(),
      });

      toast({
        title: pt('campaign_sent_ok'),
        description: pt('campaign_sent_detail', {
          emails: result.emailsSent ?? 0,
          total: result.recipientsCount ?? targetRecipients.length,
        }),
      });

      setCampaignForm(EMPTY_CAMPAIGN);
      await loadAll();
    } catch (err) {
      setLastSendInfo({
        emailConfigured: false,
        recipientsCount: targetRecipients.length,
        emails: targetRecipients.map((c) => String(c.email).trim().toLowerCase()),
        subject: campaignForm.subject.trim(),
        body: campaignForm.body.trim(),
      });
      toast({ variant: 'destructive', title: t('error'), description: err.message });
    } finally {
      setSendingCampaign(false);
    }
  };

  const copyEmailsList = async (emails) => {
    const list = (emails || []).join(', ');
    if (!list) return;
    try {
      await navigator.clipboard.writeText(list);
      toast({ title: pt('emails_copied') });
    } catch {
      toast({ variant: 'destructive', title: t('error') });
    }
  };

  const openMailtoFallback = (emails, subject, body) => {
    const bcc = encodeURIComponent((emails || []).join(','));
    const sub = encodeURIComponent(subject || '');
    const msg = encodeURIComponent(body || '');
    window.location.href = `mailto:?bcc=${bcc}&subject=${sub}&body=${msg}`;
  };

  const handleVerifyCoupon = async (e) => {
    e.preventDefault();
    const code = verifyCodeInput.trim().toUpperCase();
    if (!code || !restaurant?.id) return;
    setVerifyingCode(true);
    setVerifyResult(null);
    try {
      const { data, error } = await supabase.rpc('validate_promo_coupon', {
        p_restaurant_id: restaurant.id,
        p_code: code,
        p_subtotal: 100000,
        p_email: null,
        p_phone: null,
      });
      if (error) throw error;
      setVerifyResult(data);
    } catch (err) {
      toast({ variant: 'destructive', title: t('error'), description: err.message });
    } finally {
      setVerifyingCode(false);
    }
  };

  const stats = useMemo(() => {
    const registered = customers.filter((c) => c.is_registered).length;
    const opted = optedInEmailCustomers.length;
    const now = Date.now();
    const activeCoupons = coupons.filter(
      (c) => c.is_active && (!c.expires_at || new Date(c.expires_at).getTime() > now) && (c.max_uses == null || c.used_count < c.max_uses)
    ).length;
    return { registered, opted, activeCoupons, redemptions: redemptionsCount };
  }, [customers, optedInEmailCustomers, coupons, redemptionsCount]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    return customers.filter((c) => {
      if (customerFilter === 'opted' && !(c.is_registered && c.promo_consent)) return false;
      if (customerFilter === 'registered' && !c.is_registered) return false;
      if (!q) return true;
      return (
        String(c.name || '').toLowerCase().includes(q) ||
        String(c.email || '').toLowerCase().includes(q) ||
        String(c.phone || '').toLowerCase().includes(q)
      );
    });
  }, [customers, customerSearch, customerFilter]);

  const activeCouponsForSelect = useMemo(() => {
    const now = Date.now();
    return coupons.filter((c) => c.is_active && (!c.expires_at || new Date(c.expires_at).getTime() > now));
  }, [coupons]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Gift className="w-6 h-6 text-orange-500" />
            {pt('title')}
          </h2>
          <p className="text-sm text-slate-500 mt-1">{pt('subtitle')}</p>
        </div>
        <Button variant="outline" onClick={loadAll} disabled={loading}>
          <RefreshCw className={`w-4 h-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
          {t('refresh')}
        </Button>
      </div>

      {migrationMissing && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-amber-900 text-sm">{pt('migration_missing_title')}</p>
            <p className="text-xs text-amber-800 mt-0.5">{pt('migration_missing_desc')}</p>
          </div>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-100 p-4 rounded-2xl shadow-sm">
          <p className="text-xs font-semibold text-slate-500">{pt('stat_registered')}</p>
          <p className="text-2xl font-black text-slate-900 mt-1 tabular-nums">{stats.registered}</p>
        </div>
        <div className="bg-orange-50 border border-orange-100 p-4 rounded-2xl">
          <p className="text-xs font-semibold text-orange-700">{pt('stat_opted_in')}</p>
          <p className="text-2xl font-black text-orange-700 mt-1 tabular-nums">{stats.opted}</p>
        </div>
        <div className="bg-emerald-50 border border-emerald-100 p-4 rounded-2xl">
          <p className="text-xs font-semibold text-emerald-700">{pt('stat_active_coupons')}</p>
          <p className="text-2xl font-black text-emerald-700 mt-1 tabular-nums">{stats.activeCoupons}</p>
        </div>
        <div className="bg-indigo-50 border border-indigo-100 p-4 rounded-2xl">
          <p className="text-xs font-semibold text-indigo-700">{pt('stat_redemptions')}</p>
          <p className="text-2xl font-black text-indigo-700 mt-1 tabular-nums">{stats.redemptions}</p>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2 bg-white p-2 rounded-2xl border border-slate-100 shadow-sm">
        {[
          { id: 'loyalty', icon: Award, label: pt('subtab_loyalty') },
          { id: 'coupons', icon: Ticket, label: pt('subtab_coupons') },
          { id: 'campaigns', icon: Mail, label: pt('subtab_campaigns') },
          { id: 'customers', icon: Users, label: pt('subtab_customers') },
        ].map((item) => {
          const Icon = item.icon;
          const active = subTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id)}
              className={`px-4 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 transition-colors ${
                active
                  ? 'bg-orange-500 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-4 h-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* 1. REGLAS POR COMPRAS */}
      {subTab === 'loyalty' && (
        <form onSubmit={handleSaveSettings} className="space-y-6">
          <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-orange-500" />
                  {pt('loyalty_card_title')}
                </h3>
                <p className="text-xs text-slate-500 mt-1">{pt('loyalty_card_desc')}</p>
              </div>
              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none bg-slate-50 px-3.5 py-2 rounded-xl border border-slate-200">
                <input
                  type="checkbox"
                  checked={settings.loyalty_enabled}
                  onChange={(e) => setSettings((s) => ({ ...s, loyalty_enabled: e.target.checked }))}
                  className="w-4 h-4 accent-orange-500"
                />
                <span className="text-sm font-semibold text-slate-800">{pt('loyalty_enabled')}</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">{pt('purchases_required')}</label>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={settings.purchases_required}
                  onChange={(e) => setSettings((s) => ({ ...s, purchases_required: e.target.value }))}
                  className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-slate-900 font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">{pt('discount_type')}</label>
                <select
                  value={settings.reward_discount_type}
                  onChange={(e) => setSettings((s) => ({ ...s, reward_discount_type: e.target.value }))}
                  className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-slate-900 bg-white font-semibold"
                >
                  <option value="percent">{pt('discount_percent')}</option>
                  <option value="fixed">{pt('discount_fixed')}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">{pt('discount_value')}</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  max={settings.reward_discount_type === 'percent' ? 100 : undefined}
                  value={settings.reward_discount_value}
                  onChange={(e) => setSettings((s) => ({ ...s, reward_discount_value: e.target.value }))}
                  className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-slate-900 font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">{pt('min_order')}</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={settings.reward_min_order}
                  onChange={(e) => setSettings((s) => ({ ...s, reward_min_order: e.target.value }))}
                  className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">{pt('valid_days')}</label>
                <input
                  type="number"
                  min={1}
                  max={3650}
                  value={settings.reward_valid_days}
                  onChange={(e) => setSettings((s) => ({ ...s, reward_valid_days: e.target.value }))}
                  className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-slate-900"
                />
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.reward_repeat}
                  onChange={(e) => setSettings((s) => ({ ...s, reward_repeat: e.target.checked }))}
                  className="w-4 h-4 mt-0.5 accent-orange-500"
                />
                <div>
                  <span className="text-sm font-semibold text-slate-800">{pt('reward_repeat')}</span>
                  <p className="text-xs text-slate-500 mt-0.5">{pt('reward_repeat_hint')}</p>
                </div>
              </label>
            </div>
          </div>

          {/* Niveles adicionales */}
          <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="font-bold text-slate-900">{pt('tiers_title')}</h4>
                <p className="text-xs text-slate-500">{pt('tiers_desc')}</p>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={addTier}>
                <Plus className="w-4 h-4 mr-1" /> {pt('tier_add')}
              </Button>
            </div>

            {(settings.tiers || []).length === 0 ? (
              <p className="text-sm text-slate-400 py-2">{pt('tier_empty')}</p>
            ) : (
              <div className="space-y-3">
                {settings.tiers.map((tier, idx) => (
                  <div key={idx} className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 items-end bg-slate-50 p-3 rounded-xl border border-slate-200">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">{pt('tier_purchases')}</label>
                      <input
                        type="number"
                        min={1}
                        value={tier.purchases}
                        onChange={(e) => updateTier(idx, 'purchases', e.target.value)}
                        className="w-full px-2.5 py-2 border border-slate-200 rounded-lg bg-white text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">{pt('discount_type')}</label>
                      <select
                        value={tier.discount_type}
                        onChange={(e) => updateTier(idx, 'discount_type', e.target.value)}
                        className="w-full px-2.5 py-2 border border-slate-200 rounded-lg bg-white text-sm"
                      >
                        <option value="percent">%</option>
                        <option value="fixed">{currencyPrefix}</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">{pt('discount_value')}</label>
                      <input
                        type="number"
                        min={0.01}
                        step="0.01"
                        value={tier.discount_value}
                        onChange={(e) => updateTier(idx, 'discount_value', e.target.value)}
                        className="w-full px-2.5 py-2 border border-slate-200 rounded-lg bg-white text-sm"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">{pt('coupon_title')}</label>
                      <input
                        type="text"
                        placeholder={pt('tier_title_ph')}
                        value={tier.title || ''}
                        onChange={(e) => updateTier(idx, 'title', e.target.value)}
                        className="w-full px-2.5 py-2 border border-slate-200 rounded-lg bg-white text-sm"
                      />
                    </div>
                    <div className="flex justify-end">
                      <Button type="button" variant="ghost" size="icon" onClick={() => removeTier(idx)} className="text-red-500 hover:bg-red-50">
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-2">
              <Button type="submit" disabled={savingSettings || migrationMissing} className="bg-orange-500 hover:bg-orange-600 text-white font-bold px-6">
                <Check className="w-4 h-4 mr-2" />
                {savingSettings ? t('saving') : pt('save_settings')}
              </Button>
            </div>
          </div>
        </form>
      )}

      {/* 2. CUPONES Y PROMOS */}
      {subTab === 'coupons' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleCreateCoupon} className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-4 h-fit">
            <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Ticket className="w-5 h-5 text-orange-500" />
              {pt('create_coupon')}
            </h3>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{pt('coupon_code')}</label>
              <input
                type="text"
                required
                placeholder={pt('coupon_code_ph')}
                value={couponForm.code}
                onChange={(e) => setCouponForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-mono font-bold uppercase text-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{pt('coupon_title')}</label>
              <input
                type="text"
                placeholder={pt('coupon_title_ph')}
                value={couponForm.title}
                onChange={(e) => setCouponForm((f) => ({ ...f, title: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm text-slate-900"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{pt('discount_type')}</label>
                <select
                  value={couponForm.discount_type}
                  onChange={(e) => setCouponForm((f) => ({ ...f, discount_type: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm bg-white text-slate-900"
                >
                  <option value="percent">{pt('discount_percent')}</option>
                  <option value="fixed">{pt('discount_fixed')}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{pt('discount_value')}</label>
                <input
                  type="number"
                  required
                  min={0.01}
                  step="0.01"
                  max={couponForm.discount_type === 'percent' ? 100 : undefined}
                  value={couponForm.discount_value}
                  onChange={(e) => setCouponForm((f) => ({ ...f, discount_value: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm text-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{pt('min_order')}</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={couponForm.min_order_amount}
                  onChange={(e) => setCouponForm((f) => ({ ...f, min_order_amount: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{pt('coupon_per_customer')}</label>
                <input
                  type="number"
                  min={1}
                  value={couponForm.per_customer_limit}
                  onChange={(e) => setCouponForm((f) => ({ ...f, per_customer_limit: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm text-slate-900"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{pt('coupon_min_purchases')}</label>
              <input
                type="number"
                min={0}
                value={couponForm.min_purchases_required}
                onChange={(e) => setCouponForm((f) => ({ ...f, min_purchases_required: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm text-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{pt('coupon_max_uses')}</label>
              <input
                type="number"
                min={1}
                placeholder="∞"
                value={couponForm.max_uses}
                onChange={(e) => setCouponForm((f) => ({ ...f, max_uses: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm text-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{pt('coupon_expires')}</label>
              <input
                type="datetime-local"
                value={couponForm.expires_at}
                onChange={(e) => setCouponForm((f) => ({ ...f, expires_at: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm text-slate-900"
              />
            </div>

            <Button type="submit" disabled={savingCoupon || migrationMissing} className="w-full bg-orange-500 hover:bg-orange-600 text-white font-bold">
              <Plus className="w-4 h-4 mr-2" />
              {savingCoupon ? t('saving') : pt('coupon_save')}
            </Button>
          </form>

          <div className="lg:col-span-2 space-y-3">
            <form onSubmit={handleVerifyCoupon} className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-sm font-bold text-slate-800">{pt('verify_coupon_title')}</span>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={verifyCodeInput}
                  onChange={(e) => setVerifyCodeInput(e.target.value.toUpperCase())}
                  placeholder={pt('verify_coupon_ph')}
                  className="flex-1 px-3 py-2 border border-slate-200 rounded-xl text-sm font-mono font-bold uppercase text-slate-900"
                />
                <Button type="submit" variant="outline" disabled={verifyingCode || migrationMissing}>
                  <Search className="w-4 h-4 mr-1.5" /> {pt('verify_coupon_btn')}
                </Button>
              </div>
              {verifyResult && (
                <div className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold ${
                  verifyResult.ok
                    ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border border-red-200 text-red-800'
                }`}>
                  {verifyResult.ok
                    ? `${pt('verify_coupon_valid')}: ${verifyResult.code} (${verifyResult.discount_type === 'percent' ? `${verifyResult.discount_value}%` : fmtAmount(verifyResult.discount_value)})`
                    : verifyResult.code === 'max_uses_reached' || verifyResult.code === 'already_used'
                      ? pt('verify_coupon_used')
                      : verifyResult.code === 'expired'
                        ? pt('verify_coupon_expired')
                        : verifyResult.code === 'inactive'
                          ? pt('verify_coupon_inactive')
                          : pt('verify_coupon_invalid')}
                </div>
              )}
            </form>

            {coupons.length === 0 ? (
              <div className="bg-white p-10 rounded-2xl border border-slate-100 text-center text-slate-400">
                <Ticket className="w-10 h-10 mx-auto mb-2 opacity-40" />
                <p>{pt('no_coupons')}</p>
              </div>
            ) : (
              coupons.map((c) => {
                const expired = c.expires_at && new Date(c.expires_at).getTime() <= Date.now();
                const discountText = c.discount_type === 'percent' ? `${c.discount_value}% OFF` : `${fmtAmount(c.discount_value)} OFF`;
                return (
                  <div key={c.id} className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-black text-base px-2.5 py-0.5 rounded-lg bg-orange-50 text-orange-700 border border-orange-200">
                          {c.code}
                        </span>
                        <span className="font-bold text-sm text-slate-900">{discountText}</span>
                        <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                          expired ? 'bg-red-100 text-red-700' : c.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'
                        }`}>
                          {expired ? pt('coupon_expired') : c.is_active ? pt('coupon_active') : pt('coupon_inactive')}
                        </span>
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                          {c.source === 'loyalty' ? pt('coupon_source_loyalty') : c.source === 'campaign' ? pt('coupon_source_campaign') : pt('coupon_source_manual')}
                        </span>
                      </div>
                      <p className="text-sm font-medium text-slate-700">{c.title}</p>
                      <div className="flex flex-wrap gap-3 text-xs text-slate-500">
                        <span>{pt('coupon_uses')}: <strong>{c.used_count}</strong> / {c.max_uses ?? pt('coupon_unlimited')}</span>
                        {Number(c.min_order_amount) > 0 && <span>{pt('coupon_min_order_lbl')} {fmtAmount(c.min_order_amount)}</span>}
                        {Number(c.min_purchases_required) > 0 && <span>{pt('coupon_min_purchases_lbl')} {c.min_purchases_required} {pt('coupon_purchases_unit')}</span>}
                        {c.customer_email && <span className="text-indigo-600 font-medium">→ {c.customer_email}</span>}
                        {c.expires_at && <span>Vence: {formatDateTime(c.expires_at)}</span>}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => toggleCouponActive(c)}
                        title={c.is_active ? pt('coupon_inactive') : pt('coupon_active')}
                      >
                        {c.is_active ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => deleteCoupon(c.id)}
                        className="text-red-600 hover:bg-red-50 border-red-100"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* 3. ENVIAR POR EMAIL */}
      {subTab === 'campaigns' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleSendCampaign} className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-4">
            <div>
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Mail className="w-5 h-5 text-orange-500" />
                {pt('campaign_title')}
              </h3>
              <p className="text-xs text-slate-500 mt-1">{pt('campaign_desc')}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{pt('campaign_audience')}</label>
                <select
                  value={campaignForm.targetFilter}
                  onChange={(e) => setCampaignForm((f) => ({ ...f, targetFilter: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm bg-white text-slate-900"
                >
                  <option value="all_opted_in">{pt('audience_all')}</option>
                  <option value="min_purchases">{pt('audience_min_purchases')}</option>
                </select>
              </div>
              {campaignForm.targetFilter === 'min_purchases' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{pt('audience_min_label')}</label>
                  <input
                    type="number"
                    min={1}
                    value={campaignForm.minPurchases}
                    onChange={(e) => setCampaignForm((f) => ({ ...f, minPurchases: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm text-slate-900"
                  />
                </div>
              )}
            </div>

            <div className="bg-orange-50 border border-orange-100 rounded-xl px-4 py-2.5 flex items-center justify-between text-xs font-semibold text-orange-900">
              <span>{pt('audience_count')}</span>
              <span className="text-base font-black tabular-nums">{targetRecipients.length}</span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{pt('campaign_subject')}</label>
              <input
                type="text"
                required
                placeholder={pt('campaign_subject_ph')}
                value={campaignForm.subject}
                onChange={(e) => setCampaignForm((f) => ({ ...f, subject: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm text-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{pt('campaign_body')}</label>
              <textarea
                rows={4}
                required
                placeholder={pt('campaign_body_ph')}
                value={campaignForm.body}
                onChange={(e) => setCampaignForm((f) => ({ ...f, body: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm text-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{pt('campaign_attach_coupon')}</label>
              <select
                value={campaignForm.couponId}
                onChange={(e) => setCampaignForm((f) => ({ ...f, couponId: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm bg-white text-slate-900"
              >
                <option value="">{pt('campaign_no_coupon')}</option>
                {activeCouponsForSelect.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.discount_type === 'percent' ? `${c.discount_value}%` : fmtAmount(c.discount_value)} ({c.title})
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={campaignForm.sendPush}
                onChange={(e) => setCampaignForm((f) => ({ ...f, sendPush: e.target.checked }))}
                className="w-4 h-4 accent-orange-500"
              />
              {pt('campaign_send_push')}
            </label>

            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                type="submit"
                disabled={sendingCampaign || targetRecipients.length === 0 || migrationMissing}
                className="flex-1 bg-orange-500 hover:bg-orange-600 text-white font-bold"
              >
                <Send className="w-4 h-4 mr-2" />
                {sendingCampaign ? pt('campaign_sending') : pt('campaign_send_btn')}
              </Button>
              {targetRecipients.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => copyEmailsList(targetRecipients.map((c) => c.email))}
                  title={pt('copy_emails')}
                >
                  <Copy className="w-4 h-4" />
                </Button>
              )}
            </div>

            {lastSendInfo && lastSendInfo.emailConfigured === false && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-2.5">
                <p className="text-xs font-bold text-amber-900">{pt('campaign_no_smtp_title')}</p>
                <p className="text-xs text-amber-800">{pt('campaign_no_smtp_desc')}</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => copyEmailsList(lastSendInfo.emails)}>
                    <Copy className="w-3.5 h-3.5 mr-1.5" /> {pt('copy_emails')}
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => openMailtoFallback(lastSendInfo.emails, lastSendInfo.subject, lastSendInfo.body)}>
                    <ExternalLink className="w-3.5 h-3.5 mr-1.5" /> {pt('open_mailto')}
                  </Button>
                </div>
              </div>
            )}
          </form>

          <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-4">
            <h3 className="text-lg font-bold text-slate-900">{pt('campaign_history')}</h3>
            {campaigns.length === 0 ? (
              <p className="text-sm text-slate-400 py-8 text-center">{pt('no_campaigns')}</p>
            ) : (
              <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
                {campaigns.map((camp) => (
                  <div key={camp.id} className="p-3.5 rounded-xl border border-slate-100 bg-slate-50/70 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-bold text-sm text-slate-900">{camp.subject}</p>
                      <span className="text-[11px] text-slate-400 shrink-0">{formatDateTime(camp.created_at)}</span>
                    </div>
                    <p className="text-xs text-slate-600 line-clamp-2">{camp.body}</p>
                    <div className="flex flex-wrap gap-2 pt-1 text-[11px] font-semibold">
                      <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">
                        Destinatarios: {camp.recipients_count}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700">
                        Emails: {camp.emails_sent}
                      </span>
                      {camp.coupon_code && (
                        <span className="px-2 py-0.5 rounded-full bg-orange-50 border border-orange-200 text-orange-700 font-mono">
                          {camp.coupon_code}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. CLIENTES REGISTRADOS */}
      {subTab === 'customers' && (
        <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row gap-3 justify-between">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                placeholder={pt('search_customers')}
                className="w-full pl-9 pr-4 py-2 border border-slate-200 rounded-xl text-sm text-slate-900"
              />
            </div>
            <div className="flex gap-1.5 bg-slate-100 p-1 rounded-xl w-fit">
              {[
                { id: 'all', label: pt('filter_all') },
                { id: 'opted', label: pt('filter_opted') },
                { id: 'registered', label: pt('filter_registered') },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setCustomerFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    customerFilter === f.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {filteredCustomers.length === 0 ? (
            <p className="text-center text-slate-400 py-10 text-sm">{pt('no_customers')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                    <th className="py-2.5 pr-4">{pt('col_customer')}</th>
                    <th className="py-2.5 pr-4">{pt('col_contact')}</th>
                    <th className="py-2.5 pr-4">{pt('col_consent')}</th>
                    <th className="py-2.5 pr-4 text-right">{pt('col_purchases')}</th>
                    <th className="py-2.5 text-right">{pt('col_spent')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredCustomers.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-4">
                        <p className="font-bold text-slate-900">{c.name || 'Cliente'}</p>
                        {c.address && <p className="text-xs text-slate-500">{c.address}</p>}
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-700 space-y-0.5">
                        {c.email && <p className="font-medium text-indigo-700">{c.email}</p>}
                        {c.phone && <p>{c.phone}</p>}
                      </td>
                      <td className="py-3 pr-4">
                        <div className="flex flex-wrap gap-1.5">
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            c.is_registered ? 'bg-slate-100 text-slate-700' : 'bg-slate-50 text-slate-400'
                          }`}>
                            {c.is_registered ? pt('registered_badge') : pt('unregistered_badge')}
                          </span>
                          {c.promo_consent && (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-700">
                              ✓ {pt('consent_promos')}
                            </span>
                          )}
                          {c.notify_consent && (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-100 text-blue-700">
                              ✓ {pt('consent_push')}
                            </span>
                          )}
                          {!c.promo_consent && !c.notify_consent && (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700">
                              {pt('consent_none')}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 pr-4 text-right font-black tabular-nums text-slate-900">
                        {c.purchase_count ?? 0}
                      </td>
                      <td className="py-3 text-right font-semibold tabular-nums text-slate-700">
                        {fmtAmount(c.total_spent ?? 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default AdminPromotions;
