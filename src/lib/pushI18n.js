// Textos de las alertas push (es / pt / en).
import { useMemo } from 'react';
import { useSettings } from '@/contexts/SettingsContext';

const TXT = {
  es: {
    active: 'Avisos activos', test: 'Probar', testing: 'Enviando…', test_ok: 'Prueba enviada: en unos segundos te llega la notificación.', test_fail: 'No se pudo enviar la prueba',
    test_nodevice_title: 'La prueba no llegó a ningún dispositivo', test_nodevice: 'Este equipo no está suscrito a los avisos. Cerrá sesión, volvé a entrar y tocá "Activar avisos". Si ya los activaste, revisá que las notificaciones del navegador estén permitidas.',
    needs_enable: 'Avisos desactivados: no vas a recibir pedidos con la pantalla apagada.', enable: 'Activar avisos',
    denied: 'Bloqueaste las notificaciones. Activalas en el candado de la barra del navegador (Permisos → Notificaciones) o en Ajustes del teléfono → Apps → Notificaciones.',
    unsupported: 'Este navegador no puede recibir avisos con la app cerrada. En iPhone: instalá la app desde Compartir → Agregar a inicio y abrila desde ahí.',
    blocked: 'No se pudo cargar el servicio de avisos (bloqueador o sin conexión).', retry: 'Reintentar',
    devices_title: 'Avisos en los dispositivos', devices_refresh: 'Actualizar', devices_ok: 'Con avisos', devices_none: 'Sin dispositivo', devices_unknown: 'No se pudo consultar',
    devices_error: 'No se pudo consultar los dispositivos. Probá de nuevo en un momento.',
    devices_all_ok: 'Todos tienen al menos un dispositivo con avisos activos.',
    devices_hint: 'Quien figura como "Sin dispositivo" no recibe avisos con la pantalla apagada: tiene que abrir la app, iniciar sesión y tocar "Activar avisos". Un equipo solo recibe los avisos de la última persona que inició sesión en él.',
    role_waiter: 'Mozo', role_cashier: 'Caja', role_kitchen: 'Cocina', role_delivery: 'Delivery', role_driver: 'Repartidor', role_owner: 'Dueño (este panel)',
  },
  pt: {
    active: 'Avisos ativos', test: 'Testar', testing: 'Enviando…', test_ok: 'Teste enviado: em alguns segundos chega a notificação.', test_fail: 'Não foi possível enviar o teste',
    test_nodevice_title: 'O teste não chegou a nenhum dispositivo', test_nodevice: 'Este aparelho não está inscrito nos avisos. Saia, entre de novo e toque em "Ativar avisos". Se já ativou, confira se as notificações do navegador estão permitidas.',
    needs_enable: 'Avisos desativados: você não vai receber pedidos com a tela apagada.', enable: 'Ativar avisos',
    denied: 'Você bloqueou as notificações. Ative no cadeado da barra do navegador (Permissões → Notificações) ou em Ajustes do telefone → Apps → Notificações.',
    unsupported: 'Este navegador não recebe avisos com o app fechado. No iPhone: instale o app em Compartilhar → Adicionar à Tela de Início e abra por lá.',
    blocked: 'Não foi possível carregar o serviço de avisos (bloqueador ou sem conexão).', retry: 'Tentar de novo',
    devices_title: 'Avisos nos aparelhos', devices_refresh: 'Atualizar', devices_ok: 'Com avisos', devices_none: 'Sem aparelho', devices_unknown: 'Não foi possível consultar',
    devices_error: 'Não foi possível consultar os aparelhos. Tente de novo em instantes.',
    devices_all_ok: 'Todos têm pelo menos um aparelho com avisos ativos.',
    devices_hint: 'Quem aparece como "Sem aparelho" não recebe avisos com a tela apagada: precisa abrir o app, entrar e tocar em "Ativar avisos". Um aparelho só recebe os avisos da última pessoa que entrou nele.',
    role_waiter: 'Garçom', role_cashier: 'Caixa', role_kitchen: 'Cozinha', role_delivery: 'Delivery', role_driver: 'Entregador', role_owner: 'Dono (este painel)',
  },
  en: {
    active: 'Alerts on', test: 'Test', testing: 'Sending…', test_ok: 'Test sent: the notification should arrive in a few seconds.', test_fail: 'Could not send the test',
    test_nodevice_title: 'The test did not reach any device', test_nodevice: 'This device is not subscribed to alerts. Log out, log back in and tap "Turn on alerts". If already on, check that browser notifications are allowed.',
    needs_enable: 'Alerts are off: you will not get orders while the screen is off.', enable: 'Turn on alerts',
    denied: 'Notifications are blocked. Enable them from the lock icon in the browser bar (Permissions → Notifications) or in phone Settings → Apps → Notifications.',
    unsupported: 'This browser cannot get alerts while the app is closed. On iPhone: install the app via Share → Add to Home Screen and open it from there.',
    blocked: 'The alerts service could not be loaded (blocker or offline).', retry: 'Retry',
  },
};

export const usePushT = () => {
  const { lang } = useSettings();
  // La función debe ser estable (cambia solo con el idioma): si se recrea en cada render,
  // los useCallback/useEffect que la usan como dependencia se disparan en bucle (recargas y parpadeo).
  return useMemo(() => {
    const dict = TXT[lang] || TXT.es;
    return (key) => dict[key] || TXT.es[key] || key;
  }, [lang]);
};

export default TXT;
