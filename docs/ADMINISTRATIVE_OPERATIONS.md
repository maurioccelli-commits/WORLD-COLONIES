# Operaciones administrativas — WORLD COLONIES

La administración de los contratos del juego pertenece a la EOA controladora `0xB893...96f8`, configurada también como único owner de la Safe independiente WORLD COLONIES `0x9980305c44450fC469b307640F6861eCE6Ec2cA2` (1/1, sin módulos). `ADMIN_OWNER_ADDRESS` debe ser la EOA, no la dirección Safe. La Safe se valida por separado y es propietaria del subsistema GasReserve cuando corresponda. Ninguna acción administrativa puede alterar retroactivamente saldos, producción, botines, elegibilidad ni premios.

## 1. Módulos de temporada

| ID | Módulo | Alcance |
|---:|---|---|
| 0 | LandSales | Compra de parcelas |
| 1 | AvatarSales | Compra de avatares |
| 2 | Production | Reclamos, liquidación para combate y cierre |
| 3 | Combat | Ataques y resolución de botín |
| 4 | Upgrades | Mejoras y especializaciones |
| 5 | Ranking | Compatibilidad/operaciones auxiliares de ranking |
| 6 | PrizeProcessing | Procesamiento y asignación de premios |
| 7 | PrizeClaims | Reclamos individuales |
| 8 | AdminGrants | Concesiones administrativas |
| 9 | Consumables | Compra y activación de escudos y potenciadores |

Estados: ACTIVE, PAUSED, DISABLED y COMPLETED. Los módulos se pueden pausar de forma independiente. La pausa de módulos de juego no debe pausar transferencias ERC-20 ni swaps DEX externos.

## 2. Apertura de ventas

- Parcelas: el lifecycle Keeper abre automáticamente la venta cuando la temporada está configurada, el seed y los módulos están verificados, no hay temporada anterior pendiente y llega la ventana de preventa. El owner no abre manualmente cada venta.
- Avatares: apertura automática al inicio de fase 2, calculada por SeasonManager a partir del inicio y duración configurados de la temporada. No requiere transacción de apertura ni keeper. El owner puede pausar, deshabilitar o reanudar el módulo AvatarSales.
- Consumibles: habilitados durante la temporada cuando el módulo 9 está operativo y la temporada está activa.
- El ciclo automático no avanza si la temporada anterior no fue liquidada y finalizada, o si no están configurados los destinos WLD.

## 3. Configuración y verificaciones

Antes del inicio de una temporada, verificar:

- `SeasonManager`, token, NFT de parcelas y avatares corresponden al mismo `seasonId`.
- `LandProgression.productionEngine` y `ProductionEngine.landProgression` se apuntan mutuamente.
- `CombatEngine.consumables` y `CombatConsumables.combatEngine` se apuntan mutuamente.
- `CombatEngine` y `CombatConsumables` comparten `SeasonManager`, `seasonId` y NFT de parcelas.
- `MerklePrizeVault` autorizó las ventas de parcelas, avatares y consumibles.
- El módulo 9 está operativo; precios on-chain y límites de escudo coinciden con los aprobados.
- Los destinos de desarrollo, creador y liquidez son contratos/direcciones verificados.

## 4. Economía y tesorerías

Distribución contractual única de todos los ingresos de la DApp —parcelas, avatares, escudos, potenciadores y cualquier venta futura—:

- 72,5% pozo de premios.
- 12,5% desarrollo y operación, incluido el gas necesario para operar la DApp.
- 10% creador.
- 5% liquidez.

No existe un reparto separado para consumibles ni para otra categoría de ingresos. La tesorería de desarrollo recibe el 12,5%; de esa misma tesorería se financia el GasReserve mediante autorización WLD limitada y controles de importe por recarga, gasto diario y cooldown. El GasReserve convierte WLD en ETH nativo para la cuenta operadora. El 5% de todos los ingresos comerciales llega al `SeasonLiquidityManager`; todas las categorías registran sus unidades en el contador global de temporada. La contraparte es el token ERC-20 específico de esa temporada, procedente de la reserva administrada por el contrato. El pool inicial requiere 1 WLD y 20.000 tokens de temporada, aportados conjuntamente; el WLD debe fondearse explícitamente y no se toma de los ingresos de ventas.

## 5. Cierre y premios

- ProductionEngine liquida producción pendiente hasta el segundo exacto de `endTime`.
- El indexador externo reconstruye la puntuación histórica y el ranking de hasta 100 ganadores en el bloque snapshot.
- El worker `finalize-merkle-season.js` y su workflow programado ya están implementados. Permanecen inactivos hasta configurar explícitamente la variable de habilitación, la clave operativa y la red; no se activan automáticamente en esta candidata.
- No existe una espera obligatoria ni una ventana temporal de revisión. Tras publicar la raíz, administración puede ejecutar inmediatamente las tres comprobaciones internas; los jugadores no participan ni presentan impugnaciones.
- La pestaña administrativa ejecuta tres verificaciones independientes: (1) ranking y raíz Merkle reconstruida; (2) wallets únicas, elegibilidad, score y pruebas Merkle; (3) porcentajes, normalización, redondeos y suma del pozo.
- Cada resultado OK se registra on-chain. `MerklePrizeVault.finalizeSeason` solo acepta a la administración propietaria y exige las tres marcas OK. El worker puede liquidar producción y publicar la raíz, pero nunca habilita los claims.
- Si una comprobación falla, se vuelve a ejecutar; la marca anterior se invalida. Si se cancela y republica una raíz corregida, el contrato reinicia las tres marcas. No existe un bypass de emergencia para lanzar claims con verificaciones pendientes.
- Solo administración pulsa «Lanzar claim de premios» cuando las tres verificaciones están OK. El claim no se habilita automáticamente por vencimiento del plazo.
- Para cobrar, el ganador debe poseer una parcela comprada esa temporada y quemar token de temporada igual a su puntuación final; no necesita conservar el saldo del snapshot.
- El plazo de reclamo es de 30 días desde la activación manual de los claims por el owner, después de las tres verificaciones administrativas; luego pueden barrerse premios no reclamados a administración.

## 6. Automatización pendiente

- El indexador no está alojado y `rankingApiUrl` sigue vacío.
- El worker y workflow de cierre/publicación están implementados, pero no configurados ni activados. Requieren una clave operativa separada y permiso limitado/revocable por temporada; nunca compartir la owner key.
- No crear infraestructura paga ni desplegar Mainnet sin autorización expresa.
