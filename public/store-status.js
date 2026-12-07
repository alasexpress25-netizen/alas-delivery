// Avisa al cliente cuando el local está cerrado o en pausa y frena el envío del pedido
(function () {
  var q = new URLSearchParams(location.search);
  var key = q.get('slug') || q.get('salon') || location.pathname.split('/').filter(Boolean).pop() || '';
  if (!key || /\.html$/.test(key)) return;
  var URL_ = 'https://fpiocfqsroszjgesleat.supabase.co/rest/v1/rpc/store_status';
  var KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZwaW9jZnFzcm9zempnZXNsZWF0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzEyMDk1NTQsImV4cCI6MjA4Njc4NTU1NH0.G6ZUIcQu37pM9EMQTGuD81sBl3DlDf93darkyL0Xed8';
  var pt = (q.get('lang') || navigator.language || '').indexOf('pt') === 0;
  var original = window.fetch.bind(window);
  var bar;
  function check() {
    return original(URL_, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_key: key }) })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (s) {
        if (!s) return null;
        window.__storeOpen = s.open;
        var text = s.paused && s.message ? s.message : (pt ? 'Não estamos recebendo pedidos agora. Você pode ver o cardápio.' : 'Ahora no estamos tomando pedidos. Podés mirar el menú.');
        if (!bar) {
          bar = document.createElement('div');
          bar.setAttribute('role', 'status');
          bar.style.cssText = 'position:sticky;top:0;z-index:9999;background:#b91c1c;color:#fff;padding:10px 16px;text-align:center;font:600 14px sans-serif';
          document.body.prepend(bar);
        }
        bar.textContent = text;
        bar.style.display = s.open ? 'none' : 'block';
        s.text = text;
        return s;
      }).catch(function () { return null; });
  }
  window.fetch = function (input, init) {
    var url = String((input && input.url) || input);
    if (!init || init.method !== 'POST' || !/\/order(\/|$|\?)/.test(url) || /cancel/.test(url)) return original(input, init);
    return check().then(function (s) {
      if (s && !s.open) return new Response(JSON.stringify({ success: false, error: s.text, code: 'store_closed' }), { status: 409, headers: { 'Content-Type': 'application/json' } });
      return original(input, init);
    });
  };
  document.addEventListener('DOMContentLoaded', check);
  setInterval(check, 60000);
})();
