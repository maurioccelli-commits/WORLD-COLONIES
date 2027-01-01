## GasReserve y billeteras operativas

La integración de GasReserve, el adaptador Uniswap, las firmas pendientes de Safe/tesorería y la automatización Keeper están detalladas en [GAS_RESERVE_SETUP.md](./GAS_RESERVE_SETUP.md). No activar la automatización hasta completar esas firmas y cargar los secretos cifrados.

# Runbook de despliegue — WORLD COLONIES

Este runbook describe los pasos posteriores a la integración en `main`. Ningún despliegue, aprobación, swap, aporte de liquidez, apertura de ventas o inicio de temporada se ejecuta sin autorización explícita y firma de la wallet correspondiente.

## 1. Estado actual

- La candidata está en la rama `infra/render-production-blueprint`; PR #32 permanece abierto, en draft y sin fusionar.
- La CI debe completar sobre el HEAD actualizado antes de considerar aprobada la candidata.
- Se conserva la simulación de despliegue en fork Mainnet y el benchmark de 1.000 parcelas. Los benchmarks de jugadores no son requisitos de despliegue.

- No hay despliegue de esta versión en Mainnet ni pool productivo financiado.
- La prueba real World App/MiniKit, Railway, configuración operativa, parámetros de capital LP y despliegue Mainnet siguen pendientes.

## 2. Preflight obligatorio

1. Confirmar el commit exacto de `main` que se desplegará y que los checks de ese código estén verdes.
2. Confirmar chain ID 480, RPC, dirección oficial WLD, tesorerías y direcciones de Uniswap v4.
3. Verificar Safe administrativa 1/1 `0x9980305c44450fC469b307640F6861eCE6Ec2cA2`, su EOA propietaria y ausencia de módulos no autorizados.
4. Confirmar saldo de ETH nativo para cada EOA operativa; WLD no paga gas en World Chain.
5. Confirmar duración de temporada, precios, direcciones de módulos, pozo y tesorerías.
6. Aprobar expresamente el cap CLY de liquidez y el tamaño/capital de la primera posición.
7. Confirmar que indexador, API, worker y finalizador están listos y que las operaciones de wallet están separadas.
8. No continuar si alguna dirección, permiso, saldo o parámetro no está verificado.

## 3. Parámetros económicos aprobados

- Tierra: 1 WLD.
- Avatar: 2,50 WLD.
- Escudo y potenciador: 0,05 WLD cada uno.
- Reparto contractual único de todos los ingresos de la DApp: 72,5% premios / 12,5% desarrollo y operación (incluido el gas de la DApp) / 10% creador / 5% liquidez.
- Precio de referencia CLY: 0,00005 WLD.
- Uniswap v4: fee 0,30% (3000), tick spacing 60, Hook cero.
- Los precios se configuran por temporada antes del inicio y quedan congelados al comenzar.
- La duración se configura al crear la temporada; las tres fases son iguales.

## 4. Despliegue Mainnet y Safe

Usar los scripts de despliegue del directorio `contracts` según el estado de la red; no ejecutar dos rutas sobre la misma temporada.

Antes de firmar, verificar:
- chain ID 480 y bytecode de cada dependencia.
- direcciones de WLD, tesorerías y contratos Uniswap v4.
- Safe 1/1 como autoridad administrativa y propietario previsto de los contratos.
- relaciones entre SeasonManager, ProductionEngine, LandProgression, CombatEngine, CombatConsumables, ventas y MerklePrizeVault.
- módulo 9 de consumibles operativo, precios correctos y ventas autorizadas.
- pausas, límites, roles y permisos de minter/finalizer.
- ventas detenidas hasta completar todas las verificaciones.

No pegar claves privadas en chat, issues, repositorio ni logs. Las firmas de Safe y transacciones Mainnet las realiza el usuario desde su wallet.

## 5. Liquidez Uniswap v4

La integración SeasonLiquidityManager está implementada y probada en fork local. La prueba de fork no es un despliegue real.

