# WORLD COLONIES

Juego Web3 competitivo por temporadas para World App y World Chain. Cada temporada tiene su propio token, parcelas y avatares soulbound, producción, combate y ranking con premios en WLD.

## Estado de la candidata

- Rama candidata: `mainnet-season-readiness`.
- PR #29: [candidata de integración](https://github.com/maurioccelli-commits/WORLD-COLONIES/pull/29), aún sin fusionar.
- HEAD validado antes de esta actualización documental: `548d96c3efc3fd6430ad62caaf479f477aa2687f`.
- La candidata no se ha desplegado ni ha enviado transacciones. No hay despliegue de juego en Mainnet ni ventas con WLD real.
- El despliegue y los clientes Sepolia anteriores son legado técnico: no reproducen WLD real, Smart Account, patrocinio de gas ni MiniKit de World App. Sepolia no es requisito de prueba, aprobación ni lanzamiento.
- La Mini App de producción está diseñada exclusivamente para World App en World Chain Mainnet (chain ID 480). No hay soporte de producción para MetaMask, WalletConnect ni billeteras externas.
- World ID es opcional y solo verifica humanidad: no otorga ventajas en economía, combate, ranking, elegibilidad ni premios.

## Criterio de validación y lanzamiento

Los contratos se validan mediante compilación, pruebas unitarias, pruebas de estrés, simulaciones locales sobre un fork de World Chain Mainnet y revisión de salvaguardas. La integración de producto se valida directamente con World App/MiniKit y World Chain Mainnet, con ventas detenidas y autorización explícita. No se utilizará Sepolia como paso intermedio: no representa el entorno real de World App.

## Reglas principales vigentes

### Temporadas y parcelas

- Cada temporada dura una cantidad configurable de días (15 por defecto) y se divide en tres fases iguales: Producción; Producción y ataques; Guerra total.
- Hay 18.000 parcelas: 1–16.500 para venta y 16.501–18.000 reservadas para premios especiales.
- Parcelas y avatares son NFT soulbound: no se pueden transferir.
- Las ventas de parcelas pueden permanecer abiertas durante toda la temporada. La venta de avatares se abre automáticamente al comenzar la fase 2; el administrador puede pausar o reanudar el módulo.
- La compra agrupada de parcelas se ejecuta de forma atómica; el contrato selecciona internamente IDs disponibles de forma determinista. No se promete aleatoriedad ni parcelas contiguas. El contrato admite hasta 100 por lote; la interfaz procesa lotes de hasta 25 para respetar los límites de World App.

### Producción y mejoras

- Producción base por hora: nivel 1 = 1 CLY; cada nivel duplica la producción hasta nivel 10 = 512 CLY/h.
- Especialización minera: +2,5 puntos porcentuales por nivel, hasta +25% en nivel 10.
- Especialización defensiva: +1 punto porcentual de defensa por nivel, hasta +10% en nivel 10 y 110% de defensa total.
- Costos de mejora común L1→L10: 10, 20, 40, 80, 160, 320, 640, 1.280 y 2.560 CLY (5.110 en total). Parcelas mineras y defensivas pagan un recargo del 25% en cada mejora (6.387,5 CLY en total).
- El jugador reclama en una sola transacción la producción pendiente de todas sus parcelas, con un intervalo de 3 horas. El primer reclamo se habilita 3 horas después de acuñar su primera parcela. Los reclamos normales se bloquean durante Guerra total; al cierre se liquida la fracción final hasta el segundo exacto.
- Solo se puede robar la producción que sigue sin reclamar en la parcela. El CLY ya reclamado y acreditado en la billetera queda fuera del alcance de los ataques.

### Ataque y defensa

- Las rondas argentinas son fijas: 22:00, 04:00, 10:00 y 16:00 (UTC−3).
- Cada avatar habilita un intento por ronda. Un jugador no puede atacar la misma parcela más de una vez en la misma ronda; distintos jugadores sí pueden atacar el mismo objetivo.
- El CLY disponible en la billetera se divide equitativamente entre los avatares del atacante. No se bloquea ni se quema por atacar.
- La defensa se calcula automáticamente por nivel y especialización; no requiere reservar ni consumir CLY. El empate favorece al defensor.
- Umbrales por avatar: 10% = 12,5 CLY; 20% = 25; 30% = 50; 40% = 100; 50% = 200; 60% = 400; 70% = 800; 80% = 1.600; 90% = 3.200; 100% = 6.400.
- Potenciador: suma 25 puntos porcentuales fijos al ataque base, con máximo de 125%. Precio aprobado: 0,05 WLD por unidad.
- Escudo: 0,05 WLD; cada activación protege una parcela durante 3 horas, con un máximo de dos activaciones por parcela y día calendario de Argentina.

