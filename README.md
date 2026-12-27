# WORLD COLONIES

Juego Web3 competitivo por temporadas para World Chain. El mundo contiene 18.000 parcelas soulbound; los jugadores producen el token de la temporada, compiten mediante ataques deterministas y participan en un ranking con 30 posiciones premiadas.

## Vista web

**Demo conectada a World Chain Sepolia:** https://world-colonies-visual-preview.onrender.com/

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

## Arquitectura

- Contratos Solidity modulares en contracts/.
- Cliente web estático en web/.
- Especificaciones y runbooks en docs/.
- CI en GitHub Actions.
- Preview estático en Render, separado de cualquier despliegue de contratos.

## Estado y seguridad

El núcleo contractual está desplegado en World Chain Sepolia (chain ID 4801). La configuración de la demo para la temporada 1 está preparada en la rama de recuperación, pero todavía no está publicada: Render sigue desplegando desde main, que aún no contiene el código fuente completo de ese despliegue. Las ventas siguen detenidas; el token de pago es MockWLD de testnet y no se ha utilizado WLD real. Mainnet no está desplegada y permanece bloqueada por las revisiones pendientes.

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
