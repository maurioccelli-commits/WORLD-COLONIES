# Estado del proyecto — WORLD COLONIES

**Actualizado: 02-01-2027.** Estado de la candidata actual; la validación debe comprobarse siempre contra el HEAD exacto. Las reglas canónicas del juego siguen siendo `PLAYER_RULES.md` y `SEASONAL_GAMEPLAY_SPEC.md`.

## 1. Rama, integración y CI

- PR #40 está cerrada y fusionada en `main` mediante Squash merge. Commit de integración: `7813e6a9bf8eed9cc3016e15f14ab12697c67ba7`. No se ha desplegado Mainnet.
- La rama `fix/post-merge-consistency-audit` contiene esta revisión correctiva posterior a la integración.
- Los cinco workflows previos a la fusión pasaron en el HEAD `cb98f45`. En el commit de merge, los tres workflows push observados (`World Colonies contracts`, `Contracts CI` y `Ranking indexer checks`) finalizaron correctamente. La ausencia de otros runs push no se interpreta como validación adicional.
- Se conserva la simulación de despliegue World Chain Mainnet en fork y el benchmark de 1.000 parcelas. Los benchmarks de 100/1.000 jugadores son opcionales y ya no bloquean CI.
- Los forks y benchmarks se ejecutan localmente en CI; no equivalen a despliegues ni transacciones públicas.

- No hay despliegue de los contratos de esta versión en World Chain Mainnet ni pool productivo sembrado.
- Mini App de producción: World App sobre World Chain Mainnet (chain ID 480). La aceptación real de MiniKit sigue pendiente.

## 2. Reglas vigentes

- 18.000 parcelas totales: 16.500 para venta y 1.500 reservadas para premios especiales.
- Duración configurable por temporada; tres fases iguales: Producción; Producción y ataques; Guerra total.
- Parcelas y avatares soulbound.
- Los precios de parcelas, avatares, escudos y potenciadores se configuran por temporada y se publican en la interfaz al crearla; quedan congelados al comenzar.
- La producción se liquida con precisión por segundo; reclamos individuales o agrupados respetan el cooldown contractual. La liquidación final llega al segundo exacto de cierre.
- Solo puede robarse producción pendiente que siga almacenada en la parcela; el token de temporada ya reclamado en la wallet queda protegido.
- Combate en rondas globales de seis horas. Se lee el saldo token de temporada actual de la wallet y se divide entre los avatares; atacar no reserva ni quema token de temporada.
- Reparto contractual único de todos los ingresos de la DApp: 72,5% premios / 12,5% desarrollo y operación (incluido el gas de la DApp) / 10% creador / 5% liquidez. La presentación pública muestra el 72,5% destinado al pozo y el 27,5% restante agregado, sin desglosar destinos internos.
- Ranking final externo con Merkle, hasta 100 posiciones; `RankingEngine` es auxiliar y no bloquea el cierre ni la publicación de la raíz. Para cobrar se exige una parcela comprada en la temporada y quemar token de temporada equivalente a la puntuación final exacta. La quema y el pago WLD son atómicos.

## 3. Contratos y módulos incorporados

Incluye SeasonManager, SeasonToken, NFTs soulbound, venta de parcelas y avatares, progresión, producción, combate, consumibles, MerklePrizeVault, SeasonLiquidityManager, GasReserve y adaptador WLD→WETH→ETH nativo, además de scripts de despliegue, indexador y finalizador.

Las compras agrupadas seleccionan IDs dentro del contrato y ejecutan cobro, reparto y acuñación atómicamente. La ruta de cliente World App permanece bloqueada: `WC_WORLD_APP_BATCH_READY=false` hasta completar la prueba end-to-end real en dispositivo.

## 4. Administración y gas

- Safe administrativa Mainnet: `0x9980305c44450fC469b307640F6861eCE6Ec2cA2`, configuración 1/1.
- EOA propietaria/firma administrativa: `0xB893c1812872C9fAae545c58212b26b5929B96f8`.
- EOA operadora: `0x289Eb5E14F2679c1824E2FcE51Ebee6f033f4e6f`.
- EOA Keeper: `0x05db2339B2c885CDfB3D8D3b3119653F1E9C4102`.
- World Chain paga gas en ETH nativo, no en WLD. GasReserve convierte WLD→WETH→ETH nativo; su despliegue, configuración y autorización todavía no se ejecutaron en Mainnet.
- Keepers y workflows Merkle permanecen desactivados hasta configurar las claves cifradas y autorizar roles separados. Una vez habilitados, el publicador y el auditor ejecutan automáticamente la raíz y las tres verificaciones; el owner conserva solo la activación manual final de claims. No hay claves privadas en el repositorio.

