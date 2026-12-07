# Plan de mejoras: Alas Delivery

## Cómo usar este plan
- Una fase por vez. En cada chat, sube el zip más reciente y este archivo, y pide: "Hacé la fase N".
- Al terminar una fase: publicar, probar con la lista "Listo cuando" y recién ahí marcarla.
- Las reglas importantes se validan en el servidor, no solo en pantalla.
- Textos en español, portugués e inglés. Cada negocio ve solo sus datos.

## Estado
- [ ] Fase 1: Producto agotado (hecha, falta probar)
- [ ] Fase 2: Horarios y pausa de pedidos (hecha, falta probar)
- [ ] Fase 3: Apertura y cierre de caja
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

## Fase 3: Apertura y cierre de caja (grande)
- Abrir turno con un monto inicial.
- Registrar retiros e ingresos de efectivo.
- Rendición de cada repartidor.
- Al cerrar: efectivo esperado, efectivo contado y diferencia.
- Solo los gastos pagados en efectivo desde la caja descuentan del turno.
- Historial de turnos con quién abrió y cerró.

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
