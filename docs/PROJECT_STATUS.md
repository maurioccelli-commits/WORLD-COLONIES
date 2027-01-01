# Estado del proyecto — WORLD COLONIES

**Actualizado: 31-12-2026.** Este documento refleja el estado de la candidata en revisión; PR #32 aún no está integrado. Las reglas canónicas del juego siguen siendo `PLAYER_RULES.md` y `SEASONAL_GAMEPLAY_SPEC.md`.

## 1. Rama, integración y CI

- Rama activa: `infra/render-production-blueprint`; PR #32 está abierto, en draft y sin fusionar.
- Los últimos cambios retiraron los flujos de testnet, convirtieron los comandos operativos a Mainnet y añadieron pruebas de regresión de los keepers.
- CI aprobada en el HEAD `1923ed381459d2706ddcc9432999958567e846f5`: Contracts CI y los otros cuatro workflows terminaron correctamente. La revisión del PR continúa.
- Se conserva la simulación de despliegue World Chain Mainnet en fork y el benchmark de 1.000 parcelas. Los benchmarks de 100/1.000 jugadores son opcionales y ya no bloquean CI.
- Los forks y benchmarks se ejecutan localmente en CI; no equivalen a despliegues ni transacciones públicas.

- No hay despliegue de los contratos de esta versión en World Chain Mainnet ni pool productivo sembrado.
- Mini App de producción: World App sobre World Chain Mainnet (chain ID 480). La aceptación real de MiniKit sigue pendiente.

## 2. Reglas vigentes

- 18.000 parcelas totales: 16.500 para venta y 1.500 reservadas para premios especiales.
- Duración configurable por temporada; tres fases iguales: Producción; Producción y ataques; Guerra total.
- Parcelas y avatares soulbound.
- Precio inicial de tierra: 1 WLD; avatar: 2,50 WLD; escudo y potenciador: 0,05 WLD cada uno. Los precios se fijan por temporada antes de iniciar y quedan congelados.
- La producción se liquida con precisión por segundo; reclamos individuales o agrupados respetan el cooldown contractual. La liquidación final llega al segundo exacto de cierre.
- Solo puede robarse producción pendiente que siga almacenada en la parcela; el token de temporada ya reclamado en la wallet queda protegido.
- Combate en rondas globales de seis horas. Se lee el saldo token de temporada actual de la wallet y se divide entre los avatares; atacar no reserva ni quema token de temporada.
- Reparto contractual único de todos los ingresos de la DApp: 72,5% premios / 12,5% desarrollo y operación (incluido el gas de la DApp) / 10% creador / 5% liquidez. La presentación pública muestra el 72,5% destinado al pozo y el 27,5% restante agregado, sin desglosar destinos internos.
- Ranking final externo con Merkle, hasta 100 posiciones; para cobrar se exige una parcela comprada en la temporada y quemar token de temporada equivalente a la puntuación final exacta. La quema y el pago WLD son atómicos.

## 3. Contratos y módulos incorporados

Incluye SeasonManager, SeasonToken, NFTs soulbound, venta de parcelas y avatares, progresión, producción, combate, consumibles, MerklePrizeVault, SeasonLiquidityManager, GasReserve y adaptador WLD→WETH→ETH nativo, además de scripts de despliegue, indexador y finalizador.

Las compras agrupadas seleccionan IDs dentro del contrato y ejecutan cobro, reparto y acuñación atómicamente. La ruta de cliente World App permanece bloqueada: `WC_WORLD_APP_BATCH_READY=false` hasta completar la prueba end-to-end real en dispositivo.

## 4. Administración y gas

- Safe administrativa Mainnet: `0x9980305c44450fC469b307640F6861eCE6Ec2cA2`, configuración 1/1.
- EOA propietaria/firma administrativa: `0xB893c1812872C9fAae545c58212b26b5929B96f8`.
- EOA operadora: `0x289Eb5E14F2679c1824E2FcE51Ebee6f033f4e6f`.
- EOA Keeper: `0x05db2339B2c885CDfB3D8D3b3119653F1E9C4102`.
- World Chain paga gas en ETH nativo, no en WLD. GasReserve convierte WLD→WETH→ETH nativo; su despliegue, configuración y autorización todavía no se ejecutaron en Mainnet.
- Keeper y finalizador Merkle permanecen desactivados. No hay claves privadas en el repositorio.

## 5. Economía y Uniswap v4

- Precio de referencia aprobado: 0,00005 WLD por token de temporada.
- Uniswap v4: fee 0,30% (3000), tick spacing 60, sin Hook.
- SeasonLiquidityManager está implementado y la simulación de fork local ejercitó inicialización, posición, aumento/retiro de liquidez y cobro de comisiones con tokens mock.
- El 5% WLD de todos los ingresos de la DApp se destina a liquidez. Parcelas: acumulación y procesamiento por lotes de 10 ventas, con remanente de preventa. Avatares y consumibles: transferencia al mismo destino de liquidez.
- La primera posición real requiere aprobar el cap de mint token de temporada de tesorería, el capital/tamaño de posición y ejecutar explícitamente la operación desde owner/Safe. La recepción de WLD no aumenta LP automáticamente.
- No se ha creado ni financiado un pool productivo.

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
4. Aprobar cap token de temporada de tesorería, tamaño/capital de la primera posición LP y ejecutar la siembra desde Safe.
5. Desplegar la versión Mainnet, transferir propiedad a Safe, verificar roles/módulos/tesorerías y configurar la temporada.
6. Repetir cálculo de gas con tarifas del día y completar la revisión interna final de permisos e invariantes. No se contratará auditoría externa paga.
7. Ejecutar la prueba de aceptación del juego y abrir la temporada solo con autorización explícita.

**Estado de seguridad:** la integración de código y CI está completada. Esto no significa que Mainnet esté desplegada, que el flujo MiniKit esté aceptado ni que la economía esté financiada. No se han enviado transacciones Mainnet desde esta candidata.
