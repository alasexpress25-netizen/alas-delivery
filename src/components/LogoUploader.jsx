import React, { useRef, useState } from 'react';
import { ImagePlus, Trash2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { useSettings } from '@/contexts/SettingsContext';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import RestaurantLogo from '@/components/RestaurantLogo';
import { uploadLogo, deleteLogoFile, LogoError } from '@/lib/logoUpload';

const TX = {
  es: { title: 'Logo del negocio', hint: 'Se muestra al lado del nombre en todos los paneles y en la tienda. Cuadrado, hasta 15 MB (se achica solo).', upload: 'Subir logo', change: 'Cambiar logo', remove: 'Quitar', saved: 'Logo actualizado', removed: 'Logo quitado', error: 'No se pudo guardar el logo' },
  en: { title: 'Business logo', hint: 'Shown next to the name in every panel and in the store. Square image, up to 15 MB (resized automatically).', upload: 'Upload logo', change: 'Change logo', remove: 'Remove', saved: 'Logo updated', removed: 'Logo removed', error: 'The logo could not be saved' },
  pt: { title: 'Logo do negócio', hint: 'Aparece ao lado do nome em todos os painéis e na loja. Imagem quadrada, até 15 MB (reduzida automaticamente).', upload: 'Enviar logo', change: 'Trocar logo', remove: 'Remover', saved: 'Logo atualizado', removed: 'Logo removido', error: 'Não foi possível salvar o logo' },
};

const LogoUploader = ({ restaurant }) => {
  const { toast } = useToast();
  const { lang } = useSettings();
  const { refreshRestaurant } = useAuth();
  const tx = TX[lang] || TX.es;
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);

  const saveUrl = async (url) => {
    const { error } = await supabase.from('restaurants').update({ logo_url: url }).eq('id', restaurant.id);
    if (error) throw error;
  };

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !restaurant?.id) return;
    setBusy(true);
    const oldUrl = restaurant.logo_url;
    try {
      const url = await uploadLogo(file, restaurant.id, lang);
      await saveUrl(url);
      if (oldUrl && oldUrl !== url) await deleteLogoFile(oldUrl, restaurant.id);
      await refreshRestaurant();
      toast({ title: tx.saved });
    } catch (err) {
      toast({ variant: 'destructive', title: tx.error, description: err instanceof LogoError ? err.message : undefined });
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    if (!restaurant?.logo_url) return;
    setBusy(true);
    try {
      const oldUrl = restaurant.logo_url;
      await saveUrl(null);
      await deleteLogoFile(oldUrl, restaurant.id);
      await refreshRestaurant();
      toast({ title: tx.removed });
    } catch {
      toast({ variant: 'destructive', title: tx.error });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <label className="text-xs font-semibold text-slate-500 uppercase">{tx.title}</label>
      <div className="flex items-center gap-4 bg-slate-50 rounded-xl p-3">
        <RestaurantLogo logoUrl={restaurant?.logo_url} name={restaurant?.name} className="w-16 h-16" textClass="text-2xl" />
        <div className="flex-1 min-w-0">
          <p className="text-xs text-slate-500 mb-2">{tx.hint}</p>
          <div className="flex flex-wrap gap-2">
            <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={handleFile} />
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => inputRef.current?.click()}>
              {busy ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <ImagePlus className="w-4 h-4 mr-1" />}
              {restaurant?.logo_url ? tx.change : tx.upload}
            </Button>
            {restaurant?.logo_url && (
              <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={handleRemove} className="text-red-500 hover:text-red-600">
                <Trash2 className="w-4 h-4 mr-1" />{tx.remove}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default LogoUploader;
