# Preparación segura de temporadas futuras

> **Alcance:** esta guía describe el modo futuro con propietario Safe. En la etapa actual, si `SeasonManager` pertenece a una billetera individual, `create-season.js` crea la temporada directamente y `deploy-season-modules.js` despliega y configura los módulos con esa misma billetera; no genera lotes Safe ni requiere tres firmantes. Para el modo Safe, se conserva el procedimiento de abajo.

Este flujo está limitado a **World Chain Sepolia (chainId 4801)**. No despliega ni ejecuta nada en Mainnet.

## Separación de responsabilidades

1. **Crear la temporada:** el primer script solo consulta la cadena y genera un JSON para Safe Transaction Builder. No firma ni envía la llamada `SeasonManager.createSeason`.
2. **Desplegar módulos:** después de que la Safe haya creado la temporada, la cuenta operadora despliega cinco contratos nuevos: `RankingEngine`, `ProductionEngine`, `LandProgression`, `SeasonEventEngine` y `CombatEngine`. Para construir el motor de combate necesita la dirección del `CombatAvatarNFT` ya desplegado. El operador paga el gas de esos despliegues, pero no obtiene propiedad administrativa.
3. **Configurar la temporada:** el segundo script genera un lote JSON con nueve llamadas administrativas. Solo la Safe puede ejecutarlas; se requieren dos de sus tres firmantes.

Los scripts verifican la red, código de contratos, propiedad de la Safe, tres firmantes distintos, umbral 2, ausencia de módulos habilitados, temporada no iniciada y ausencia de configuración duplicada. El lote no contiene claves privadas ni firmas.

## Paso 1 — preparar la creación

Configurar en el entorno local:

- `ADMIN_OWNER_ADDRESS`: dirección de la Safe 2-de-3 (en el modo actual individual se usa la billetera propietaria y no se ejecuta este flujo Safe).
- `SEASON_MANAGER_ADDRESS`: SeasonManager ya desplegado y propiedad de esa Safe.
- Opcional: `SEASON_START_DELAY_SECONDS` (por defecto 86400 = 24 horas).
- Opcional: `SEASON_TOKEN_NAME`, `SEASON_TOKEN_SYMBOL` y `SEASON_DURATION_DAYS` (días enteros positivos, sin máximo fijo de 90 días; por defecto 15).
- Opcional: `SAFE_TX_CREATOR_ADDRESS`, solo para identificar quién preparó el archivo.

Ejecutar desde `contracts/`:

```bash
npm run create:season
```

Se crea `contracts/safe-batches/create-season-N.json`. Este comando **no crea** la temporada. Importar ese JSON en Transaction Builder de la Safe correcta, comprobar la red y revisar que la única llamada sea `createSeason(nombre, símbolo, startTime, durationDays)` y que `durationDays` coincida con el valor aprobado. Ejecutar con dos firmas.

Después de confirmarse, consultar `SeasonManager.seasonCount()` y `SeasonManager.seasons(N)`. Anotar el `seasonId` y la dirección `token` devuelta. No confiar solo en el número propuesto por el archivo.

## Paso 2 — desplegar módulos y preparar configuración

Configurar:

- `DEPLOYER_PRIVATE_KEY`: clave de una cuenta operadora que pagará el gas de los cinco despliegues. Nunca pegarla en el JSON ni compartirla.
- `ADMIN_OWNER_ADDRESS`.
- `SEASON_MANAGER_ADDRESS`, `PRIZE_VAULT_ADDRESS`, `LAND_NFT_ADDRESS`, `AVATAR_NFT_ADDRESS` (también se acepta `COMBAT_AVATAR_NFT_ADDRESS`), `PLAYER_REGISTRY_ADDRESS`.
- `ADMIN_ASSET_CONTROLLER_ADDRESS`: controlador administrativo ya propiedad de la Safe.
- `SEASON_ID`: ID confirmado en el paso anterior.
- Opcional: `TOKENS_PER_LAND_PER_HOUR` (por defecto 10; validar el parámetro antes de ejecutar).

Ejecutar:

```bash
npm run prepare:season-modules
```

El script exige al menos una hora de margen antes del inicio (configurable, nunca menos de 15 minutos), comprueba que el archivo de salida no exista antes de gastar gas y rechaza temporadas que ya tengan NFT, módulos o configuración duplicada. Despliega diez contratos nuevos. Cada colección tiene `seasonId` inmutable tras su configuración, sus propios IDs locales y metadata con nombres como `PLOT S2 00001` y `AVATAR S2 00001`; el controlador administrativo también es nuevo y queda vinculado a esas dos colecciones. El script comprueba los vínculos entre NFT, ventas, token, producción, progresión, combate y temporada. En modo Safe, transfiere la propiedad de los NFT a la Safe y prepara las catorce llamadas administrativas; no las ejecuta. Si falla la verificación posterior, no genera el lote; los contratos que ya se hayan desplegado quedan sin privilegios administrativos de la Safe.

Se crea `contracts/safe-batches/configure-season-N.json`.

## Paso 3 — revisar y ejecutar el lote de configuración

Importar el segundo JSON en Transaction Builder de la misma Safe y en World Chain Sepolia. Debe mostrar exactamente estas catorce llamadas:

