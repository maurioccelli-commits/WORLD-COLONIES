# Preparación segura de temporadas futuras

> **Alcance:** este flujo prepara temporadas nuevas con propietario individual o Safe con umbral configurable. La creación y los despliegues pueden prepararse en World Chain Sepolia o Mainnet según las validaciones del script; cuando el propietario es una Safe, las llamadas administrativas quedan en un lote JSON para que la Safe las ejecute.

Este flujo admite World Chain Sepolia (chainId 4801) y World Chain Mainnet (chainId 480). Mainnet exige confirmaciones explícitas adicionales y configuración de liquidez; que el script lo permita no autoriza su ejecución. No se ha desplegado ni ejecutado nada en Mainnet.

## Separación de responsabilidades

1. **Crear la temporada:** el primer script prepara la llamada `SeasonManager.createSeason`. Con una Safe, genera un JSON para Safe Transaction Builder; con propietario EOA, la ejecuta directamente.
2. **Desplegar activos y módulos:** después de crear la temporada, la cuenta operadora despliega once contratos nuevos: `SeasonalLandNFT`, `CombatAvatarNFT`, `SeasonalLandSale`, `CombatAvatarSale`, `RankingEngine`, `ProductionEngine`, `LandProgression`, `SeasonEventEngine`, `CombatEngine`, `CombatConsumables` y un `AdminAssetController` exclusivo de esa temporada. Cada NFT se configura con el `seasonId` confirmado y reinicia su ID local desde `00001`.
3. **Configurar la temporada:** si el propietario es una Safe, el script genera un lote JSON con diecisiete llamadas administrativas. La Safe las ejecuta con el umbral de firmas que tenga configurado. Para WORLD COLONIES, la Safe administrativa vigente es 1/1 y requiere la firma de su única EOA propietaria. Si el propietario es una EOA, el script ejecuta esas llamadas desde la billetera propietaria.

Cada temporada tiene sus propios contratos NFT de parcelas y avatares, sus propias ventas y su propio controlador administrativo. Los identificadores visibles son `PLOT S1 00001`, `PLOT S2 00001`, etc.; el array compacto de parcelas pertenece al NFT de esa temporada y almacena los IDs locales realmente acuñados.

Los scripts verifican la red, el propietario, la configuración de la Safe cuando corresponde, el margen de preparación, el token de temporada y la ausencia de configuración duplicada. Los lotes Safe no incluyen claves privadas ni firmas.

## Paso 1 — crear la temporada

Configurar `ADMIN_OWNER_ADDRESS` y `SEASON_MANAGER_ADDRESS`. Opcionalmente, definir `SEASON_START_DELAY_SECONDS` (por defecto 86400), `SEASON_TOKEN_NAME`, `SEASON_TOKEN_SYMBOL` y `SEASON_DURATION_DAYS` (por defecto 15).

Ejecutar desde `contracts/`:

```bash
npm run create:season
```

Con propietario Safe, se crea `contracts/safe-batches/create-season-N.json`; importarlo en Transaction Builder, revisar la llamada y ejecutarla con las firmas que exija el umbral configurado en esa Safe (para la Safe administrativa actual, 1/1). Con propietario EOA, el script crea la temporada directamente. Después, consultar `SeasonManager.seasonCount()` y `SeasonManager.seasons(N)`; usar el `seasonId` y el token confirmados en cadena, no solo el número propuesto.

## Paso 2 — desplegar los NFT y módulos de esa temporada

Configurar:

- `DEPLOYER_PRIVATE_KEY`: cuenta operadora que paga el gas de los diez despliegues. Nunca compartirla.
- `ADMIN_OWNER_ADDRESS`, `SEASON_MANAGER_ADDRESS`, `PRIZE_VAULT_ADDRESS` y `PLAYER_REGISTRY_ADDRESS`.
- `WLD_TOKEN_ADDRESS`, `DEVELOPMENT_TREASURY_ADDRESS` y `CREATOR_TREASURY_ADDRESS`. WLD debe coincidir con `PrizeVault.wld()`.
- `SEASON_ID`: ID confirmado en el paso anterior.
- Opcionales: `LAND_PRICE_WLD` (10), `TOKENS_PER_LAND_PER_HOUR` (10) y `MIN_SEASON_SETUP_REMAINING_SECONDS` (3600, nunca menos de 900).

