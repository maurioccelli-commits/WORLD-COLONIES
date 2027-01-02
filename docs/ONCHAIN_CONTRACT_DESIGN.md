# Diseño on-chain — WORLD COLONIES

Este documento describe la arquitectura de la candidata actual. Las reglas completas están en `SEASONAL_GAMEPLAY_SPEC.md`; las reglas para jugadores están en `PLAYER_RULES.md`. Las especificaciones históricas de reservas ofensivas/defensivas y reparto 70/20/10 quedan obsoletas.

## 1. Contratos y responsabilidades

| Contrato | Responsabilidad |
|---|---|
| `SeasonManager` | Ciclo de vida de temporadas, fases, módulos autorizados y pausa de operaciones de juego. |
| `SeasonToken` | ERC-20 de temporada, saldos elegibles y consumo de elegibilidad al transferir/gastar. |
| `SeasonalLandNFT` | Parcelas soulbound, inventario de venta y reserva de premios. |
| `SeasonalLandSale` | Compra individual/agrupada, selección interna de IDs y reparto WLD. |
| `LandProgression` | Niveles 1–10, especializaciones, costos y defensa automática. |
| `ProductionEngine` | Producción por parcela, reclamo global y liquidación exacta al cierre. |
| `SeasonEventEngine` | Multiplicadores de producción preconfigurados y congelados al iniciar la temporada. |
| `CombatAvatarNFT` / `CombatAvatarSale` | Avatares soulbound y compra en WLD. |
| `CombatEngine` | Rondas de seis horas, fuerza desde saldo de wallet, límites por avatar/objetivo y robo determinista. |
| `CombatConsumables` | Escudos y potenciadores WLD, inventario no transferible y reparto de ventas. |
| `MerklePrizeVault` | Depósitos WLD, raíz Merkle, claims individuales y barrido de premios vencidos. |
| Indexador externo | Reconstrucción del ranking final y generación del árbol Merkle. La puntuación histórica on-chain de SeasonToken es la fuente de verdad. |

`RankingEngine` puede permanecer como componente auxiliar/compatibilidad, pero no es fuente autoritativa ni requisito para acreditar puntuación, cerrar producción o publicar la raíz Merkle. `SeasonToken` intenta sincronizarlo en modo best-effort: si falla, emite `RankingEngineSyncFailed` y conserva la puntuación/evento autoritativos sin revertir la operación del jugador. La clasificación final se reconstruye mediante el indexador externo y se compromete mediante Merkle.

## 2. Permisos y límites

- `SeasonManager.owner()` administra temporadas y configura módulos.
- Las ventas autorizadas depositan WLD en `MerklePrizeVault` con el ID de temporada correspondiente.
- `ProductionEngine` puede acuñar producción y actualizar elegibilidad.
- `LandProgression` puede ejecutar mejoras y consumir token de temporada de acuerdo con las reglas del token.
- `CombatEngine` puede liquidar producción pendiente, mover elegibilidad asociada al robo y consumir un potenciador.
- `CombatConsumables` debe compartir el mismo `SeasonManager`, temporada, NFT de parcelas y `CombatEngine`. El vínculo se verifica en ambos sentidos antes de iniciar la temporada.
- El módulo `Consumables` usa el ID 9 de `SeasonManager`.
- La pausa de módulos de juego no pausa las transferencias ERC-20 ni las ventas DEX externas del token.

## 3. Compra agrupada de parcelas

1. El jugador indica una cantidad de 1–100 desde la sección de compra.
2. El contrato identifica internamente los IDs disponibles de forma determinista.
3. Reserva/retira esos IDs del inventario, cobra el total WLD, distribuye ingresos y acuña los NFT.
4. La selección, cobro, reparto y mint ocurren en una sola transacción; si falla una etapa, toda la transacción revierte.
5. El navegador no envía una lista de IDs y no depende de aleatoriedad externa.

La interfaz envía la compra completa en una sola operación atómica de hasta 100 parcelas; el contrato valida la cantidad y selecciona internamente todos los IDs disponibles.

## 4. Producción y reclamos

- Nivel 1 produce 1 token de temporada/h y cada nivel duplica hasta 512 token de temporada/h en nivel 10.
- La especialización minera agrega 2,5 puntos porcentuales por nivel, máximo25%.
- Reclamo global: una llamada reclama todas las parcelas del jugador. Intervalo de 3 horas por wallet; primer reclamo 3 horas después de la primera parcela acuñada.
- Reclamos normales permitidos en fases 1 y 2, bloqueados durante Guerra total.
- Al cierre, el motor liquida producción hasta `endTime`, incluida la fracción final.
- La producción reclamada queda en la wallet y no puede ser robada. Solo el saldo pendiente no reclamado en la parcela es objetivo de robo.

