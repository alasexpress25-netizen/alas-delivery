import React, { useState, useEffect, useRef } from 'react';
import { Plus, Trash2, Edit2, ImagePlus, X, Camera, Search, UtensilsCrossed } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { fetchAccessInfo } from '@/lib/subscription';
import { useSettings } from '@/contexts/SettingsContext';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';

// Las fotos nuevas van a Cloudflare R2 (vía la Edge Function `r2-media`, que valida
// sesión, dueño del local y plan pago). Las fotos viejas siguen en Supabase Storage
// (bucket `menu-images`) y se siguen mostrando y borrando como antes.
const STORAGE_BUCKET = 'menu-images';
const R2_PUBLIC_URL = (import.meta.env.VITE_R2_PUBLIC_URL || 'https://pub-f83b182a697048e8a93d60916fc73d59.r2.dev').replace(/\/+$/, '');
const MAX_IMAGE_BYTES = 1024 * 1024;          // tope de la foto que se sube: 1 MB
const MAX_ORIGINAL_BYTES = 15 * 1024 * 1024;  // foto original: más que esto ni se intenta procesar

class UploadError extends Error {}

const UPLOAD_ERR_TXT = {
  es: { notImage: 'El archivo no es una imagen.', tooBigOriginal: 'La foto original pesa demasiado (máx. 15 MB).', cantShrink: 'No se pudo reducir la foto a menos de 1 MB. Probá con otra imagen.', locked: 'Las fotos se activan con tu suscripción.', generic: 'No se pudo subir la foto. Probá de nuevo.' },
  en: { notImage: 'The file is not an image.', tooBigOriginal: 'The original photo is too large (max 15 MB).', cantShrink: 'The photo could not be reduced below 1 MB. Try another image.', locked: 'Photos unlock with your subscription.', generic: 'The photo could not be uploaded. Please try again.' },
  pt: { notImage: 'O arquivo não é uma imagem.', tooBigOriginal: 'A foto original é muito grande (máx. 15 MB).', cantShrink: 'Não foi possível reduzir a foto para menos de 1 MB. Tente outra imagem.', locked: 'As fotos são ativadas com a sua assinatura.', generic: 'Não foi possível enviar a foto. Tente novamente.' },
};

// ─── Image Upload Helper ───
const uploadImage = async (file, restaurantId, lang = 'es') => {
  const tx = UPLOAD_ERR_TXT[lang] || UPLOAD_ERR_TXT.es;
  if (!file.type.startsWith('image/')) throw new UploadError(tx.notImage);
  if (file.size > MAX_ORIGINAL_BYTES) throw new UploadError(tx.tooBigOriginal);

  // Se achica a WebP y se baja calidad/tamaño hasta entrar en 1 MB (normalmente queda en 50–150 KB).
  const resized = await shrinkToLimit(file, MAX_IMAGE_BYTES);
  if (!resized) throw new UploadError(tx.cantShrink);

  const form = new FormData();
  form.append('restaurant_id', restaurantId);
  form.append('file', resized, 'foto.webp');
  const { data, error } = await supabase.functions.invoke('r2-media', { body: form });

  if (error) {
    let code = '';
    try { code = (await error.context?.json?.())?.error || ''; } catch { /* sin cuerpo */ }
    if (code === 'photos_locked') throw new UploadError(tx.locked);
    if (code === 'too_large') throw new UploadError(tx.cantShrink);
    throw new UploadError(tx.generic);
  }
  if (!data?.url) throw new UploadError(tx.generic);
  return data.url;
};

const deleteImage = async (imageUrl, restaurantId) => {
  if (!imageUrl) return;
  try {
    // Foto nueva (R2): la borra la Edge Function.
    if (imageUrl.startsWith(`${R2_PUBLIC_URL}/`)) {
      await supabase.functions.invoke('r2-media', {
        body: { action: 'delete', restaurant_id: restaurantId, url: imageUrl },
      });
      return;
    }
    // Foto vieja (Supabase Storage): .../object/public/menu-images/RESTAURANT_ID/FILE.webp
    const parts = imageUrl.split(`/${STORAGE_BUCKET}/`);
    if (parts.length < 2) return;
    await supabase.storage.from(STORAGE_BUCKET).remove([parts[1]]);
  } catch (err) {
    console.warn('Could not delete old image:', err);
  }
};