El robo individual se calcula sobre el saldo pendiente real en el instante del ataque:

`R = P × 0,50 × ((A − D) / A)`

Si A ≤ D, el robo es cero. El límite del 50% aplica a cada ataque individual; ataques de distintos jugadores se liquidan secuencialmente sobre el saldo actualizado.

### Elegibilidad y premios

- La producción efectivamente reclamada y los robos válidos con botín positivo acreditan puntos de ranking.
- Comprar, recibir, vender, transferir o gastar CLY no modifica la puntuación histórica.
- El ranking final se calcula mediante un indexador externo y se publica con una raíz Merkle.
- Para cobrar, el ganador debe poseer al menos una parcela comprada en esa temporada y quemar CLY por un importe exactamente igual a su puntuación final. No necesita conservar el saldo del snapshot; puede reunir CLY después. La quema y el pago WLD son atómicos.
- Hay hasta 100 posiciones premiadas. Si hay menos de 100 ganadores, los pesos de las posiciones ocupadas se normalizan para distribuir el pozo completo.
- No hay espera de 24 horas para los claims: el administrador verifica ranking, billeteras elegibles y cálculos; con las tres comprobaciones OK habilita manualmente los claims. Los premios no reclamados pasan a administración 30 días después del cierre. La distribución completa está en `docs/PRIZE_POOL_AND_RANKING.md`.

### Configuración de temporadas

Cada temporada admite configuración independiente de duración total (días enteros), duración de preventa de parcelas (segundos; 72 horas predeterminadas), y precios WLD de parcelas, avatares, escudos y potenciadores. Los valores predeterminados son solo valores iniciales; no se fuerzan a temporadas posteriores. Los seis parámetros se configuran antes de la preventa y quedan bloqueados al comenzar esta.

### Ingresos y liquidez

Reparto contractual aprobado para ventas de parcelas, avatares y consumibles:

- 72,5% pozo de premios.
- 12,5% desarrollo y operación.
- 10% creador.
- 5% reserva de liquidez.

El 5% de WLD de parcelas, avatares y consumibles se destina a la reserva de liquidez; la contraparte CLY saldrá de la tesorería del proyecto. La creación del pool Uniswap y el aporte automático WLD+CLY todavía no están implementados. Las comisiones de swap de nuestra posición LP se contabilizan en una tesorería separada, se cobran como máximo una vez al día y, al finalizar y liquidarse la temporada, se transfieren al creador: WLD directamente y CLY convertido a WLD contra el pool con protecciones de precio. Ver [Comisiones del AMM y tesorería del creador](docs/AMM_FEES_AND_TREASURY.md).

## Devnet y vistas previas

La vista Render de desarrollo es una vista previa técnica y no equivale a una Mini App pública ni a un despliegue Mainnet. La devnet usa WLD/ETH ficticios y puede reiniciarse. No se habilita ni se cobra infraestructura paga sin autorización.

## Estado de validación y seguridad

- CI aprobada en el HEAD `548d96c3efc3fd6430ad62caaf479f477aa2687f`: Contracts CI, Devnet CI, World Colonies contracts y preview checks.
- La simulación local de World Chain Mainnet y su validación pasaron. El benchmark de 1.000 parcelas (10 jugadores × 100 parcelas) pasó y guardó informe; también pasaron los escenarios de 100 y 1.000 jugadores. El escenario de 1.000 jugadores usa EVM local y no es una cotización de gas de World Chain.
- La simulación Sepolia y la verificación read-only del despliegue Sepolia existente pasaron. Ninguna simulación local envía transacciones a una red pública.
- Importante para pruebas manuales: `web/sepolia-game.html` y su configuración son un cliente legado conectado al despliegue anterior; no constituyen una interfaz validada para los contratos de esta candidata. El workflow histórico de despliegue Sepolia sigue fijado a una revisión anterior. No usar esos dos componentes como despliegue de esta versión.
- Falta validar end-to-end las operaciones agrupadas con World App/MiniKit. El flag `WC_WORLD_APP_BATCH_READY` permanece desactivado.
- El indexador no está alojado y `rankingApiUrl` sigue vacío. El worker Merkle y su workflow están incorporados, con permiso de publicación limitado y revocable por temporada; permanecen desactivados hasta configurar y autorizar la wallet.
- No se contratará auditoría externa paga; la validación continúa mediante pruebas automatizadas, análisis estático y revisión interna.
- No se ha fusionado, desplegado ni enviado transacciones desde esta candidata.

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
