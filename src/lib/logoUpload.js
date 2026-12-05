import { supabase } from '@/lib/customSupabaseClient';

// El logo se achica a un cuadrado de hasta 512 px (WebP) y se sube a R2 con la Edge Function
// `r2-media` (kind = "logo"). A diferencia de las fotos del menú, el logo se puede subir
// también durante la prueba gratis.
const MAX_LOGO_BYTES = 512 * 1024;
const MAX_ORIGINAL_BYTES = 15 * 1024 * 1024;
const LOGO_SIDE = 512;

export class LogoError extends Error {}

const TXT = {
  es: { notImage: 'El archivo no es una imagen.', tooBig: 'La imagen original pesa demasiado (máx. 15 MB).', cantShrink: 'No se pudo reducir el logo. Probá con otra imagen.', generic: 'No se pudo subir el logo. Probá de nuevo.' },
  en: { notImage: 'The file is not an image.', tooBig: 'The original image is too large (max 15 MB).', cantShrink: 'The logo could not be reduced. Try another image.', generic: 'The logo could not be uploaded. Please try again.' },
  pt: { notImage: 'O arquivo não é uma imagem.', tooBig: 'A imagem original é muito grande (máx. 15 MB).', cantShrink: 'Não foi possível reduzir o logo. Tente outra imagem.', generic: 'Não foi possível enviar o logo. Tente novamente.' },
};

const loadImage = (file) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('load')); };
  img.src = url;
});

const toWebp = (canvas, quality) => new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality));

// Recorte centrado a cuadrado + reducción hasta que entre en MAX_LOGO_BYTES
const shrinkLogo = async (file) => {
  const img = await loadImage(file);
  const side = Math.min(img.width, img.height);
  const sx = (img.width - side) / 2;
  const sy = (img.height - side) / 2;
  let size = Math.min(LOGO_SIDE, side);
  for (let attempt = 0; attempt < 6; attempt++) {
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    canvas.getContext('2d').drawImage(img, sx, sy, side, side, 0, 0, size, size);
    for (const q of [0.9, 0.75, 0.6]) {
      const blob = await toWebp(canvas, q);
      if (blob && blob.type === 'image/webp' && blob.size <= MAX_LOGO_BYTES) return blob;
    }
    size = Math.round(size * 0.75);
    if (size < 64) break;
  }
  return null;
};

export const uploadLogo = async (file, restaurantId, lang = 'es') => {
  const tx = TXT[lang] || TXT.es;
  if (!file.type.startsWith('image/')) throw new LogoError(tx.notImage);
  if (file.size > MAX_ORIGINAL_BYTES) throw new LogoError(tx.tooBig);
  let blob;
  try { blob = await shrinkLogo(file); } catch { throw new LogoError(tx.notImage); }
  if (!blob) throw new LogoError(tx.cantShrink);

  const form = new FormData();
  form.append('restaurant_id', restaurantId);
  form.append('kind', 'logo');
  form.append('file', blob, 'logo.webp');
  const { data, error } = await supabase.functions.invoke('r2-media', { body: form });
  if (error || !data?.url) throw new LogoError(tx.generic);
  return data.url;
};

export const deleteLogoFile = async (url, restaurantId) => {
  if (!url) return;
  try {
    await supabase.functions.invoke('r2-media', { body: { action: 'delete', restaurant_id: restaurantId, url } });
  } catch (e) {
    console.warn('No se pudo borrar el logo anterior:', e);
  }
};