- El 5% WLD de todos los ingresos de la DApp es la única fuente de WLD para la primera posición.
- Se procesa por lotes de 10 ventas; al cierre de la preventa de tres días se procesa el remanente parcial.
- La contraparte CLY procede de la tesorería del proyecto mediante la ruta administrativa limitada, previa al inicio y con destino fijo.
- Precio 0,00005 WLD/CLY, fee 3000 y tick spacing 60 están fijados.
- Falta aprobación del cap CLY, capital/tamaño de posición y parámetros operativos finales.
- El owner/Safe debe ejecutar explícitamente la inicialización/siembra atómica con ambos activos disponibles. La recepción del WLD no añade LP automáticamente.
- Si no se cuenta con CLY suficiente tras la preventa, revisar la opción contractual de cancelar el pool no sembrado y recuperar los fondos no utilizados.

No utilizar el pozo de premios ni las tesorerías de desarrollo/creador para financiar liquidez.

## 6. World App / MiniKit

- El cliente productivo corre dentro de World App sobre World Chain Mainnet.
- Mantener `WC_WORLD_APP_BATCH_READY=false`.
- En dispositivo real validar aprobación WLD + compra agrupada atómica con 1, 5, 10, 25, 50 y 100 parcelas; verificar UserOperation, receipt, eventos, débitos, reparto y NFTs.
- Probar también compras individuales, consumibles, claims y navegación.
- Solo habilitar el flag después de completar y documentar la matriz end-to-end. La simulación Hardhat no demuestra límites ni aceptación de MiniKit.

## 7. Render: indexador y PostgreSQL

El Blueprint `world-colonies-production` está preparado en Render con `autoSync=false`. No hay recursos provisionados ni cargos de hosting. La configuración está en `render/DEPLOYMENT.md`.

Orden:
1. Aprobar expresamente el gasto y provisionar el Blueprint con PostgreSQL privado y el servicio web `ranking-indexer`.
2. Configurar `DATABASE_URL`, RPC Mainnet, SeasonManager y bloque real de despliegue.
3. Confirmar `/health` con chain ID 480 y DB conectada; probar `/api/seasons/<seasonId>/ranking`.
4. Configurar `rankingApiUrl` en el frontend y validar desde World App.
5. Keeper y finalizador Merkle no forman parte del Blueprint inicial; se incorporarán solo después de desplegar contratos, revisar Safe, roles, claves dedicadas y presupuestos de ETH.
6. Verificar logs, persistencia de PostgreSQL y recuperación de escaneos.

No activar Keeper ni finalizador solo por crear los servicios. Mantener secretos exclusivamente en variables cifradas de Render.

## 8. Cierre de temporada y ranking

- El indexador debe reconstruir score, métricas, parcelas y snapshot al bloque exacto.
- El finalizador opera después del cierre y liquidación de producción; la raíz Merkle requiere revisión operativa.
- La wallet finalizadora tiene permiso limitado por temporada y revocable por Safe; no puede administrar ventas, módulos ni tesorerías.
- El ganador debe cumplir la elegibilidad, quemar CLY equivalente a su puntuación exacta y recibir WLD en la misma transacción atómica.
- La wallet finalizadora necesita ETH nativo suficiente para gas. No usar la Safe ni la Keeper como wallet finalizadora.

## 9. Condiciones de no-go

No desplegar ni abrir ventas si:
- CI del commit elegido no está verde.
- falta autorización explícita o firma Safe.
- chain ID, WLD, tesorerías, módulos o roles no están verificados.
- no está aprobada la configuración CLY/capital de liquidez.
- MiniKit no pasó prueba real (mantener flag desactivado).
- indexador/API no está disponible y verificado.
- Keeper/finalizador carecen de claves separadas, permiso limitado o presupuesto ETH revisado.
- no se completó la revisión interna de permisos e invariantes.

No crear infraestructura paga, mover fondos, aprobar allowances, sembrar pools, desplegar contratos ni iniciar temporada sin autorización expresa.
