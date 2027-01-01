# Comisiones del AMM y tesorería del creador — WORLD COLONIES

**Decisión aprobada:** las comisiones generadas por las posiciones LP del protocolo se cobran automáticamente una vez al día y se liquidan a favor de la cuenta del creador. Esta política se aplica durante la temporada; no se posterga hasta el cierre.

## 1. Flujo diario obligatorio

Una ejecución diaria debe recolectar las comisiones disponibles de las dos posiciones LP propiedad del protocolo:

- Posición inicial, identificada por `positionTokenId`.
- Posición secundaria financiada por las ventas, identificada por `activePositionTokenId`, cuando exista.

El cobro debe mantener intacta la liquidez principal de ambas posiciones. La operación de recolección retira únicamente las comisiones acumuladas, sin reducir la liquidez de los NFT.

En cada ciclo diario:

1. Las comisiones cobradas en **WLD** se transfieren a la cuenta del creador configurada para el proyecto.
2. Las comisiones cobradas en **token de temporada** se intercambian por WLD **en el mismo pool Uniswap v4 WLD/token de esa temporada**.
3. El WLD obtenido en ese intercambio se transfiere a la misma cuenta del creador.
4. Se registra on-chain el ciclo, las cantidades cobradas por activo, el resultado del intercambio y el importe total de WLD enviado al creador.

El destinatario es la tesorería del creador configurada para el proyecto. No se elige libremente en cada llamada de cobro.

## 2. Automatización y frecuencia

- La frecuencia aprobada es **una vez al día**.
- El control del intervalo debe ser on-chain y verificable; no puede depender únicamente del reloj de un servicio externo.
- La ejecución debe poder ser disparada por un keeper/servicio de automatización sin entregar la clave del owner ni permisos administrativos generales.
- El contrato debe impedir cobros duplicados dentro del mismo intervalo diario.
- La automatización debe comprobar si existe una posición secundaria antes de intentar recolectar sus comisiones.
- La ejecución debe ser idempotente y registrar el resultado para permitir monitoreo y recuperación.

La cadena no inicia transacciones por sí sola: el componente de automatización debe enviar la llamada diaria al método público y restringido por el intervalo on-chain. La operación no requiere una acción manual diaria del administrador.

## 3. Conversión en el mismo pool

El token de temporada se convierte directamente contra el pool WLD/token de esa misma temporada. No se utiliza un pool externo ni una ruta alternativa.

La conversión no debe utilizar el capital principal aportado a la liquidez, los fondos pendientes de aportes secundarios ni los saldos reservados para otras funciones. Solo puede vender los tokens identificados como comisiones LP cobradas.

El pool aprobado utiliza fee tier **0,30% (`3000`)** y tick spacing **60**. La operación debe respetar los límites de ejecución configurados para la conversión; no se deben introducir ratios fijos ni precios garantizados.

Si una conversión no puede completarse, no debe venderse el capital principal ni transferirse token de temporada como si fuera WLD. El importe no convertido debe permanecer identificable como comisión pendiente, con un mecanismo seguro de reintento. El tratamiento exacto de un ciclo parcialmente ejecutado debe garantizar que no se repitan cobros ni pagos.

## 4. Separación contable

Las comisiones LP son independientes de:

- El pozo de premios de la temporada.
- Los ingresos comerciales distribuidos según el reparto contractual: 72,5% premios, 12,5% desarrollo y operación, 10% creador y 5% liquidez.
- El capital principal aportado a las posiciones LP.
- El 5% de WLD de ventas que recibe `SeasonLiquidityManager` para financiar aportes de liquidez.

Las comisiones LP no se incorporan automáticamente a la liquidez ni al pozo de premios: se liquidan a favor del creador mediante el flujo diario descrito.

## 5. Estado de implementación

La implementación actual permite que el owner recolecte las comisiones de las posiciones inicial y secundaria indicando un destinatario. **Eso no implementa la decisión aprobada:** faltan el cobro diario automático con intervalo on-chain, la contabilización aislada de las comisiones, el intercambio del token de temporada en el mismo pool, la transferencia del WLD a la cuenta del creador y el disparador de automatización con permisos limitados.

Hasta completar y probar todo ese ciclo, no debe presentarse como implementado ni listo para producción.
