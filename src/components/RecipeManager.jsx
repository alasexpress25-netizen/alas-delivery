import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ChefHat, Plus, Trash2, Search, AlertTriangle, TrendingUp,
  Package, Utensils, Save, X, Loader2, ArrowLeft,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { useInvT } from '@/lib/inventoryI18n';
import {
  compatibleUnitsFor,
  computeRecipeCosts,
  extractCostIncreases,
  lineCost,
} from '@/lib/recipes';

const money = (n) => `${Number(n || 0) < 0 ? '-' : ''}$${Math.abs(Number(n || 0)).toFixed(2)}`;
const fmtQty = (n) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 4 });
const num = (v) => (v === '' || v == null ? 0 : Number(String(v).replace(',', '.')));

const marginTone = (pct) => {
  if (pct >= 50) return 'bg-emerald-100 text-emerald-800';
  if (pct >= 30) return 'bg-amber-100 text-amber-800';
  return 'bg-red-100 text-red-700';
};

const EMPTY_LINE = () => ({
  inventory_product_id: '',
  quantity: '',
  unit_label: 'unidad',
  waste_pct: '0',
  channel_scope: 'always',
  item_kind: 'ingredient',
});

const RecipeManager = ({ restaurant, products = [], entries = [], isOwner = true }) => {
  const { toast } = useToast();
  const tr = useInvT();
  const rid = restaurant?.id;

  const [menuItems, setMenuItems] = useState([]);
  const [recipes, setRecipes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [migrationMissing, setMigrationMissing] = useState(false);

  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState('all'); // all | with | without | low
  const [editingDish, setEditingDish] = useState(null);
  const [lines, setLines] = useState([]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const activeProducts = useMemo(() => products.filter((p) => p.is_active), [products]);

  const load = useCallback(async () => {
    if (!rid) return;
    setLoading(true);
    const [mRes, rRes, iRes] = await Promise.all([
      supabase.from('menu_items').select('*').eq('restaurant_id', rid).order('name'),
      supabase.from('recipes').select('*').eq('restaurant_id', rid),
      supabase.from('recipe_ingredients').select('*').eq('restaurant_id', rid).order('sort_order'),
    ]);

    if (mRes.error) {
      toast({ variant: 'destructive', title: tr('error'), description: mRes.error.message });
    }
    setMenuItems(mRes.data || []);

    if (rRes.error || iRes.error) {
      const msg = `${rRes.error?.message || ''} ${iRes.error?.message || ''}`;
      if (/does not exist|relation|schema cache/i.test(msg)) {
        setMigrationMissing(true);
      } else {
        toast({ variant: 'destructive', title: tr('error'), description: rRes.error?.message || iRes.error?.message });
      }
      setRecipes([]);
      setLoading(false);
      return;
    }

    setMigrationMissing(false);
    const byRecipe = new Map();
    for (const ing of iRes.data || []) {
      const arr = byRecipe.get(ing.recipe_id) || [];
      arr.push(ing);
      byRecipe.set(ing.recipe_id, arr);
    }
    setRecipes((rRes.data || []).map((r) => ({ ...r, ingredients: byRecipe.get(r.id) || [] })));
    setLoading(false);
  }, [rid, toast, tr]);

  useEffect(() => { load(); }, [load]);

  const recipeByMenuId = useMemo(
    () => new Map(recipes.map((r) => [r.menu_item_id, r])),
    [recipes]
  );

  const costAlerts = useMemo(
    () => extractCostIncreases(entries, recipes, menuItems),
    [entries, recipes, menuItems]
  );

  const dishRows = useMemo(() => {
    return menuItems.map((dish) => {
      const rec = recipeByMenuId.get(dish.id);
      const hasRecipe = Boolean(rec && rec.ingredients.length > 0);
      const costs = hasRecipe
        ? computeRecipeCosts(rec.ingredients, productMap, dish.price)
        : null;
      return { dish, recipe: rec || null, hasRecipe, costs };
    });
  }, [menuItems, recipeByMenuId, productMap]);

  const counts = useMemo(() => {
    const withRec = dishRows.filter((d) => d.hasRecipe).length;
    const low = dishRows.filter(
      (d) => d.hasRecipe && Math.min(d.costs.salonMarginPct, d.costs.takeawayMarginPct) < 30
    ).length;
    return {
      all: dishRows.length,
      with: withRec,
      without: dishRows.length - withRec,
      low,
    };
  }, [dishRows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return dishRows.filter((row) => {
      if (filterMode === 'with' && !row.hasRecipe) return false;
      if (filterMode === 'without' && row.hasRecipe) return false;
      if (filterMode === 'low' && !(row.hasRecipe && Math.min(row.costs.salonMarginPct, row.costs.takeawayMarginPct) < 30)) {
        return false;
      }
      if (q) {
        const hay = `${row.dish.name} ${row.dish.category || ''} ${row.dish.subcategory || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [dishRows, filterMode, search]);

  const openEditor = (row) => {
    setEditingDish(row.dish);
    const existing = row.recipe?.ingredients || [];
    setLines(
      existing.length > 0
        ? existing.map((ing) => ({
            inventory_product_id: ing.inventory_product_id,
            quantity: String(ing.quantity),
            unit_label: ing.unit_label || 'unidad',
            waste_pct: String(ing.waste_pct ?? 0),
            channel_scope: ing.channel_scope || 'always',
            item_kind: ing.item_kind || 'ingredient',
          }))
        : [EMPTY_LINE()]
    );
    setNotes(row.recipe?.notes || '');
  };

  const updateLine = (idx, patch) => {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  };

  const pickProduct = (idx, prodId) => {
    const prod = productMap.get(prodId);
    const compat = compatibleUnitsFor(prod?.unit_label);
    const defaultUnit = compat[0] || prod?.unit_label || 'unidad';
    updateLine(idx, {
      inventory_product_id: prodId,
      unit_label: defaultUnit,
    });
  };

  const draftCosts = useMemo(() => {
    if (!editingDish) return null;
    const parsed = lines
      .filter((l) => l.inventory_product_id && num(l.quantity) > 0)
      .map((l) => ({
        inventory_product_id: l.inventory_product_id,
        quantity: num(l.quantity),
        unit_label: l.unit_label,
        waste_pct: Math.min(95, Math.max(0, num(l.waste_pct))),
        channel_scope: l.channel_scope || 'always',
        item_kind: l.item_kind || 'ingredient',
      }));
    return computeRecipeCosts(parsed, productMap, editingDish.price);
  }, [editingDish, lines, productMap]);

  const saveRecipe = async () => {
    if (!editingDish || !isOwner) return;
    if (migrationMissing) {
      toast({ variant: 'destructive', title: tr('error'), description: tr('recipes_migration_pending') });
      return;
    }

    const valid = lines.filter((l) => l.inventory_product_id && num(l.quantity) > 0);
    if (valid.length === 0) {
      toast({ variant: 'destructive', title: tr('error'), description: tr('need_valid_ingredients') });
      return;
    }

    setSaving(true);
    try {
      const { data: rec, error: recErr } = await supabase
        .from('recipes')
        .upsert(
          {
            restaurant_id: rid,
            menu_item_id: editingDish.id,
            notes: notes.trim() || null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'restaurant_id,menu_item_id' }
        )
        .select('id')
        .single();

      if (recErr) throw recErr;

      const { error: delErr } = await supabase
        .from('recipe_ingredients')
        .delete()
        .eq('recipe_id', rec.id)
        .eq('restaurant_id', rid);
      if (delErr) throw delErr;

      const payload = valid.map((l, idx) => ({
        restaurant_id: rid,
        recipe_id: rec.id,
        inventory_product_id: l.inventory_product_id,
        quantity: num(l.quantity),
        unit_label: l.unit_label || 'unidad',
        waste_pct: Math.min(95, Math.max(0, num(l.waste_pct))),
        channel_scope: l.channel_scope || 'always',
        item_kind: l.item_kind || 'ingredient',
        sort_order: idx,
      }));

      const { error: insErr } = await supabase
        .from('recipe_ingredients')
        .insert(payload);
      if (insErr) throw insErr;

      toast({ title: tr('recipe_saved') });
      setEditingDish(null);
      await load();
    } catch (err) {
      toast({ variant: 'destructive', title: tr('error'), description: err.message });
    } finally {
      setSaving(false);
    }
  };

  const clearRecipe = async () => {
    if (!editingDish || !isOwner) return;
    const existing = recipeByMenuId.get(editingDish.id);
    if (!existing) { setEditingDish(null); return; }
    if (!window.confirm(tr('confirm_clear_recipe'))) return;

    setSaving(true);
    const { error } = await supabase
      .from('recipes')
      .delete()
      .eq('id', existing.id)
      .eq('restaurant_id', rid);
    setSaving(false);

    if (error) {
      toast({ variant: 'destructive', title: tr('error'), description: error.message });
      return;
    }
    toast({ title: tr('recipe_cleared') });
    setEditingDish(null);
    load();
  };

  const field = 'w-full p-2 border rounded-lg bg-white text-slate-900 text-sm';
  const lbl = 'text-[11px] font-bold text-slate-500 uppercase';

  if (loading) {
    return (
      <div className="p-10 flex justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
      </div>
    );
  }

  // ---------- EDITOR DE RECETA ----------
  if (editingDish) {
    const existing = recipeByMenuId.get(editingDish.id);
    return (
      <div className="space-y-4">
        <div className="bg-white rounded-xl shadow-sm border p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Button variant="outline" size="sm" onClick={() => setEditingDish(null)}>
              <ArrowLeft className="w-4 h-4 mr-1" />{tr('cancel')}
            </Button>
            <div className="min-w-0">
              <h3 className="font-bold text-slate-900 text-lg truncate">{editingDish.name}</h3>
              <p className="text-xs text-slate-500">
                {tr('sale_price')}: <b className="text-slate-900">{money(editingDish.price)}</b>
                {editingDish.category ? ` · ${editingDish.category}` : ''}
              </p>
            </div>
          </div>
          {isOwner && existing && (
            <Button variant="ghost" size="sm" disabled={saving} onClick={clearRecipe} className="text-red-600 hover:bg-red-50">
              <Trash2 className="w-4 h-4 mr-1" />{tr('clear_recipe')}
            </Button>
          )}
        </div>

        {migrationMissing && (
          <div className="bg-amber-50 border border-amber-300 text-amber-900 rounded-xl p-3 text-sm flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{tr('recipes_migration_pending')}</span>
          </div>
        )}

        {/* Cálculo en vivo por canal */}
        {draftCosts && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="bg-white rounded-xl border p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-slate-500 flex items-center gap-1.5">
                  <Utensils className="w-3.5 h-3.5 text-orange-600" />
                  {tr('salon_channel')}
                </span>
                <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${marginTone(draftCosts.salonMarginPct)}`}>
                  {tr('margin')}: {money(draftCosts.salonProfit)} ({draftCosts.salonMarginPct.toFixed(1)}%)
                </span>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-sm text-slate-600">{tr('dish_cost')}</span>
                <span className="text-2xl font-extrabold text-slate-900 tabular-nums">{money(draftCosts.salonCost)}</span>
              </div>
              <div className="text-xs text-slate-500 flex justify-between border-t pt-1.5">
                <span>{tr('food_cost')}: {money(draftCosts.foodSalon)}</span>
                <span>{tr('packaging_cost')}: {money(draftCosts.pkgSalon)}</span>
              </div>
            </div>

            <div className="bg-white rounded-xl border p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-slate-500 flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 text-indigo-600" />
                  {tr('takeaway_channel')}
                </span>
                <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${marginTone(draftCosts.takeawayMarginPct)}`}>
                  {tr('margin')}: {money(draftCosts.takeawayProfit)} ({draftCosts.takeawayMarginPct.toFixed(1)}%)
                </span>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-sm text-slate-600">{tr('dish_cost')}</span>
                <span className="text-2xl font-extrabold text-slate-900 tabular-nums">{money(draftCosts.takeawayCost)}</span>
              </div>
              <div className="text-xs text-slate-500 flex justify-between border-t pt-1.5">
                <span>{tr('food_cost')}: {money(draftCosts.foodTakeaway)}</span>
                <span>{tr('packaging_cost')}: {money(draftCosts.pkgTakeaway)}</span>
              </div>
            </div>
          </div>
        )}

        {activeProducts.length === 0 ? (
          <div className="bg-white rounded-xl border p-6 text-center text-slate-500 text-sm">
            {tr('no_inventory_for_recipe')}
          </div>
        ) : (
          <div className="bg-white rounded-xl shadow-sm border p-4 space-y-3">
            <p className="text-xs text-slate-500">{tr('waste_hint')}</p>

            <div className="space-y-3">
              {lines.map((l, idx) => {
                const prod = productMap.get(l.inventory_product_id);
                const units = prod ? compatibleUnitsFor(prod.unit_label) : ['unidad'];
                if (l.unit_label && !units.includes(l.unit_label)) units.unshift(l.unit_label);
                const lc = prod
                  ? lineCost(
                      {
                        quantity: num(l.quantity),
                        unit_label: l.unit_label,
                        waste_pct: num(l.waste_pct),
                      },
                      prod
                    )
                  : null;

                return (
                  <div key={idx} className="border border-slate-200 rounded-xl p-3 bg-slate-50/70 space-y-2.5">
                    <div className="grid grid-cols-12 gap-2 items-end">
                      <div className="col-span-12 sm:col-span-5">
                        <label className={lbl}>{tr('pick_product')}</label>
                        <select
                          disabled={!isOwner}
                          className={field}
                          value={l.inventory_product_id}
                          onChange={(e) => pickProduct(idx, e.target.value)}
                        >
                          <option value="">{tr('pick_product')}</option>
                          {activeProducts.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.unit_label} · {money(p.cost_price)}/{p.unit_label})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="col-span-5 sm:col-span-2">
                        <label className={lbl}>{tr('qty')}</label>
                        <input
                          disabled={!isOwner}
                          type="number"
                          min="0"
                          step="any"
                          inputMode="decimal"
                          className={field}
                          value={l.quantity}
                          placeholder="0"
                          onChange={(e) => updateLine(idx, { quantity: e.target.value })}
                        />
                      </div>

                      <div className="col-span-4 sm:col-span-2">
                        <label className={lbl}>{tr('unit')}</label>
                        <select
                          disabled={!isOwner}
                          className={field}
                          value={l.unit_label}
                          onChange={(e) => updateLine(idx, { unit_label: e.target.value })}
                        >
                          {units.map((u) => (
                            <option key={u} value={u}>{u}</option>
                          ))}
                        </select>
                      </div>

                      <div className="col-span-3 sm:col-span-2">
                        <label className={lbl}>{tr('waste_pct')}</label>
                        <input
                          disabled={!isOwner}
                          type="number"
                          min="0"
                          max="95"
                          step="any"
                          inputMode="decimal"
                          className={field}
                          value={l.waste_pct}
                          onChange={(e) => updateLine(idx, { waste_pct: e.target.value })}
                        />
                      </div>

                      <div className="col-span-12 sm:col-span-1 flex justify-end">
                        {isOwner && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title={tr('remove_line')}
                            onClick={() => setLines((prev) => prev.length > 1 ? prev.filter((_, j) => j !== idx) : [EMPTY_LINE()])}
                          >
                            <Trash2 className="w-4 h-4 text-red-500" />
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <div className="sm:col-span-4">
                        <label className={lbl}>{tr('ingredient_kind')}</label>
                        <select
                          disabled={!isOwner}
                          className={field}
                          value={l.item_kind}
                          onChange={(e) => {
                            const nextKind = e.target.value;
                            updateLine(idx, {
                              item_kind: nextKind,
                              channel_scope: nextKind === 'packaging' && l.channel_scope === 'always'
                                ? 'takeaway'
                                : l.channel_scope,
                            });
                          }}
                        >
                          <option value="ingredient">{tr('kind_ingredient')}</option>
                          <option value="packaging">{tr('kind_packaging')}</option>
                        </select>
                      </div>

                      <div className="sm:col-span-4">
                        <label className={lbl}>{tr('channel_scope')}</label>
                        <select
                          disabled={!isOwner}
                          className={field}
                          value={l.channel_scope}
                          onChange={(e) => updateLine(idx, { channel_scope: e.target.value })}
                        >
                          <option value="always">{tr('scope_always')}</option>
                          <option value="takeaway">{tr('scope_takeaway')}</option>
                          <option value="dine_in">{tr('scope_dine_in')}</option>
                        </select>
                      </div>

                      <div className="sm:col-span-4 text-xs text-slate-600 sm:text-right pt-3">
                        {prod && num(l.quantity) > 0 && lc ? (
                          <div className="space-y-0.5">
                            <p className="font-semibold text-slate-900 tabular-nums">
                              {tr('equiv_label')}: {fmtQty(lc.qtyInProdUnit)} {prod.unit_label} · {money(lc.totalCost)}
                            </p>
                            {!lc.compatible && (
                              <p className="text-amber-700 font-medium">{tr('unit_mismatch')}</p>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {isOwner && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setLines((prev) => [...prev, EMPTY_LINE()])}
              >
                <Plus className="w-4 h-4 mr-1" />{tr('add_ingredient')}
              </Button>
            )}

            <div>
              <label className={lbl}>{tr('notes')}</label>
              <input
                disabled={!isOwner}
                className={field}
                maxLength={500}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            {isOwner && (
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => setEditingDish(null)} disabled={saving}>
                  <X className="w-4 h-4 mr-1" />{tr('cancel')}
                </Button>
                <Button onClick={saveRecipe} disabled={saving} className="bg-orange-600 hover:bg-orange-700 text-white">
                  {saving ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Save className="w-4 h-4 mr-1" />}
                  {tr('save_recipe')}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // ---------- LISTA DE PLATOS Y RECETAS ----------
  return (
    <div className="space-y-4">
      {migrationMissing && (
        <div className="bg-amber-50 border border-amber-300 text-amber-900 rounded-xl p-3 text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{tr('recipes_migration_pending')}</span>
        </div>
      )}

      {costAlerts.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 space-y-2">
          <h4 className="font-bold text-amber-950 text-sm flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-amber-700" />
            {tr('cost_alerts_title')} ({costAlerts.length})
          </h4>
          <div className="divide-y divide-amber-200/70">
            {costAlerts.slice(0, 6).map((a) => (
              <div key={a.productId} className="py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
                <div>
                  <span className="font-bold">{a.name}</span>:{' '}
                  <span>{tr('cost_rose_from')} {money(a.prevCost)} {tr('cost_rose_to')} <b>{money(a.newCost)}</b>/{a.unit}</span>
                  <span className="ml-1.5 font-bold text-red-700">(+{a.pct.toFixed(1)}%)</span>
                </div>
                {a.dishes.length > 0 && (
                  <span className="text-amber-800">
                    {tr('affects_dishes')}: {a.dishes.slice(0, 3).map((d) => d.name).join(', ')}
                    {a.dishes.length > 3 ? ` +${a.dishes.length - 3}` : ''}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl shadow-sm border p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-slate-900 flex items-center gap-2">
              <ChefHat className="w-5 h-5 text-orange-600" />
              {tr('recipes')}
            </h3>
            <p className="text-xs text-slate-500">{tr('recipes_desc')}</p>
          </div>
          <div className="flex flex-wrap gap-1.5 text-xs">
            {[
              ['all', `${tr('all')} (${counts.all})`],
              ['with', `${tr('with_recipe')} (${counts.with})`],
              ['without', `${tr('without_recipe')} (${counts.without})`],
              ['low', `${tr('low_margin')} (${counts.low})`],
            ].map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilterMode(k)}
                className={`px-3 py-1.5 rounded-lg font-semibold border transition-colors ${
                  filterMode === k
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 absolute left-2.5 top-2.5 text-slate-400" />
          <Input
            className="pl-8"
            placeholder={tr('search')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className="text-center text-slate-500 py-8 bg-white rounded-xl border">
          {menuItems.length === 0 ? tr('no_menu_dishes') : tr('no_products')}
        </p>
      ) : (
        <div className="bg-white rounded-xl shadow-sm border divide-y">
          {filtered.map((row) => {
            const { dish, hasRecipe, costs } = row;
            return (
              <div key={dish.id} className="p-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70">
                <div className="min-w-[180px] flex-1">
                  <p className="font-semibold text-slate-900">{dish.name}</p>
                  <p className="text-xs text-slate-500">
                    {tr('sale_price')}: <b className="text-slate-800">{money(dish.price)}</b>
                    {dish.category ? ` · ${dish.category}` : ''}
                    {dish.subcategory ? ` · ${dish.subcategory}` : ''}
                  </p>
                </div>

                {hasRecipe && costs ? (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {costs.hasChannelDiff ? (
                      <>
                        <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 tabular-nums">
                          {tr('salon_channel')}: <b>{money(costs.salonCost)}</b>{' '}
                          <span className={`ml-1 px-1.5 py-0.5 rounded font-bold ${marginTone(costs.salonMarginPct)}`}>
                            {money(costs.salonProfit)} ({costs.salonMarginPct.toFixed(0)}%)
                          </span>
                        </span>
                        <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-900 tabular-nums">
                          {tr('takeaway_channel')}: <b>{money(costs.takeawayCost)}</b>{' '}
                          <span className={`ml-1 px-1.5 py-0.5 rounded font-bold ${marginTone(costs.takeawayMarginPct)}`}>
                            {money(costs.takeawayProfit)} ({costs.takeawayMarginPct.toFixed(0)}%)
                          </span>
                        </span>
                      </>
                    ) : (
                      <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 tabular-nums">
                        {tr('dish_cost')}: <b>{money(costs.salonCost)}</b>{' '}
                        <span className={`ml-1 px-1.5 py-0.5 rounded font-bold ${marginTone(costs.salonMarginPct)}`}>
                          {tr('margin')}: {money(costs.salonProfit)} ({costs.salonMarginPct.toFixed(1)}%)
                        </span>
                      </span>
                    )}
                  </div>
                ) : (
                  <span className="text-xs px-2.5 py-1 rounded-full bg-slate-100 text-slate-500">
                    {tr('no_recipe_yet')}
                  </span>
                )}

                <Button
                  size="sm"
                  variant={hasRecipe ? 'outline' : 'default'}
                  onClick={() => openEditor(row)}
                  className={hasRecipe ? '' : 'bg-orange-600 hover:bg-orange-700 text-white'}
                >
                  {isOwner ? tr('edit_recipe') : tr('view_recipe')}
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default RecipeManager;
