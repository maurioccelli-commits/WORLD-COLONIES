# Arquitectura técnica — WORLD COLONIES

Este documento describe la arquitectura de la candidata actual. Para las reglas exactas, consultar `SEASONAL_GAMEPLAY_SPEC.md`; para el estado de despliegue, `PROJECT_STATUS.md`.

## 1. Plataforma

- EVM sobre World Chain; objetivo de producción: chain ID 480 y World App Mini App.
- Solidity y Hardhat para contratos y pruebas.
- Mini App web estática, con MiniKit como única vía de firma en el cliente principal.
- World ID opcional, sin efecto en economía ni elegibilidad.

## 2. Arquitectura on-chain

### Núcleo de temporada

- `SeasonManager`: temporadas, fases, módulos y permisos.
- `SeasonToken`: ERC-20 de temporada y ledger de elegibilidad. Su nombre y símbolo se pasan al crear el contrato y son datos públicos on-chain desde ese momento; ocultarlos en la interfaz antes del inicio no los hace confidenciales frente a exploradores o consultas RPC. Si la regla exige secreto también frente a observadores de la cadena, se necesita un diseño commit-reveal antes del despliegue.
- `SeasonalLandNFT` / `SeasonalLandSale`: parcelas soulbound y ventas agrupadas atómicas.
- `CombatAvatarNFT` / `CombatAvatarSale`: avatares soulbound.
- `LandProgression`: niveles 1–10, especializaciones y defensa automática.
- `ProductionEngine`: producción por parcela, reclamo global cada 3 horas y liquidación exacta al cierre.
- `SeasonEventEngine`: multiplicadores configurados antes del inicio y congelados al comenzar.

### Combate y consumibles

- `CombatEngine`: rondas fijas de seis horas, intentos por avatar, límite de un objetivo por jugador/ronda, fuerza derivada del saldo de wallet y robo determinista.
- El token de temporada no se reserva ni se quema por atacar; se divide por la cantidad de avatares.
- La defensa se calcula por nivel y especialización; no hay reserva defensiva.
- `CombatConsumables`: escudos de tres horas y potenciadores de +25 puntos porcentuales. Se vincula al mismo `SeasonManager`, `CombatEngine`, `seasonId` y NFT de parcelas.
- El módulo `Consumables` es el módulo 9 de `SeasonManager`.

### Premios y ranking

- `MerklePrizeVault`: depósitos WLD, raíz Merkle, claims individuales y barrido de premios vencidos.
- `RankingEngine` es un componente auxiliar de compatibilidad/diagnóstico; no es fuente autoritativa ni requisito para cerrar producción o publicar la raíz Merkle. La sincronización desde `SeasonToken` es best-effort y nunca revierte la puntuación del jugador; los fallos emiten `RankingEngineSyncFailed`.
- El indexador externo reconstruye el ranking en el bloque snapshot usando `rankingScoreOf`, métricas de desempate y `purchasedLandCountOf`. La puntuación histórica on-chain es la fuente de verdad.
- La hoja Merkle liga temporada, bloque, wallet, puntuación histórica, posición e importe.
- Para cobrar, el ganador debe poseer una parcela comprada en esa temporada y quemar token de temporada igual a su puntuación final; no necesita conservar los tokens del snapshot.
- La quema y el pago WLD son atómicos. No existe período de revisión de 24 horas: tras publicar la raíz, el owner registra las tres verificaciones administrativas y activa manualmente los claims.

## 3. Flujos atómicos

### Compra agrupada de parcelas

El contrato selecciona internamente los IDs disponibles, cobra el total, distribuye WLD y acuña todos los NFT en una sola transacción atómica. No recibe listas de IDs desde el navegador ni utiliza VRF. El contrato admite de 1 a 100 parcelas y el cliente construye una única UserOperation con `approve(WLD)` + `buyAvailableLands(quantity)`. Esto demuestra la capacidad del contrato y del payload del cliente, no la aceptación del lote máximo por World App. La documentación oficial confirma que MiniKit ejecuta atómicamente varias llamadas dentro de World App, pero no publica un máximo de llamadas ni un límite de gas aplicable a esta compra. Por eso `WC_WORLD_APP_BATCH_READY` permanece en `false` y todas las compras agrupadas siguen bloqueadas hasta una prueba real dentro de World App.

Benchmark Hardhat local (compra directa del contrato; no incluye overhead de Smart Account, EntryPoint ni UserOperation):

