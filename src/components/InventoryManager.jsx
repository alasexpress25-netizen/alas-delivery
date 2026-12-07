import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { reconnectHandler, useReconnectRefresh } from '@/hooks/useReconnectRefresh';
import { Loader2, Plus, Trash2, Pencil, AlertTriangle, Package, Truck, History, Search, ChefHat } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { useInvT } from '@/lib/inventoryI18n';
import RecipeManager from '@/components/RecipeManager';

// Módulo Inventario. El dueño administra productos y proveedores; dueño, cajero y mozo registran movimientos.
// El stock solo cambia con register_stock_entry (función atómica en la base): aquí nunca se escribe stock_quantity.
const TYPES = ['purchase', 'withdrawal', 'adjustment_in', 'adjustment_out'];
const num = (v) => (v === '' || v == null ? 0 : Number(v));
const fmt = (n) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 3 });
const money = (n) => Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const today = () => new Date().toLocaleDateString('en-CA');
const EMPTY_P = { name: '', sku: '', category: '', unit_label: 'unidad', price: '', cost_price: '', min_stock: '', supplier_id: '' };
const EMPTY_S = { name: '', contact_name: '', phone: '', email: '', address: '', notes: '' };

const InventoryManager = ({ restaurant, role = 'owner' }) => {
  const { toast } = useToast();
  const tr = useInvT();
  const isOwner = role === 'owner';
  const rid = restaurant?.id;
  const [tab, setTab] = useState('stock');
  const [products, setProducts] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [showAutoDeductions, setShowAutoDeductions] = useState(true);
  const [pForm, setPForm] = useState(null);   // { id?, ...campos }
  const [sForm, setSForm] = useState(null);
  const [busy, setBusy] = useState(false);

  // Formulario de movimiento
  const [open, setOpen] = useState(false);
  const [mType, setMType] = useState('purchase');
  const [mSupplier, setMSupplier] = useState('');
  const [mDate, setMDate] = useState(today());
  const [mReason, setMReason] = useState('');
  const [mNotes, setMNotes] = useState('');
  const [lines, setLines] = useState([{ product_id: '', qty: '', unit_cost: '' }]);

  const fail = useCallback((err) => {
    toast({ variant: 'destructive', title: tr('error'), description: err?.message || String(err) });
  }, [toast, tr]);

  const load = useCallback(async () => {
    if (!rid) return;
    const [p, s, e] = await Promise.all([
      supabase.from('inventory_products').select('*').eq('restaurant_id', rid).order('name'),
      supabase.from('suppliers').select('*').eq('restaurant_id', rid).order('name'),
      supabase.from('stock_entries').select('*').eq('restaurant_id', rid).order('created_at', { ascending: false }).limit(100),
    ]);
    for (const r of [p, s, e]) if (r.error) fail(r.error);
    setProducts(p.data || []); setSuppliers(s.data || []); setEntries(e.data || []);
    setLoading(false);
  }, [rid, fail]);

  useEffect(() => { load(); }, [load]);
  useReconnectRefresh(load);

  useEffect(() => {
    if (!rid) return undefined;
    const ch = supabase.channel(`inventory_${rid}_${role}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_products', filter: `restaurant_id=eq.${rid}` }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_entries', filter: `restaurant_id=eq.${rid}` }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'suppliers', filter: `restaurant_id=eq.${rid}` }, load)
      .subscribe(reconnectHandler(load));
    return () => { supabase.removeChannel(ch); };
  }, [rid, role, load]);

  const supplierName = useCallback((id) => suppliers.find((s) => s.id === id)?.name || '', [suppliers]);
  const isLow = (p) => p.is_active && num(p.stock_quantity) <= num(p.min_stock);
  const lowCount = useMemo(() => products.filter(isLow).length, [products]);
  const activeProducts = useMemo(() => products.filter((p) => p.is_active), [products]);

  const shown = useMemo(() => {
    const k = q.trim().toLowerCase();
    return products.filter((p) => (showInactive || p.is_active)
      && (!onlyLow || isLow(p))
      && (!k || `${p.name} ${p.sku || ''} ${p.category || ''}`.toLowerCase().includes(k)));
  }, [products, q, onlyLow, showInactive]);

  // ---- Productos (dueño) ----
  const saveProduct = async () => {
    const f = pForm;
    if (!f.name.trim()) return;
    const row = {
      name: f.name.trim(), sku: f.sku.trim() || null, category: f.category.trim() || null,
      unit_label: f.unit_label.trim() || 'unidad', price: num(f.price), cost_price: num(f.cost_price),
      min_stock: num(f.min_stock), supplier_id: f.supplier_id || null,
    };
    setBusy(true);
    const { error } = f.id
      ? await supabase.from('inventory_products').update({ ...row, updated_at: new Date().toISOString() }).eq('id', f.id).eq('restaurant_id', rid)
      : await supabase.from('inventory_products').insert({ ...row, restaurant_id: rid });
    setBusy(false);
    if (error) return fail(error);
    setPForm(null); toast({ title: tr('saved') }); load();
  };
  const toggleProduct = async (p) => {
    const { error } = await supabase.from('inventory_products').update({ is_active: !p.is_active }).eq('id', p.id).eq('restaurant_id', rid);
    if (error) return fail(error); load();
  };

  // ---- Proveedores (dueño) ----
  const saveSupplier = async () => {
    const f = sForm;
    if (!f.name.trim()) return;
    const row = Object.fromEntries(Object.entries(f).filter(([k]) => k !== 'id').map(([k, v]) => [k, v.trim() || null]));
    row.name = f.name.trim();
    setBusy(true);
    const { error } = f.id
      ? await supabase.from('suppliers').update({ ...row, updated_at: new Date().toISOString() }).eq('id', f.id).eq('restaurant_id', rid)
      : await supabase.from('suppliers').insert({ ...row, restaurant_id: rid });
    setBusy(false);
    if (error) return fail(error);
    setSForm(null); toast({ title: tr('saved') }); load();
  };
  const deleteSupplier = async (s) => {
    if (!window.confirm(tr('confirm_delete_supplier'))) return;
    const { error } = await supabase.from('suppliers').delete().eq('id', s.id).eq('restaurant_id', rid);
    if (error) return fail(error); load();
  };

  // ---- Movimientos (todos) ----
  const setLine = (i, patch) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const pickProduct = (i, id) => {
    const p = products.find((x) => x.id === id);
    setLine(i, { product_id: id, unit_cost: mType === 'purchase' && p?.cost_price ? String(p.cost_price) : lines[i].unit_cost });
  };
  const total = lines.reduce((a, l) => a + num(l.qty) * num(l.unit_cost), 0);

  const submitMovement = async () => {
    const valid = lines.filter((l) => l.product_id && num(l.qty) > 0);
    if (!valid.length) return toast({ variant: 'destructive', title: tr('error'), description: tr('need_lines') });
    if (mType !== 'purchase' && !mReason.trim()) return toast({ variant: 'destructive', title: tr('error'), description: tr('need_reason') });
    setBusy(true);
    const { error } = await supabase.rpc('register_stock_entry', {
      p_type: mType,
      p_supplier_id: mType === 'purchase' && mSupplier ? mSupplier : null,
      p_items: valid.map((l) => ({ product_id: l.product_id, qty: num(l.qty), unit_cost: mType === 'purchase' ? num(l.unit_cost) : 0 })),
      p_notes: mNotes.trim() || null,
      p_reason: mType === 'purchase' ? null : mReason.trim(),
      p_entry_date: mDate,
    });
    setBusy(false);
    if (error) {
      const msg = /stock insuficiente/i.test(error.message) ? `${tr('insufficient')}: ${error.message.split(':').slice(1).join(':').trim()}` : error.message;
      return fail({ message: msg });
    }
    if (mType === 'purchase') {
      const raised = valid
        .map((l) => {
          const p = products.find((x) => x.id === l.product_id);
          const prev = num(p?.cost_price);
          const next = num(l.unit_cost);
          return prev > 0 && next > prev * 1.001 ? `${p.name} (${money(prev)} → ${money(next)})` : null;
        })
        .filter(Boolean);
      if (raised.length > 0) {
        toast({ title: `⚠️ ${tr('cost_increase_toast')}`, description: raised.join(', ') });
      }
    }
    toast({ title: tr('registered') });
    setOpen(false); setMReason(''); setMNotes(''); setMSupplier(''); setMDate(today());
    setLines([{ product_id: '', qty: '', unit_cost: '' }]);
    load();
  };

  const roleLabel = (r) => tr(`role_${r}`) || r;
  const field = 'w-full p-2 border rounded-lg bg-white text-slate-900 text-sm';
  const lbl = 'text-xs font-bold text-slate-500 uppercase';

  if (loading) return <div className="p-10 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-slate-400" /></div>;

  const SubTab = ({ id, icon: Icon, label, badge }) => (
    <button onClick={() => setTab(id)} className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${tab === id ? 'bg-orange-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-100'}`}>
      <Icon className="w-4 h-4" />{label}
      {badge > 0 && <span className="bg-red-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-bold">{badge}</span>}
    </button>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <div className="flex flex-wrap gap-2">
          <SubTab id="stock" icon={Package} label={tr('stock')} badge={lowCount} />
          <SubTab id="recipes" icon={ChefHat} label={tr('recipes')} />
          <SubTab id="movements" icon={History} label={tr('movements')} />
          <SubTab id="suppliers" icon={Truck} label={tr('suppliers')} />
        </div>
        <Button onClick={() => setOpen(true)} className="bg-orange-600 hover:bg-orange-700 text-white"><Plus className="w-4 h-4 mr-1" />{tr('new_movement')}</Button>
      </div>

      {/* Formulario de movimiento */}
      {open && (
        <div className="bg-white rounded-xl shadow-sm border p-4 space-y-3">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div><label className={lbl}>{tr('type')}</label>
              <select className={field} value={mType} onChange={(e) => setMType(e.target.value)}>{TYPES.map((x) => <option key={x} value={x}>{tr(x)}</option>)}</select></div>
            <div><label className={lbl}>{tr('date')}</label><input type="date" className={field} value={mDate} onChange={(e) => setMDate(e.target.value)} /></div>
            {mType === 'purchase' ? (
              <div className="col-span-2"><label className={lbl}>{tr('supplier')}</label>
                <select className={field} value={mSupplier} onChange={(e) => setMSupplier(e.target.value)}>
                  <option value="">{tr('no_supplier')}</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select></div>
            ) : (
              <div className="col-span-2"><label className={lbl}>{tr('reason')}</label><input className={field} value={mReason} placeholder={tr('reason_ph')} onChange={(e) => setMReason(e.target.value)} /></div>
            )}
          </div>
          <div className="space-y-2">
            {lines.map((l, i) => (
              <div key={i} className="grid grid-cols-12 gap-2 items-end">
                <div className={mType === 'purchase' ? 'col-span-12 sm:col-span-6' : 'col-span-9 sm:col-span-9'}>
                  <select className={field} value={l.product_id} onChange={(e) => pickProduct(i, e.target.value)}>
                    <option value="">{tr('pick_product')}</option>
                    {activeProducts.map((p) => <option key={p.id} value={p.id}>{p.name} ({fmt(p.stock_quantity)} {p.unit_label})</option>)}
                  </select></div>
                <div className={mType === 'purchase' ? 'col-span-5 sm:col-span-2' : 'col-span-2 sm:col-span-2'}>
                  <input type="number" min="0" step="any" inputMode="decimal" className={field} placeholder={tr('qty')} value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></div>
                {mType === 'purchase' && (
                  <div className="col-span-5 sm:col-span-3">
                    <input type="number" min="0" step="any" inputMode="decimal" className={field} placeholder={tr('unit_cost')} value={l.unit_cost} onChange={(e) => setLine(i, { unit_cost: e.target.value })} /></div>
                )}
                <div className="col-span-2 sm:col-span-1 flex justify-end">
                  {lines.length > 1 && <Button variant="ghost" size="icon" title={tr('remove_line')} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 className="w-4 h-4 text-red-500" /></Button>}
                </div>
              </div>
            ))}
            <Button variant="outline" size="sm" onClick={() => setLines((ls) => [...ls, { product_id: '', qty: '', unit_cost: '' }])}><Plus className="w-4 h-4 mr-1" />{tr('add_line')}</Button>
          </div>
          <div><label className={lbl}>{tr('notes')}</label><input className={field} value={mNotes} onChange={(e) => setMNotes(e.target.value)} /></div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-slate-600">{mType === 'purchase' && <>{tr('total')}: <b>{money(total)}</b></>}</span>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setOpen(false)}>{tr('cancel')}</Button>
              <Button disabled={busy} onClick={submitMovement} className="bg-slate-900 text-white hover:bg-slate-800">{busy && <Loader2 className="w-4 h-4 animate-spin mr-1" />}{tr('register')}</Button>
            </div>
          </div>
        </div>
      )}

      {/* STOCK */}
      {tab === 'stock' && (
        <div className="space-y-3">
          {lowCount > 0 && (
            <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg p-3 text-sm">
              <AlertTriangle className="w-4 h-4 shrink-0" /><span><b>{lowCount}</b> {tr('low_alert')}</span>
            </div>
          )}
          <div className="flex flex-wrap gap-2 items-center">
            <div className="relative flex-1 min-w-[180px]"><Search className="w-4 h-4 absolute left-2.5 top-2.5 text-slate-400" />
              <Input className="pl-8" placeholder={tr('search')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
            <label className="flex items-center gap-1.5 text-sm text-slate-600"><input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} />{tr('only_low')}</label>
            {isOwner && <label className="flex items-center gap-1.5 text-sm text-slate-600"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />{tr('show_inactive')}</label>}
            {isOwner && <Button onClick={() => setPForm({ ...EMPTY_P })}><Plus className="w-4 h-4 mr-1" />{tr('add_product')}</Button>}
          </div>

          {pForm && (
            <div className="bg-white rounded-xl shadow-sm border p-4 space-y-3">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="col-span-2"><label className={lbl}>{tr('name')}</label><input className={field} value={pForm.name} onChange={(e) => setPForm({ ...pForm, name: e.target.value })} /></div>
                <div><label className={lbl}>{tr('sku')}</label><input className={field} value={pForm.sku} onChange={(e) => setPForm({ ...pForm, sku: e.target.value })} /></div>
                <div><label className={lbl}>{tr('category')}</label><input className={field} value={pForm.category} onChange={(e) => setPForm({ ...pForm, category: e.target.value })} /></div>
                <div><label className={lbl}>{tr('unit')}</label><input className={field} value={pForm.unit_label} onChange={(e) => setPForm({ ...pForm, unit_label: e.target.value })} /></div>
                <div><label className={lbl}>{tr('price')}</label><input type="number" min="0" step="any" className={field} value={pForm.price} onChange={(e) => setPForm({ ...pForm, price: e.target.value })} /></div>
                <div><label className={lbl}>{tr('cost')}</label><input type="number" min="0" step="any" className={field} value={pForm.cost_price} onChange={(e) => setPForm({ ...pForm, cost_price: e.target.value })} /></div>
                <div><label className={lbl}>{tr('min_stock')}</label><input type="number" min="0" step="any" className={field} value={pForm.min_stock} onChange={(e) => setPForm({ ...pForm, min_stock: e.target.value })} /></div>
                <div className="col-span-2"><label className={lbl}>{tr('supplier')}</label>
                  <select className={field} value={pForm.supplier_id || ''} onChange={(e) => setPForm({ ...pForm, supplier_id: e.target.value })}>
                    <option value="">{tr('no_supplier')}</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select></div>
              </div>
              {!pForm.id && <p className="text-xs text-slate-500">{tr('initial_hint')}</p>}
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setPForm(null)}>{tr('cancel')}</Button>
                <Button disabled={busy || !pForm.name.trim()} onClick={saveProduct}>{tr('save')}</Button>
              </div>
            </div>
          )}

          {shown.length === 0 ? <p className="text-center text-slate-500 py-8">{tr('no_products')}</p> : (
            <div className="bg-white rounded-xl shadow-sm border divide-y">
              {shown.map((p) => {
                const out = num(p.stock_quantity) <= 0;
                return (
                  <div key={p.id} className={`p-3 flex flex-wrap items-center gap-3 ${p.is_active ? '' : 'opacity-50'}`}>
                    <div className="flex-1 min-w-[160px]">
                      <p className="font-semibold text-slate-900">{p.name} {!p.is_active && <span className="text-xs text-slate-500">({tr('inactive')})</span>}</p>
                      <p className="text-xs text-slate-500">{[p.sku, p.category, supplierName(p.supplier_id)].filter(Boolean).join(' · ')}</p>
                    </div>
                    <div className="text-right">
                      <p className={`font-bold ${isLow(p) ? 'text-red-600' : 'text-slate-900'}`}>{fmt(p.stock_quantity)} <span className="text-xs font-normal text-slate-500">{p.unit_label}</span></p>
                      <p className="text-[11px] text-slate-400">{tr('min_stock')}: {fmt(p.min_stock)}</p>
                    </div>
                    {isLow(p) && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700">{out ? tr('out_of_stock') : tr('low_stock')}</span>}
                    {isOwner && (
                      <div className="flex gap-1">
                        <Button variant="ghost" size="icon" title={tr('edit')} onClick={() => setPForm({ id: p.id, name: p.name, sku: p.sku || '', category: p.category || '', unit_label: p.unit_label || 'unidad', price: p.price ?? '', cost_price: p.cost_price ?? '', min_stock: p.min_stock ?? '', supplier_id: p.supplier_id || '' })}><Pencil className="w-4 h-4" /></Button>
                        <Button variant="ghost" size="sm" onClick={() => toggleProduct(p)}>{p.is_active ? tr('deactivate') : tr('reactivate')}</Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* RECETAS */}
      {tab === 'recipes' && (
        <RecipeManager restaurant={restaurant} products={products} entries={entries} isOwner={isOwner} />
      )}

      {/* MOVIMIENTOS */}
      {tab === 'movements' && (() => {
        const shownEntries = showAutoDeductions ? entries : entries.filter((e) => e.entry_type !== 'recipe_sale');
        return (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {!isOwner ? <p className="text-xs text-slate-500">{tr('only_mine')}</p> : <span />}
              <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                <input type="checkbox" checked={showAutoDeductions} onChange={(e) => setShowAutoDeductions(e.target.checked)} />
                {tr('show_auto_deductions')}
              </label>
            </div>
            {shownEntries.length === 0 ? <p className="text-center text-slate-500 py-8">{tr('no_movements')}</p> : (
              <div className="bg-white rounded-xl shadow-sm border divide-y">
                {shownEntries.map((e) => {
                  const isOut = e.entry_type.endsWith('out') || e.entry_type === 'withdrawal' || e.entry_type === 'recipe_sale';
                  return (
                    <div key={e.id} className="p-3 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${e.entry_type === 'purchase' || e.entry_type === 'adjustment_in' ? 'bg-green-100 text-green-700' : e.entry_type === 'recipe_sale' ? 'bg-indigo-100 text-indigo-700' : 'bg-red-100 text-red-700'}`}>{tr(e.entry_type)}</span>
                          {e.order_label && <span className="text-xs font-semibold text-slate-700">{e.order_label}</span>}
                        </div>
                        <span className="text-xs text-slate-500">{e.entry_date} · {new Date(e.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                      <ul className="text-sm text-slate-800">
                        {(e.items || []).map((it, i) => (
                          <li key={i}>
                            {it.name}: <b>{isOut ? '−' : '+'}{fmt(it.qty)}</b> {it.unit}{' '}
                            <span className="text-slate-400">({tr('before')} {fmt(it.stock_before)} → {tr('after')} {fmt(it.stock_after)})</span>
                            {Number(it.shortfall) > 0 && (
                              <span className="ml-1.5 text-xs font-semibold text-amber-700">({tr('shortfall_note')}: {fmt(it.shortfall)} {it.unit})</span>
                            )}
                          </li>
                        ))}
                      </ul>
                      <p className="text-xs text-slate-500">
                        {tr('by')}: {e.created_by_name || e.receiver_name} ({roleLabel(e.created_by_role || 'system')})
                        {e.supplier_id && <> · {supplierName(e.supplier_id)}</>}
                        {Number(e.total_cost) > 0 && <> · {tr('total')}: {money(e.total_cost)}</>}
                        {e.withdrawal_reason && e.entry_type !== 'recipe_sale' && <> · {e.withdrawal_reason}</>}
                        {e.notes && e.notes !== e.order_label && <> · {e.notes}</>}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* PROVEEDORES */}
      {tab === 'suppliers' && (
        <div className="space-y-3">
          {isOwner && <Button onClick={() => setSForm({ ...EMPTY_S })}><Plus className="w-4 h-4 mr-1" />{tr('add_supplier')}</Button>}
          {sForm && (
            <div className="bg-white rounded-xl shadow-sm border p-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                {['name', 'contact_name', 'phone', 'email', 'address', 'notes'].map((k) => (
                  <div key={k} className={k === 'name' || k === 'address' || k === 'notes' ? 'col-span-2' : ''}>
                    <label className={lbl}>{tr(k === 'contact_name' ? 'contact' : k)}</label>
                    <input className={field} value={sForm[k] || ''} onChange={(e) => setSForm({ ...sForm, [k]: e.target.value })} /></div>
                ))}
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setSForm(null)}>{tr('cancel')}</Button>
                <Button disabled={busy || !sForm.name.trim()} onClick={saveSupplier}>{tr('save')}</Button>
              </div>
            </div>
          )}
          {suppliers.length === 0 ? <p className="text-center text-slate-500 py-8">{tr('no_suppliers')}</p> : (
            <div className="bg-white rounded-xl shadow-sm border divide-y">
              {suppliers.map((s) => (
                <div key={s.id} className="p-3 flex items-center gap-3">
                  <div className="flex-1">
                    <p className="font-semibold text-slate-900">{s.name}</p>
                    <p className="text-xs text-slate-500">{[s.contact_name, s.phone, s.email].filter(Boolean).join(' · ')}</p>
                  </div>
                  {isOwner && <>
                    <Button variant="ghost" size="icon" onClick={() => setSForm({ id: s.id, name: s.name || '', contact_name: s.contact_name || '', phone: s.phone || '', email: s.email || '', address: s.address || '', notes: s.notes || '' })}><Pencil className="w-4 h-4" /></Button>
                    <Button variant="ghost" size="icon" onClick={() => deleteSupplier(s)}><Trash2 className="w-4 h-4 text-red-500" /></Button>
                  </>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default InventoryManager;