const loadImage = (file) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new UploadError('image')); };
  img.src = url;
});

const canvasToWebp = (canvas, quality) =>
  new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/webp', quality));

// Intenta 800x600 con calidad 0.85 y, si pesa más del límite, baja calidad y luego tamaño.
const shrinkToLimit = async (file, maxBytes) => {
  const img = await loadImage(file);
  const sizes = [[800, 600], [640, 480], [480, 360]];
  const qualities = [0.85, 0.7, 0.55, 0.4];
  for (const [maxW, maxH] of sizes) {
    let w = img.width, h = img.height;
    if (w > maxW) { h = (h * maxW) / w; w = maxW; }
    if (h > maxH) { w = (w * maxH) / h; h = maxH; }
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w));
    canvas.height = Math.max(1, Math.round(h));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const q of qualities) {
      const blob = await canvasToWebp(canvas, q);
      // Si el navegador no sabe exportar WebP devuelve PNG: no sirve.
      if (!blob || blob.type !== 'image/webp') return null;
      if (blob.size <= maxBytes) return blob;
    }
  }
  return null;
};

const MENU_TXT = {
  es: {
    uploadErrTitle: 'Error al subir imagen',
    productAlt: 'Producto',
    uploading: 'Subiendo...',
    addPhoto: 'Agregar foto',
    clickOrDrag: 'Click o arrastrar',
    loadErr: 'No se pudo cargar el menú',
    fillRequired: 'Completá todos los campos requeridos',
    itemUpdated: 'Item actualizado',
    uncategorized: 'Sin categoría',
    dishes: 'platos',
    withPhoto: 'con foto',
    categories: 'categorías',
    withoutPhoto: 'sin foto',
    addNewTitle: 'Agregar nuevo plato o bebida',
    photoOptional: 'Foto (opcional)',
    namePh: 'Ej: Hamburguesa Completa',
    subcatPh: 'Ej: Bebidas, Masas',
    descStoreLbl: 'Descripción (para tienda)',
    descPh: 'Ej: Con jamón, queso, huevo y papas fritas',
    searchPh: 'Buscar en el menú...',
    all: 'Todas',
    deliveryActive: 'Delivery activo',
    noDelivery: 'Sin delivery',
    counterActive: 'Mostrador',
    noCounter: 'Sin mostrador',
    editTitle: 'Editar Item del Menú',
    productPhoto: 'Foto del producto',
    descLbl: 'Descripción',
    descHint: 'Se muestra en la tienda online y menú QR',
    descEditPh: 'Ej: Milanesa de ternera con jamón, queso, salsa y papas fritas',
    subcatEditPh: 'Ej: Bebidas, Masas, Postres',
    deliveryToggleLbl: 'Delivery 🚗',
    counterToggleLbl: 'Mostrador 🏪',
    showOpt: '✓ Mostrar',
    hideOpt: '✗ Ocultar',
    prepTimeLbl: '⏱️ Tiempo de preparación (min)',
    prepTimePh: 'ej: 30',
    prepTimeHint: 'Tiempo estimado para preparar este plato (opcional)',
    saving: 'Guardando...',
  },
  pt: {
    uploadErrTitle: 'Erro ao enviar imagem',
    productAlt: 'Produto',
    uploading: 'Enviando...',
    addPhoto: 'Adicionar foto',
    clickOrDrag: 'Clique ou arraste',
    loadErr: 'Não foi possível carregar o cardápio',
    fillRequired: 'Preencha todos os campos obrigatórios',
    itemUpdated: 'Item atualizado',
    uncategorized: 'Sem categoria',
    dishes: 'pratos',
    withPhoto: 'com foto',
    categories: 'categorias',
    withoutPhoto: 'sem foto',
    addNewTitle: 'Adicionar novo prato ou bebida',
    photoOptional: 'Foto (opcional)',
    namePh: 'Ex: Hambúrguer Completo',
    subcatPh: 'Ex: Bebidas, Massas',
    descStoreLbl: 'Descrição (para a loja)',
    descPh: 'Ex: Com presunto, queijo, ovo e batata frita',
    searchPh: 'Buscar no cardápio...',
    all: 'Todas',
    deliveryActive: 'Delivery ativo',
    noDelivery: 'Sem delivery',
    counterActive: 'Balcão',
    noCounter: 'Sem balcão',
    editTitle: 'Editar Item do Cardápio',
    productPhoto: 'Foto do produto',
    descLbl: 'Descrição',
    descHint: 'Exibido na loja online e cardápio QR',
    descEditPh: 'Ex: Bife à parmegiana com presunto, queijo, molho e batata frita',
    subcatEditPh: 'Ex: Bebidas, Massas, Sobremesas',
    deliveryToggleLbl: 'Delivery 🚗',
    counterToggleLbl: 'Balcão 🏪',
    showOpt: '✓ Mostrar',
    hideOpt: '✗ Ocultar',
    prepTimeLbl: '⏱️ Tempo de preparo (min)',
    prepTimePh: 'ex: 30',
    prepTimeHint: 'Tempo estimado para preparar este prato (opcional)',
    saving: 'Salvando...',
  },
  en: {
    uploadErrTitle: 'Error uploading image',
    productAlt: 'Product',
    uploading: 'Uploading...',
    addPhoto: 'Add photo',
    clickOrDrag: 'Click or drag',
    loadErr: 'Could not load menu',
    fillRequired: 'Fill in all required fields',
    itemUpdated: 'Item updated',
    uncategorized: 'Uncategorized',
    dishes: 'items',
    withPhoto: 'with photo',
    categories: 'categories',
    withoutPhoto: 'no photo',
    addNewTitle: 'Add new dish or drink',
    photoOptional: 'Photo (optional)',
    namePh: 'e.g. Cheeseburger Deluxe',
    subcatPh: 'e.g. Drinks, Pasta',
    descStoreLbl: 'Description (for store)',
    descPh: 'e.g. With ham, cheese, egg and fries',
    searchPh: 'Search menu...',
    all: 'All',
    deliveryActive: 'Delivery on',
    noDelivery: 'No delivery',
    counterActive: 'Counter',
    noCounter: 'No counter',
    editTitle: 'Edit Menu Item',
    productPhoto: 'Product photo',
    descLbl: 'Description',
    descHint: 'Shown in the online store and QR menu',
    descEditPh: 'e.g. Crispy breaded steak with ham, cheese, sauce and fries',
    subcatEditPh: 'e.g. Drinks, Pasta, Desserts',
    deliveryToggleLbl: 'Delivery 🚗',
    counterToggleLbl: 'Counter 🏪',
    showOpt: '✓ Show',
    hideOpt: '✗ Hide',
    prepTimeLbl: '⏱️ Prep time (min)',
    prepTimePh: 'e.g. 30',
    prepTimeHint: 'Estimated time to prepare this dish (optional)',
    saving: 'Saving...',
  },
};

