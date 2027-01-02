# WORLD COLONIES

Juego Web3 competitivo por temporadas para World App y World Chain. Cada temporada tiene su propio token, parcelas y avatares soulbound, producción, combate y ranking con premios en WLD.

## Estado de la candidata

- Integración principal: PR #40 fusionada en `main` mediante Squash merge (`7813e6a9bf8eed9cc3016e15f14ab12697c67ba7`).
- Rama de revisión correctiva actual: `fix/post-merge-consistency-audit`.
- Esta versión integrada no se ha desplegado en World Chain Mainnet ni ha inicializado un pool productivo.
- La Mini App de producción está diseñada exclusivamente para World App en World Chain Mainnet (chain ID 480). No hay soporte de producción para MetaMask, WalletConnect ni billeteras externas.
- World ID es opcional y solo verifica humanidad: no otorga ventajas en economía, combate, ranking, elegibilidad ni premios.

## Reglas principales vigentes

### Temporadas y parcelas

- Cada temporada dura la cantidad de días que la administración elige al crearla; no hay una duración predeterminada y se divide en tres fases iguales: Producción; Producción y ataques; Guerra total. La duración de preventa y los precios comerciales también se configuran al crear cada temporada y se muestran en la interfaz.
- Hay 18.000 parcelas: 1–16.500 para venta y 16.501–18.000 reservadas para premios especiales.
- Parcelas y avatares son NFT soulbound: no se pueden transferir.
- Las ventas de parcelas pueden permanecer abiertas durante toda la temporada. La venta de avatares se abre automáticamente al comenzar la fase 2; el administrador puede pausar o reanudar el módulo.
- La compra agrupada de parcelas se ejecuta de forma atómica; el contrato selecciona internamente IDs disponibles de forma determinista. No se promete aleatoriedad ni parcelas contiguas. El contrato admite hasta 100 por lote; la interfaz procesa lotes de hasta 25 para respetar los límites de World App.

### Producción y mejoras

- Producción base por hora: nivel 1 = 1 token de temporada; cada nivel duplica la producción hasta nivel 10 = 512 token de temporada/h.
- Especialización minera: +2,5 puntos porcentuales por nivel, hasta +25% en nivel 10.
- Especialización defensiva: +1 punto porcentual de defensa por nivel, hasta +10% en nivel 10 y 110% de defensa total.
- Costos de mejora común L1→L10: 10, 20, 40, 80, 160, 320, 640, 1.280 y 2.560 token de temporada (5.110 en total). Parcelas mineras y defensivas pagan un recargo del 25% en cada mejora (6.387,5 token de temporada en total).
- El jugador reclama en una sola transacción la producción pendiente de todas sus parcelas, con un intervalo de 3 horas. El primer reclamo se habilita 3 horas después de acuñar su primera parcela. Los reclamos normales se bloquean durante Guerra total; al cierre se liquida la fracción final hasta el segundo exacto.
- Solo se puede robar la producción que sigue sin reclamar en la parcela. El token de temporada ya reclamado y acreditado en la billetera queda fuera del alcance de los ataques.

### Ataque y defensa

- Las rondas argentinas son fijas: 22:00, 04:00, 10:00 y 16:00 (UTC−3).
- Cada avatar habilita un intento por ronda. Un jugador no puede atacar la misma parcela más de una vez en la misma ronda; distintos jugadores sí pueden atacar el mismo objetivo.
- El token de temporada disponible en la billetera se divide equitativamente entre los avatares del atacante. No se bloquea ni se quema por atacar.
- La defensa se calcula automáticamente por nivel y especialización; no requiere reservar ni consumir token de temporada. El empate favorece al defensor.
- Umbrales por avatar: 10% = 12,5 token de temporada; 20% = 25; 30% = 50; 40% = 100; 50% = 200; 60% = 400; 70% = 800; 80% = 1.600; 90% = 3.200; 100% = 6.400.
- Potenciador: suma 25 puntos porcentuales fijos al ataque base, con máximo de 125%. Precio configurado y publicado para esa temporada.
- Escudo: precio configurado y publicado para esa temporada; cada activación protege una parcela durante 3 horas, con un máximo de dos activaciones por parcela y día calendario de Argentina.

El robo individual se calcula sobre el saldo pendiente real en el instante del ataque:

`R = P × 0,50 × ((A − D) / A)`

Si A ≤ D, el robo es cero. El límite del 50% aplica a cada ataque individual; ataques de distintos jugadores se liquidan secuencialmente sobre el saldo actualizado.

### Elegibilidad y premios

