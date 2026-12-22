# Despliegue y operación — WORLD COLONIES

## Estado

Este procedimiento despliega únicamente el núcleo estacional en **World Chain Sepolia (chain ID 4801)**. No despliega combate porque todavía no se ha verificado un proveedor criptográfico de aleatoriedad compatible con World Chain. No activa automáticamente la venta. Mainnet está bloqueado en el script.

Ningún despliegue debe ejecutarse con WLD real hasta completar pruebas, parámetros económicos, proveedor de aleatoriedad, revisión independiente y auditoría.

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
LAND_PRICE_WLD=10
TOKENS_PER_LAND_PER_HOUR=10
SEASON_START_DELAY_SECONDS=86400
MAX_WINNERS=20
# Opcional: PRIZE_SCHEDULE_BPS=2500,1500,1000,800,700,600,500,400,300,200,150,150,150,150,150,150,150,150,150,150
```

Los valores 10 WLD por parcela, 10 tokens por parcela/hora y la tabla de premios de ejemplo son parámetros de prueba/propuesta, no decisiones económicas finales. La tasa de producción se convierte a 18 decimales. Si no se especifica `WLD_TOKEN_ADDRESS`, el script despliega MockWLD y entrega 1.000.000 mWLD de prueba al deployer.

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
5. Despliega PrizeVault, fija ranking y calendario de premios.
6. Despliega el NFT soulbound y la venta primaria.
7. Autoriza la venta para registrar el 70% de cada compra en el pozo configurado.
8. Despliega ProductionEngine y autoriza su emisión.
9. Deja la venta sin iniciar y no despliega CombatEngine.

El script imprime todas las direcciones y parámetros utilizados. Guardar el resultado de forma segura en el registro de despliegue del proyecto.

## Pasos manuales posteriores

Antes de iniciar la venta:

- Verificar el código fuente de cada contrato en el explorador.
- Confirmar que el WLD usado es MockWLD de Sepolia y no un token desconocido.
- Confirmar las tesorerías, precio, tasa de producción, fecha de inicio, cantidad de ganadores y tabla de premios.
- Probar compra, reparto 70/20/10, acuñación soulbound, producción, transferencias y elegibilidad.
- Revisar que el ranking refleje los saldos elegibles y que transferencias entrantes no acrediten puntos.
- No activar la venta mientras falten comprobaciones.

La activación requiere llamar a `SeasonalLandSale.startSale()` desde la cuenta owner. No se ejecuta automáticamente para evitar ventas accidentales.

## Combate y aleatoriedad

`MockRandomnessProvider` solo se utiliza en pruebas locales. No es seguro ni está autorizado para testnet pública o mainnet.

Los listados oficiales de Chainlink VRF v2.5, Supra dVRF y Pyth Entropy consultados el 22-12-2026 no listan World Chain entre las redes con un servicio de aleatoriedad disponible. La disponibilidad de LINK o el soporte EVM genérico no demuestran que exista un coordinador/verificador desplegado en World Chain. Referencias: https://docs.chain.link/vrf/v2-5/supported-networks y https://docs.supra.com/dvrf/learn-supra-dvrf/networks y https://docs.pyth.network/entropy/chainlist. El CombatEngine no debe desplegarse ni habilitarse hasta verificar una fuente de aleatoriedad criptográfica, sus contratos oficiales y su disponibilidad en World Chain.

## Mainnet

El script bloquea intencionalmente chain ID 480. No retirar ese bloqueo hasta que:

- La implementación esté completa.
- La aleatoriedad verificable esté disponible y probada.
- Los parámetros económicos y reglas de desempate estén aprobados.
- La suite completa y pruebas de estrés/gas estén en verde.
- Los contratos se desplieguen primero en Sepolia y se validen desde varias wallets.
- Exista revisión independiente/auditoría y autorización explícita del propietario del proyecto.

No se solicita ni se necesita compartir una clave privada con ChatGPT.


## Hosting del cliente web

El repositorio incluye un `render.yaml` que define un Static Site llamado `world-colonies-web`, publica la carpeta `web` y despliega solo cuando pasan los checks de CI. No requiere servidor, base de datos ni secretos.

El Blueprint está preparado en Git, pero todavía no se ha creado ni aplicado en una cuenta Render. Para activarlo, conectar el repositorio en Render, revisar el plan del Blueprint y aprobarlo explícitamente desde el Dashboard. No se ha creado infraestructura ni iniciado un despliegue de hosting.


## Crear y configurar temporadas siguientes

El contrato de venta es global y enruta cada contribución del 70% a la temporada actual o a la próxima temporada programada mediante `SeasonManager.nextSeasonForSale()`. La compra se revierte si la temporada elegida no tiene RankingEngine y calendario de premios listos.

Para crear una temporada posterior, configurar estas variables locales:

```dotenv
SEASON_MANAGER_ADDRESS=0x...
PRIZE_VAULT_ADDRESS=0x...
LAND_NFT_ADDRESS=0x...
SEASON_START_DELAY_SECONDS=86400
TOKENS_PER_LAND_PER_HOUR=10
MAX_WINNERS=20
# Opcional: SEASON_TOKEN_NAME, SEASON_TOKEN_SYMBOL, PRIZE_SCHEDULE_BPS
```

Ejecutar:

```bash
npm run create:season
```

El script exige que la wallet firmante sea owner tanto de SeasonManager como de PrizeVault. Crea el SeasonToken nuevo mediante SeasonManager, despliega RankingEngine y ProductionEngine, configura sus permisos y registra el calendario de premios en PrizeVault. Calcula el inicio para evitar solapamientos y programa la siguiente temporada después de la anterior.

No despliega CombatEngine porque sigue faltando una fuente de aleatoriedad verificable en World Chain. Después de la ejecución, agregar las direcciones nuevas bajo `seasonContracts[seasonId]` en `web/config.js`. No cambiar las direcciones globales del manager, venta, NFT ni PrizeVault.