// ─── Image Upload Component ───
const ImageUploader = ({ imageUrl, onUpload, onRemove, restaurantId, loading: parentLoading, locked, onLocked, lang }) => {
  const fileRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const mt = MENU_TXT[lang] || MENU_TXT.es;

  const { toast } = useToast();
  const handleFile = async (file) => {
    if (locked) { onLocked?.(); return; }
    if (!file || !file.type.startsWith('image/')) return;
    setUploading(true);
    try {
      const url = await uploadImage(file, restaurantId, lang);
      onUpload(url);
    } catch (err) {
      console.error('Upload error:', err);
      toast({
        variant: "destructive",
        title: mt.uploadErrTitle,
        description: err instanceof UploadError ? err.message : (UPLOAD_ERR_TXT[lang] || UPLOAD_ERR_TXT.es).generic,
      });
    }
    setUploading(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  };

  if (imageUrl) {
    return (
      <div className="relative group w-full aspect-[4/3] rounded-lg overflow-hidden bg-slate-100">
        <img src={imageUrl} alt={mt.productAlt} className="w-full h-full object-cover" />
        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => (locked ? onLocked?.() : fileRef.current?.click())}
            className="p-2 bg-white/90 rounded-full hover:bg-white"
            disabled={uploading || parentLoading}
          >
            <Camera className="w-4 h-4 text-slate-700" />
          </button>
          <button
            type="button"
            onClick={onRemove}
            className="p-2 bg-red-500/90 rounded-full hover:bg-red-600"
            disabled={uploading || parentLoading}
          >
            <X className="w-4 h-4 text-white" />
          </button>
        </div>
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => handleFile(e.target.files[0])} />
      </div>
    );
  }

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
      onClick={() => !uploading && (locked ? onLocked?.() : fileRef.current?.click())}
      className={`w-full aspect-[4/3] border-2 border-dashed rounded-lg flex flex-col items-center justify-center cursor-pointer transition-colors
        ${dragOver ? 'border-blue-500 bg-blue-50' : 'border-slate-300 hover:border-blue-400 hover:bg-slate-50'}
        ${uploading ? 'opacity-50 pointer-events-none' : ''}`}
    >
      {uploading ? (
        <div className="text-center">
          <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
          <p className="text-xs text-slate-500">{mt.uploading}</p>
        </div>
      ) : (
        <>
          <ImagePlus className="w-8 h-8 text-slate-400 mb-1" />
          <p className="text-xs text-slate-500">{mt.addPhoto}</p>
          <p className="text-[10px] text-slate-400">{mt.clickOrDrag}</p>
        </>
      )}
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => handleFile(e.target.files[0])} />
    </div>
  );
};