- La producción efectivamente reclamada y los robos válidos con botín positivo acreditan puntos de ranking.
- Comprar, recibir, vender, transferir o gastar token de temporada no modifica la puntuación histórica.
- El ranking final se calcula mediante un indexador externo y se publica con una raíz Merkle.
- Para cobrar, el ganador debe poseer al menos una parcela comprada en esa temporada y quemar token de temporada por un importe exactamente igual a su puntuación final. No necesita conservar el saldo del snapshot; puede reunir token de temporada después. La quema y el pago WLD son atómicos.
- Hay hasta 100 posiciones premiadas. Si hay menos de 100 ganadores, los pesos de las posiciones ocupadas se normalizan para distribuir el pozo completo.
- No existe una espera de revisión de 24 horas. Los claims se activan manualmente tras las tres verificaciones administrativas; el plazo de reclamo es de 30 días desde esa activación manual. La distribución completa está en `docs/PRIZE_POOL_AND_RANKING.md`.

### Ingresos y liquidez

Reparto contractual único aprobado para todos los ingresos de la DApp:

- 72,5% pozo de premios.
- 12,5% desarrollo y operación.
- 10% creador.
- 5% reserva de liquidez.

El 5% de WLD de todas las ventas se destina a `SeasonLiquidityManager`. Un contador global suma unidades de parcelas, avatares y consumibles: cada 10 unidades genera un lote de liquidez; el conteo continúa desde la apertura de la preventa hasta el segundo exacto del snapshot final, y el remanente menor a 10 solo se procesa en ese cierre. El pool inicial usa conjuntamente 1 WLD y 20.000 tokens de la temporada; la proporción define el precio de apertura, sin fijar ni garantizar el precio posterior. Un `SeasonLiquidityHook` de Uniswap v4 impide que swaps y retiros reduzcan el inventario del token de temporada por debajo de un mínimo configurable. Los aportes secundarios usan el precio on-chain vigente, no hacen swaps y conservan WLD no utilizado como pendiente. La siembra requiere fondeo explícito y no se ejecuta automáticamente desde el script. No hay todavía un pool productivo en Mainnet. Las comisiones de ambas posiciones LP se cobran automáticamente una vez al día: el WLD se transfiere a la cuenta del creador y el token de temporada se intercambia en el mismo pool por WLD, también transferido al creador. La rama incorpora el contrato y el workflow Keeper, que permanece deshabilitado hasta su configuración y habilitación explícitas; la validación CI/fork sigue siendo requisito antes de producción. Ver [Comisiones del AMM y tesorería del creador](docs/AMM_FEES_AND_TREASURY.md).

## Devnet y vistas previas

La vista Render de desarrollo es una vista previa técnica y no equivale a una Mini App pública ni a un despliegue Mainnet. La devnet usa WLD/ETH ficticios y puede reiniciarse. No se habilita ni se cobra infraestructura paga sin autorización.

## Estado de validación y seguridad

- Sobre el HEAD de la PR #40, los cinco workflows previos a la fusión finalizaron correctamente. Sobre el commit de merge `7813e6a9`, los tres workflows push observados (`World Colonies contracts`, `Contracts CI` y `Ranking indexer checks`) finalizaron correctamente. Esto no sustituye la revisión interna ni una auditoría independiente.
- Falta validar end-to-end las operaciones agrupadas con World App/MiniKit. El flag `WC_WORLD_APP_BATCH_READY` permanece desactivado.
- El indexador no está alojado y `rankingApiUrl` sigue vacío. El worker Merkle y su workflow están incorporados, con permiso de publicación limitado y revocable por temporada; permanecen desactivados hasta configurar y autorizar la wallet.
- No se contratará auditoría externa paga; la validación continúa mediante pruebas automatizadas, análisis estático y revisión interna.
- La PR #40 está fusionada. No se ha desplegado esta versión en Mainnet ni se ha sembrado liquidez productiva; no se debe interpretar la CI verde como autorización de despliegue.

## Documentación vigente

- [Reglas para jugadores](docs/PLAYER_RULES.md)
- [Especificación de juego por temporadas](docs/SEASONAL_GAMEPLAY_SPEC.md)
- [Pozo de premios y ranking](docs/PRIZE_POOL_AND_RANKING.md)
- [Ranking externo y reclamos Merkle](docs/external-ranking-merkle-claims.md)
- [Economía, despliegue y automatización](docs/season-launch-and-automation.md)
- [Liquidez Uniswap](docs/UNISWAP_LIQUIDITY.md)
- [Comisiones del AMM y tesorería del creador](docs/AMM_FEES_AND_TREASURY.md)
- [Estado del proyecto](docs/PROJECT_STATUS.md)
- [Runbook de despliegue](docs/DEPLOYMENT_RUNBOOK.md)
- [Manual de administración y acceso](docs/ADMINISTRATOR_MANUAL.md)
