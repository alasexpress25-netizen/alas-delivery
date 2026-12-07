// Utilidades de recetas: conversión de unidades, cálculo de costo/margen por canal,
// detección de subas de costo, desperdicio y ranking de rentabilidad de platos.

const MASS_TO_G = { kg: 1000, g: 1, mg: 0.001, lb: 453.59237, oz: 28.349523 };
const VOL_TO_ML = { l: 1000, cl: 10, ml: 1 };

export const normalizeUnit = (u) => {
  const s = String(u || 'unidad').trim().toLowerCase();
  if (['kg', 'kilo', 'kilos', 'kilogramo', 'kilogramos'].includes(s)) return 'kg';
  if (['g', 'gr', 'grs', 'gramo', 'gramos'].includes(s)) return 'g';
  if (['mg', 'miligramo', 'miligramos'].includes(s)) return 'mg';
  if (['lb', 'libra', 'libras'].includes(s)) return 'lb';
  if (['oz', 'onza', 'onzas'].includes(s)) return 'oz';
  if (['l', 'lt', 'lts', 'litro', 'litros'].includes(s)) return 'l';
  if (['ml', 'cc', 'mililitro', 'mililitros'].includes(s)) return 'ml';
  if (['cl', 'centilitro', 'centilitros'].includes(s)) return 'cl';
  if (['u', 'un', 'uni', 'unidad', 'unidades', 'unit', 'units', 'pza', 'pz', 'pieza', 'piezas'].includes(s)) return 'unidad';
  if (['doc', 'docena', 'docenas', 'dz'].includes(s)) return 'docena';
  return s || 'unidad';
};

export const unitFamily = (u) => {
  const n = normalizeUnit(u);
  if (MASS_TO_G[n]) return 'mass';
  if (VOL_TO_ML[n]) return 'volume';
  if (n === 'unidad' || n === 'docena') return 'count';
  return `custom:${n}`;
};

export const compatibleUnitsFor = (productUnit) => {
  const fam = unitFamily(productUnit);
  if (fam === 'mass') return ['g', 'kg', 'mg', 'oz', 'lb'];
  if (fam === 'volume') return ['ml', 'l', 'cl'];
  if (fam === 'count') return ['unidad', 'docena'];
  return [String(productUnit || 'unidad').trim() || 'unidad'];
};

export const areUnitsCompatible = (fromUnit, toUnit) => unitFamily(fromUnit) === unitFamily(toUnit);

export const convertUnitFactor = (fromUnit, toUnit) => {
  const f = normalizeUnit(fromUnit);
  const t = normalizeUnit(toUnit);
  if (f === t) return 1;
  if (MASS_TO_G[f] && MASS_TO_G[t]) return MASS_TO_G[f] / MASS_TO_G[t];
  if (VOL_TO_ML[f] && VOL_TO_ML[t]) return VOL_TO_ML[f] / VOL_TO_ML[t];
  if (f === 'docena' && t === 'unidad') return 12;
  if (f === 'unidad' && t === 'docena') return 1 / 12;
  return 1;
};

export const convertQty = (qty, fromUnit, toUnit) => Number(qty || 0) * convertUnitFactor(fromUnit, toUnit);

export const lineCost = (line, product) => {
  if (!product) return { qtyInProdUnit: 0, baseCost: 0, wasteCost: 0, totalCost: 0, compatible: true };
  const qty = Math.max(0, Number(line?.quantity || 0));
  const wastePct = Math.min(99, Math.max(0, Number(line?.waste_pct || 0)));
  const fromU = line?.unit_label || product.unit_label || 'unidad';
  const toU = product.unit_label || 'unidad';
  const compatible = areUnitsCompatible(fromU, toU);
  const factor = convertUnitFactor(fromU, toU);
  const baseQty = qty * factor;
  const wasteQty = baseQty * (wastePct / 100);
  const qtyInProdUnit = baseQty + wasteQty;
  const unitCost = Math.max(0, Number(product.cost_price || 0));
  return {
    qtyInProdUnit,
    baseCost: baseQty * unitCost,
    wasteCost: wasteQty * unitCost,
    totalCost: qtyInProdUnit * unitCost,
    compatible,
  };
};

