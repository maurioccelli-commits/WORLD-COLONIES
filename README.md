# WORLD COLONIES

Juego Web3 competitivo por temporadas para World Chain. El mundo contiene 18.000 parcelas soulbound; los jugadores producen el token de la temporada, compiten mediante ataques deterministas y participan en un ranking con 30 posiciones premiadas.

## Vista previa y despliegue de prueba Sepolia

La vista Render es una vista previa visual, no un cliente web independiente ni una Mini App jugable en Sepolia. Los contratos de temporada 1 están desplegados en World Chain Sepolia (chain ID 4801) para verificación técnica, con ventas detenidas y MockWLD de prueba. La ruta aislada `/sepolia-game.html` reutiliza la interfaz completa del juego con MetaMask en modo solo lectura. El cliente Mini App principal mantiene como requisito World App + World Chain Mainnet (chain ID 480); no se deben mezclar las direcciones Sepolia con la configuración de producción.

## Mini App de World App

**Producto objetivo:** Mini App exclusiva de World App, sobre World Chain Mainnet (chainId 480). No habrá cliente web independiente ni soporte para MetaMask, WalletConnect u otras billeteras externas.

La URL de vista previa visual que aparece en etapas de desarrollo no constituye una versión pública del juego ni habilita operaciones reales. Fuera de World App, la aplicación debe mostrar que el juego solo está disponible dentro de World App, sin fallback de billetera.

World ID es opcional y solo verifica humanidad. Los usuarios verificados y no verificados tienen exactamente las mismas reglas, funciones, saldos, producción, combate, ranking, elegibilidad y premios.

El feed del mundo publica únicamente eventos de combate confirmados. Identifica a los participantes por sus direcciones completas de billetera, nunca por nombre de usuario. Los robos muestran la cantidad exacta de CLY; los ataques sin botín muestran “y falló”.

## Reglas principales aprobadas

- El mundo contiene 18.000 parcelas: IDs 1–16.500 para venta e IDs 16.501–18.000 reservados para recompensas especiales.
- Cada temporada despliega contratos NFT independientes de parcelas y avatares, con nombre y símbolo propios (`WORLD COLONIES PLOT S1` / `PLOT-S1`, `WORLD COLONIES AVATAR S1` / `AVATAR-S1`). Los IDs visibles reinician en cada colección: `PLOT S1 00001`, `PLOT S2 00001`, etc. Cada NFT de parcelas mantiene su propio array compacto de IDs locales realmente acuñados; ProductionEngine liquida exclusivamente ese array y congela su longitud al iniciar el cierre.
- La duración on-chain de cada temporada se configura al crearla; las tres fases tienen la misma duración: Producción, Producción y ataques, y Guerra total.
- Los ataques se habilitan en las fases 2 y 3. Cada avatar da un intento por ronda fija de seis horas; las rondas argentinas comienzan a las 22:00, 04:00, 10:00 y 16:00. Cada atacante puede atacar un mismo objetivo una sola vez por ronda.
- La reserva ofensiva queda bloqueada durante seis horas desde su asignación, independientemente del cambio de ronda. Se reparte por igual entre los avatares del atacante.
- La reserva defensiva se reparte por igual entre todas las parcelas del defensor. Cada parcela convierte su cuota según su nivel: 100, 200, 400, 800 o 1.600 CLY para alcanzar 100% de protección; una parcela defensiva de nivel 2 o superior puede llegar a 110%.
- Todos los tokens asignados cuentan para la fuerza, cualquiera sea su origen. Los tokens comprados o recibidos por transferencias ordinarias no obtienen elegibilidad para ranking ni premios.
- Mejoras de parcela: 10, 20, 40 y 80 CLY de costo base por nivel; las parcelas mineras y defensivas pagan un recargo único del 25% sobre cada mejora. No se acumula.
- Botín determinista: R = P × 0.50 × ((F_A − F_D) / F_A), solo cuando F_A > F_D. P es la producción acumulada disponible al atacar.
- Los eventos X2 afectan exclusivamente la producción generada dentro de su intervalo. El calendario de eventos se configura antes del inicio y queda congelado al comenzar la temporada.
- Las parcelas y los avatares admiten compras agrupadas en una sola transacción. La compra de parcelas acepta hasta 100 IDs por lote (por ejemplo, 50 parcelas en una operación), cobra un único total, ejecuta un único reparto 70/20/10, registra el depósito al pozo y acuña/indexa todas las parcelas antes de actualizar el ranking una sola vez. La operación completa es atómica. El ranking tiene 30 posiciones; empates y puestos vacantes se distribuyen según la especificación on-chain aprobada.

## Devnet online de pruebas

**Entorno aislado:** https://world-colonies-devnet.onrender.com/

- Chain ID 31338, red EVM Hardhat; no es World Chain, Sepolia ni Mainnet.
- WLD ficticio (Mock WLD / mWLD), CLY ficticio y ETH ficticio para gas.
- Ocho jugadores bot con billeteras independientes, diez parcelas y avatares soulbound.
- Simulación acelerada: una hora de juego cada 30 segundos; producción, ataques y robos son transacciones on-chain en la devnet.
- Botón **Saldo de prueba** en la interfaz: entrega 100 ETH ficticios y 1.000 mWLD por wallet cada 30 minutos.
- Logs JSON automáticos: transacciones, hash, bloque, gas, producción, resultado de ataques y comprobaciones de invariantes.
- Estado y últimos eventos: `/api/status`; salud: `/healthz`.

**Limitación del plan gratuito:** la cadena es efímera. Reinicios o nuevos despliegues reinician contratos, saldos y bots. El servicio puede suspenderse por inactividad. Persistencia y disponibilidad continua requieren infraestructura paga con disco persistente. No se habilita ni se cobra ningún recurso pago en esta etapa.

## Arquitectura

- Contratos Solidity modulares en contracts/.
- Cliente web estático en web/.
- Especificaciones y runbooks en docs/.
- CI en GitHub Actions.
- Preview estático en Render, separado de cualquier despliegue de contratos.

## Estado y seguridad

El núcleo contractual tiene pruebas automatizadas y CI reciente verde para los cambios de ranking en vivo. El cliente web aún debe completar validación funcional contra contratos desplegados. No hay contratos de juego desplegados en Sepolia ni Mainnet; las ventas no están activadas y no se ha utilizado WLD real.

**Pendiente antes de producción:** validar gas de la finalización/reparto paginados en World Chain, ampliar pruebas de seguridad/fuzzing, integración real en Sepolia, revisión independiente/auditoría y cerrar los parámetros económicos pendientes (incluida liquidez y financiación de temporadas posteriores al agotamiento del inventario). La finalización paginada está implementada y probada con un empate de 105 wallets sin límite artificial de participantes. No se debe considerar auditado ni habilitar Mainnet hasta cerrar los puntos pendientes.

## Documentación

- Diseño y reglas de temporada: docs/SEASONAL_GAMEPLAY_SPEC.md
- Reglas públicas del jugador: docs/PLAYER_RULES.md
- Pozo de premios y ranking: docs/PRIZE_POOL_AND_RANKING.md
- Arquitectura técnica: docs/TECHNICAL_ARCHITECTURE.md
- Diseño de contratos: docs/ONCHAIN_CONTRACT_DESIGN.md
- Estado verificado del proyecto: docs/PROJECT_STATUS.md
- Runbook de despliegue: docs/DEPLOYMENT_RUNBOOK.md
- Cliente web: web/README.md
