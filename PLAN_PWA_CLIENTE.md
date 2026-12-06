# Plan: app instalable para el cliente ("Alas Mesa")

Estado: **pendiente, no implementado.** Este documento sirve para hacerlo después sin volver a investigar.

## 1. Qué se quiere

Una PWA **separada** de la del personal, que el cliente pueda instalar en su celular. Al abrirla:

1. Ve un texto simple que le explica qué hacer ("escaneá el QR de tu mesa").
2. Se abre la cámara y lee el QR de la mesa.
3. Al leerlo, se abre la pantalla de siempre (`ClientView`: menú, pedido, llamar al mozo, pagar).

**Es viable.** No hace falta backend nuevo. Lo único delicado es que hoy hay una sola PWA y ocupa todo el sitio.

## 2. El punto clave: identidad de la PWA

El navegador identifica cada PWA por su `id` y su `scope` (el "territorio" de URLs que cubre).
Hoy `public/manifest.json` tiene `id: "/"`, `scope: "/"` y `start_url: "/"`: la app del personal ocupa **todo** el dominio.
Si el cliente instalara desde `/`, instalaría la misma app del personal (con el login de PIN), no una nueva.

**Solución:** darle a la app del cliente su propio territorio: `/mesa/`.

| | Personal (hoy) | Cliente (nueva) |
|---|---|---|
| `id` | `/` | `/mesa/` |
| `scope` | `/` | `/mesa/` |
| `start_url` | `/` | `/mesa/?source=pwa` |
| Nombre | Alas Delivery | Alas Mesa (a definir) |

Al ser dos `id` distintos, Chrome/Edge/Safari las tratan como dos apps con dos iconos.

## 3. Cómo hacerlo en este proyecto (GitHub Pages, sin servidor propio)

Como el hosting es estático, la ruta `/mesa/` tiene que existir como archivo. **No** usar el truco de `404.html` para esto:
ese truco redirige a `/?p=...`, que está **fuera** del scope `/mesa/` y haría que la app instalada abra una barra de navegador.

1. **Pantalla nueva `ClientScanner`** (React, en `src/components/`). Se muestra cuando la ruta empieza con `/mesa` y **no** trae `?r=` y `?mesa=`. Si trae ambos, se muestra `ClientView` como hoy.
   En `App.jsx`, `AppContent` ya decide entre cliente y personal según `?mesa=&r=`; se agrega el caso del escáner antes de ese `if`.
2. **Un `index.html` propio para `/mesa/`.** Después de `npm run build`, copiar `dist/index.html` a `dist/mesa/index.html` cambiando 4 cosas con `sed`:
   - `<link rel="manifest" href="/mesa/manifest.webmanifest">`
   - `<title>Alas Mesa</title>`
   - `theme-color` y `apple-touch-icon` del cliente
   - (opcional) quitar el registro de `sw.js` si se decide usar otro service worker
   Se agrega como un paso `run:` en `.github/workflows/deploy.yml`, entre `npm run build` y `upload-pages-artifact`.
   Los assets de Vite usan rutas absolutas (`/assets/...`), así que el mismo shell funciona desde cualquier carpeta.
3. **`public/mesa/manifest.webmanifest`** (archivo nuevo):
   ```json
   {
     "name": "Alas Mesa - Pedí desde tu mesa",
     "short_name": "Alas Mesa",
     "id": "/mesa/",
     "start_url": "/mesa/?source=pwa",
     "scope": "/mesa/",
     "display": "standalone",
     "background_color": "#0f172a",
     "theme_color": "#ea580c",
     "icons": [
       { "src": "/mesa/icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any" },
       { "src": "/mesa/icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any" },
       { "src": "/mesa/icons/maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
     ]
   }
   ```
   Conviene un icono distinto al del personal (si no, en el celular de un mozo se confunden las dos apps).
4. **QR de las mesas.** `AdminQR.jsx` (línea ~145) genera `.../?mesa=N&r=ID`. Cambiar a `.../mesa/?mesa=N&r=ID`.
   - Los QR ya impresos **siguen funcionando** (abren en el navegador, como hoy). Solo no abrirán la app instalada.
   - Para que el QR abra la app instalada, la URL tiene que estar dentro de `/mesa/` (en Android, Chrome captura los enlaces dentro del scope de una app instalada). Hay que reimprimir los QR o mostrar un aviso en el admin.
5. **Service worker.** El `sw.js` actual (scope `/`) ya cubre `/mesa/` y tiene `fetch`, que Chrome exige para ofrecer "Instalar". El service worker de OneSignal vive en `/push/onesignal/` y no se toca.

## 4. La pantalla del escáner

### Texto para que el cliente entienda (borrador, es / pt / en)

**ES**
> **Pedí desde tu mesa**
> 1. Tocá **Escanear QR**.
> 2. Apuntá la cámara al código que está en tu mesa.
> 3. Se abre el menú: pedí, llamá al mozo o pagá desde acá.
>
> [ Escanear QR ]
> *¿No podés escanear? Escribí el número de mesa y el código del local.*

