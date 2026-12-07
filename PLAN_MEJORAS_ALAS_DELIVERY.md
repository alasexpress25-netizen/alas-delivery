# Plan de mejoras: Alas Delivery

## Cómo usar este plan
- Una fase por vez. En cada chat, sube el zip más reciente y este archivo, y pide: "Hacé la fase N".
- Al terminar una fase: publicar, probar con la lista "Listo cuando" y recién ahí marcarla.
- Las reglas importantes se validan en el servidor, no solo en pantalla.
- Textos en español, portugués e inglés. Cada negocio ve solo sus datos.

## Estado
- [x] Fase 1: Producto agotado (hecha y publicada; las pruebas quedan para el final)
- [x] Fase 2: Horarios y pausa de pedidos (hecha y publicada, bot incluido; las pruebas quedan para el final)
- [ ] Fase 3: Apertura y cierre de caja (etapas 3.1 a 3.7, en curso)
- [ ] Fase 4: Vencimientos de gastos fijos
- [ ] Fase 5: Registro de actividad
- [ ] Fase 6: Impresión de comandas y tickets
- [ ] Fase 7: Clientes frecuentes y cupones
- [ ] Fase 8: Recetas y costo por plato

## Fase 1: Producto agotado (chica)
- Botón "Agotado / Disponible" en el menú, accesible desde admin, caja y cocina.
- El producto agotado no se puede pedir en tienda, mesa (QR), mozo, venta rápida ni bots.

**Resuelto:** si un plato se agota con el carrito ya armado, tienda y mesa no envían el pedido, sacan el plato del carrito y avisan cuál fue para confirmar de nuevo. La venta rápida también valida agotados. Los bots ya avisan que cambió el carrito (mensaje genérico).

**Listo cuando:** se marca un plato agotado y ningún canal lo acepta, ni con la página ya abierta.

**Pruebas de la fase 1:**
- [ ] Marcar un plato agotado con el usuario de cocina.
- [ ] Marcar otro con el usuario de caja.
- [ ] Confirmar que no aparece en tienda, mesa (QR), mozo ni venta rápida (con la página ya abierta, intentar enviarlo: debe avisar cuál se agotó).
- [ ] Confirmar que los bots de chat y voz no lo ofrecen ni lo aceptan.
- [ ] Volver a "Disponible" y confirmar que regresa a los mismos canales.

## Fase 2: Horarios y pausa de pedidos (chica)
- La tienda ya tiene horarios (`business_hours`) e indica si está abierta, pero el servidor no rechaza pedidos fuera de hora. Completar eso y sumar turnos partidos.
- Botón "Pausar pedidos" con mensaje para el cliente.
- Afecta tienda y bots. El personal puede seguir cargando pedidos.

**Pruebas:** guardar horarios con dos turnos, probar un cierre pasada la medianoche, pausar desde caja y cocina, e intentar pedir en tienda, bot de chat y bot de voz. Verificar el texto que muestran los bots al rechazar.

**Listo cuando:** fuera de horario o en pausa se ve el menú, pero no se puede enviar el pedido.

## Fase 3: Apertura y cierre de caja (grande, dividida en etapas)
Objetivo: abrir turno con monto inicial, registrar retiros e ingresos de efectivo, rendición de repartidores y cierre con efectivo esperado, contado y diferencia. Solo los gastos pagados en efectivo desde la caja descuentan del turno. Historial con quién abrió y cerró.

**Hallazgos del estado actual (base y repo):**
- Los métodos de pago no dicen cuáles son efectivo: se llaman "Efectivo", "Dinheiro", etc., y casi todos tienen `name_key` vacío. Hace falta una marca `is_cash`.
- Los pagos (`payments`) ya guardan fecha, método y quién cobró. El efectivo esperado se calcula por el rango de tiempo del turno, sin tocar los flujos de cobro existentes.
- `cash_expenses` y `cash_incomes` hoy solo los maneja el dueño/admin (RLS `is_restaurant_manager`) y no distinguen si el gasto salió de la caja.
- El repartidor no registra cuánto efectivo cobró ni cuánto rindió; solo existe `delivery_orders.payment_method` como texto.
- Las cancelaciones y estados de cobro ya existen: solo los pagos en estado `paid` suman al efectivo esperado.

