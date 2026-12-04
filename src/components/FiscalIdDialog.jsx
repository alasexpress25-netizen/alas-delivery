import React, { useState } from 'react';
import { FileText, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { useSettings } from '@/contexts/SettingsContext';
import { supabase } from '@/lib/customSupabaseClient';
import { formatCnpj, formatCuit, isValidCnpj, isValidCuit, normalizeCnpj, normalizeCuit } from '@/lib/fiscalId';

// CNPJ (Brasil) / CUIT (Argentina) opcionales. Solo se guardan; no dan ni quitan acceso (D6).
const FiscalIdDialog = ({ restaurant }) => {
  const { t } = useSettings();
  const { toast } = useToast();
  const country = restaurant?.country;
  const showCnpj = country !== 'AR';
  const showCuit = country !== 'BR';

  const [open, setOpen] = useState(false);
  const [cnpj, setCnpj] = useState(restaurant?.cnpj ? formatCnpj(restaurant.cnpj) : '');
  const [cuit, setCuit] = useState(restaurant?.cuit ? formatCuit(restaurant.cuit) : '');
  const [errCnpj, setErrCnpj] = useState('');
  const [errCuit, setErrCuit] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!restaurant?.id || busy) return;
    const nCnpj = showCnpj ? normalizeCnpj(cnpj) : null;
    const nCuit = showCuit ? normalizeCuit(cuit) : null;
    const badCnpj = showCnpj && nCnpj && !isValidCnpj(nCnpj);
    const badCuit = showCuit && nCuit && !isValidCuit(nCuit);
    setErrCnpj(badCnpj ? t('fiscal_cnpj_invalid') : '');
    setErrCuit(badCuit ? t('fiscal_cuit_invalid') : '');
    if (badCnpj || badCuit) return;

    const payload = {};
    if (showCnpj) payload.cnpj = nCnpj || null;
    if (showCuit) payload.cuit = nCuit || null;

    setBusy(true);
    try {
      const { error } = await supabase.from('restaurants').update(payload).eq('id', restaurant.id);
      if (error) throw error;
      if (showCnpj) setCnpj(nCnpj ? formatCnpj(nCnpj) : '');
      if (showCuit) setCuit(nCuit ? formatCuit(nCuit) : '');
      toast({ title: t('fiscal_saved') });
      setOpen(false);
    } catch (err) {
      toast({ variant: 'destructive', title: t('error'), description: err.message });
    } finally {
      setBusy(false);
    }
  };

  const inputCls = 'w-full p-2 border rounded-lg bg-white text-slate-900 uppercase';

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="justify-start sm:justify-center gap-2 w-full sm:w-auto">
          <FileText className="w-4 h-4" />
          <span>{t('fiscal_button')}</span>
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="text-slate-900">{t('fiscal_title')}</DialogTitle>
        </DialogHeader>
        <div className="py-4 space-y-4">
          <p className="text-sm text-slate-500">{t('fiscal_hint')}</p>
          {showCnpj && (
            <div>
              <label className="text-sm font-medium mb-2 block text-slate-700">{t('fiscal_cnpj_label')}</label>
              <input
                type="text" name="restaurant-cnpj" autoComplete="off" spellCheck={false} maxLength={18}
                value={cnpj} onChange={(e) => { setCnpj(e.target.value); setErrCnpj(''); }}
                placeholder="00.000.000/0000-00" className={inputCls}
              />
              {errCnpj && <p className="text-xs text-red-600 mt-1">{errCnpj}</p>}
            </div>
          )}
          {showCuit && (
            <div>
              <label className="text-sm font-medium mb-2 block text-slate-700">{t('fiscal_cuit_label')}</label>
              <input
                type="text" name="restaurant-cuit" autoComplete="off" inputMode="numeric" spellCheck={false} maxLength={13}
                value={cuit} onChange={(e) => { setCuit(e.target.value); setErrCuit(''); }}
                placeholder="20-12345678-6" className={inputCls}
              />
              {errCuit && <p className="text-xs text-red-600 mt-1">{errCuit}</p>}
            </div>
          )}
        </div>
        <Button onClick={save} disabled={busy} className="w-full">
          <Check className="w-4 h-4 mr-2" /> {t('save')}
        </Button>
      </DialogContent>
    </Dialog>
  );
};

export default FiscalIdDialog;