export const computeRecipeCosts = (ingredients = [], productMap = new Map(), salePrice = 0) => {
  let foodSalon = 0;
  let foodTakeaway = 0;
  let pkgSalon = 0;
  let pkgTakeaway = 0;
  let hasIncompatible = false;

  for (const ing of ingredients) {
    const prod = productMap.get(ing.inventory_product_id);
    const { totalCost, compatible } = lineCost(ing, prod);
    if (!compatible) hasIncompatible = true;
    const scope = ing.channel_scope || 'always';
    const isPkg = ing.item_kind === 'packaging';

    if (scope === 'always' || scope === 'dine_in') {
      if (isPkg) pkgSalon += totalCost;
      else foodSalon += totalCost;
    }
    if (scope === 'always' || scope === 'takeaway') {
      if (isPkg) pkgTakeaway += totalCost;
      else foodTakeaway += totalCost;
    }
  }

  const price = Math.max(0, Number(salePrice || 0));
  const salonCost = foodSalon + pkgSalon;
  const takeawayCost = foodTakeaway + pkgTakeaway;
  const salonProfit = price - salonCost;
  const takeawayProfit = price - takeawayCost;
  const salonMarginPct = price > 0 ? (salonProfit / price) * 100 : 0;
  const takeawayMarginPct = price > 0 ? (takeawayProfit / price) * 100 : 0;

  return {
    foodSalon,
    foodTakeaway,
    pkgSalon,
    pkgTakeaway,
    salonCost,
    takeawayCost,
    salonProfit,
    takeawayProfit,
    salonMarginPct,
    takeawayMarginPct,
    hasChannelDiff: Math.abs(salonCost - takeawayCost) > 0.005,
    hasIncompatible,
  };
};

// Detecta subas de costo en compras recientes (usa prev_cost guardado en la entrada o compara compras previas)
export const extractCostIncreases = (entries = [], recipes = [], menuItems = []) => {
  const recipeById = new Map(recipes.map((r) => [r.id, r]));
  const menuById = new Map(menuItems.map((m) => [m.id, m]));
  const dishesByProduct = new Map();

  for (const r of recipes) {
    const dish = menuById.get(r.menu_item_id);
    if (!dish) continue;
    for (const ing of r.ingredients || []) {
      const list = dishesByProduct.get(ing.inventory_product_id) || [];
      if (!list.some((d) => d.id === dish.id)) list.push({ id: dish.id, name: dish.name });
      dishesByProduct.set(ing.inventory_product_id, list);
    }
  }

  // Orden cronológico ascendente para detectar también subas cuando prev_cost no estaba guardado
  const purchases = [...entries]
    .filter((e) => e.entry_type === 'purchase')
    .sort((a, b) => String(a.created_at || a.entry_date).localeCompare(String(b.created_at || b.entry_date)));

  const lastSeenCost = new Map();
  const alertsByProd = new Map();

  for (const entry of purchases) {
    for (const it of entry.items || []) {
      const pid = it.product_id;
      const newCost = Number(it.unit_cost || 0);
      if (!pid || newCost <= 0) continue;
      const prevCost = Number(it.prev_cost > 0 ? it.prev_cost : (lastSeenCost.get(pid) || 0));
      if (prevCost > 0 && newCost > prevCost * 1.001) {
        const pct = ((newCost - prevCost) / prevCost) * 100;
        alertsByProd.set(pid, {
          productId: pid,
          name: it.name,
          unit: it.unit || '',
          prevCost,
          newCost,
          pct,
          date: entry.entry_date,
          createdAt: entry.created_at,
          dishes: dishesByProduct.get(pid) || [],
        });
      }
      lastSeenCost.set(pid, newCost);
    }
  }

  // Limpiar variable no usada si solo usamos recipes.ingredients
  void recipeById;
  return Array.from(alertsByProd.values()).sort((a, b) => b.pct - a.pct);
};

