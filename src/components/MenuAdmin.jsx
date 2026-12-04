import React, { useState, useEffect, useRef } from 'react';
import { Plus, Trash2, Edit2, ImagePlus, X, Camera } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { fetchAccessInfo } from '@/lib/subscription';
import { useSettings } from '@/contexts/SettingsContext';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';

const STORAGE_BUCKET = 'menu-images';

// ─── Image Upload Helper ───
const uploadImage = async (file, restaurantId) => {
  // Resize image to max 800x600 for performance
  const resized = await resizeImage(file, 800, 600);
  const ext = 'webp';
  const fileName = `${restaurantId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  const { data, error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(fileName, resized, {
      contentType: 'image/webp',
      upsert: false,
    });

  if (error) throw error;

  const { data: urlData } = supabase.storage
    .from(STORAGE_BUCKET)
    .getPublicUrl(data.path);

  return urlData.publicUrl;
};

const deleteImage = async (imageUrl) => {
  if (!imageUrl) return;
  try {
    // Extract path from URL: .../object/public/menu-images/RESTAURANT_ID/FILE.webp
    const parts = imageUrl.split(`/${STORAGE_BUCKET}/`);
    if (parts.length < 2) return;
    const path = parts[1];
    await supabase.storage.from(STORAGE_BUCKET).remove([path]);
  } catch (err) {
    console.warn('Could not delete old image:', err);
  }
};

const resizeImage = (file, maxW, maxH) => {
  return new Promise((resolve) => {
    const img = new Image();
    const reader = new FileReader();
    reader.onload = (e) => {
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let w = img.width, h = img.height;
        if (w > maxW) { h = (h * maxW) / w; w = maxW; }
        if (h > maxH) { w = (w * maxH) / h; h = maxH; }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob((blob) => resolve(blob), 'image/webp', 0.85);
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
};

// ─── Image Upload Component ───
const ImageUploader = ({ imageUrl, onUpload, onRemove, restaurantId, loading: parentLoading, locked, onLocked }) => {
  const fileRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const { toast } = useToast();
  const handleFile = async (file) => {
    if (locked) { onLocked?.(); return; }
    if (!file || !file.type.startsWith('image/')) return;
    setUploading(true);
    try {
      const url = await uploadImage(file, restaurantId);
      onUpload(url);
    } catch (err) {
      console.error('Upload error:', err);
      toast({
        variant: "destructive",
        title: "Error al subir imagen",
        description: err.message || String(err),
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
        <img src={imageUrl} alt="Producto" className="w-full h-full object-cover" />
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
          <p className="text-xs text-slate-500">Subiendo...</p>
        </div>
      ) : (
        <>
          <ImagePlus className="w-8 h-8 text-slate-400 mb-1" />
          <p className="text-xs text-slate-500">Agregar foto</p>
          <p className="text-[10px] text-slate-400">Click o arrastrar</p>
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
      toast({ variant: "destructive", title: t('error'), description: "No se pudo cargar el menú" });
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
      if (item?.image_url) deleteImage(item.image_url);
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
      toast({ variant: "destructive", title: t('error'), description: 'Completá todos los campos requeridos' });
      return;
    }

    setLoading(true);
    try {
      // Delete old image if it changed
      if (editingItem.image_url && editingItem.image_url !== editImageUrl) {
        deleteImage(editingItem.image_url);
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

      toast({ title: t('item_updated') || 'Item actualizado' });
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
    const cat = item.subcategory || 'Sin categoría';
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(item);
    return acc;
  }, {});

  const itemsWithPhotos = menuItems.filter(i => i.image_url).length;
  const totalItems = menuItems.length;

  return (
    <div className="bg-white rounded-2xl shadow-xl p-6 md:p-8">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h3 className="text-xl font-bold text-slate-900">{t('menu_items')}</h3>
          {totalItems > 0 && (
            <p className="text-xs text-slate-500 mt-1">
              {totalItems} items • {itemsWithPhotos} con foto
              {itemsWithPhotos < totalItems && (
                <span className="text-amber-600 ml-1">
                  • {totalItems - itemsWithPhotos} sin foto para tienda
                </span>
              )}
            </p>
          )}
        </div>
      </div>

      {/* ─── Add New Item Form ─── */}
      <form onSubmit={handleAddString} className="mb-8 border-b border-slate-100 pb-8">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          {/* Image */}
          <div className="md:col-span-3">
            <Label className="text-sm mb-2 block">Foto (opcional)</Label>
            <ImageUploader
              imageUrl={newItemImageUrl}
              onUpload={(url) => setNewItemImageUrl(url)}
              onRemove={() => {
                if (newItemImageUrl) deleteImage(newItemImageUrl);
                setNewItemImageUrl(null);
              }}
              restaurantId={restaurant.id}
              loading={loading}
              locked={photosLocked}
              onLocked={handlePhotoLocked}
            />
          </div>

          {/* Fields */}
          <div className="md:col-span-9">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>{t('item_name')}</Label>
                <input
                  value={newItemName}
                  onChange={(e) => setNewItemName(e.target.value)}
                  className="w-full px-4 py-2 border border-slate-300 rounded-lg text-slate-900"
                  placeholder="Ej: Hamburguesa Completa"
                />
              </div>
              <div className="space-y-1">
                <Label>{t('price')}</Label>
                <input
                  type="number"
                  step="0.01"
                  value={newItemPrice}
                  onChange={(e) => setNewItemPrice(e.target.value)}
                  className="w-full px-4 py-2 border border-slate-300 rounded-lg text-slate-900"
                  placeholder={t('item_price_placeholder')}
                />
              </div>
              <div className="space-y-1">
                <Label>{t('subcategory')}</Label>
                <input
                  value={newItemSubcategory}
                  onChange={(e) => setNewItemSubcategory(e.target.value)}
                  className="w-full px-4 py-2 border border-slate-300 rounded-lg text-slate-900"
                  placeholder="Ej: Bebidas, Masas"
                />
              </div>
              <div className="space-y-1">
                <Label>{t('assigned_to')}</Label>
                <select
                  value={newItemAssignedTo}
                  onChange={(e) => setNewItemAssignedTo(e.target.value)}
                  className="w-full px-4 py-2 border border-slate-300 rounded-lg text-slate-900"
                >
                  <option value="Cocina">{t('kitchen')}</option>
                  <option value="Mozos">{t('waiters')}</option>
                </select>
              </div>
              <div className="md:col-span-2 space-y-1">
                <Label>Descripción (para tienda)</Label>
                <input
                  value={newItemDescription}
                  onChange={(e) => setNewItemDescription(e.target.value)}
                  className="w-full px-4 py-2 border border-slate-300 rounded-lg text-slate-900"
                  placeholder="Ej: Con jamón, queso, huevo y papas fritas"
                />
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <Button type="submit" disabled={loading || !newItemName || !newItemPrice || !newItemSubcategory}>
                <Plus className="w-4 h-4 mr-2" /> {t('add')}
              </Button>
            </div>
          </div>
        </div>
      </form>

      {/* ─── Items List (grouped by category) ─── */}
      <div className="space-y-6">
        {Object.keys(groupedItems).length === 0 ? (
          <p className="text-slate-500 italic text-center py-8">{t('menu_empty')}</p>
        ) : (
          Object.entries(groupedItems).map(([category, items]) => (
            <div key={category}>
              <h4 className="text-sm font-bold text-slate-600 uppercase tracking-wide mb-2 px-1">
                {category} <span className="text-slate-400 font-normal">({items.length})</span>
              </h4>
              <div className="space-y-2">
                {items.map((item) => (
                  <div key={item.id} className="flex items-center gap-3 p-3 bg-slate-50 rounded-xl hover:bg-slate-100 transition-colors">
                    {/* Thumbnail */}
                    <div className="w-14 h-14 rounded-lg overflow-hidden flex-shrink-0 bg-slate-200">
                      {item.image_url ? (
                        <img src={item.image_url} alt={item.name} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <Camera className="w-5 h-5 text-slate-400" />
                        </div>
                      )}
                    </div>
                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-slate-900 truncate">{item.name}</p>
                      {item.description && (
                        <p className="text-xs text-slate-500 truncate">{item.description}</p>
                      )}
                      <p className="text-xs text-slate-400">
                        {item.assigned_to || 'N/A'}
                        {' • '}
                        {item.show_in_delivery !== false ? '✓Delivery' : '✗Delivery'}
                        {' • '}
                        {item.show_in_counter !== false ? '✓Mostrador' : '✗Mostrador'}
                      </p>
                    </div>
                    {/* Price + Actions */}
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <p className="font-bold text-slate-900 text-lg">${item.price?.toFixed(2)}</p>
                      <Button variant="ghost" size="icon" className="text-blue-500 hover:text-blue-700 hover:bg-blue-50" onClick={() => handleEdit(item)}>
                        <Edit2 className="w-5 h-5" />
                      </Button>
                      <Button variant="ghost" size="icon" className="text-red-500 hover:text-red-700 hover:bg-red-50" onClick={() => handleDelete(item.id)}>
                        <Trash2 className="w-5 h-5" />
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
            <DialogTitle className="text-xl font-semibold">{t('edit_menu_item') || 'Editar Item del Menú'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            {/* Image */}
            <div className="space-y-2">
              <Label className="text-sm font-semibold text-slate-700">Foto del producto</Label>
              <ImageUploader
                imageUrl={editImageUrl}
                onUpload={(url) => setEditImageUrl(url)}
                onRemove={() => setEditImageUrl(null)}
                restaurantId={restaurant.id}
                loading={loading}
                locked={photosLocked}
                onLocked={handlePhotoLocked}
              />
            </div>
            {/* Name */}
            <div className="space-y-2">
              <Label className="text-sm font-semibold text-slate-700">{t('item_name')}</Label>
              <input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-4 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                placeholder="Ej: Hamburguesa Completa"
              />
            </div>
            {/* Description */}
            <div className="space-y-2">
              <Label className="text-sm font-semibold text-slate-700">Descripción</Label>
              <p className="text-xs text-slate-500">Se muestra en la tienda online y menú QR</p>
              <textarea
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                className="w-full px-4 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                placeholder="Ej: Milanesa de ternera con jamón, queso, salsa y papas fritas"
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
                placeholder="Ej: Bebidas, Masas, Postres"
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
                <Label className="text-sm font-semibold text-slate-700">Delivery 🚗</Label>
                <select
                  value={editShowInDelivery ? 'si' : 'no'}
                  onChange={(e) => setEditShowInDelivery(e.target.value === 'si')}
                  className="w-full px-4 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                >
                  <option value="si">✓ Mostrar</option>
                  <option value="no">✗ Ocultar</option>
                </select>
              </div>
              <div className="space-y-2">
                <Label className="text-sm font-semibold text-slate-700">Mostrador 🏪</Label>
                <select
                  value={editShowInCounter ? 'si' : 'no'}
                  onChange={(e) => setEditShowInCounter(e.target.value === 'si')}
                  className="w-full px-4 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                >
                  <option value="si">✓ Mostrar</option>
                  <option value="no">✗ Ocultar</option>
                </select>
              </div>
            </div>
            {/* Prep time for delivery (Tarea 5) */}
            <div className="space-y-2">
              <Label className="text-sm font-semibold text-slate-700">⏱️ Tiempo de preparación (min)</Label>
              <input
                type="number"
                min="0"
                max="120"
                placeholder="ej: 30"
                value={editPrepTime}
                onChange={(e) => setEditPrepTime(e.target.value)}
                className="w-full px-4 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              />
              <p className="text-xs text-slate-400">Tiempo estimado para preparar este plato (opcional)</p>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={handleCancelEdit} disabled={loading}>
              {t('cancel') || 'Cancelar'}
            </Button>
            <Button
              onClick={handleSaveEdit}
              disabled={loading || !isFormValid()}
              className="bg-blue-600 hover:bg-blue-700 text-white font-semibold"
            >
              {loading ? 'Guardando...' : (t('save') || 'Guardar')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default MenuAdmin;
