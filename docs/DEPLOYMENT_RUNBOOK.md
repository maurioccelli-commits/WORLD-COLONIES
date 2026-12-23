# Despliegue y operación — WORLD COLONIES

## Estado

Este procedimiento prepara el despliegue del núcleo estacional en **World Chain Sepolia (chain ID 4801)**, incluidos el ranking de 30 puestos, PrizeVault, avatares soulbound y CombatEngine determinista. El combate económico no usa RNG. El script no inicia automáticamente las ventas. Mainnet permanece bloqueado por auditoría y parámetros económicos pendientes.

Ningún despliegue debe ejecutarse con WLD real hasta completar pruebas, parámetros económicos, reglas de premios de 30 puestos y empates implementadas exactamente, revisión independiente y auditoría.

## Requisitos

- Node.js 22 o superior.
- npm.
- Acceso al repositorio y a World Chain Sepolia.
- Una wallet de despliegue con ETH de testnet para gas.
- RPC de World Chain Sepolia.
- Direcciones de tesorería de prueba.
- Nunca introducir claves privadas o frases semilla en el repositorio, documentos, issues o mensajes.

## Instalación

Desde la carpeta `contracts`:

```bash
npm install
```

## Variables de entorno

Crear un archivo local `.env` dentro de `contracts` (no subirlo a Git):

```dotenv
DEPLOYER_PRIVATE_KEY=0x...
WORLDCHAIN_SEPOLIA_RPC_URL=https://...
DEVELOPMENT_TREASURY_ADDRESS=0x...
CREATOR_TREASURY_ADDRESS=0x...
LAND_PRICE_WLD=1
TOKENS_PER_LAND_PER_HOUR=10
SEASON_START_DELAY_SECONDS=86400
MAX_WINNERS=30
# Obligatorio: exactamente 30 porcentajes enteros en puntos básicos, según la tabla aprobada.
PRIZE_SCHEDULE_BPS=<30 valores separados por comas>
```

Los valores 10 WLD por parcela y 10 tokens por parcela/hora son parámetros de prueba/propuesta, no decisiones económicas finales. No existe tabla predeterminada: el script exige la tabla aprobada de 30 puestos y se detiene si falta o no contiene exactamente 30 valores. La tasa de producción se convierte a 18 decimales. Si no se especifica `WLD_TOKEN_ADDRESS`, el script despliega MockWLD y entrega 1.000.000 mWLD de prueba al deployer.

## Ejecución

```bash
npm run compile
npm test
npm run deploy:sepolia
```

El script:

1. Rechaza cualquier red distinta de World Chain Sepolia.
2. Despliega MockWLD si no se proporcionó un token de prueba.
3. Crea SeasonManager y una temporada futura de 15 días.
4. Despliega y conecta RankingEngine antes del inicio.
5. Despliega PrizeVault, fija ranking y calendario de 30 posiciones.
6. Despliega el NFT soulbound de parcelas y la venta primaria.
7. Autoriza la venta para registrar el 70% de cada compra en el pozo configurado.
8. Despliega los avatares soulbound y su venta, con reparto 70/20/10.
9. Despliega ProductionEngine y autoriza su emisión.
10. Despliega CombatEngine determinista y lo registra en SeasonManager.
11. Deja ambas ventas sin iniciar.

El script imprime todas las direcciones y parámetros utilizados. Guardar el resultado de forma segura en el registro de despliegue del proyecto.

## Verificación de integración en Sepolia

Después de desplegar y guardar las direcciones impresas por el script, completar las variables `SEASON_ID`, `SEASON_MANAGER_ADDRESS`, `PRIZE_VAULT_ADDRESS`, `LAND_NFT_ADDRESS`, `LAND_SALE_ADDRESS`, `AVATAR_NFT_ADDRESS`, `AVATAR_SALE_ADDRESS`, `PRODUCTION_ENGINE_ADDRESS`, `RANKING_ENGINE_ADDRESS` y `COMBAT_ENGINE_ADDRESS` en el archivo `.env` local.

Ejecutar el verificador de solo lectura:

```bash
npm run verify:sepolia
```

Comprueba chain ID, temporada y token, enlace SeasonToken/RankingEngine, 30 puestos, calendario de 30 entradas, autorizaciones de ventas, permisos de producción/combate, conexiones de contratos y que ambas ventas sigan detenidas. No envía transacciones ni activa ventas. Es una comprobación estructural previa; no sustituye las pruebas funcionales con varias wallets.

## Pasos manuales posteriores

Antes de iniciar la venta:

- Verificar el código fuente de cada contrato en el explorador.
- Confirmar que el WLD usado es MockWLD de Sepolia y no un token desconocido.
- Confirmar las tesorerías, precio, tasa de producción, fecha de inicio, los 30 puestos y la tabla proporcional exacta aprobada.
- Probar compra de parcela y avatar, reparto 70/20/10, acuñación soulbound, producción, transferencias, elegibilidad, fuerza y liquidación determinista de combate.
- Revisar que el ranking refleje los saldos elegibles y que transferencias entrantes no acrediten puntos.
- No activar la venta mientras falten comprobaciones.