// Calcula desperdicio en dinero del período: salidas/ajustes negativos manuales + merma teórica de recetas
export const computePeriodWaste = (entries = []) => {
  let manualWaste = 0;
  let recipePrepWaste = 0;
  const byProduct = new Map();

  for (const e of entries) {
    if (e.entry_type === 'withdrawal' || e.entry_type === 'adjustment_out') {
      for (const it of e.items || []) {
        const cost = Number(it.qty || 0) * Number(it.unit_cost || 0);
        manualWaste += cost;
        if (cost > 0) {
          const k = it.name || '—';
          byProduct.set(k, (byProduct.get(k) || 0) + cost);
        }
      }
    } else if (e.entry_type === 'recipe_sale') {
      for (const it of e.items || []) {
        const wCost = Number(it.waste_cost || 0);
        recipePrepWaste += wCost;
      }
    }
  }

  return {
    manualWaste,
    recipePrepWaste,
    totalWaste: manualWaste + recipePrepWaste,
    topWasteProducts: Array.from(byProduct.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5),
  };
};

// Ranking de rentabilidad de platos vendidos en el período
export const computeDishProfitability = (paidPayments = [], menuItems = [], recipes = [], products = []) => {
  const productMap = new Map(products.map((p) => [p.id, p]));
  const menuById = new Map(menuItems.map((m) => [m.id, m]));
  const menuByName = new Map(menuItems.map((m) => [String(m.name || '').trim().toLowerCase(), m]));
  const recipeByMenuId = new Map(recipes.map((r) => [r.menu_item_id, r]));

  const costCache = new Map();
  const getCosts = (menuId, price) => {
    if (!costCache.has(menuId)) {
      const rec = recipeByMenuId.get(menuId);
      if (!rec || !rec.ingredients?.length) costCache.set(menuId, null);
      else costCache.set(menuId, computeRecipeCosts(rec.ingredients, productMap, price));
    }
    return costCache.get(menuId);
  };

  const stats = new Map();
  for (const p of paidPayments) {
    const tn = String(p.table_number || '').toUpperCase();
    const isTakeaway = tn === 'DELIVERY' || tn === 'RETIRO' || tn === 'MOSTRADOR';
    for (const it of p.items || []) {
      const qty = Number(it.qty || it.quantity || 0);
      if (qty <= 0) continue;
      const rawId = it.product_id || it.id;
      const menu = (rawId && menuById.get(rawId)) || menuByName.get(String(it.name || '').trim().toLowerCase());
      if (!menu) continue;
      const costs = getCosts(menu.id, menu.price);
      if (!costs) continue;

      const unitPrice = Number(it.price ?? menu.price ?? 0);
      const unitCost = isTakeaway ? costs.takeawayCost : costs.salonCost;
      const rev = qty * unitPrice;
      const cost = qty * unitCost;
      const cur = stats.get(menu.id) || {
        id: menu.id,
        name: menu.name,
        units: 0,
        revenue: 0,
        cost: 0,
        profit: 0,
      };
      cur.units += qty;
      cur.revenue += rev;
      cur.cost += cost;
      cur.profit = cur.revenue - cur.cost;
      stats.set(menu.id, cur);
    }
  }

  const rows = Array.from(stats.values()).map((r) => ({
    ...r,
    marginPct: r.revenue > 0 ? (r.profit / r.revenue) * 100 : 0,
    unitProfit: r.units > 0 ? r.profit / r.units : 0,
  }));

  const mostProfitable = [...rows].sort((a, b) => b.profit - a.profit).slice(0, 5);
  const leastProfitable = [...rows].sort((a, b) => a.marginPct - b.marginPct).slice(0, 5);

  return { rows, mostProfitable, leastProfitable };
};