No se pasan direcciones de NFT ni de `AdminAssetController`: el script despliega colecciones nuevas y un controlador ligado exclusivamente a ellas.

Ejecutar:

```bash
npm run prepare:season-modules
```

El script admite World Chain Sepolia (4801) y Mainnet (480), pero en Mainnet exige las confirmaciones explícitas y la configuración de liquidez descritas arriba; exige al menos una hora de margen (configurable, nunca menos de 15 minutos), comprueba que no exista un lote previo y rechaza temporadas que ya tengan NFT o módulos registrados. Despliega once contratos. La metadata de las colecciones muestra nombres como `PLOT S2 00001` y `AVATAR S2 00001`. En modo Safe, transfiere la propiedad de ambos NFT a la Safe y prepara el lote administrativo; no lo ejecuta. El lote se ejecuta con el umbral configurado en la Safe; para la Safe WORLD COLONIES vigente, 1/1. Las ventas permanecen sin iniciar.

## Paso 3 — revisar y ejecutar el lote Safe

El lote base contiene diecisiete llamadas administrativas. Si se configura el destino de liquidez, añade las llamadas correspondientes a ese módulo:

1. `SeasonManager.setSeasonAvatarNFT(seasonId, avatarNFT)`.
2. `ProductionEngine.setLandProgression(landProgression)`.
3. `LandProgression.setProductionEngine(productionEngine)`.
4. `PrizeVault.setSaleAuthorization(landSale, true)`.
5. `PrizeVault.setSaleAuthorization(avatarSale, true)`.
6. `SeasonalLandNFT.setAdminController(controller)`.
7. `CombatAvatarNFT.setAdminController(controller)`.
8. `LandProgression.setAdminController(controller)`.
9. `SeasonManager.setSeasonRankingEngine(seasonId, rankingEngine)`.
10. `SeasonManager.setSeasonEventEngine(seasonId, eventEngine)`.
11. `SeasonManager.setSeasonModule(seasonId, productionEngine, true, false)`.
12. `SeasonManager.setSeasonModule(seasonId, landProgression, false, true)`.
13. `SeasonManager.setSeasonModule(seasonId, combatEngine, false, true)`.
14. `PrizeVault.setSaleAuthorization(consumables, true)`.
15. `CombatConsumables.setCombatEngine(combatEngine)`.
16. `CombatEngine.setConsumables(consumables)`.
17. `SeasonManager.setSeasonClosureModules(seasonId, productionEngine, prizeVault)`.

La última llamada vincula el NFT de parcelas a ProductionEngine y registra los módulos necesarios para impedir que la siguiente temporada se abra antes de completar producción y premios. RankingEngine consulta el NFT de esa misma temporada; las concesiones administrativas no incrementan `purchasedLandCountOf`. La llamada 13 autoriza CombatEngine para que ProductionEngine pueda liquidar producción durante las fases de combate. Revisar todas las direcciones y el `seasonId` antes de que los firmantes requeridos por el umbral ejecuten el lote.

## Límites y precauciones

- Ningún script solicita firmas de la Safe ni envía las llamadas administrativas.
- El paso 2 sí despliega once contratos desde la cuenta operadora y consume gas. En modo Safe, solo las llamadas administrativas quedan pendientes de las firmas.
- Si la temporada empieza antes de terminar la configuración, el script se detiene; no se intenta una configuración retroactiva.
- Los archivos JSON incluyen el checksum de integridad compatible con Transaction Builder, se generan localmente y se excluyen de Git. No compartir archivos que incluyan información privada añadida manualmente.
- La CI prueba la estructura y legibilidad ABI del formato JSON, pero todavía no se ha hecho una importación real en la interfaz de Safe ni una ejecución en Sepolia. Esa prueba visual sigue pendiente.
- No usar estos scripts para Mainnet ni interpretar su éxito como auditoría de seguridad.


## Cierre de temporada y ranking final

