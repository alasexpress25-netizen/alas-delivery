import React, { useState, useEffect } from 'react';
import { Mail, Loader2, ShieldCheck, CheckCircle2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useSettings } from '@/contexts/SettingsContext';
import { useToast } from '@/components/ui/use-toast';
import { translations } from '@/lib/translations';

const ChangeAccountEmailDialog = ({ open, onOpenChange }) => {
  const { user, restaurant, requestEmailChange, confirmEmailChangeOtp, syncRestaurantEmail } = useAuth();
  const { lang } = useSettings();
  const { toast } = useToast();
  const t = translations[lang] || translations.es;

  const [newEmail, setNewEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const sessionEmail = user?.email || '';
  const restaurantEmail = restaurant?.email || '';
  const emailMismatch =
    sessionEmail &&
    restaurantEmail &&
    sessionEmail.toLowerCase() !== restaurantEmail.toLowerCase() &&
    !user?.app_metadata?.staff;

  useEffect(() => {
    if (!open) {
      setNewEmail('');
      setOtpCode('');
      setSentTo('');
      setErrorMsg('');
    }
  }, [open]);

  const handleSend = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    const clean = newEmail.trim().toLowerCase();
    setBusy(true);
    try {
      const { error } = await requestEmailChange(clean);
      if (error) {
        setErrorMsg(error.message || t.unexpected_error || 'Error');
        return;
      }
      setSentTo(clean);
      toast({
        title: t.change_email_title,
        description: t.change_email_sent,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyCode = async (e) => {
    e.preventDefault();
    if (!sentTo || otpCode.trim().length < 6) return;
    setErrorMsg('');
    setVerifying(true);
    try {
      const { error } = await confirmEmailChangeOtp(sentTo, otpCode.trim());
      if (error) {
        setErrorMsg(error.message || t.otp_invalid);
        return;
      }
      toast({
        title: t.change_email_title,
        description: t.change_email_success,
      });
      onOpenChange(false);
    } finally {
      setVerifying(false);
    }
  };

  const handleSyncSessionEmail = async () => {
    setSyncing(true);
    try {
      const { error } = await syncRestaurantEmail();
      if (error) {
        setErrorMsg(error.message || t.unexpected_error || 'Error');
        return;
      }
      toast({
        title: t.change_email_title,
        description: t.change_email_success,
      });
      onOpenChange(false);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-slate-900">
            <Mail className="w-5 h-5 text-blue-600" />
            {t.change_email_title}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="rounded-xl bg-blue-50 border border-blue-100 p-3 text-xs text-blue-800 flex items-start gap-2.5 leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <span>{t.change_email_desc}</span>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
            <p className="text-slate-500 font-medium">{t.change_email_current}</p>
            <p className="font-bold text-slate-900 break-all">{restaurantEmail || sessionEmail || '—'}</p>
          </div>

          {emailMismatch && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-2">
              <p className="text-xs text-amber-800">{t.change_email_sync_note}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={syncing}
                onClick={handleSyncSessionEmail}
                className="w-full border-amber-300 bg-white text-amber-900 hover:bg-amber-100 text-xs"
              >
                {syncing ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5 mr-1.5" />}
                {t.change_email_sync_btn}: {sessionEmail}
              </Button>
            </div>
          )}

          {!sentTo ? (
            <form onSubmit={handleSend} className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 mb-1.5 block">{t.change_email_new}</label>
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="negocio@mercadopago.com"
                  required
                  className="w-full px-3.5 py-2.5 border border-slate-200 bg-white rounded-xl text-sm text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
                />
              </div>

              {errorMsg && <p className="text-xs text-red-600 font-medium">{errorMsg}</p>}

              <Button type="submit" disabled={busy} className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold">
                {busy ? (
                  <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> {t.change_email_sending}</>
                ) : (
                  <><Mail className="w-4 h-4 mr-2" /> {t.change_email_send}</>
                )}
              </Button>
            </form>
          ) : (
            <form onSubmit={handleVerifyCode} className="space-y-3">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold break-all">{sentTo}</p>
                  <p className="mt-1 leading-relaxed">{t.change_email_sent}</p>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 mb-1.5 block">{t.change_email_code_label}</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="······"
                  className="w-full p-2.5 border border-slate-200 bg-slate-50 rounded-xl text-center font-mono text-xl tracking-[0.4em] text-slate-900 focus:bg-white focus:border-blue-500 outline-none"
                />
              </div>

              {errorMsg && <p className="text-xs text-red-600 font-medium">{errorMsg}</p>}

              <div className="flex gap-2">
                <Button type="button" variant="outline" className="flex-1" onClick={() => { setSentTo(''); setOtpCode(''); setErrorMsg(''); }}>
                  {t.back}
                </Button>
                <Button type="submit" disabled={verifying || otpCode.length < 6} className="flex-1 bg-slate-900 hover:bg-slate-800 text-white">
                  {verifying ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                  {t.change_email_verify_btn}
                </Button>
              </div>
            </form>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default ChangeAccountEmailDialog;
