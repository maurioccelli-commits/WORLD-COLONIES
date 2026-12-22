# Estado del proyecto — WORLD COLONIES

**Estado de trabajo:** rama `design/season-phases-and-land-levels`, PR #3 abierto en borrador. No hay contratos desplegados en World Chain Sepolia ni Mainnet. Mainnet continúa bloqueada y no se debe activar la venta.

## Reglas funcionales vigentes

- Cada temporada es independiente: token, parcelas, niveles, ranking y pozo propios.
- Preventa de 72 horas; después, 14 días productivos. Los primeros 7 días son protegidos y los últimos 7 permiten combate.
- Cada parcela tiene cinco niveles: producción de 1, 2, 4, 8 y 16 tokens por hora.
- Mejoras: 10, 20, 40 y 80 tokens, equivalentes a diez horas de producción al nivel actual. El pago se quema.
- La mejora liquida la producción pendiente al nivel anterior antes de cambiar la tasa.
- El jugador asigna tokens elegibles a ataque y defensa: 1 token = 1 punto porcentual de fuerza. La propuesta documentada utiliza reserva ofensiva por wallet y defensa por parcela; la granularidad defensiva aún debe confirmarse.
- Se mantienen cinco intentos de ataque por wallet cada seis horas.
- La compra de parcelas se distribuye 70% premios de temporada, 20% desarrollo/operación y 10% creador.

## Implementado en la rama de trabajo

- `SeasonManager`: preventa de 72 horas, temporada productiva de 14 días, 7 días protegidos y 7 días de combate.
- `SeasonalLandSale`: solo enruta ventas durante la ventana de preventa válida.
- `CombatEngine`: bloquea ataques fuera de la fase de combate, exige al menos una hora de producción robable y consume la reserva ofensiva elegida junto con la instantánea defensiva de la parcela. La curva de probabilidad y el porcentaje de botín siguen siendo provisionales.
- `SeasonToken`: quema autorizada de tokens para mejoras; descuenta elegibilidad desbloqueada primero y respeta tokens bloqueados.
- `ProductionEngine`: niveles efectivos 1–5, tasas 1/2/4/8/16 tokens por hora, costos 10/20/40/80, liquidación por tramos, conservación de fracciones y cambio de nivel atómico con quema.
- `ForceAllocationEngine`: asignación de tokens elegibles a reserva ofensiva por wallet y defensa por parcela; mantiene reservas bloqueadas, evita comprometer la misma reserva dos veces y congela la defensa de una parcela durante un ataque pendiente.
- Script de despliegue de Sepolia: fija nivel 1 en 1 token/hora, autoriza al motor de producción como burner y despliega/configura el módulo de asignación.

## Validación pendiente

Los cambios de niveles y producción se acaban de incorporar al PR. **No se debe conservar como vigente el resultado anterior de 36 contratos/44 pruebas**, porque corresponde a una revisión anterior a estos cambios. La nueva revisión debe compilar y ejecutar toda la suite antes de declarar pruebas aprobadas.

## Pendientes principales

1. Ejecutar CI completo y corregir cualquier fallo.
2. Implementar módulo de asignación/retiro de ataque y defensa, reservas, locks y snapshots por combate.
3. Actualizar `CombatEngine` para utilizar fuerza manual, en lugar de holding automático.
4. Definir fórmula de probabilidad y porcentaje de botín.
5. Resolver aleatoriedad verificable compatible con World Chain.
6. Resolver el NFT/registro de parcelas por temporada: el NFT actual es global y su límite de 18.000 es histórico, lo que no permite reiniciar parcelas por temporada.
7. Actualizar UI, ABI y pruebas de integración.
8. Completar pruebas de invariantes, fuzzing, estrés con 18.000 parcelas/wallets, medición de gas y auditoría.

## Arquitectura y seguridad

- Solidity/EVM es la fuente de verdad para propiedad, temporadas, producción, saldos elegibles, combate, ranking y premios.
- Rust puede utilizarse para indexación, analítica y simulaciones, nunca para adjudicar unilateralmente resultados económicos.
- Las parcelas NFT son soulbound; no se pueden transferir, vender ni reasignar.
- El token de cada temporada es independiente. Compras y transferencias normales no crean elegibilidad.
- No se han creado pools Uniswap ni aportado liquidez.
- El script bloquea Mainnet. No desplegar, activar venta ni combate antes de completar validación y seguridad.

## Repositorio y revisión

- Repositorio: https://github.com/maurioccelli-commits/WORLD-COLONIES
- Rama de trabajo: `design/season-phases-and-land-levels`
- PR #3: https://github.com/maurioccelli-commits/WORLD-COLONIES/pull/3
- Rama principal: `main` (sin integrar los cambios del PR).