Al llegar al `endTime` configurado, las reclamaciones y los ataques quedan bloqueados por los contratos. La liquidación final no la ejecuta cada jugador: un keeper debe iniciar el proceso global mediante `ProductionEngine.finalizeSeason(100)` y repetir las tandas hasta que `productionFinalized` sea verdadero. La primera tanda congela `finalizationMaxIndex`, el tamaño del array compacto de la colección de esa temporada. El cursor recorre solo los IDs locales realmente acuñados, en lotes de hasta 100; no escanea huecos numéricos ni acepta que nuevos mints amplíen ese cierre. La última tanda acredita los excedentes de todas las parcelas incluidas en la instantánea a sus propietarios y marca producción finalizada. El inicio y la continuación del ranking son una etapa independiente, para que una pausa o fallo del ranking no revierta la liquidación de producción. Si el último puesto premiado tiene más de 100 empatados, el keeper continúa con `RankingEngine.continueFinalization(250)` hasta que `finalized` sea verdadero.

En Sepolia, después de revisar temporada, direcciones y saldo de gas, se puede ejecutar:

```bash
MAX_TX_GAS=<limite_decimal_verificado_del_RPC> CONFIRM_SEASON_FINALIZATION=YES SEASON_MANAGER_ADDRESS=0x... PRODUCTION_ENGINE_ADDRESS=0x... PRIZE_VAULT_ADDRESS=0x... SEASON_ID=1 npm run finalize:season
```

`PRIZE_VAULT_ADDRESS` es obligatorio: el ejecutor verifica que corresponda al mismo SeasonManager y RankingEngine y que tenga la tabla aprobada de 100 puestos; procesa también la asignación de premios después de finalizar el ranking. El script envía transacciones reales a Sepolia; no se ejecuta durante la preparación ni se debe usar en Mainnet. Para producción debe existir un keeper/cron monitorizado que lo dispare al cierre. La blockchain no inicia transacciones por sí sola; cualquier cuenta también puede continuar los lotes permissionless.


### Verificación del motor de eventos

El verificador de integración de Sepolia requiere `SEASON_EVENT_ENGINE_ADDRESS`. Comprueba que `SeasonManager.eventEngineForSeason(SEASON_ID)` apunte a esa dirección, que el motor apunte al mismo `SeasonManager`, que `owner()` refleje dinámicamente `SeasonManager.owner()` y que `CombatEngine.landProgression()` coincida con la progresión configurada. La autoridad del motor de eventos no se transfiere por separado: sigue automáticamente al propietario de `SeasonManager`. La progresión de cada temporada también debe quedar vinculada al controlador administrativo antes de `startTime`; el contrato rechaza ese enlace desde el instante de inicio.


### Selección adaptativa de gas y ritmo del keeper

ProductionEngine tiene un máximo contractual de 100 parcelas por llamada, límite conservador respaldado por el benchmark de 1.000 jugadores; RankingEngine admite hasta 250 candidatos por tanda. El keeper consulta cada techo on-chain y estima tamaños candidatos en el estado actual; elige el mayor que cabe dentro del límite de gas de una transacción, con un margen de seguridad del 25%. Si la simulación RPC rechaza un candidato por límite de transacción, prueba tamaños inferiores. `MAX_TX_GAS` debe configurarse con el límite individual verificado del endpoint RPC utilizado; el keeper falla de forma segura si falta. Nunca interpreta el gas límite del bloque como si fuera automáticamente el límite individual del RPC.

La congestión se mide aparte, usando el porcentaje de gas utilizado en los cinco bloques recientes. El keeper aplica una pausa orientativa de 0, 1 o 3 segundos antes de enviar la siguiente transacción según la ocupación media. Esto regula el ritmo, no promete que quepan 10, 100 o 250 transacciones en un bloque: el espacio real depende del gas de cada transacción y de la actividad concurrente. Tras cada confirmación se vuelve a estimar desde el estado actualizado.

`MAX_TX_GAS` es obligatorio para ejecutar cierres y se expresa en unidades de gas (entero decimal). No se debe copiar automáticamente un valor genérico como 16.000.000 o 30.000.000: debe verificarse para el endpoint y la red realmente configurados. No existe una consulta RPC estándar y fiable que revele por adelantado el límite individual de envío impuesto por cada proveedor; por eso debe establecerse a partir de la documentación o de una verificación específica del endpoint. El gas límite del bloque solo sirve como cota superior, nunca como sustituto. Si el proveedor cambia su política, debe actualizarse esta configuración antes de reanudar el keeper.
