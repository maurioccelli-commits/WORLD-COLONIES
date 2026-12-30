# Orquestador de temporadas — diseño de implementación

## Objetivo

Un único flujo guiado prepara cada temporada. El sistema automatiza el trabajo técnico y conserva en manos del administrador las decisiones económicas y de calendario.

Este documento define el alcance del orquestador; no autoriza ni ejecuta transacciones.

## Parámetros que siempre decide el administrador

Antes de crear una temporada, el administrador debe introducir y aprobar:

- Duración de la temporada de juego en días.
- Duración de la preventa de parcelas en días (0–30; valor inicial 3). La preventa es anterior al inicio del juego y la porción de liquidez asignada por el split de cada compra se acumula para el pool de la temporada.
- Precio de cada parcela en WLD.
- Precio de cada avatar en WLD.
- Precio del escudo en WLD.
- Precio del potenciador de ataque en WLD.

No se aplican valores por defecto silenciosamente. Si falta un precio o la duración, el proceso se detiene. Los parámetros aprobados quedan asociados al ID de temporada y no se reutilizan automáticamente en la siguiente.

La pantalla `web/season-admin-preview.html` permite ingresar y aprobar esos valores y exportar un JSON. El orquestador puede leerlo mediante `SEASON_CONFIG_PATH`. La estructura se define en `contracts/season-config.schema.json`; `contracts/season-config.example.json` es solo una plantilla.

## Etapas automatizadas

1. **Preflight, solo lectura:** verificar red permitida, contratos compartidos, propiedad EOA, saldo de gas, los seis parámetros de temporada y margen antes del inicio.
2. **Aprobación administrativa:** mostrar un resumen de los cuatro precios, duración de temporada y duración de preventa y requerir aprobación explícita.
3. **Crear temporada:** crear el registro en SeasonManager y el token estacional; confirmar en cadena el ID, token, inicio y cierre antes de seguir.
4. **Desplegar módulos:** desplegar los contratos exclusivos de esa temporada y registrar cada dirección y hash de transacción.
5. **Vincular y configurar:** ejecutar las autorizaciones y enlaces NFT, ventas, progresión, producción, combate, consumibles, eventos, ranking y cierre con la billetera EOA.
6. **Verificación posterior:** volver a leer el estado desde la blockchain y comparar todas las direcciones, propietarios, parámetros y autorizaciones con el plan aprobado.
7. **Preparación de ventas:** dejar cerradas las ventas de parcelas y avatares hasta que el administrador dé una aprobación separada y explícita. La tienda de consumibles queda disponible según el estado operativo de la temporada.
8. **Informe:** guardar ID, fechas, valores aprobados, direcciones, hashes, verificaciones y cualquier paso pendiente.

## Administración en las primeras temporadas de prueba

- Las primeras pruebas utilizan exclusivamente una billetera administradora individual (EOA). La cuenta operadora debe ser la misma que es propietaria de SeasonManager, MerklePrizeVault y PlayerRegistry.
- La Safe queda fuera del flujo inicial. No se intenta detectar, preparar ni ejecutar lotes Safe durante estas pruebas.
- La compatibilidad con Safe se incorporará en una etapa posterior, sin cambiar las decisiones administrativas ni los controles de seguridad.

Una operación pendiente no se considera ejecutada. La recuperación automática actualmente cubre únicamente una temporada creada cuyo despliegue de módulos todavía no comenzó. Si el despliegue de módulos falla después de iniciar, el estado queda bloqueado como `module-preparation-incomplete`: el script no vuelve a desplegar ni intenta adivinar qué contratos quedaron creados. La recuperación de ese caso requiere reconciliar manualmente las direcciones y el estado on-chain; todavía no existe un journal por contrato que permita reanudarlo automáticamente.

## Seguridad y recuperación

- Idempotencia por temporada: no desplegar dos veces si los módulos ya están registrados.
- No almacenar claves privadas en archivos de configuración, repositorio ni logs.
- La billetera operadora debe coincidir con el propietario administrativo EOA.
- No abrir ventas ni iniciar una temporada como efecto secundario de desplegar contratos.
- Parar ante direcciones inconsistentes, configuración parcial, saldo insuficiente, red incorrecta o margen temporal insuficiente.
- Registrar hashes y verificar recibos y estado on-chain después de cada operación.
- Mantener un registro local de etapa y configuración aprobada. La reanudación automática solo está habilitada antes de iniciar el despliegue de módulos; si este comenzó y falla, detenerse y reconciliar manualmente las direcciones on-chain. No afirmar idempotencia completa hasta implementar el journal persistente por contrato.

## Cierre y siguiente temporada

El keeper de cierre es un proceso separado: detecta el cierre, ejecuta liquidación de producción por lotes, finaliza ranking y premios, y verifica que el cierre esté completo. La siguiente temporada no se puede abrir hasta que el cierre anterior esté confirmado.

## Correcciones necesarias antes de habilitar ejecución real

