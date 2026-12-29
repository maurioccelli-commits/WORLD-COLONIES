# Preparación segura de temporadas futuras

> **Alcance:** este flujo prepara temporadas nuevas con propietario individual o Safe 2-de-3. La creación y los despliegues se realizan en World Chain Sepolia; cuando el propietario es una Safe, las llamadas administrativas quedan en un lote JSON para que la Safe las ejecute. No se despliega ni ejecuta nada en Mainnet.

Este flujo está limitado a **World Chain Sepolia (chainId 4801)**. No despliega ni ejecuta nada en Mainnet.

## Separación de responsabilidades

1. **Crear la temporada:** el primer script prepara la llamada `SeasonManager.createSeason`. Con una Safe, genera un JSON para Safe Transaction Builder; con propietario EOA, la ejecuta directamente.
2. **Desplegar activos y módulos:** después de crear la temporada, la cuenta operadora despliega once contratos nuevos: `SeasonalLandNFT`, `CombatAvatarNFT`, `SeasonalLandSale`, `CombatAvatarSale`, `RankingEngine`, `ProductionEngine`, `LandProgression`, `SeasonEventEngine`, `CombatEngine`, `CombatConsumables` y un `AdminAssetController` exclusivo de esa temporada. Cada NFT se configura con el `seasonId` confirmado y reinicia su ID local desde `00001`.
3. **Configurar la temporada:** si el propietario es una Safe, el script genera un lote JSON con catorce llamadas administrativas. La Safe las ejecuta con dos de sus tres firmantes. Si el propietario es una EOA, el script ejecuta esas llamadas desde la billetera propietaria.

Cada temporada tiene sus propios contratos NFT de parcelas y avatares, sus propias ventas y su propio controlador administrativo. Los identificadores visibles son `PLOT S1 00001`, `PLOT S2 00001`, etc.; el array compacto de parcelas pertenece al NFT de esa temporada y almacena los IDs locales realmente acuñados.

Los scripts verifican la red, el propietario, la configuración de la Safe cuando corresponde, el margen de preparación, el token de temporada y la ausencia de configuración duplicada. Los lotes Safe no incluyen claves privadas ni firmas.

## Paso 1 — crear la temporada

Configurar `ADMIN_OWNER_ADDRESS` y `SEASON_MANAGER_ADDRESS`. Opcionalmente, definir `SEASON_START_DELAY_SECONDS` (por defecto 86400), `SEASON_TOKEN_NAME`, `SEASON_TOKEN_SYMBOL` y `SEASON_DURATION_DAYS` (por defecto 15).

Ejecutar desde `contracts/`:

```bash
npm run create:season
```

Con propietario Safe, se crea `contracts/safe-batches/create-season-N.json`; importarlo en Transaction Builder, revisar la llamada y ejecutarla con dos firmas. Con propietario EOA, el script crea la temporada directamente. Después, consultar `SeasonManager.seasonCount()` y `SeasonManager.seasons(N)`; usar el `seasonId` y el token confirmados en cadena, no solo el número propuesto.

## Paso 2 — desplegar los NFT y módulos de esa temporada

Configurar:

- `DEPLOYER_PRIVATE_KEY`: cuenta operadora que paga el gas de los once despliegues. Nunca compartirla.
- `ADMIN_OWNER_ADDRESS`, `SEASON_MANAGER_ADDRESS`, `MERKLE_PRIZE_VAULT_ADDRESS` y `PLAYER_REGISTRY_ADDRESS`.
- `WLD_TOKEN_ADDRESS`, `DEVELOPMENT_TREASURY_ADDRESS` y `CREATOR_TREASURY_ADDRESS`. WLD debe coincidir con `MerklePrizeVault.wld()`.
- `SEASON_ID`: ID confirmado en el paso anterior.
- Opcionales: `LAND_PRICE_WLD` (10), `TOKENS_PER_LAND_PER_HOUR` (10) y `MIN_SEASON_SETUP_REMAINING_SECONDS` (3600, nunca menos de 900).

No se pasan direcciones de NFT ni de `AdminAssetController`: el script despliega colecciones nuevas y un controlador ligado exclusivamente a ellas.

Ejecutar:

```bash
npm run prepare:season-modules
```

El script está limitado a World Chain Sepolia (4801), exige al menos una hora de margen (configurable, nunca menos de 15 minutos), comprueba que no exista un lote previo y rechaza temporadas que ya tengan NFT o módulos registrados. Despliega once contratos. La metadata de las colecciones muestra nombres como `PLOT S2 00001` y `AVATAR S2 00001`. En modo Safe, transfiere la propiedad de ambos NFT a la Safe y prepara el lote administrativo; no lo ejecuta. Las ventas permanecen sin iniciar.

## Paso 3 — revisar y ejecutar el lote Safe

El lote contiene estas catorce llamadas:

