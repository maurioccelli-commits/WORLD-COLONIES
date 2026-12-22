# Despliegue y operación — WORLD COLONIES

## Estado

Este procedimiento despliega el núcleo estacional en **World Chain Sepolia (chain ID 4801)**. No despliega CombatEngine todavía: Witnet figura como proveedor de aleatoriedad verificable para World Chain, pero el contrato oficial, la tarifa y la ruta de pruebas aún deben verificarse. No activa automáticamente la venta. Mainnet está bloqueado en el script.

Ningún despliegue debe ejecutarse con WLD real hasta completar pruebas, parámetros económicos, aleatoriedad verificable, revisión independiente y auditoría.

## Requisitos

- Node.js 22 o superior.
- npm.
- Acceso al repositorio y a World Chain Sepolia.
- Wallet de despliegue con ETH de testnet para gas.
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
LAND_PRICE_WLD=10
SEASON_START_DELAY_SECONDS=345600
MAX_WINNERS=20
# Opcional: PRIZE_SCHEDULE_BPS=2500,1500,1000,800,700,600,500,400,300,200,150,150,150,150,150,150,150,150,150,150
# Opcional: WLD_TOKEN_ADDRESS=0x... (si no se especifica, se despliega MockWLD)
```

El inicio se programa por defecto a cuatro días del despliegue. La preventa abre 72 horas antes del inicio productivo; el margen restante permite revisar y preparar el despliegue. La producción base está fijada en **1 token por parcela/hora** y no se modifica mediante variables de entorno.

El precio de parcela y la tabla de premios siguen siendo parámetros de prueba/propuesta, no decisiones económicas finales. Si no se especifica `WLD_TOKEN_ADDRESS`, el script despliega MockWLD y entrega 1.000.000 mWLD de prueba al deployer.

## Ejecución inicial

```bash
npm run compile
npm test
npm run deploy:sepolia
```

El script:

1. Rechaza cualquier red distinta de World Chain Sepolia.
2. Despliega MockWLD si no se proporcionó un token de prueba.
3. Crea SeasonManager y una primera temporada futura de 14 días productivos.
4. Despliega RankingEngine y lo conecta a la temporada.
5. Despliega PrizeVault, fija ranking y calendario de premios.
6. Despliega el ERC-721 soulbound y la venta primaria global.
7. Autoriza la venta para registrar el 70% de cada compra en el pozo de la temporada correspondiente.
8. Despliega ProductionEngine con tasa base de 1 token/hora y autoriza la quema de mejoras.
9. Despliega ForceAllocationEngine y autoriza los locks de tokens elegibles.
10. Deja la venta sin iniciar y no despliega CombatEngine.

El script imprime todas las direcciones y parámetros. Guardar el resultado en el registro de despliegue del proyecto.

## IDs de parcelas por temporada

Se utiliza un ERC-721 global con rangos de IDs locales independientes de hasta 18.000 parcelas por temporada:

`tokenId = (seasonId - 1) × 18.000 + localLandId`

El NFT registra `seasonOfLand`, `localLandId`, conteo y total acuñado por temporada. ProductionEngine, ForceAllocationEngine y CombatEngine verifican que cada parcela pertenezca a su temporada. El cliente web filtra los eventos `LandMinted` por wallet y temporada.

## Pasos manuales posteriores

Antes de iniciar la venta:

- Verificar el código fuente de cada contrato en el explorador.
- Confirmar que el token WLD usado es MockWLD de Sepolia y no un token desconocido.
- Confirmar tesorerías, precio, fecha de inicio, cantidad de ganadores y tabla de premios.
- Probar compra, reparto 70/20/10, acuñación soulbound, IDs compuestos, producción, mejoras, quema, locks y elegibilidad.
- Verificar que transferencias entrantes no acrediten puntos.
- Confirmar que las parcelas de una temporada no produzcan ni participen en combate de otra temporada.
- No activar la venta mientras falten comprobaciones.

La activación requiere llamar a `SeasonalLandSale.startSale()` desde la cuenta owner. No se ejecuta automáticamente para evitar ventas accidentales.

## Combate y aleatoriedad

`MockRandomnessProvider` solo se utiliza en pruebas locales. No es seguro ni está autorizado para testnet pública o mainnet.

La matriz oficial de Witnet incluye World Chain para Verifiable Randomness. La rama incorpora `WitnetRandomnessProvider`, que solicita aleatoriedad a `IWitnetRandomness`, registra el bloque de solicitud y permite que cualquier cuenta entregue el resultado una vez disponible. La tarifa se estima dinámicamente y se paga desde el saldo prefondado del adaptador. La resolución típica documentada es 5–10 minutos. Antes de desplegar, confirmar con Witnet la dirección oficial en World Chain, su `witnet()`/SLA y si World Chain Sepolia está habilitada. Ver `docs/RANDOMNESS_RESEARCH.md`.

CombatEngine no debe desplegarse ni habilitarse hasta verificar la instancia oficial Witnet, ejecutar solicitudes reales de prueba, medir latencia/fees y revisar el adaptador. No usar `block.timestamp`, `blockhash` ni `prevrandao` como sustituto.

## Crear y configurar temporadas siguientes

La venta y el ERC-721 son globales. La venta enruta cada compra a la temporada cuya preventa está abierta mediante `SeasonManager.nextSeasonForSale()`. Cada temporada utiliza su rango de IDs compuestos y su token, ranking, producción, asignación y pozo independientes.

Variables locales:

```dotenv
SEASON_MANAGER_ADDRESS=0x...
PRIZE_VAULT_ADDRESS=0x...
LAND_NFT_ADDRESS=0x...
SEASON_START_DELAY_SECONDS=345600
MAX_WINNERS=20
# Opcional: SEASON_TOKEN_NAME, SEASON_TOKEN_SYMBOL, PRIZE_SCHEDULE_BPS
```

Ejecutar:

```bash
npm run create:season
```

El script exige que la wallet firmante sea owner de SeasonManager y PrizeVault. Crea el nuevo SeasonToken mediante SeasonManager, despliega RankingEngine, ProductionEngine y ForceAllocationEngine, configura permisos de producción/quema/locks y registra el calendario de premios en PrizeVault. La producción base queda fijada en 1 token/hora. Programa el inicio para evitar solapamientos productivos y preservar las 72 horas de preventa.

No despliega CombatEngine hasta verificar el contrato Witnet y completar las pruebas de aleatoriedad en la red objetivo. Después de la ejecución, agregar las direcciones nuevas bajo `seasonContracts[seasonId]` en `web/config.js`. Las direcciones globales del manager, venta, NFT y PrizeVault permanecen iguales.

## Hosting del cliente web

El repositorio incluye un `render.yaml` que define un Static Site llamado `world-colonies-web`, publica la carpeta `web` y despliega solo cuando pasan los checks de CI. No requiere servidor, base de datos ni secretos.

El Blueprint está preparado en Git, pero todavía no se ha creado ni aplicado en una cuenta Render. Para activarlo, conectar el repositorio en Render, revisar el plan del Blueprint y aprobarlo explícitamente desde el Dashboard. No se ha creado infraestructura ni iniciado un despliegue de hosting.

## Mainnet

El script bloquea intencionalmente chain ID 480. No retirar ese bloqueo hasta que:

- La implementación y el aislamiento entre temporadas estén completos.
- La aleatoriedad verificable esté disponible y probada.
- Los parámetros económicos, desempates y premios estén aprobados.
- La suite completa, invariantes, pruebas de estrés y gas estén validados.
- Los contratos se desplieguen primero en Sepolia y se validen desde varias wallets.
- Exista revisión independiente/auditoría y autorización explícita del propietario del proyecto.

No se solicita ni se necesita compartir una clave privada con ChatGPT.
