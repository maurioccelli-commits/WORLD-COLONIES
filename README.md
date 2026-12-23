# WORLD COLONIES

Juego Web3 competitivo por temporadas para World Chain. Cada temporada tiene parcelas soulbound, un token ERC-20 propio, producción, combate inmediato mediante avatares, ranking por saldo elegible y premios en WLD.

## Reglas principales

- Cada temporada comienza con una preventa de 72 horas y tiene **15 días productivos**, divididos en Preparación (5 días), Conflicto (5 días) y Guerra total (5 días).
- Las parcelas se compran con WLD durante la preventa y Preparación; la venta cierra al comenzar Conflicto. Precio de diseño: 1 WLD por parcela.
- Cada temporada tiene un máximo inicial de 18.000 parcelas: 16.500 para venta y 1.500 reservadas para recompensas.
- Cada parcela comienza en nivel 1 y produce 1, 2, 4, 8 o 16 tokens/hora según su nivel. Las mejoras cuestan 10, 20, 40 y 80 tokens y queman el pago.
- Cada avatar comprado con WLD concede un ataque individual. No hay límite de compra; la primera ofensiva inicia una ventana de seis horas y los avatares no utilizados expiran al vencer.
- El combate es determinista e inmediato. Ataque y defensa usan la misma escala de fuerza según el nivel objetivo: 10/20/40/80/160 tokens para 100% base. Los ataques no queman tokens; cada avatar compromete una cantidad distinta de la reserva ofensiva y esa cantidad queda bloqueada, sin reutilizarse, hasta vencer la ventana de seis horas.
- Los tokens elegibles proceden de producción propia y botines válidos. Comprar tokens en el mercado o recibir transferencias normales no genera elegibilidad.
- Bloquear tokens para ataque o defensa no consume tokens ni reduce el ranking. Los tokens comprados y elegibles tienen la misma fuerza.
- El botín máximo es 50% de la producción pendiente y se calcula según la diferencia entre fuerza atacante y defensiva. Los empates favorecen al defensor.
- Las compras de parcelas se distribuyen 70% premios, 20% desarrollo/operación y 10% creador.
- La pausa de emergencia congela el reloj y los temporizadores del juego; el plazo real de 30 días para reclamar premios no se congela.

## Documentación

- docs/GAME_DESIGN.md: resumen del diseño.
- docs/SEASONAL_GAMEPLAY_SPEC.md: especificación funcional vigente.
- docs/PLAYER_RULES.md: reglas públicas para jugadores.
- docs/PRIZE_POOL_AND_RANKING.md: distribución, ranking y premios.
- docs/SEASON_PHASES_AND_LAND_LEVELS.md: calendario, fases y niveles.
- docs/ONCHAIN_CONTRACT_DESIGN.md: contratos, contabilidad e invariantes.
- docs/TECHNICAL_ARCHITECTURE.md: arquitectura modular.
- docs/PROJECT_STATUS.md: estado real de implementación.
- docs/DEPLOYMENT_RUNBOOK.md: despliegue controlado.
- docs/UNISWAP_LIQUIDITY.md: plan de liquidez por temporada.

## Estado

El núcleo modular de contratos y el cliente web están en desarrollo en la rama design/season-phases-and-land-levels, PR #3. La rama aún no se ha integrado en main. No hay contratos estacionales desplegados ni auditados en World Chain Sepolia o Mainnet. La implementación debe superar CI, pruebas de invariantes/estrés, revisión independiente y despliegue de prueba antes de habilitar ventas o aceptar WLD real. Mainnet permanece bloqueada.

El combate no usa oráculos ni aleatoriedad externa. El código de investigación de Witnet fue retirado del flujo activo; el documento de investigación se conserva únicamente como historial de una alternativa descartada.

El código histórico recuperado de worldchain-colony-v1 corresponde a un modelo anterior con edificios y recursos. No debe confundirse con el diseño estacional vigente.