## 5. Economía y Uniswap v4

- Cada temporada despliega su propio ERC-20; no existe un token global permanente; cada temporada tiene su propio token de temporada y no hay un precio de mercado garantizado.
- El seed inicial acordado es dual: 1 WLD + 20.000 tokens de la temporada. Su proporción define únicamente el precio de apertura.
- `SeasonLiquidityManager` integra el contador global de ventas y la gestión de dos posiciones LP separadas: la posición inicial y la posición secundaria de lotes automáticos.
- `SeasonLiquidityHook` se despliega mediante CREATE2, se incorpora al `PoolKey` y regula el inventario del token de temporada en swaps, cambios de liquidez y donaciones. El mínimo de reserva se configura explícitamente por temporada; no se inventa un valor económico.
- El 5% WLD de todas las categorías comerciales se registra en el contador global. Cada 10 unidades vendidas generan un lote; el contador continúa desde la preventa hasta el snapshot exacto. El remanente menor a 10 solo se procesa en ese snapshot, nunca al cierre de preventa.
- Los aportes secundarios consultan el precio vigente mediante `StateLibrary`, no hacen swaps y conservan el WLD no utilizado como pendiente.
- La reserva de tesorería tiene un cupo máximo de 20.000.000 de tokens por temporada; los 20.000 tokens del seed inicial se descuentan del saldo de ese cupo.
- La duración de preventa se configura explícitamente por temporada, en segundos, sin valor predeterminado. `SeasonManager` impide que la ventana de preventa empiece antes de la fecha actual o se solape con la temporada anterior.
- El deploy no siembra el pool. Tras la configuración, el owner autoriza al `OPERATOR_ADDRESS` como `seedAutomationKeeper`; el lifecycle Keeper siembra automáticamente 1 WLD + 20.000 tokens al inicio de la preventa, después de verificar que los 20.000.000 tokens están asignados en Development Treasury y que el WLD fue provisionado. Las ventas permanecen cerradas si falta algún requisito.
- No se ha creado ni financiado un pool productivo en Mainnet. La validación de fork y los checks del commit candidato siguen siendo requisitos antes de cualquier despliegue.

## 6. Indexador, ranking y hosting

- El indexador Node/PostgreSQL valida chain ID 480, bytecode de SeasonManager, conexión de base de datos y configuración de producción; `/health` comprueba DB y RPC.
- El Blueprint Render `world-colonies-production` está preparado con PostgreSQL privado y servicio web del indexador; `autoSync=false`. Keeper y finalizador Merkle quedan fuera del Blueprint inicial.
- El Blueprint existe, pero no se han provisionado recursos, base de datos ni dominio; no se han incurrido cargos de hosting.
- Falta aprobar/provisionar el Blueprint Render, desplegar el indexador, comprobar su API y configurar `rankingApiUrl`.
- Falta configurar la wallet finalizadora, conceder permiso revocable por temporada y activar el Cron solo tras revisar el presupuesto de ETH.

## 7. Pendientes antes de una temporada real

1. Completar en un dispositivo real World App/MiniKit el flujo de aprobación + compra agrupada; mantener el flag en `false` hasta entonces.
2. Aprobar/provisionar el Blueprint de Render cuando se autorice el gasto; crear PostgreSQL e indexador, verificar `/health` y API y configurar `rankingApiUrl`.
3. Configurar Keeper y finalizador solo después de desplegar contratos, revisar permisos, secretos y presupuestos de ETH; no están incluidos en el Blueprint inicial de Render.
4. Aprobar el cupo de reserva de token de temporada, tamaño/capital de la primera posición LP y ejecutar la siembra únicamente tras autorización expresa.
5. Desplegar la versión Mainnet, mantener `SeasonManager.owner()` en la EOA administradora aprobada, validar la Safe por separado y verificar roles/módulos/tesorerías antes de configurar la temporada.
6. Repetir cálculo de gas con tarifas del día y completar la revisión interna final de permisos e invariantes. No se contratará auditoría externa paga.
7. Ejecutar la prueba de aceptación del juego y abrir la temporada solo con autorización explícita.

**Estado de seguridad:** el Hook y el gestor están integrados en `main`. Los checks CI aprobados no equivalen a auditoría independiente ni sustituyen el smoke test de fork/preflight del commit que se despliegue. Mainnet no está desplegada ni financiada por esta versión y no se ha autorizado ninguna operación productiva.
