# Orquestador de temporadas — diseño de implementación

## Objetivo

Un único flujo guiado prepara cada temporada. El sistema automatiza el trabajo técnico y conserva en manos del administrador las decisiones económicas y de calendario.

Este documento define el alcance del orquestador; no autoriza ni ejecuta transacciones.

## Parámetros que siempre decide el administrador

Antes de crear una temporada, el administrador debe introducir y aprobar:

- Duración de la temporada de juego en días.\n- Duración de la preventa de parcelas en días (0–30; valor inicial 3). La preventa es anterior al inicio del juego y las compras de parcelas durante esa ventana financian el pool de liquidez de la temporada.
- Precio de cada parcela en WLD.
- Precio de cada avatar en WLD.
- Precio del escudo en WLD.
- Precio del potenciador de ataque en WLD.

No se aplican valores por defecto silenciosamente. Si falta un precio o la duración, el proceso se detiene. Los parámetros aprobados quedan asociados al ID de temporada y no se reutilizan automáticamente en la siguiente.

La pantalla `web/season-admin-preview.html` permite ingresar y aprobar esos valores y exportar un JSON. El orquestador puede leerlo mediante `SEASON_CONFIG_PATH`. La estructura se define en `contracts/season-config.schema.json`; `contracts/season-config.example.json` es solo una plantilla.

## Etapas automatizadas

1. **Preflight, solo lectura:** verificar red permitida, contratos compartidos, propietarios, Safe si corresponde, saldo de gas, parámetros y margen antes del inicio.
2. **Aprobación administrativa:** mostrar un resumen de los cinco valores económicos/calendario y requerir aprobación explícita.
3. **Crear temporada:** crear el registro en SeasonManager y el token estacional; confirmar en cadena el ID, token, inicio y cierre antes de seguir.
4. **Desplegar módulos:** desplegar los contratos exclusivos de esa temporada y registrar cada dirección y hash de transacción.
5. **Vincular y configurar:** ejecutar o preparar las autorizaciones, enlaces NFT, ventas, progresión, producción, combate, consumibles, eventos, ranking y cierre.
6. **Verificación posterior:** volver a leer el estado desde la blockchain y comparar todas las direcciones, propietarios, parámetros y autorizaciones con el plan aprobado.
7. **Preparación de ventas:** dejar las ventas cerradas hasta que el administrador dé una aprobación separada y explícita para abrirlas.
8. **Informe:** guardar ID, fechas, valores aprobados, direcciones, hashes, verificaciones y cualquier paso pendiente.

## Administración en las primeras temporadas de prueba

- Las primeras pruebas utilizan exclusivamente una billetera administradora individual (EOA). La cuenta operadora debe ser la misma que es propietaria de SeasonManager, PrizeVault y PlayerRegistry.
- La Safe queda fuera del flujo inicial. No se intenta detectar, preparar ni ejecutar lotes Safe durante estas pruebas.
- La compatibilidad con Safe se incorporará en una etapa posterior, sin cambiar las decisiones administrativas ni los controles de seguridad.

Un lote pendiente no se considera ejecutado. Un despliegue parcial no se reinicia a ciegas: se recupera desde el registro de etapa y las direcciones confirmadas en cadena.

## Seguridad y recuperación

- Idempotencia por temporada: no desplegar dos veces si los módulos ya están registrados.
- No almacenar claves privadas en archivos de configuración, repositorio, logs ni lotes Safe.
- Separar el operador que despliega del propietario administrativo.
- No abrir ventas ni iniciar una temporada como efecto secundario de desplegar contratos.
- Parar ante direcciones inconsistentes, configuración parcial, saldo insuficiente, red incorrecta o margen temporal insuficiente.
- Registrar hashes y verificar recibos y estado on-chain después de cada operación.
- Mantener un registro de progreso para reanudar después de una interrupción sin duplicar contratos ni transacciones.

## Cierre y siguiente temporada

El keeper de cierre es un proceso separado: detecta el cierre, ejecuta liquidación de producción por lotes, finaliza ranking y premios, y verifica que el cierre esté completo. La siguiente temporada no se puede abrir hasta que el cierre anterior esté confirmado.

## Correcciones necesarias antes de habilitar ejecución real

La documentación anterior hablaba de diez contratos de temporada, pero el script actual `deploy-season-modules.js` contiene once llamadas de despliegue: `SeasonalLandNFT`, `CombatAvatarNFT`, `SeasonalLandSale`, `CombatAvatarSale`, `RankingEngine`, `ProductionEngine`, `LandProgression`, `SeasonEventEngine`, `CombatEngine`, `CombatConsumables` y `AdminAssetController`. Sumado al `SeasonToken` creado por `SeasonManager.createSeason`, el recuento actual del script es **12 contratos nuevos**, no 11.

Además, el script actual contiene una referencia a `attackBoostPriceWld` antes de su declaración. Debe corregirse y cubrirse con pruebas antes de integrar el flujo automatizado.

El script existente está limitado a World Chain Sepolia (chainId 4801). No debe habilitarse Mainnet hasta completar adaptación explícita, pruebas en fork, pruebas de integración y revisión de todas las reglas y direcciones.

## Estado

Diseño y plantilla de configuración. No hay automatización de transacciones habilitada por este documento; no se ha desplegado ni configurado ningún contrato.
\n\n## Estado de la preventa\n\nLa duración configurable (3 días por defecto) ya se incorpora al archivo de configuración, a la pantalla de administración y al resumen del orquestador. **Todavía no está habilitada en los contratos actuales**: `SeasonManager.isLandSalesWindowOpen` exige que la temporada haya comenzado, por lo que no permite comprar parcelas antes de `startTime`. Para que la preventa sea real y sus fondos se destinen al pool, hace falta una adaptación y pruebas específicas del contrato de calendario/ventas. Hasta entonces, el parámetro se registra como configuración y no debe presentarse como una preventa activa.\n