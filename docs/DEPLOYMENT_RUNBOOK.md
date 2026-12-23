# Despliegue y operación — WORLD COLONIES

## Estado

Este procedimiento despliega el núcleo estacional en **World Chain Sepolia (chain ID 4801)**, incluido el combate determinista y AvatarShop. La venta de avatares queda deshabilitada salvo que se configuren `AVATAR_PRICE_WLD` y `AVATAR_REVENUE_RECIPIENT`. No activa automáticamente la venta de parcelas. Mainnet está bloqueado en el script.

Ningún despliegue debe ejecutarse con WLD real hasta completar pruebas, parámetros económicos, pruebas completas, revisión independiente y auditoría.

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
SEASON_START_DELAY_SECONDS=522000
# Opcional: WLD_TOKEN_ADDRESS=0x... (si no se especifica, se despliega MockWLD)
```

El inicio se programa por defecto a cuatro días del despliegue. La preventa abre 72 horas antes del inicio productivo; el margen restante permite revisar y preparar el despliegue. La producción base está fijada en **1 token por parcela/hora** y no se modifica mediante variables de entorno.

El precio fijo de parcela es **1 WLD por unidad**. La distribución de la compra es 70% pozo de premios, 20% desarrollo/operación y 10% creador. La tabla aprobada de 30 posiciones es fija e inmutable en los scripts de despliegue: 20%, 15%, 10%, 8%, 7%, 6%, 5%, 4%, 3%, 2%, 1,5% para los puestos 11–20 y 0,5% para los puestos 21–30. No se admite cambiar el número de ganadores ni los porcentajes por variables de entorno. Si no se especifica `WLD_TOKEN_ADDRESS`, el script despliega MockWLD y entrega 1.000.000 mWLD de prueba al deployer.

## Ejecución inicial

```bash
npm run compile
npm test
npm run deploy:sepolia
```

El script:

1. Rechaza cualquier red distinta de World Chain Sepolia.
2. Despliega MockWLD si no se proporcionó un token de prueba.
3. Crea SeasonManager y una primera temporada futura de 15 días productivos.
4. Despliega RankingEngine y lo conecta a la temporada.
5. Despliega PrizeVault, fija ranking y calendario de premios.
6. Despliega el ERC-721 soulbound y la venta primaria global.
7. Autoriza la venta para registrar el 70% de cada compra en el pozo de la temporada correspondiente.
8. Despliega ProductionEngine con tasa base de 1 token/hora y autoriza la quema de mejoras.
9. Despliega ForceAllocationEngine y autoriza los locks de tokens elegibles.
10. Despliega CombatEngine, AvatarShop, ShieldEngine, AttackBoostEngine, ObjectiveEngine y SeasonEventRegistry (desactivado, sin eventos creados); deja la venta y la venta de avatares deshabilitadas hasta configurar parámetros y validar.

El script imprime todas las direcciones y parámetros. Guardar el resultado en el registro de despliegue del proyecto.

## IDs de parcelas por temporada

Se utiliza un ERC-721 global con rangos locales independientes por temporada (inventario inicial 18.000; máximo técnico de ID local 999.999.999):

`tokenId = (seasonId - 1) × 1.000.000.000 + localLandId`

El NFT registra `seasonOfLand`, `localLandId`, conteo y total acuñado por temporada. ProductionEngine, ForceAllocationEngine y CombatEngine verifican que cada parcela pertenezca a su temporada. El cliente web filtra los eventos `LandMinted` por wallet y temporada.

## Pasos manuales posteriores

Antes de iniciar la venta:

- Verificar el código fuente de cada contrato en el explorador.
- Confirmar que el token WLD usado es MockWLD de Sepolia y no un token desconocido.
- Confirmar tesorerías, precio fijo de 1 WLD, fecha de inicio y tabla top 30 fija.
- Probar compra, reparto 70/20/10, acuñación soulbound, IDs compuestos, producción, mejoras, quema, locks y elegibilidad.
- Verificar que transferencias entrantes no acrediten puntos.
- Confirmar que las parcelas de una temporada no produzcan ni participen en combate de otra temporada.
- No activar la venta mientras falten comprobaciones.

La activación requiere llamar a `SeasonalLandSale.startSale()` desde la cuenta owner. No se ejecuta automáticamente para evitar ventas accidentales.

## Combate, avatares y escudos

Los contratos y mocks de aleatoriedad fueron retirados de la rama activa. El motor de combate es determinista e inmediato.

El combate no usa proveedor de aleatoriedad ni callbacks. Cada avatar concede un ataque inmediato; la ventana de seis horas comienza con el primer ataque y los avatares no utilizados expiran al vencer.

Antes de habilitar operaciones con WLD real, revisar la integración determinista, la economía y el contrato de avatares; no desplegar en mainnet sin auditoría.

## Crear y configurar temporadas siguientes

La venta y el ERC-721 son globales. La venta enruta cada compra a la temporada cuya preventa está abierta mediante `SeasonManager.nextSeasonForSale()`. Cada temporada utiliza su rango de IDs compuestos y su token, ranking, producción, asignación y pozo independientes.

Variables locales:

```dotenv
SEASON_MANAGER_ADDRESS=0x...
PRIZE_VAULT_ADDRESS=0x...
LAND_NFT_ADDRESS=0x...
SEASON_START_DELAY_SECONDS=345600
# Opcional: SEASON_TOKEN_NAME, SEASON_TOKEN_SYMBOL
```

Ejecutar:

```bash
npm run create:season
```

El script solo puede ejecutarse después de que la temporada anterior esté cerrada y verificada on-chain. Exige que la wallet firmante sea owner de SeasonManager y PrizeVault. Crea el nuevo SeasonToken, despliega los módulos, configura permisos y calendario de premios, y registra ProductionEngine, RankingEngine y PrizeVault como módulos de verificación de cierre. Programa al menos tres días de preparación y después 72 horas de preventa.

Despliega CombatEngine, AvatarShop, ShieldEngine, AttackBoostEngine, ObjectiveEngine y SeasonEventRegistry (apagado, sin eventos creados). Las ventas de avatares permanecen deshabilitadas si no se configuraron precio y destinatario. Después de la ejecución, agregar los módulos jugables bajo seasonContracts[seasonId] en web/config.js. SeasonEventRegistry no se agrega al cliente: permanece oculto y sin efectos al lanzamiento. Las direcciones globales del manager, venta, NFT y PrizeVault permanecen iguales.

## Administración con Safe 2-de-3

El despliegue de prueba puede ejecutarse con el deployer como propietario inicial. Para dejar la administración bajo la billetera inteligente aprobada, configurar `ADMIN_SAFE_ADDRESS` con la dirección de la Safe 2-de-3 antes del despliegue. Si se activa `REQUIRE_ADMIN_SAFE_ADDRESS=true`, el script exige que sea un contrato Safe desplegado con exactamente tres propietarios distintos y umbral 2-de-3. El script realiza toda la configuración inicial con el deployer y, al final, transfiere la propiedad de SeasonManager, PrizeVault, SeasonalLandNFT, SeasonalLandSale, ForceAllocationEngine, AvatarShop, ShieldEngine, AttackBoostEngine, ObjectiveEngine y SeasonEventRegistry a esa Safe. Si no se especifica DEVELOPMENT_TREASURY_ADDRESS, el 20% de operación se envía directamente a la Safe; el 10% del creador requiere CREATOR_TREASURY_ADDRESS en despliegues preproductivos. Al exigir la Safe, también se exige una dirección WLD explícita y no se permite usar MockWLD.

Para exigir la Safe y evitar un despliegue de prueba con el deployer como administrador:

```dotenv
ADMIN_SAFE_ADDRESS=0x...
REQUIRE_ADMIN_SAFE_ADDRESS=true
WLD_TOKEN_ADDRESS=0x...
CREATOR_TREASURY_ADDRESS=0x...
```

La Safe y sus tres claves deben crearse y custodiarse fuera del juego; el contrato no almacena claves privadas. La validación del script comprueba el umbral y el número de propietarios, pero no puede comprobar que las tres claves estén bajo control exclusivo del usuario ni que exista el módulo de seguridad correcto. El retraso de 24 horas para rotación de claves y su cancelación con 2-de-3 siguen siendo un requisito externo: deben configurarse y auditarse en un módulo de administración compatible con Safe antes de mainnet. No incluir claves ni frases semilla en archivos del repositorio.

### Operación de temporadas posteriores con Safe

`create-season.js` actualmente ejecuta las llamadas administrativas con una wallet EOA que sea propietaria directa de SeasonManager y PrizeVault. Una vez transferida la propiedad a Safe 2-de-3, no debe ejecutarse con una EOA que no sea propietaria: las operaciones de creación y configuración deben aprobarse desde la interfaz de Safe. El script lo detecta y se detiene sin cambiar contratos. La automatización de propuestas Safe para temporadas posteriores queda pendiente; no se debe devolver la propiedad a una EOA para sortear la multisig.

## Cierre verificado de una temporada

Después del fin de la temporada, cualquier operador puede liquidar la producción pendiente, finalizar el ranking, fijar los premios y marcar el cierre como verificado. La orden procesa las parcelas en lotes de hasta 50 y espera cada transacción:

```dotenv
SEASON_MANAGER_ADDRESS=0x...
LAND_NFT_ADDRESS=0x...
SEASON_ID=1
```

```bash
npm run finalize:season
```

El script lee las direcciones de los módulos desde SeasonManager, liquida todas las parcelas que falten, ejecuta PrizeVault.finalizeSeason y llama verifySeasonClose. La próxima temporada no puede crearse ni abrir su preventa hasta que esta verificación on-chain haya concluido. El plazo de 30 días de premios se cuenta desde el cierre real, no desde la ejecución de este script.

## Hosting del cliente web

El repositorio incluye un `render.yaml` que define un Static Site llamado `world-colonies-web`, publica la carpeta `web` y despliega solo cuando pasan los checks de CI. No requiere servidor, base de datos ni secretos.

El Blueprint está preparado en Git, pero todavía no se ha creado ni aplicado en una cuenta Render. Para activarlo, conectar el repositorio en Render, revisar el plan del Blueprint y aprobarlo explícitamente desde el Dashboard. No se ha creado infraestructura ni iniciado un despliegue de hosting.

## Mainnet

El script bloquea intencionalmente chain ID 480. No retirar ese bloqueo hasta que:

- La implementación y el aislamiento entre temporadas estén completos.
- El combate determinista e inmediato, los avatares, las reservas de fuerza y la pausa global estén validados con la suite completa.
- Los parámetros económicos, desempates y premios estén aprobados.
- La suite completa, invariantes, pruebas de estrés y gas estén validados.
- Los contratos se desplieguen primero en Sepolia y se validen desde varias wallets.
- Exista revisión independiente/auditoría y autorización explícita del propietario del proyecto.

No se solicita ni se necesita compartir una clave privada con ChatGPT.