**PT**
> **Peça direto da sua mesa**
> 1. Toque em **Escanear QR**.
> 2. Aponte a câmera para o código que está na sua mesa.
> 3. O cardápio abre: peça, chame o garçom ou pague por aqui.

**EN**
> **Order from your table**
> 1. Tap **Scan QR**.
> 2. Point the camera at the code on your table.
> 3. The menu opens: order, call the waiter or pay from here.

Los textos van en un archivo `src/lib/scannerI18n.js` con el mismo formato que `clientI18n.js`.

### Cómo se lee el QR

- **Chrome / Edge / Android:** `BarcodeDetector` (nativo, sin librerías) sobre un `<video>` con `navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })`.
- **iPhone (Safari):** no tiene `BarcodeDetector`. Usar la librería `jsqr` (≈ 50 KB, se carga solo cuando se toca "Escanear") dibujando cada fotograma en un `<canvas>`.
- Al leer un texto: comprobar que es una URL de **este mismo dominio** con `r` y `mesa` (si no, mostrar "Este código no es de una mesa"). Si es válido, `window.location.assign('/mesa/?r=...&mesa=...')`. Nunca navegar a una URL ajena que venga en el QR.
- Detener la cámara (`stream.getTracks().forEach(t => t.stop())`) al salir de la pantalla.

### Extras que valen la pena

- **"Volver a mi mesa"**: guardar en `localStorage` la última mesa escaneada con la hora. Si pasaron menos de ~4 h, al abrir la app ofrecer un botón "Volver a la mesa 4 de Papa Pizza" además de escanear. Evita volver a escanear cada vez que el cliente cierra la app.
- **Botón "Instalar app"** (Android/Chrome/Edge): capturar el evento `beforeinstallprompt`, guardarlo y mostrar el botón en esta pantalla.
- **iPhone:** no existe el botón de instalar. Mostrar una guía de 2 pasos: "Compartir → Agregar a inicio". Es obligatorio instalar la app para recibir avisos push en iPhone.
- **Sin permiso de cámara:** mostrar un mensaje claro y un campo para escribir el código manualmente.

## 5. Avisos push al cliente

Ya quedó resuelto en esta entrega (archivos `database/migrations/avisos_contadores_y_cliente.sql` y `database/functions/onesignal-push/index.ts`).
Con la PWA instalada funciona mejor aún: en iPhone el push **solo** llega si la app está instalada.
Pedir el permiso de notificaciones **después** de escanear (en `ClientView`, botón "Avisarme cuando esté listo"), nunca al abrir la app, para que el cliente entienda para qué.

## 6. Decisiones que hay que tomar antes de empezar

1. **Nombre e icono** de la app del cliente (genérica "Alas Mesa" para todos los locales, o con marca propia).
   La opción genérica es la simple. Una app con el nombre/logo de cada local exigiría un manifest dinámico por local (una función que lo devuelva) y que cada cliente instale una app por local. No lo recomiendo para la primera versión.
2. **Ruta**: `/mesa/` (recomendada, sin costo extra) o un subdominio como `mesa.alastecno.com` (más limpio, pero requiere DNS y otro despliegue de Pages).
3. **QR ya impresos**: ¿se reimprimen con la URL nueva o se deja que los viejos abran en el navegador?

## 7. Pruebas de aceptación

- [ ] En Android/Chrome: abrir `/mesa/` → aparece "Instalar app" → instalar → aparece **un icono nuevo**, distinto al del personal.
- [ ] La app instalada abre directo el escáner, sin barra de navegador.
- [ ] Escanear el QR de una mesa abre `ClientView` de esa mesa, dentro de la app.
- [ ] Escanear con la cámara nativa del celular un QR nuevo abre la app instalada (Android).
- [ ] Un QR viejo (`/?mesa=&r=`) sigue funcionando en el navegador.
- [ ] Un QR cualquiera (otra web) muestra "Este código no es de una mesa" y no navega.
- [ ] iPhone: la guía "Compartir → Agregar a inicio" se ve; ya instalada, la cámara funciona y el push llega.
- [ ] La app del personal (`/`) no cambió: sigue con su icono y su login.
- [ ] Permiso de cámara denegado: se ve el mensaje y el ingreso manual.

## 8. Esfuerzo estimado

Medio día a un día: pantalla del escáner (~3 h), manifest + shell + paso del workflow (~1 h), cambio del QR en `AdminQR` (~15 min), textos y pruebas en un Android y un iPhone reales (~2 h).

## 9. Riesgos

- El shell copiado a `dist/mesa/index.html` tiene que regenerarse en cada build (por eso va en el workflow, no a mano), porque los nombres de los archivos de `assets/` cambian en cada versión.
- Si algún día se cambia el `scope` o el `id` después de que haya gente con la app instalada, esos usuarios quedan con la versión vieja: fijarlos bien desde el primer día.
- La cámara solo funciona en HTTPS (ya lo es) y, en iPhone, el permiso se vuelve a pedir si la app instalada se reinstala.