1. `SeasonManager.setSeasonRankingEngine(seasonId, rankingEngine)`.
2. `SeasonManager.setSeasonEventEngine(seasonId, eventEngine)`.
3. `PrizeVault.setRankingEngine(seasonId, rankingEngine)`.
4. `PrizeVault.setPrizeSchedule(seasonId, approved30PositionSchedule)`.
5. `SeasonManager.setSeasonModule(seasonId, productionEngine, true, false)`.
6. `SeasonManager.setSeasonModule(seasonId, landProgression, false, true)`.
7. `AdminAssetController.setSeasonProgression(seasonId, landProgression)`.
8. `SeasonManager.setSeasonModule(seasonId, combatEngine, false, true)` para autorizar al `CombatEngine` como controlador de combate de ese token de temporada.
9. `SeasonManager.setSeasonClosureModules(seasonId, productionEngine, prizeVault)` para registrar los contratos que deben confirmar el cierre antes de abrir la siguiente temporada. Esta llamada también vincula el NFT de parcelas expuesto por `ProductionEngine.landNFT()` al `seasonId`; RankingEngine consulta ese NFT para exigir al menos una parcela comprada en la misma temporada. Las concesiones administrativas no incrementan `purchasedLandCountOf`.

Comprobar cuidadosamente direcciones, `seasonId`, los permisos de los tres módulos y la tabla de premios aprobada. Solo después de esa revisión, los dos firmantes ejecutan el lote. El lote puede ejecutarse como una operación atómica de Safe; si una llamada falla, se revierte el lote completo. **El combate no utiliza un proveedor de aleatoriedad ni requiere un oráculo.** `CombatEngine` está diseñado como resolución sincrónica y determinista: toma una instantánea de las reservas asignadas, normaliza la fuerza de ataque por cantidad de avatares y la defensa por cantidad de parcelas (aplicando el límite defensivo de la parcela), liquida la producción disponible y calcula el botín con `CombatMath.calculateLoot`. No hay sorteo, semilla externa ni resultado aleatorio que solicitar. El despliegue y registro de `CombatEngine` se incorpora ahora a este flujo: se despliega una instancia por temporada y la octava llamada del lote lo autoriza como controlador de combate. La autorización es necesaria para que `ProductionEngine.settleForCombat` pueda liquidar producción durante las fases 2 y 3. La llamada final registra ProductionEngine, PrizeVault y el NFT de parcelas de esa temporada para impedir que se abra la siguiente temporada antes de completar la liquidación y la asignación de premios.

## Límites y precauciones

- Ningún script solicita firmas de la Safe ni envía las llamadas administrativas.
- El paso 2 sí envía tres transacciones de despliegue desde la cuenta operadora y consume gas.
- Si la temporada empieza antes de terminar la configuración, el script se detiene; no se intenta una configuración retroactiva.
- Los archivos JSON incluyen el checksum de integridad compatible con Transaction Builder, se generan localmente y se excluyen de Git. No compartir archivos que incluyan información privada añadida manualmente.
- La CI prueba la estructura y legibilidad ABI del formato JSON, pero todavía no se ha hecho una importación real en la interfaz de Safe ni una ejecución en Sepolia. Esa prueba visual sigue pendiente.
- No usar estos scripts para Mainnet ni interpretar su éxito como auditoría de seguridad.


## Cierre de temporada y ranking final

Al llegar al `endTime` configurado, las reclamaciones y los ataques quedan bloqueados por los contratos. La liquidación final no la ejecuta cada jugador: un keeper debe iniciar el proceso global mediante `ProductionEngine.finalizeSeason(100)` y repetir las tandas hasta que `productionFinalized` sea verdadero. La primera tanda congela `finalizationMaxIndex`, el tamaño del array compacto de la colección de esa temporada. El cursor recorre solo los IDs locales realmente acuñados, en lotes de hasta 100; no escanea huecos numéricos ni acepta que nuevos mints amplíen ese cierre. La última tanda acredita los excedentes de todas las parcelas incluidas en la instantánea a sus propietarios y marca producción finalizada. El inicio y la continuación del ranking son una etapa independiente, para que una pausa o fallo del ranking no revierta la liquidación de producción. Si el último puesto premiado tiene más de 100 empatados, el keeper continúa con `RankingEngine.continueFinalization(100)` hasta que `finalized` sea verdadero.

En Sepolia, después de revisar temporada, direcciones y saldo de gas, se puede ejecutar:

```bash
CONFIRM_SEASON_FINALIZATION=YES SEASON_MANAGER_ADDRESS=0x... PRODUCTION_ENGINE_ADDRESS=0x... PRIZE_VAULT_ADDRESS=0x... SEASON_ID=1 npm run finalize:season
```

`PRIZE_VAULT_ADDRESS` es obligatorio: el ejecutor verifica que corresponda al mismo SeasonManager y RankingEngine y que tenga la tabla aprobada de 30 puestos; procesa también la asignación de premios después de finalizar el ranking. El script envía transacciones reales a Sepolia; no se ejecuta durante la preparación ni se debe usar en Mainnet. Para producción debe existir un keeper/cron monitorizado que lo dispare al cierre. La blockchain no inicia transacciones por sí sola; cualquier cuenta también puede continuar los lotes permissionless.


### Verificación del motor de eventos

El verificador de integración de Sepolia requiere `SEASON_EVENT_ENGINE_ADDRESS`. Comprueba que `SeasonManager.eventEngineForSeason(SEASON_ID)` apunte a esa dirección, que el motor apunte al mismo `SeasonManager`, que `owner()` refleje dinámicamente `SeasonManager.owner()` y que `CombatEngine.landProgression()` coincida con la progresión configurada. La autoridad del motor de eventos no se transfiere por separado: sigue automáticamente al propietario de `SeasonManager`. La progresión de cada temporada también debe quedar vinculada al controlador administrativo antes de `startTime`; el contrato rechaza ese enlace desde el instante de inicio.