## 5. Combate y cálculo

- Rondas fijas de 6 horas: 22:00, 04:00, 10:00 y 16:00 hora Argentina (UTC−3).
- Un intento por avatar por ronda. La wallet no puede repetir el mismo objetivo en la misma ronda.
- El saldo token de temporada de la wallet se divide por la cantidad de avatares; no se reserva ni se quema por atacar.
- Defensa automática: 10 puntos porcentuales por nivel; especialización defensiva agrega 1 punto por nivel, máximo110%.
- Umbrales por avatar: 12,5/25/50/100/200/400/800/1.600/3.200/6.400 token de temporada para 10%–100%.
- Potenciador: +25 puntos porcentuales fijos, máximo125%.
- Empate: gana el defensor.

Si `A > D`, el botín individual es:

`R = P × 0,50 × ((A − D) / A)`

Si `A ≤ D`, el robo es cero. `P` es la producción pendiente real al instante del ataque. El límite de 50% aplica por ataque individual; varios atacantes se procesan secuencialmente sobre el saldo actualizado.

## 6. Consumibles

- Escudo: precio configurado y publicado para cada temporada, dura 3h y permite dos activaciones por parcela por día calendario de Argentina.
- Escudo y potenciador: cada precio se configura y publica por temporada antes de su inicio. El potenciador suma 25 puntos porcentuales y se consume al ejecutar el ataque.
- `SeasonManager.setSeasonPrices` configura los precios de parcela, avatar, escudo y potenciador antes del inicio; al comenzar la temporada quedan congelados.
- El reparto de ventas es fijo para parcelas, avatares y consumibles: 72,5% premios, 12,5% desarrollo/operación (incluido el gas de la DApp), 10% creador y 5% liquidez. El contrato de consumibles rechaza cualquier variante.
- El escudo activo bloquea ataques durante su ventana.

## 7. Elegibilidad y premios

- Producción efectivamente reclamada y robos válidos con botín positivo acreditan puntuación histórica.
- Compras, transferencias, ventas y gastos de token de temporada no modifican la puntuación. Las transferencias ERC-20 permanecen habilitadas tras `endTime` y durante la publicación Merkle y la ventana de claims; no existe período de revisión de 24 horas. El ranking no depende del balance.
- El indexador consulta `rankingScoreOf`, métricas A–D y posesión de una parcela comprada en el bloque snapshot.
- Hoja Merkle: `keccak256(abi.encode(seasonId, snapshotBlock, account, rankingScore, rank, amount))`.
- El ganador debe poseer una parcela comprada en esa temporada y quemar token de temporada por el importe exacto de su puntuación final. No conserva ni bloquea un saldo del snapshot.
- La quema y el pago WLD son atómicos; si cualquiera falla, la transacción completa revierte.
- No existe período de revisión obligatorio de 24 horas. Tras publicar la raíz, el owner registra las tres verificaciones administrativas y activa manualmente los claims.
- Hasta 100 posiciones; los pesos ocupados se normalizan para distribuir el pozo completo. El plazo de claims es de 30 días desde la activación manual; los premios no reclamados se barren después de ese plazo.

## 8. Reparto de ingresos

Reparto aprobado de ventas de parcelas y avatares:

- 72,5% pozo de premios.
- 12,5% desarrollo y operación, incluido el gas de la DApp.
- 10% creador.
- 5% liquidez.

Los consumibles usan el mismo reparto contractual 72,5/12,5/10/5 que parcelas y avatares.

El 5% WLD de todas las ventas se registra en `SeasonLiquidityManager` con un contador global de unidades. Cada 10 unidades genera un lote secundario hasta el snapshot exacto; el remanente menor a 10 se procesa únicamente al cierre final. El pool inicial se crea con 1 WLD + 20.000 tokens de temporada y un `SeasonLiquidityHook` en `PoolKey` que bloquea swaps y retiros por debajo del mínimo configurado. Los aportes secundarios usan el precio vigente mediante `StateLibrary`, sin swaps ni ratios fijos; WLD no emparejado queda pendiente.

## 9. Atomicidad y controles de seguridad

- Compras de parcelas: selección/cobro/reparto/mint atómicos.
- Ataques: liquidación del saldo pendiente, cálculo y actualización de elegibilidad atómicos.
- Claims: prueba, validación del saldo exacto, quema y pago atómicos.
- Consumibles: cobro WLD, reparto y acreditación de inventario atómicos.
- El indexador no puede alterar saldos elegibles on-chain; la raíz final sí requiere revisión y publicación administrativa.
- No se debe publicar una raíz, iniciar ventas ni habilitar operaciones de Mainnet sin validar los módulos, las direcciones y los parámetros de la temporada.
