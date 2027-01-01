# Comisiones del AMM y tesorería del creador — WORLD COLONIES

**Estado:** política objetivo aprobada, pero su ciclo completo aún no está implementado. `SeasonLiquidityManager` ya puede recolectar comisiones por separado desde las posiciones inicial y secundaria, pero hoy las envía al destinatario indicado por el owner; todavía no aplica el intervalo mínimo de 24 horas, no las contabiliza en una tesorería de comisiones separada ni ejecuta la liquidación final protegida a WLD. No tratar este flujo como listo para producción.

## 1. Separación contable

Las comisiones generadas por la posición de liquidez propiedad del protocolo se contabilizan en una tesorería de comisiones independiente.

Deben mantenerse separadas de:
- El pozo de premios de la temporada.
- Los ingresos de ventas distribuidos según el reparto contractual (72,5% premios, 12,5% desarrollo y operación, 10% creador y 5% liquidez).
- El capital principal aportado a la posición de liquidez.
- Cualquier otra tesorería o saldo operativo.

Las comisiones LP pertenecen al protocolo/tesorería que controla la posición. No se incorporan automáticamente a la liquidez ni al pozo de premios.

## 2. Frecuencia de cobro

El gestor AMM puede ejecutar la recolección de comisiones como máximo una vez por día por posición/temporada (intervalo mínimo de 24 horas entre cobros ordinarios).

- La operación diaria agrupa la recolección de los tokens de comisión disponibles y actualiza el registro contable.
- No se envían transacciones si no hay comisiones cobrables o si el importe no justifica la operación.
- La recolección diaria no distribuye fondos al creador ni vende token de temporada.
- Al finalizar la temporada se permite una recolección final de todo lo pendiente, aunque no hayan transcurrido 24 horas desde la última recolección ordinaria, para cerrar correctamente la contabilidad.

La automatización debe evitar ejecuciones repetidas, fallidas o innecesarias. El intervalo se controla con estado verificable, no solo con el reloj de un servicio externo.

## 3. Liquidación al finalizar la temporada

La distribución se realiza únicamente después de que la temporada haya finalizado y su liquidación esté confirmada.

1. **Comisiones WLD:** el total acumulado en WLD se transfiere al destinatario del creador configurado para esa temporada.
2. **Comisiones token de temporada:** el total acumulado en token de temporada se intercambia por WLD contra el pool de liquidez de la temporada. El WLD recibido, neto de la comisión de swap y costes aplicables, se transfiere al destinatario del creador.
3. **Cierre contable:** se registra por separado el importe original de cada token, el resultado del swap, el WLD transferido y cualquier saldo pendiente.

No se vende token de temporada ni se distribuyen las comisiones durante una temporada activa. No se utiliza el capital principal de la posición para completar la conversión o el pago.

## 4. Protección de la conversión token de temporada → WLD

La conversión del token de temporada debe ejecutarse con protecciones contractuales y parámetros explícitos:
- Slippage máximo configurable y mínimo de WLD aceptable.
- Límite de impacto de precio / desviación frente a una referencia robusta.
- Verificación de liquidez y de que la ruta corresponde al pool autorizado de la temporada.
- Rechazo de la operación si el precio, la liquidez o el resultado no cumplen los límites.
- No dividir una venta en múltiples swaps pequeños si eso aumenta el coste o empeora la ejecución.

Si no se puede vender con condiciones seguras, el token de temporada permanece en la tesorería de comisiones, identificado como saldo pendiente de liquidación. Se podrá reintentar posteriormente; no se fuerza una venta ni se toma WLD del capital principal.

El fee tier aprobado para el pool Uniswap v4 WLD/token de temporada es **0,30% (`3000`)**, con **tick spacing 60**. La ruta, el slippage máximo, el impacto máximo y la referencia de precio deben definirse antes de cada operación; no se presuponen automáticamente.

## 5. Seguridad e idempotencia

- La liquidación debe poder ejecutarse una sola vez por temporada, con estado explícito para cada etapa: recolección final, conversión token de temporada, transferencia WLD y cierre.
- Reintentar una etapa fallida no debe duplicar swaps ni pagos.
- El destinatario del creador queda fijado/configurado bajo control administrativo antes de la liquidación; los cambios deben quedar auditados y no permitir redirigir fondos ya liquidados.
- Las llamadas externas/keepers no pueden decidir el importe transferido ni saltarse los límites: el contrato calcula y valida los saldos y resultados.
- Una falta de liquidez o un swap revertido no debe bloquear la consulta ni la contabilidad de la temporada; deja la etapa pendiente de reintento.

## 6. Distinción respecto del 5% de ventas

Esta tesorería solo recibe las comisiones de swap generadas por la posición LP del protocolo. No reemplaza ni modifica el 5% de ventas destinado a la reserva de liquidez. Tampoco altera el reparto de premios ni el porcentaje del creador aplicado directamente a las ventas.
