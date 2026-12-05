import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { LogOut, RefreshCw, Search, ShieldAlert, Trash2, Users, Clock, Settings2, Check, MailWarning } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { ownerCall, clearOwnerToken } from '@/lib/ownerApi';
import { formatCnpj, formatCuit } from '@/lib/fiscalId';

const fmtDate = (v) => (v ? new Date(v).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—');
const fmtDateTime = (v) => (v ? new Date(v).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

const STATE = {
  paid: { label: 'Pago', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  trial: { label: 'Prueba', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  expired: { label: 'Vencido', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
};
const StateBadge = ({ s }) => {
  const c = STATE[s] || { label: s, cls: 'bg-slate-500/15 text-slate-300 border-slate-500/30' };
  return <span className={`px-2 py-0.5 rounded-full text-xs border ${c.cls}`}>{c.label}</span>;
};
const ReviewBadge = ({ s }) => s ? (
  <span className={`px-2 py-0.5 rounded-full text-xs border ${s === 'approved' ? 'border-emerald-500/30 text-emerald-300' : 'border-amber-500/30 text-amber-300'}`}>
    {s === 'approved' ? 'Aprobado' : 'Revisado'}
  </span>
) : null;

const MODULE_NAME = { salon: 'Atención en el salón', inventory: 'Inventario' };
const btn = 'px-2 py-1 rounded-md text-xs border border-slate-600 text-slate-200 hover:bg-slate-700 disabled:opacity-40';

// Acciones manuales por local (nunca automáticas)
const RowActions = ({ row, run, busy }) => (
  <div className="flex flex-wrap gap-1">
    <button className={btn} disabled={busy} onClick={() => {
      const d = window.prompt(`Extender la prueba de "${row.name}" ¿cuántos días? (1 a 365)`, '7');
      if (d) run('extend_trial', { restaurant_id: row.id, days: Number(d) }, 'Prueba extendida');
    }}>+ días</button>
    <button className={btn} disabled={busy} onClick={() => {
      if (window.confirm(`¿Quitar la prueba de "${row.name}"? Pasará a pantalla de pago (no afecta a quien pagó).`))
        run('remove_trial', { restaurant_id: row.id }, 'Prueba quitada');
    }}>Quitar prueba</button>
    <button className={btn} disabled={busy} onClick={() => run('mark_review', { restaurant_id: row.id, status: 'reviewed' }, 'Marcado como revisado')}>Revisado</button>
    <button className={btn} disabled={busy} onClick={() => run('mark_review', { restaurant_id: row.id, status: 'approved' }, 'Aprobado: sale de la lista de sospechosos')}>Aprobar</button>
    {row.review_status && (
      <button className={btn} disabled={busy} onClick={() => run('mark_review', { restaurant_id: row.id, status: null }, 'Marca quitada')}>Quitar marca</button>
    )}
  </div>
);

const Empty = ({ children }) => <div className="text-center text-slate-400 py-10 text-sm">{children}</div>;


// CNPJ -> consulta pública en BrasilAPI (datos públicos, JSON). CUIT -> la consulta oficial de ARCA exige captcha y no se
// puede prellenar: se copia el número al portapapeles y se abre la página oficial. Solo se abre al hacer clic.
const FiscalLink = ({ cnpj, cuit }) => {
  const cls = 'text-violet-400 hover:text-violet-300 underline underline-offset-2';
  if (cnpj) {
    return (
      <a href={`https://brasilapi.com.br/api/cnpj/v1/${encodeURIComponent(cnpj)}`} target="_blank" rel="noopener noreferrer"
        title="Consultar CNPJ (BrasilAPI)" className={cls}>{formatCnpj(cnpj)}</a>
    );
  }
  if (cuit) {
    return (
      <a href="https://seti.afip.gob.ar/padron-puc-constancia-internet/ConsultaConstanciaAction.do" target="_blank" rel="noopener noreferrer"
        title="Copia el CUIT y abre la consulta de ARCA (pide un código de seguridad)"
        onClick={() => { try { navigator.clipboard?.writeText(cuit); } catch { /* ignorar */ } }} className={cls}>{formatCuit(cuit)}</a>
    );
  }
  return <span>—</span>;
};

export default function AdminOwner({ onLogout }) {
  const { toast } = useToast();
  const [tab, setTab] = useState('config');
  const [busy, setBusy] = useState(false);
  const [config, setConfig] = useState(null);
  const [users, setUsers] = useState([]);
  const [flags, setFlags] = useState([]);
  const [expired, setExpired] = useState([]);
  const [requests, setRequests] = useState([]);
  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState('all');

  const logout = useCallback((msg) => {
    clearOwnerToken();
    if (msg) toast({ variant: 'destructive', title: msg });
    onLogout();
  }, [onLogout, toast]);

  // Llamada con manejo común de errores y sesión vencida
  const call = useCallback(async (action, params) => {
    try {
      return await ownerCall(action, params);
    } catch (e) {
      if (e?.unauthorized) { logout('La sesión del panel venció. Entrá de nuevo.'); return null; }
      toast({ variant: 'destructive', title: 'Error', description: e?.code || e?.message || 'No se pudo completar' });
      return null;
    }
  }, [logout, toast]);

  const load = useCallback(async () => {
    setBusy(true);
    const [c, u, f, x, rq] = await Promise.all([call('get_config'), call('list_users'), call('list_flags'), call('list_expired'), call('list_requests')]);
    if (c) setConfig(c.config);
    if (u) setUsers(u.users || []);
    if (f) setFlags(f.flags || []);
    if (x) setExpired(x.expired || []);
    if (rq) setRequests(rq.requests || []);
    setBusy(false);
  }, [call]);

  useEffect(() => { load(); }, [load]);

  const run = async (action, params, okMsg) => {
    setBusy(true);
    const res = await call(action, params);
    if (res) { toast({ title: okMsg }); await load(); }
    setBusy(false);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) =>
      (stateFilter === 'all' || u.state === stateFilter) &&
      (!q || [u.name, u.email, u.country, u.cnpj, u.cuit].some((v) => String(v || '').toLowerCase().includes(q))));
  }, [users, search, stateFilter]);

  const counts = useMemo(() => ({
    total: users.length,
    paid: users.filter((u) => u.state === 'paid').length,
    trial: users.filter((u) => u.state === 'trial').length,
    expired: users.filter((u) => u.state === 'expired').length,
  }), [users]);

  const tabs = [
    { id: 'config', label: 'Periodo de prueba', icon: Settings2 },
    { id: 'users', label: `Usuarios (${counts.total})`, icon: Users },
    { id: 'flags', label: `Para revisar (${flags.length})`, icon: ShieldAlert },
    { id: 'requests', label: `Solicitudes de baja (${requests.filter((r) => r.status === 'pending').length})`, icon: MailWarning },
    { id: 'expired', label: `Vencidos +90 días (${expired.length})`, icon: Clock },
  ];

  return (
    <div className="text-slate-100 max-w-6xl mx-auto">
      <div className="flex items-center justify-between gap-3 mb-5 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold">Panel del propietario</h1>
          <p className="text-sm text-slate-400">Pagos {counts.paid} · En prueba {counts.trial} · Vencidos {counts.expired}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={load} disabled={busy} className="border-slate-600 text-slate-200 hover:bg-slate-800">
            <RefreshCw className={`w-4 h-4 mr-2 ${busy ? 'animate-spin' : ''}`} /> Actualizar
          </Button>
          <Button variant="outline" onClick={() => logout()} className="border-slate-600 text-slate-200 hover:bg-slate-800">
            <LogOut className="w-4 h-4 mr-2" /> Salir
          </Button>
        </div>
      </div>

      <div className="flex gap-1 border-b border-slate-700 mb-5 overflow-x-auto">
        {tabs.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm whitespace-nowrap border-b-2 -mb-px ${tab === t.id ? 'border-violet-500 text-violet-300' : 'border-transparent text-slate-400 hover:text-slate-200'}`}>
            <t.icon className="w-4 h-4" /> {t.label}
          </button>
        ))}
      </div>

      {tab === 'config' && <ConfigTab config={config} busy={busy} onSave={(c) => run('set_config', c, 'Configuración guardada')} />}

      {tab === 'users' && (
        <div>
          <div className="flex gap-2 mb-3 flex-wrap">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por local, correo o país"
                className="w-full pl-9 pr-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-slate-100 outline-none focus:border-violet-500" />
            </div>
            <select value={stateFilter} onChange={(e) => setStateFilter(e.target.value)}
              className="px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-slate-100">
              <option value="all">Todos</option><option value="paid">Pago</option><option value="trial">Prueba</option><option value="expired">Vencido</option>
            </select>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-700">
            <table className="w-full text-sm">
              <thead className="bg-slate-800 text-slate-400 text-xs uppercase">
                <tr>{['Local', 'Correo', 'País', 'CNPJ/CUIT', 'Registro', 'Estado', 'Días', 'Último acceso', 'Visitas', 'Disp.', 'Marca', 'Acciones'].map((h) => <th key={h} className="text-left px-3 py-2 font-medium whitespace-nowrap">{h}</th>)}</tr>
              </thead>
              <tbody>
                {filtered.map((u) => (
                  <tr key={u.id} className="border-t border-slate-800 align-top">
                    <td className="px-3 py-2 font-medium">{u.name}</td>
                    <td className="px-3 py-2 text-slate-300">{u.email || '—'}</td>
                    <td className="px-3 py-2">{u.country || '—'}</td>
                    <td className="px-3 py-2 whitespace-nowrap text-slate-300"><FiscalLink cnpj={u.cnpj} cuit={u.cuit} /></td>
                    <td className="px-3 py-2 whitespace-nowrap">{fmtDate(u.created_at)}</td>
                    <td className="px-3 py-2"><StateBadge s={u.state} /></td>
                    <td className="px-3 py-2">{u.days_left ?? '—'}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{fmtDateTime(u.last_seen)}</td>
                    <td className="px-3 py-2">{u.visits}</td>
                    <td className="px-3 py-2">{u.devices}</td>
                    <td className="px-3 py-2"><ReviewBadge s={u.review_status} /></td>
                    <td className="px-3 py-2 min-w-[220px]"><RowActions row={u} run={run} busy={busy} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filtered.length === 0 && <Empty>Sin resultados.</Empty>}
          </div>
        </div>
      )}

      {tab === 'flags' && (
        <div className="space-y-3">
          <p className="text-xs text-slate-400">Son señales, no pruebas: una IP compartida puede ser CGNAT. Nada se bloquea solo; decidís vos.</p>
          {flags.length === 0 && <Empty>No hay casos para revisar.</Empty>}
          {flags.map((f) => (
            <div key={f.id} className="rounded-xl border border-slate-700 bg-slate-800/60 p-4">
              <div className="flex items-center gap-2 flex-wrap mb-2">
                <span className="font-semibold">{f.name}</span>
                <span className="text-slate-400 text-sm">{f.email}</span>
                <StateBadge s={f.state} /> <ReviewBadge s={f.review_status} />
                <span className="text-xs text-slate-500 ml-auto">Registro {fmtDate(f.created_at)}</span>
              </div>
              <ul className="list-disc list-inside text-sm text-amber-200/90 mb-3 space-y-0.5">
                {(f.reasons || []).map((r) => <li key={r}>{r}</li>)}
              </ul>
              <RowActions row={f} run={run} busy={busy} />
            </div>
          ))}
        </div>
      )}

      {tab === 'requests' && (
        <div className="space-y-3">
          <p className="text-xs text-slate-400">Clientes que pidieron dar de baja un módulo contratado. Soporte técnico se comunica con ellos y después se marca como atendida. La baja en Mercado Pago es manual.</p>
          {requests.length === 0 && <Empty>No hay solicitudes.</Empty>}
          {requests.map((r) => (
            <div key={r.id} className={`rounded-xl border p-4 flex items-center gap-3 flex-wrap ${r.status === 'pending' ? 'border-amber-500/40 bg-amber-500/5' : 'border-slate-700 bg-slate-800/60 opacity-70'}`}>
              <div className="flex-1 min-w-[220px]">
                <div className="font-semibold">{r.restaurants?.name || '—'} <span className="text-slate-400 font-normal">· {MODULE_NAME[r.module] || r.module}</span></div>
                <div className="text-sm text-slate-400">{r.requester_email || '—'} · {r.restaurants?.country || '—'} · {fmtDateTime(r.created_at)}</div>
                <div className="text-xs text-slate-500">{r.email_sent ? 'Correo enviado a soporte' : 'El correo no se envió: avisar manualmente'}{r.status === 'done' ? ` · atendida ${fmtDateTime(r.resolved_at)}` : ''}</div>
              </div>
              {r.status === 'pending' && (
                <Button disabled={busy} className="bg-emerald-600 hover:bg-emerald-700 text-white" onClick={() => run('resolve_request', { id: r.id }, 'Marcada como atendida')}>
                  <Check className="w-4 h-4 mr-2" /> Atendida
                </Button>
              )}
            </div>
          ))}
        </div>
      )}

      {tab === 'expired' && (
        <div className="space-y-3">
          <p className="text-xs text-slate-400">Locales sin suscripción vigente y vencidos hace más de 90 días. El borrado es manual y definitivo (datos del local y su usuario). Las fotos ya subidas a R2 no se borran con esto.</p>
          {expired.length === 0 && <Empty>No hay locales para borrar.</Empty>}
          {expired.map((e) => (
            <div key={e.id} className="rounded-xl border border-slate-700 bg-slate-800/60 p-4 flex items-center gap-3 flex-wrap">
              <div className="flex-1 min-w-[200px]">
                <div className="font-semibold">{e.name}</div>
                <div className="text-sm text-slate-400">{e.email || '—'} · registro {fmtDate(e.created_at)} · venció {fmtDate(e.ref_date)}</div>
              </div>
              <Button disabled={busy} className="bg-rose-600 hover:bg-rose-700 text-white" onClick={() => {
                const typed = window.prompt(`Esto borra "${e.name}" y todos sus datos, sin vuelta atrás.\n\nEscribí el nombre exacto del local para confirmar:`);
                if (typed === null) return;
                run('delete_restaurant', { restaurant_id: e.id, confirm_name: typed }, 'Local borrado');
              }}>
                <Trash2 className="w-4 h-4 mr-2" /> Borrar
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ConfigTab({ config, busy, onSave }) {
  const [enabled, setEnabled] = useState(true);
  const [days, setDays] = useState(20);
  const [deadline, setDeadline] = useState('');
  const [salonDays, setSalonDays] = useState(10);
  const [invDays, setInvDays] = useState(10);
  useEffect(() => {
    if (config) { setEnabled(!!config.trial_enabled); setDays(config.trial_days); setDeadline(config.trial_signup_deadline || ''); setSalonDays(config.salon_trial_days ?? 10); setInvDays(config.inventory_trial_days ?? 10); }
  }, [config]);
  if (!config) return <Empty>Cargando…</Empty>;

  return (
    <div className="max-w-xl space-y-5">
      <p className="text-sm text-slate-400">Los cambios valen para los locales que se registren desde ahora. Las pruebas en curso terminan su plazo (se pueden ajustar una por una en Usuarios).</p>
      <label className="flex items-center gap-3 cursor-pointer">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="w-5 h-5 accent-violet-500" />
        <span>Prueba gratis activada <span className="text-slate-400 text-sm">(apagarla = los locales nuevos nacen sin prueba)</span></span>
      </label>
      <div>
        <label className="text-xs uppercase text-slate-400 font-bold">Días de prueba</label>
        <input type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)}
          className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-100 outline-none focus:border-violet-500" />
      </div>
      <div>
        <label className="text-xs uppercase text-slate-400 font-bold">Fecha límite de altas con prueba</label>
        <input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)}
          className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-100 outline-none focus:border-violet-500" />
        <p className="text-xs text-slate-500 mt-1">Después de esta fecha (hora de São Paulo) los locales nuevos nacen sin prueba.</p>
      </div>
      <div className="border-t border-slate-700 pt-5 space-y-3">
        <p className="text-sm text-slate-300 font-semibold">Prueba gratis de los módulos</p>
        <p className="text-xs text-slate-500">Delivery usa la prueba general de arriba. Salón e Inventario tienen su propia prueba: arranca cuando el cliente enciende el módulo, es una sola vez por local y, al vencer, lo manda a la suscripción.</p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs uppercase text-slate-400 font-bold">Días · Atención en el salón</label>
            <input type="number" min={1} max={365} value={salonDays} onChange={(e) => setSalonDays(e.target.value)}
              className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-100 outline-none focus:border-violet-500" />
          </div>
          <div>
            <label className="text-xs uppercase text-slate-400 font-bold">Días · Inventario</label>
            <input type="number" min={1} max={365} value={invDays} onChange={(e) => setInvDays(e.target.value)}
              className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-100 outline-none focus:border-violet-500" />
          </div>
        </div>
      </div>
      <Button disabled={busy} onClick={() => onSave({ trial_enabled: enabled, trial_days: Number(days), trial_signup_deadline: deadline, salon_trial_days: Number(salonDays), inventory_trial_days: Number(invDays) })}
        className="bg-violet-600 hover:bg-violet-700 text-white">
        <Check className="w-4 h-4 mr-2" /> Guardar
      </Button>
      <p className="text-xs text-slate-500">Última modificación: {fmtDateTime(config.updated_at)}</p>
    </div>
  );
}
