# WORLD COLONIES

Juego Web3 competitivo por temporadas para World Chain. El mundo contiene 18.000 parcelas soulbound; los jugadores producen el token de la temporada, compiten mediante ataques deterministas y participan en un ranking con 30 posiciones premiadas.

## Vista web

**Vista previa visual:** https://world-colonies-visual-preview.onrender.com/

La web incluye Mi colonia, el mundo con globo interactivo de 18.000 territorios, combate, ranking y reglas. La tabla muestra el top 30 LIVE durante la temporada, con consulta on-chain cada 15 segundos y objetivo de retraso inferior a un minuto.

El feed del mundo publica únicamente eventos de combate confirmados. Identifica a los participantes por sus direcciones completas de billetera, nunca por nombre de usuario. Los robos muestran la cantidad exacta de CLY; los ataques sin botín muestran “y falló”.

## Reglas principales aprobadas

- Temporada de 18 días de calendario total: preventa de 3 días y ventana on-chain de 15 días (5 preparación, 5 conflicto, 5 guerra total).
- 18.000 parcelas: 1.500 reservadas para recompensas especiales y 16.500 destinadas a venta.
- Parcela: 1 WLD. Avatar de combate soulbound: 2,50 WLD, compras ilimitadas por wallet. Se puede combatir sin poseer parcelas.
- Todos los tokens cuentan para fuerza, sin importar su origen. La elegibilidad para ranking y premios se contabiliza por separado: tokens comprados o recibidos por transferencias ordinarias no otorgan elegibilidad.
- Fuerza: 1 token asignado equivale a 1 punto porcentual, dividido por la cantidad de avatares atacantes o parcelas defensoras.
- Cinco ataques por wallet cada seis horas; los fallidos consumen intento y no se acumulan. Un objetivo solo puede atacarse una vez por atacante en cada ventana.
- Botín determinista: R = P × 0.50 × ((F_A − F_D) / F_A) solo cuando F_A > F_D; de lo contrario es cero. P es la producción acumulada disponible al atacar. Redondeo hacia abajo al final.
- Venta de parcelas: 70% pozo de premios, 20% desarrollo y operación, 10% creador.
- Ranking con 30 posiciones. Los empates comparten por igual la suma de los premios de los puestos ocupados. La tabla aprobada suma 100%.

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