La activación requiere llamar a `SeasonalLandSale.startSale()` desde la cuenta owner. No se ejecuta automáticamente para evitar ventas accidentales.

## Combate determinista

El CombatEngine vigente compara fuerza ofensiva y defensiva y calcula el botín mediante la fórmula aprobada. No usa RNG, callbacks ni proveedor externo de aleatoriedad. Las pruebas de Sepolia deben verificar la propiedad soulbound de avatares, el divisor por cantidad de avatares/parcelas, los límites de ataques y la conservación exacta de tokens/elegibilidad.

## Mainnet

El script bloquea intencionalmente chain ID 480. No retirar ese bloqueo hasta que:

- La implementación esté completa.
- La tabla proporcional de 30 puestos y la regla de empates estén implementadas exactamente y verificadas.
- La finalización del ranking y el reparto de premios por lotes estén probados con grupos de empate arbitrariamente grandes.
- La suite completa y pruebas de estrés/gas estén en verde.
- Los contratos se desplieguen primero en Sepolia y se validen desde varias wallets.
- Exista revisión independiente/auditoría y autorización explícita del propietario del proyecto.

No se solicita ni se necesita compartir una clave privada con ChatGPT.


## Hosting del cliente web

El cliente web estático ya está publicado en Render:

https://world-colonies-visual-preview.onrender.com/

Servicio: world-colonies-visual-preview; carpeta publicada: web/. No requiere servidor, base de datos ni secretos. Render publica los commits de la rama main. Esta publicación solo actualiza el sitio estático; no despliega contratos, no activa ventas y no mueve WLD. El ranking y el feed públicos necesitan direcciones de contratos y RPC configuradas para mostrar datos reales; mientras no existan, la página es una vista previa visual.


## Crear y configurar temporadas siguientes

El contrato de venta es global y enruta cada contribución del 70% a la temporada actual o a la próxima temporada programada mediante `SeasonManager.nextSeasonForSale()`. La compra se revierte si la temporada elegida no tiene RankingEngine y calendario de premios listos.

Para crear una temporada posterior, configurar estas variables locales:

```dotenv
SEASON_MANAGER_ADDRESS=0x...
PRIZE_VAULT_ADDRESS=0x...
LAND_NFT_ADDRESS=0x...
SEASON_START_DELAY_SECONDS=86400
TOKENS_PER_LAND_PER_HOUR=10
MAX_WINNERS=30
PRIZE_SCHEDULE_BPS=<30 valores separados por comas>
# Opcional: SEASON_TOKEN_NAME, SEASON_TOKEN_SYMBOL
```

Ejecutar:

```bash
npm run create:season
```

El script exige que la wallet firmante sea owner tanto de SeasonManager como de PrizeVault. Crea el SeasonToken nuevo mediante SeasonManager, despliega RankingEngine y ProductionEngine, configura sus permisos y registra el calendario de premios en PrizeVault. Calcula el inicio para evitar solapamientos y programa la siguiente temporada después de la anterior.

No despliega CombatEngine en temporadas posteriores; la integración de combate para cada temporada debe configurarse y verificarse como tarea separada. Después de la ejecución, agregar las direcciones nuevas bajo `seasonContracts[seasonId]` en `web/config.js`. No cambiar las direcciones globales del manager, venta, NFT ni PrizeVault.


## Cierre de temporada y asignación de premios por lotes

La finalización ya no depende de una única transacción que recorra a todos los participantes:

1. Una vez alcanzado el fin inmutable de la temporada, llamar a PrizeVault.finalizeSeason(seasonId).
2. Repetir la llamada mientras PrizeVault.seasonFinalized(seasonId) sea false. Cada llamada procesa un lote acotado; RankingEngine incluye a todos los empatados en el puesto de corte a través de varias llamadas, sin máximo artificial de wallets.
3. Cuando RankingEngine.finalized(seasonId) sea true, PrizeVault continúa descubriendo los grupos de puntuación y asignando los importes individuales por lotes.
4. Los reclamos permanecen bloqueados hasta que PrizeVault.seasonFinalized(seasonId) sea true. El evento SeasonFinalizationProgress permite observar el avance; SeasonPrizesFinalized confirma el cierre completo.
5. La web ofrece el botón “Continuar cierre del ranking” o “Continuar reparto de premios” y avanza un lote por transacción. No se debe presentar una finalización parcial como ranking final.

La llamada alternativa processSeasonFinalization(seasonId, maxSteps) permite elegir un lote entre 1 y 100. No establece un máximo de wallets; solo limita el trabajo por transacción.