La documentación anterior hablaba de diez contratos de temporada, pero el script actual `deploy-season-modules.js` contiene once llamadas de despliegue: `SeasonalLandNFT`, `CombatAvatarNFT`, `SeasonalLandSale`, `CombatAvatarSale`, `RankingEngine`, `ProductionEngine`, `LandProgression`, `SeasonEventEngine`, `CombatEngine`, `CombatConsumables` y `AdminAssetController`. Sumado al `SeasonToken` creado por `SeasonManager.createSeason`, el recuento actual del script es **12 contratos nuevos**, no 11.

El script de despliegue valida la configuración de precios antes de iniciar y ya declara `attackBoostPriceWld` antes de usarla. La recuperación segura de despliegues parciales sigue siendo el pendiente principal: hace falta un journal persistente por contrato, con direcciones, hashes de transacción y pasos de wiring confirmados, más pruebas de interrupción y reanudación.

El script existente está limitado a World Chain Sepolia (chainId 4801). No debe habilitarse Mainnet hasta completar adaptación explícita, pruebas en fork, pruebas de integración y revisión de todas las reglas y direcciones.

## Calendario de preventa y producción

- `presaleDays` se almacena en SeasonManager al crear la temporada. El contrato calcula `presaleStartTime = seasonStartTime - presaleDays × 1 día`.
- El orquestador programa el inicio de preventa después del margen de preparación y despliega/configura todos los módulos antes de ese instante.
- La apertura de las ventas de parcelas y avatares requiere aprobación administrativa separada. La venta de parcelas funciona desde `presaleStartTime` hasta el cierre; la de avatares solo puede abrirse desde la fase 2. La tienda de consumibles opera durante la temporada con los precios fijados por el administrador.
- El estado cambia automáticamente por timestamp: programada → preventa → temporada activa → finalizada. No hace falta una transacción, keeper ni intervención manual para pasar de preventa a temporada.
- Las fases de juego, ataques, claims y duración de temporada comienzan únicamente en `seasonStartTime`; los días de preventa no descuentan días de juego.
- Las parcelas acuñadas durante la preventa no producen ni acumulan CLY. ProductionEngine limita el inicio de acumulación a `max(mintedAt, seasonStartTime)`; el primer cooldown de 3 horas también empieza en `seasonStartTime`.
- Las ventas durante preventa registran por separado el total recaudado y la porción de liquidez asignada por el split vigente. No se modifica la distribución económica aprobada.
- La configuración y los módulos quedan bloqueados cuando comienza la preventa, para evitar cambios económicos o técnicos con ventas en curso.

## Estado

El código de calendario, ventas, producción y orquestación fue adaptado en la rama de preview. En el commit de referencia `2695c9f3`, Contracts CI y ranking-stress finalizaron correctamente; los forks de World Chain Mainnet y Sepolia y la verificación Sepolia de solo lectura también pasaron. Esos resultados no prueban todavía la recuperación automática de un despliegue de módulos interrumpido. No se desplegó ningún contrato real, no se abrió ninguna venta y no se envió ninguna transacción real.


### Journal de despliegue de módulos

El script `deploy-season-modules.js` utiliza ahora un journal local por chainId, seasonId, SeasonManager, administrador y billetera desplegadora. Registra cada contrato antes de emitir su transacción: nonce, dirección CREATE prevista, hash del init code y transacción firmada recuperable. Al reanudar, verifica la identidad del journal y los argumentos, reutiliza código ya desplegado o retransmite exactamente la misma transacción firmada. Un lock local evita ejecuciones concurrentes; los archivos del journal quedan fuera de Git.

La recuperación cubre interrupciones durante la fase de despliegue de contratos y la configuración inicial de las colecciones NFT/ventas. El orquestador permite reanudar una etapa marcada como incompleta únicamente cuando el journal no registra el inicio del wiring administrativo y las lecturas on-chain confirman que no hay módulos registrados. Antes del primer setter administrativo se persiste `admin-wiring: started`; si la ejecución se interrumpe desde ese punto, el orquestador bloquea el reintento y exige reconciliación manual. La reanudación idempotente de cada setter y la recuperación automática de operaciones administrativas pendientes todavía están pendientes. El journal no debe copiarse a otra máquina para reanudar una transacción pendiente: requiere el mismo entorno local y revisión si el lock indica otro host.


### Cierre y vault compatible con 100 posiciones

La temporada usa exclusivamente `MerklePrizeVault` y el indexador Merkle con la tabla aprobada de 100 posiciones. El preflight exige `ROOT_REVIEW_PERIOD()` de 24 horas.

El cierre Merkle está limitado a World Chain Sepolia en esta etapa y exige `SEASON_ID` explícito más `CONFIRM_MERKLE_SEASON_FINALIZATION=YES`. No procesa todas las temporadas por omisión. La publicación de raíz abre la revisión pública de 24 horas antes de habilitar los cobros individuales.