// ─── Main Component ───
const PHOTO_LOCK_TXT = {
  es: { title: 'Las fotos se activan con tu suscripción', desc: 'Durante la prueba gratis no se pueden subir fotos.' },
  en: { title: 'Photos unlock with your subscription', desc: 'Photos cannot be uploaded during the free trial.' },
  pt: { title: 'As fotos são ativadas com a sua assinatura', desc: 'Durante o teste grátis não é possível enviar fotos.' },
};

const MenuAdmin = ({ restaurant, onGoSubscribe }) => {
  const { toast } = useToast();
  const { t, lang } = useSettings();
  const mt = MENU_TXT[lang] || MENU_TXT.es;
  // Fotos solo con suscripción paga. El bloqueo real está en las políticas de Storage;
  // aquí solo se avisa. Si falla la consulta no se bloquea en pantalla (el servidor decide).
  const [photosLocked, setPhotosLocked] = useState(false);
  useEffect(() => {
    let alive = true;
    if (!restaurant?.id) return undefined;
    fetchAccessInfo(supabase, restaurant.id)
      .then(({ state }) => { if (alive) setPhotosLocked(state !== 'paid'); })
      .catch(() => {});
    return () => { alive = false; };
  }, [restaurant?.id]);
  const handlePhotoLocked = () => {
    const tx = PHOTO_LOCK_TXT[lang] || PHOTO_LOCK_TXT.es;
    toast({ title: tx.title, description: tx.desc });
    onGoSubscribe?.();
  };
  const [menuItems, setMenuItems] = useState([]);
  const [newItemName, setNewItemName] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('');
  const [newItemSubcategory, setNewItemSubcategory] = useState('');
  const [newItemAssignedTo, setNewItemAssignedTo] = useState('Cocina');
  const [newItemDescription, setNewItemDescription] = useState('');
  const [newItemImageUrl, setNewItemImageUrl] = useState(null);
  const [loading, setLoading] = useState(false);
  
  // Edit state
  const [editingItem, setEditingItem] = useState(null);
  const [editName, setEditName] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editSubcategory, setEditSubcategory] = useState('');
  const [editAssignedTo, setEditAssignedTo] = useState('Cocina');
  const [editDescription, setEditDescription] = useState('');
  const [editImageUrl, setEditImageUrl] = useState(null);
  const [editShowInDelivery, setEditShowInDelivery] = useState(true);
  const [editPrepTime, setEditPrepTime] = useState('');
  const [editShowInCounter, setEditShowInCounter] = useState(true);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [menuSearch, setMenuSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');

  useEffect(() => {
    fetchMenuItems();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurant]);

  const fetchMenuItems = async () => {
    const { data, error } = await supabase
      .from('menu_items')
      .select('*')
      .eq('restaurant_id', restaurant.id)
      .order('subcategory')
      .order('name');
    
    if (error) {
      toast({ variant: "destructive", title: t('error'), description: mt.loadErr });
    } else {
      setMenuItems(data || []);
    }
  };

  const handleAddString = async (e) => {
    e.preventDefault();
    if (!newItemName || !newItemPrice || !newItemSubcategory || !newItemAssignedTo) return;

    setLoading(true);
    try {
      const { error } = await supabase
        .from('menu_items')
        .insert({
          name: newItemName,
          price: parseFloat(newItemPrice),
          subcategory: newItemSubcategory,
          assigned_to: newItemAssignedTo,
          category: newItemAssignedTo,
          description: newItemDescription || null,
          image_url: newItemImageUrl || null,
          show_in_delivery: true,
          show_in_counter: true,
          restaurant_id: restaurant.id
        });

      if (error) throw error;

      toast({ title: t('item_added') });
      setNewItemName('');
      setNewItemPrice('');
      setNewItemSubcategory('');
      setNewItemAssignedTo('Cocina');
      setNewItemDescription('');
      setNewItemImageUrl(null);
      fetchMenuItems();
    } catch (error) {
      toast({ variant: "destructive", title: t('error'), description: error.message });
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm(t('confirm_delete'))) return;
    const item = menuItems.find(i => i.id === id);
    try {
      const { error } = await supabase.from('menu_items').delete().eq('id', id);
      if (error) throw error;
      if (item?.image_url) deleteImage(item.image_url, restaurant.id);
      fetchMenuItems();
      toast({ title: t('item_deleted') });
    } catch (error) {
      toast({ variant: "destructive", title: t('error'), description: error.message });
    }
  };

  const handleEdit = (item) => {
    setEditingItem(item);
    setEditName(item.name);
    setEditPrice(item.price.toString());
    setEditSubcategory(item.subcategory || '');
    setEditDescription(item.description || '');
    setEditImageUrl(item.image_url || null);
    const currentAssignedTo = item.assigned_to || item.category || 'Cocina';
    const normalizedAssignedTo = currentAssignedTo.toLowerCase() === 'cocina' || currentAssignedTo.toLowerCase() === 'kitchen' ? 'Cocina' : 'Mozos';
    setEditAssignedTo(normalizedAssignedTo);
    setEditShowInDelivery(item.show_in_delivery !== false);
    setEditPrepTime(item.prep_time_minutes ? item.prep_time_minutes.toString() : '');
    setEditShowInCounter(item.show_in_counter !== false);
    setIsEditDialogOpen(true);
  };

  const isFormValid = () => {
    if (!editName || !editName.trim()) return false;
    if (!editPrice || !editPrice.trim() || isNaN(parseFloat(editPrice)) || parseFloat(editPrice) <= 0) return false;
    if (!editSubcategory || !editSubcategory.trim()) return false;
    if (!editAssignedTo || !['Cocina', 'Mozos'].includes(editAssignedTo)) return false;
    return true;
  };

  const handleSaveEdit = async () => {
    if (!isFormValid()) {
      toast({ variant: "destructive", title: t('error'), description: mt.fillRequired });
      return;
    }

    setLoading(true);
    try {
      // Delete old image if it changed
      if (editingItem.image_url && editingItem.image_url !== editImageUrl) {
        deleteImage(editingItem.image_url, restaurant.id);
      }

      const { error } = await supabase
        .from('menu_items')
        .update({
          name: editName.trim(),
          price: parseFloat(editPrice),
          subcategory: editSubcategory.trim(),
          assigned_to: editAssignedTo,
          category: editAssignedTo,
          description: editDescription.trim() || null,
          image_url: editImageUrl || null,
          show_in_delivery: editShowInDelivery,
          show_in_counter: editShowInCounter,
          prep_time_minutes: editPrepTime ? parseInt(editPrepTime) : null
        })
        .eq('id', editingItem.id);

      if (error) throw error;

      toast({ title: t('item_updated') || mt.itemUpdated });
      setIsEditDialogOpen(false);
      setEditingItem(null);
      fetchMenuItems();
    } catch (error) {
      toast({ variant: "destructive", title: t('error'), description: error.message });
    } finally {
      setLoading(false);
    }
  };

  const handleCancelEdit = () => {
    setIsEditDialogOpen(false);
    setEditingItem(null);
  };

  // Group items by subcategory
  const groupedItems = menuItems.reduce((acc, item) => {
    const cat = item.subcategory || mt.uncategorized;
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(item);
    return acc;
  }, {});

  const itemsWithPhotos = menuItems.filter(i => i.image_url).length;
  const totalItems = menuItems.length;

  const categories = Object.keys(groupedItems);
  const filteredGroupedEntries = Object.entries(groupedItems)
    .filter(([cat]) => selectedCategory === 'ALL' || cat === selectedCategory)
    .map(([cat, items]) => {
      const q = menuSearch.trim().toLowerCase();
      const filtered = q
        ? items.filter((i) =>
            (i.name || '').toLowerCase().includes(q) ||
            (i.description || '').toLowerCase().includes(q)
          )
        : items;
      return [cat, filtered];
    })
    .filter(([, items]) => items.length > 0);

  return (
    <div className="bg-white rounded-3xl border border-white/80 surface-satin p-5 sm:p-8 space-y-7">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-5">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-b from-orange-400 to-orange-600 text-white flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_4px_0_#9a3412]">
            <UtensilsCrossed className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-xl sm:text-2xl font-extrabold text-slate-900">{t('menu_items')}</h3>
            {totalItems > 0 && (
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {totalItems} {mt.dishes} · {itemsWithPhotos} {mt.withPhoto} · {categories.length} {mt.categories}
                {itemsWithPhotos < totalItems && (
                  <span className="text-amber-600 font-medium ml-1">
                    · {totalItems - itemsWithPhotos} {mt.withoutPhoto}
                  </span>
                )}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* ─── Add New Item Form ─── */}
      <form onSubmit={handleAddString} className="bg-slate-50/80 border border-slate-200/80 rounded-2xl p-4 sm:p-6">
        <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-4">{mt.addNewTitle}</p>
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
          {/* Image */}
          <div className="md:col-span-3">
            <Label className="text-xs font-semibold text-slate-600 mb-2 block">{mt.photoOptional}</Label>
            <ImageUploader
              imageUrl={newItemImageUrl}
              onUpload={(url) => setNewItemImageUrl(url)}
              onRemove={() => {
                if (newItemImageUrl) deleteImage(newItemImageUrl, restaurant.id);
                setNewItemImageUrl(null);
              }}
              restaurantId={restaurant.id}
              loading={loading}
              locked={photosLocked}
              onLocked={handlePhotoLocked}
              lang={lang}
            />
          </div>

          {/* Fields */}
          <div className="md:col-span-9">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-600">{t('item_name')}</Label>
                <input
                  value={newItemName}
                  onChange={(e) => setNewItemName(e.target.value)}
                  className="w-full h-10 px-3.5 border border-slate-200 bg-white rounded-xl text-sm text-slate-900 shadow-[inset_0_1px_2px_rgba(15,23,42,0.05)] focus:border-orange-500 focus:ring-4 focus:ring-orange-500/15 outline-none"
                  placeholder={mt.namePh}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-600">{t('price')}</Label>
                <input
                  type="number"
                  step="0.01"
                  value={newItemPrice}
                  onChange={(e) => setNewItemPrice(e.target.value)}
                  className="w-full h-10 px-3.5 border border-slate-200 bg-white rounded-xl text-sm font-mono tabular-nums text-slate-900 shadow-[inset_0_1px_2px_rgba(15,23,42,0.05)] focus:border-orange-500 focus:ring-4 focus:ring-orange-500/15 outline-none"
                  placeholder={t('item_price_placeholder')}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-600">{t('subcategory')}</Label>
                <input
                  value={newItemSubcategory}
                  onChange={(e) => setNewItemSubcategory(e.target.value)}
                  className="w-full h-10 px-3.5 border border-slate-200 bg-white rounded-xl text-sm text-slate-900 shadow-[inset_0_1px_2px_rgba(15,23,42,0.05)] focus:border-orange-500 focus:ring-4 focus:ring-orange-500/15 outline-none"
                  placeholder={mt.subcatPh}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-600">{t('assigned_to')}</Label>
                <select
                  value={newItemAssignedTo}
                  onChange={(e) => setNewItemAssignedTo(e.target.value)}
                  className="w-full h-10 px-3.5 border border-slate-200 bg-white rounded-xl text-sm text-slate-900 shadow-[inset_0_1px_2px_rgba(15,23,42,0.05)] focus:border-orange-500 focus:ring-4 focus:ring-orange-500/15 outline-none"
                >
                  <option value="Cocina">{t('kitchen')}</option>
                  <option value="Mozos">{t('waiters')}</option>
                </select>
              </div>
              <div className="md:col-span-2 space-y-1">
                <Label className="text-xs font-semibold text-slate-600">{mt.descStoreLbl}</Label>
                <input
                  value={newItemDescription}
                  onChange={(e) => setNewItemDescription(e.target.value)}
                  className="w-full h-10 px-3.5 border border-slate-200 bg-white rounded-xl text-sm text-slate-900 shadow-[inset_0_1px_2px_rgba(15,23,42,0.05)] focus:border-orange-500 focus:ring-4 focus:ring-orange-500/15 outline-none"
                  placeholder={mt.descPh}
                />
              </div>
            </div>
            <div className="mt-4 flex justify-end">
              <Button type="submit" disabled={loading || !newItemName || !newItemPrice || !newItemSubcategory} className="btn-3d-primary border-0 text-white px-6 rounded-xl">
                <Plus className="w-4 h-4 mr-2" /> {t('add')}
              </Button>
            </div>
          </div>
        </div>
      </form>

      {/* ─── Filter & Search Toolbar ─── */}
      {totalItems > 0 && (
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="relative sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={menuSearch}
              onChange={(e) => setMenuSearch(e.target.value)}
              placeholder={mt.searchPh}
              className="w-full h-10 pl-10 pr-8 rounded-xl border border-slate-200 bg-slate-50/70 text-sm text-slate-900 shadow-[inset_0_1px_2px_rgba(15,23,42,0.05)] focus:bg-white focus:border-orange-500 focus:ring-4 focus:ring-orange-500/15 outline-none"
            />
            {menuSearch && (
              <button type="button" onClick={() => setMenuSearch('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide pb-1 sm:pb-0">
            <button
              type="button"
              onClick={() => setSelectedCategory('ALL')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${selectedCategory === 'ALL' ? 'bg-slate-900 text-white shadow-[0_2px_0_#020617]' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
            >
              {mt.all} ({totalItems})
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${selectedCategory === cat ? 'bg-orange-600 text-white shadow-[0_2px_0_#9a3412]' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
              >
                {cat} ({groupedItems[cat].length})
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ─── Items List (grouped by category) ─── */}
      <div className="space-y-7">
        {filteredGroupedEntries.length === 0 ? (
          <p className="text-slate-500 italic text-center py-10">{t('menu_empty')}</p>
        ) : (
          filteredGroupedEntries.map(([category, items]) => (
            <div key={category} className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <h4 className="text-sm font-extrabold text-slate-800 tracking-tight flex items-center gap-2">
                  <span>{category}</span>
                  <span className="text-xs font-medium text-slate-400 tabular-nums">({items.length})</span>
                </h4>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className="group flex items-center gap-3.5 p-3.5 bg-white rounded-2xl border border-slate-200/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_2px_8px_-3px_rgba(15,23,42,0.08)] hover:border-orange-200 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.14)] transition-all"
                  >
                    {/* Thumbnail */}
                    <div className="w-20 h-20 rounded-2xl overflow-hidden flex-shrink-0 bg-gradient-to-br from-slate-100 to-slate-200 border border-slate-200/70">
                      {item.image_url ? (
                        <img src={item.image_url} alt={item.name} referrerPolicy="no-referrer" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200" />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center text-slate-400">
                          <Camera className="w-5 h-5" />
                        </div>
                      )}
                    </div>
                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-bold text-slate-900 truncate">{item.name}</p>
                        <p className="font-mono tabular-nums font-extrabold text-orange-600 text-base shrink-0">${item.price?.toFixed(2)}</p>
                      </div>
                      {item.description && (
                        <p className="text-xs text-slate-500 line-clamp-2 mt-0.5">{item.description}</p>
                      )}
                      <p className="text-[11px] text-slate-400 mt-1.5 truncate">
                        {(item.assigned_to || '').toLowerCase() === 'cocina' ? t('kitchen') : (item.assigned_to || '').toLowerCase() === 'mozos' ? t('waiters') : (item.assigned_to || 'N/A')}
                        {' · '}
                        {item.show_in_delivery !== false ? mt.deliveryActive : mt.noDelivery}
                        {' · '}
                        {item.show_in_counter !== false ? mt.counterActive : mt.noCounter}
                      </p>
                    </div>
                    {/* Actions */}
                    <div className="flex flex-col gap-1.5 flex-shrink-0">
                      <Button variant="outline" size="icon" className="h-8 w-8 text-sky-600 hover:text-sky-700 hover:bg-sky-50" onClick={() => handleEdit(item)}>
                        <Edit2 className="w-3.5 h-3.5" />
                      </Button>
                      <Button variant="outline" size="icon" className="h-8 w-8 text-rose-500 hover:text-rose-700 hover:bg-rose-50" onClick={() => handleDelete(item.id)}>
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>

      {/* ─── Edit Dialog ─── */}
      <Dialog open={isEditDialogOpen} onOpenChange={(open) => { if (!open) handleCancelEdit(); else setIsEditDialogOpen(open); }}>
        <DialogContent className="bg-white sm:max-w-[550px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-xl font-semibold">{t('edit_menu_item') || mt.editTitle}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            {/* Image */}
            <div className="space-y-2">
              <Label className="text-sm font-semibold text-slate-700">{mt.productPhoto}</Label>
              <ImageUploader
                imageUrl={editImageUrl}
                onUpload={(url) => setEditImageUrl(url)}
                onRemove={() => setEditImageUrl(null)}
                restaurantId={restaurant.id}
                loading={loading}
                locked={photosLocked}
                onLocked={handlePhotoLocked}
                lang={lang}
              />
            </div>
            {/* Name */}
            <div className="space-y-2">
              <Label className="text-sm font-semibold text-slate-700">{t('item_name')}</Label>
              <input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-4 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                placeholder={mt.namePh}
              />
            </div>
            {/* Description */}
            <div className="space-y-2">
              <Label className="text-sm font-semibold text-slate-700">{mt.descLbl}</Label>
              <p className="text-xs text-slate-500">{mt.descHint}</p>
              <textarea
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                className="w-full px-4 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                placeholder={mt.descEditPh}
                rows={2}
              />
            </div>
            {/* Price */}
            <div className="space-y-2">
              <Label className="text-sm font-semibold text-slate-700">{t('price')}</Label>
              <input
                type="number"
                step="0.01"
                value={editPrice}
                onChange={(e) => setEditPrice(e.target.value)}
                className="w-full px-4 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                placeholder="0.00"
              />
            </div>
            {/* Subcategory */}
            <div className="space-y-2">
              <Label className="text-sm font-semibold text-slate-700">{t('subcategory')}</Label>
              <input
                value={editSubcategory}
                onChange={(e) => setEditSubcategory(e.target.value)}
                className="w-full px-4 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                placeholder={mt.subcatEditPh}
              />
            </div>
            {/* Assigned To */}
            <div className="space-y-2">
              <Label className="text-sm font-semibold text-slate-700">{t('assigned_to')}</Label>
              <select
                value={editAssignedTo}
                onChange={(e) => setEditAssignedTo(e.target.value)}
                className="w-full px-4 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              >
                <option value="Cocina">{t('kitchen') || 'Cocina'}</option>
                <option value="Mozos">{t('waiters') || 'Mozos'}</option>
              </select>
            </div>
            {/* Visibility toggles */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label className="text-sm font-semibold text-slate-700">{mt.deliveryToggleLbl}</Label>
                <select
                  value={editShowInDelivery ? 'si' : 'no'}
                  onChange={(e) => setEditShowInDelivery(e.target.value === 'si')}
                  className="w-full px-4 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                >
                  <option value="si">{mt.showOpt}</option>
                  <option value="no">{mt.hideOpt}</option>
                </select>
              </div>
              <div className="space-y-2">
                <Label className="text-sm font-semibold text-slate-700">{mt.counterToggleLbl}</Label>
                <select
                  value={editShowInCounter ? 'si' : 'no'}
                  onChange={(e) => setEditShowInCounter(e.target.value === 'si')}
                  className="w-full px-4 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                >
                  <option value="si">{mt.showOpt}</option>
                  <option value="no">{mt.hideOpt}</option>
                </select>
              </div>
            </div>
            {/* Prep time for delivery (Tarea 5) */}
            <div className="space-y-2">
              <Label className="text-sm font-semibold text-slate-700">{mt.prepTimeLbl}</Label>
              <input
                type="number"
                min="0"
                max="120"
                placeholder={mt.prepTimePh}
                value={editPrepTime}
                onChange={(e) => setEditPrepTime(e.target.value)}
                className="w-full px-4 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              />
              <p className="text-xs text-slate-400">{mt.prepTimeHint}</p>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={handleCancelEdit} disabled={loading}>
              {t('cancel') || 'Cancelar'}
            </Button>
            <Button
              onClick={handleSaveEdit}
              disabled={loading || !isFormValid()}
              className="btn-3d-primary border-0 text-white font-semibold"
            >
              {loading ? mt.saving : (t('save') || 'Guardar')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default MenuAdmin;