1. `SeasonManager.setSeasonAvatarNFT(seasonId, avatarNFT)`.
2. `MerklePrizeVault.setSaleAuthorization(landSale, true)`.
3. `MerklePrizeVault.setSaleAuthorization(avatarSale, true)`.
4. `landNFT.setAdminController(controller)`.
5. `avatarNFT.setAdminController(controller)`.
6. `LandProgression.setAdminController(controller)`.
7. `SeasonManager.setSeasonRankingEngine(seasonId, rankingEngine)`.
8. `SeasonManager.setSeasonEventEngine(seasonId, eventEngine)`.
9. `SeasonToken.setRankingEngine(rankingEngine)`.
10. `El indexador externo aplica la tabla fija de 100 posiciones; MerklePrizeVault solo almacena la raíz y las asignaciones verificadas.`.
11. `SeasonManager.setSeasonModule(seasonId, productionEngine, true, false)`.
12. `SeasonManager.setSeasonModule(seasonId, landProgression, false, true)`.
13. `SeasonManager.setSeasonModule(seasonId, combatEngine, false, true)`.
14. `SeasonManager.setSeasonClosureModules(seasonId, productionEngine, prizeVault)`.

La última llamada vincula el NFT de parcelas a ProductionEngine y registra los módulos necesarios para impedir que la siguiente temporada se abra antes de completar producción y premios. RankingEngine consulta el NFT de esa misma temporada; las concesiones administrativas no incrementan `purchasedLandCountOf`. La llamada 13 autoriza CombatEngine para que ProductionEngine pueda liquidar producción durante las fases de combate. Revisar todas las direcciones y el `seasonId` antes de que dos firmantes ejecuten el lote.

## Límites y precauciones

- Ningún script solicita firmas de la Safe ni envía las llamadas administrativas.
- El paso 2 sí despliega once contratos desde la cuenta operadora y consume gas. En modo Safe, solo las llamadas administrativas quedan pendientes de las firmas.
- Si la temporada empieza antes de terminar la configuración, el script se detiene; no se intenta una configuración retroactiva.
- Los archivos JSON incluyen el checksum de integridad compatible con Transaction Builder, se generan localmente y se excluyen de Git. No compartir archivos que incluyan información privada añadida manualmente.
- La CI prueba la estructura y legibilidad ABI del formato JSON, pero todavía no se ha hecho una importación real en la interfaz de Safe ni una ejecución en Sepolia. Esa prueba visual sigue pendiente.
- No usar estos scripts para Mainnet ni interpretar su éxito como auditoría de seguridad.


## Cierre de temporada y ranking final

Al llegar al `endTime` configurado, las reclamaciones y los ataques quedan bloqueados por los contratos. La liquidación final no la ejecuta cada jugador: un keeper debe iniciar el proceso global mediante `ProductionEngine.finalizeSeason(100)` y repetir las tandas hasta que `productionFinalized` sea verdadero. La primera tanda congela `finalizationMaxIndex`, el tamaño del array compacto de la colección de esa temporada. El cursor recorre solo los IDs locales realmente acuñados, en lotes de hasta 100; no escanea huecos numéricos ni acepta que nuevos mints amplíen ese cierre. La última tanda acredita los excedentes de todas las parcelas incluidas en la instantánea a sus propietarios y marca producción finalizada. El inicio y la continuación del ranking son una etapa independiente, para que una pausa o fallo del ranking no revierta la liquidación de producción. Si el último puesto premiado tiene más de 100 empatados, el keeper continúa con `RankingEngine.continueFinalization(100)` hasta que `finalized` sea verdadero.

En Sepolia, después de revisar temporada, direcciones y saldo de gas, se puede ejecutar:

```bash
CONFIRM_SEASON_FINALIZATION=YES SEASON_MANAGER_ADDRESS=0x... PRODUCTION_ENGINE_ADDRESS=0x... MERKLE_PRIZE_VAULT_ADDRESS=0x... SEASON_ID=1 npm run finalize:season
```

`MERKLE_PRIZE_VAULT_ADDRESS` es obligatorio: el ejecutor verifica que corresponda al mismo SeasonManager y RankingEngine y que aplique el flujo Merkle de hasta 100 ganadores; procesa también la asignación de premios después de finalizar el ranking. El script envía transacciones reales a Sepolia; no se ejecuta durante la preparación ni se debe usar en Mainnet. Para producción debe existir un keeper/cron monitorizado que lo dispare al cierre. La blockchain no inicia transacciones por sí sola; cualquier cuenta también puede continuar los lotes permissionless.


### Verificación del motor de eventos

El verificador de integración de Sepolia requiere `SEASON_EVENT_ENGINE_ADDRESS`. Comprueba que `SeasonManager.eventEngineForSeason(SEASON_ID)` apunte a esa dirección, que el motor apunte al mismo `SeasonManager`, que `owner()` refleje dinámicamente `SeasonManager.owner()` y que `CombatEngine.landProgression()` coincida con la progresión configurada. La autoridad del motor de eventos no se transfiere por separado: sigue automáticamente al propietario de `SeasonManager`. La progresión de cada temporada también debe quedar vinculada al controlador administrativo antes de `startTime`; el contrato rechaza ese enlace desde el instante de inicio.