| Parcelas | Calldata `buyAvailableLands` | Gas consumido |
|---:|---:|---:|
| 1 | 36 bytes | 587.616 |
| 25 | 36 bytes | 2.116.628 |
| 50 | 36 bytes | 3.748.618 |
| 100 | 36 bytes | 6.968.864 |

La prueba real debe validar el envío MiniKit, la confirmación de UserOperation, el receipt on-chain, los eventos de todas las parcelas, el cobro total y el reparto. No se debe habilitar 100 solo porque pase Hardhat; se debe medir en World App una escalera de cantidades (1, 5, 10, 25, 50, 100) y fijar el máximo operativo en el mayor tamaño confirmado con margen suficiente.

### Reclamo de producción

Una sola llamada liquida todas las parcelas de la wallet. Intervalo de 3 horas; el primer reclamo se habilita 3 horas después de acuñar la primera parcela. Se bloquea durante Guerra total. Solo el saldo no reclamado que permanece en la parcela puede ser robado.

### Ataque

El contrato calcula la fuerza por avatar desde el saldo de wallet dividido entre avatares, verifica ronda y objetivo, liquida producción pendiente, aplica la fórmula de robo y actualiza saldos/elegibilidad atómicamente.

### Consumibles

La compra cobra WLD, aplica el reparto BPS inmutable configurado para esa temporada y acredita inventario en la misma transacción. La activación de escudo verifica propiedad, ventana de temporada y máximo de dos usos diarios por parcela. El potenciador se consume al ejecutar un ataque.

### Claim de premio

El contrato verifica prueba Merkle, puntuación histórica on-chain, parcela comprada y estado de claim; quema token de temporada equivalente a la puntuación y transfiere WLD en la misma transacción.

## 4. Reparto de ventas y mercado

Parcelas, avatares y consumibles distribuyen 72,5% al pozo de premios, 12,5% a desarrollo/operación, 10% al creador y 5% a liquidez. Los cuatro destinos son fijos y el contrato de consumibles rechaza cualquier reparto alternativo.

El 5% WLD de todas las ventas se registra en `SeasonLiquidityManager` mediante un contador global por unidades. Cada 10 unidades genera un lote secundario; el conteo continúa hasta el snapshot exacto y el remanente se procesa solo allí. El pool inicial usa 1 WLD + 20.000 tokens de la temporada y `SeasonLiquidityHook` regula el inventario mínimo sin fijar el precio. Los aportes secundarios consultan el precio vigente con `StateLibrary`, no hacen swaps y conservan WLD no utilizado como pendiente. La reserva mínima es configurable por temporada y debe aprobarse explícitamente.

## 5. Cliente Mini App

- Navegación: Mi colonia, Mis parcelas, Mis avatares, Mercado, Ranking y Reglas.
- El panel de actividad on-chain se muestra en administración, no en la vista principal del jugador.
- La interfaz lee producción pendiente, defensa, estado de ataques, inventario de consumibles y precios desde contratos.
- El cliente principal solo conecta dentro de World App en chain ID 480.
- Compras agrupadas y consumibles permanecen deshabilitados hasta validar el lote atómico con MiniKit en dispositivo real (`WC_WORLD_APP_BATCH_READY=false`).
- Ranking LIVE depende de `rankingApiUrl`; el indexador no está alojado.

## 6. Operación y seguridad

- `SeasonManager.owner()` se configura con la EOA controladora aprobada; la Safe 1/1 se valida por separado y no debe confundirse con esa EOA.
- La creación de temporada y parámetros iniciales son operaciones administrativas.
- El script y workflow del worker Merkle están implementados. Permanecen desactivados hasta que se configure explícitamente la variable de habilitación, la clave operativa separada, la red y el permiso limitado/revocable por temporada.
- La pausa de módulos de juego no pausa transferencias ERC-20 ni swaps DEX externos.
- No hay auditoría externa.
- No desplegar Mainnet ni crear infraestructura paga sin autorización explícita.

## 7. Estado de integración y pendientes

- PR #40 está fusionada en `main` mediante Squash merge; commit `7813e6a9bf8eed9cc3016e15f14ab12697c67ba7`.
- Los cinco workflows previos a la fusión pasaron; tres workflows push observados sobre el commit de merge también finalizaron correctamente.
- No hay despliegue Mainnet ni pool Uniswap productivo financiado.
- Falta prueba end-to-end real de World App/MiniKit (incluido el máximo de parcelas por UserOperation), indexador alojado, automatización operativa del cierre Merkle y smoke test de fork sobre el commit que se despliegue. No se ha contratado auditoría externa.
