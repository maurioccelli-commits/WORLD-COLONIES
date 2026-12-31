# Estado del proyecto — WORLD COLONIES

**Actualizado: 31-12-2026.** Este documento refleja el estado posterior a la integración en `main`. Las reglas canónicas del juego siguen siendo `PLAYER_RULES.md` y `SEASONAL_GAMEPLAY_SPEC.md`.

## 1. Rama, integración y CI

- PR #30 (Safe administrativa/GasReserve) y PR #26 (ventas atómicas, temporada, ranking Merkle, indexador y preparación Railway) están integrados en `main`.
- PR #26 se fusionó mediante merge commit `9e301337ad45e17abf5b9ca54676dc9453a79440`.
- El HEAD probado antes de fusionar fue `7ee3604097b50106a83407e4b915acc3d1f83e2d`. Los cuatro workflows asociados terminaron correctamente: Contracts CI, World Colonies contracts, Devnet CI y World Colonies preview checks.
- Contracts CI completó compilación, suite Hardhat, indexador/PostgreSQL, validación web y de scripts, ranking stress, simulación de despliegue Mainnet en fork, benchmark de temporada, benchmark de 1.000 parcelas, benchmark de 1.000 jugadores y simulación World Chain Sepolia.
- Los benchmarks y forks se ejecutaron localmente en CI. No equivalen a despliegues ni transacciones públicas.
- World Chain Sepolia (chain ID 4801) conserva su despliegue técnico previo con MockWLD y ventas detenidas. No se reemplazó.
- No hay despliegue de los contratos de esta versión en World Chain Mainnet ni pool productivo sembrado.
- Mini App de producción: World App sobre World Chain Mainnet (chain ID 480). MetaMask/Sepolia no sustituye la validación de MiniKit.

## 2. Reglas vigentes

- 18.000 parcelas totales: 16.500 para venta y 1.500 reservadas para premios especiales.
- Duración configurable por temporada; tres fases iguales: Producción; Producción y ataques; Guerra total.
- Parcelas y avatares soulbound.
- Precio inicial de tierra: 1 WLD; avatar: 2,50 WLD; escudo y potenciador: 0,05 WLD cada uno. Los precios se fijan por temporada antes de iniciar y quedan congelados.
- La producción se liquida con precisión por segundo; reclamos individuales o agrupados respetan el cooldown contractual. La liquidación final llega al segundo exacto de cierre.
- Solo puede robarse producción pendiente que siga almacenada en la parcela; el CLY ya reclamado en la wallet queda protegido.
- Combate en rondas globales de seis horas. Se lee el saldo CLY actual de la wallet y se divide entre los avatares; atacar no reserva ni quema CLY.
- Reparto contractual único de todos los ingresos de la DApp: 72,5% premios / 12,5% desarrollo y operación (incluido el gas de la DApp) / 10% creador / 5% liquidez. La presentación pública muestra el 72,5% destinado al pozo y el 27,5% restante agregado, sin desglosar destinos internos.
- Ranking final externo con Merkle, hasta 100 posiciones; para cobrar se exige una parcela comprada en la temporada y quemar CLY equivalente a la puntuación final exacta. La quema y el pago WLD son atómicos.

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

- Precio de referencia aprobado: 0,00005 WLD por CLY.
- Uniswap v4: fee 0,30% (3000), tick spacing 60, sin Hook.
- SeasonLiquidityManager está implementado y la simulación de fork local ejercitó inicialización, posición, aumento/retiro de liquidez y cobro de comisiones con tokens mock.
- El 5% WLD de todos los ingresos de la DApp se destina a liquidez. Parcelas: acumulación y procesamiento por lotes de 10 ventas, con remanente de preventa. Avatares y consumibles: transferencia al mismo destino de liquidez.
- La primera posición real requiere aprobar el cap de mint CLY de tesorería, el capital/tamaño de posición y ejecutar explícitamente la operación desde owner/Safe. La recepción de WLD no aumenta LP automáticamente.
- No se ha creado ni financiado un pool productivo.

## 6. Indexador, ranking y hosting

- El indexador Node/PostgreSQL valida chain ID 480, bytecode de SeasonManager, conexión de base de datos y configuración de producción; `/health` comprueba DB y RPC.
- La topología Railway está documentada: PostgreSQL privado, servicio web del indexador, Cron Keeper cada cinco minutos y Cron finalizador Merkle independiente.
- No se ha creado proyecto/servicio Railway, base de datos, dominio ni secreto; no se han incurrido cargos de hosting.
- Falta desplegar el indexador, comprobar su API y configurar `rankingApiUrl`.
- Falta configurar la wallet finalizadora, conceder permiso revocable por temporada y activar el Cron solo tras revisar el presupuesto de ETH.

## 7. Pendientes antes de una temporada real

1. Completar en un dispositivo real World App/MiniKit el flujo de aprobación + compra agrupada; mantener el flag en `false` hasta entonces.
2. Contratar/activar Railway Hobby cuando se decida, crear PostgreSQL e indexador, verificar `/health` y API y configurar `rankingApiUrl`.
3. Configurar Keeper y finalizador en Railway solo después de desplegar contratos, revisar permisos, secretos y presupuestos de ETH.
4. Aprobar cap CLY de tesorería, tamaño/capital de la primera posición LP y ejecutar la siembra desde Safe.
5. Desplegar la versión Mainnet, transferir propiedad a Safe, verificar roles/módulos/tesorerías y configurar la temporada.
6. Repetir cálculo de gas con tarifas del día y completar la revisión interna final de permisos e invariantes. No se contratará auditoría externa paga.
7. Ejecutar la prueba de aceptación del juego y abrir la temporada solo con autorización explícita.

**Estado de seguridad:** la integración de código y CI está completada. Esto no significa que Mainnet esté desplegada, que el flujo MiniKit esté aceptado ni que la economía esté financiada. No se han enviado transacciones Mainnet desde esta candidata.