**Etapas (cada una se publica sola, las pruebas quedan para el final):**
- [x] **3.1 Base de datos:** marca `is_cash` en métodos de pago (autodetectando Efectivo/Dinheiro/Cash), tabla de turnos (`cash_shifts`) con un solo turno abierto por local, tabla de movimientos de efectivo, RLS y funciones en el servidor para abrir y cerrar.
- [ ] **3.1b Tipos de pago predeterminados (en curso):** cada método de pago tiene un tipo de una lista cerrada (`kind`: cash, card_debit, card_credit, transfer, pix, mercado_pago, other) y `is_cash` sale del tipo, no del nombre. El panel "% descuentos" solo deja elegir de la lista. Falta: correr `caja_turnos_tipos_pago.sql` en Supabase y publicar el código.
- [ ] **3.2 Apertura y movimientos en la pantalla de caja:**
  - [ ] 3.2.1 Abrir turno con monto inicial; aviso si no hay turno abierto.
  - [ ] 3.2.2 Registrar retiros e ingresos de efectivo con motivo.
- [ ] **3.3 Gastos desde la caja:** casilla "pagado en efectivo desde la caja" en el gasto, ligado al turno abierto. Incluye el ajuste pendiente de que el cajero cargue ingresos y gastos manuales.
- [ ] **3.4 Rendición de repartidores:**
  - [ ] 3.4.1 Registrar el efectivo que cobró cada repartidor (pedidos en efectivo entregados).
  - [ ] 3.4.2 Registrar lo que rinde a la caja y mostrar la diferencia por repartidor.
- [ ] **3.5 Cierre de turno:** efectivo esperado = monto inicial + ventas en efectivo + ingresos + rendiciones - retiros - gastos de caja; efectivo contado; diferencia. El servidor valida y no deja cerrar dos veces.
- [ ] **3.6 Historial de turnos (admin):** lista con quién abrió y cerró, montos y diferencia, con detalle de cada turno.
- [ ] **3.7 Textos en es/pt/en y ajustes finales.**

**Listo cuando:** un turno de prueba con ventas, un gasto y un retiro cierra con diferencia cero.

## Fase 4: Vencimientos de gastos fijos (chica)
- Marcar un gasto como mensual y elegir su día de vencimiento.
- Aviso de "por vencer", "vencido" y "pagado".
- Registrar el pago crea el gasto, sin duplicarlo.

**Listo cuando:** el alquiler aparece pendiente cada mes hasta que se registra.

## Fase 5: Registro de actividad (mediana)
- Guardar quién canceló, cambió un cobro, dio una cortesía o descuento, o borró un gasto o ingreso.
- Vista solo para el dueño o admin, con filtro por fecha y persona.

**Listo cuando:** cada una de esas acciones queda registrada y nadie puede editar el registro.

## Fase 6: Impresión (mediana)
- Comanda de cocina y ticket del cliente en formato de 58 y 80 mm.
- Primera versión: imprimir desde el navegador, con botón y diálogo de impresión.
- La impresión automática sin diálogo depende del equipo y la impresora. Definir el modelo antes de hacerla.

**Listo cuando:** se imprime legible en la impresora real del local.

## Fase 7: Clientes frecuentes y cupones (mediana)
- Historial de compras por cliente.
- Cupones con vencimiento, monto mínimo y límite de usos.
- Premio por cantidad de pedidos.
- Pedir consentimiento antes de enviar promociones.

**Listo cuando:** un cupón vencido o ya usado se rechaza.

## Fase 8: Recetas y costo por plato (grande)
- Ingredientes y cantidades por plato, enlazados al inventario.
- Cada venta descuenta stock y una cancelación antes de cocinar lo devuelve.
- Costo y ganancia por plato.

**Antes de empezar:** el inventario debe tener unidades y costos bien cargados.

**Listo cuando:** vender un plato descuenta exactamente sus ingredientes, una sola vez.

## Ajustes chicos pendientes
- [ ] Permitir cancelar un pedido solo de bebidas hasta que el mozo lo entregue.
- [ ] Permitir que el cajero cargue ingresos manuales (hoy solo el admin).
