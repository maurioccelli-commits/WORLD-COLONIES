# Diseño del juego — WORLD COLONIES

## Visión

WORLD COLONIES es un juego Web3 competitivo de temporadas sobre World Chain, con un máximo de 18.000 parcelas por temporada. Los jugadores compran parcelas con WLD real; cada parcela produce el token de la temporada. Los jugadores pueden atacar parcelas rivales para robar producción acumulada y compiten por un pozo de premios al cierre.

Cada temporada tiene un token propio, negociable contra WLD en un pool de Uniswap. Comprar tokens no concede ventajas competitivas ni puntos para el ranking: la competición reconoce únicamente tokens obtenidos jugando y conservados en la wallet al instante de cierre.

## Ciclo principal

1. Conectar una wallet compatible con World Chain.
2. Comprar una o más parcelas pagando WLD real.
3. Acumular producción del token vigente en las parcelas.
4. Retirar la producción acumulada, calculada proporcionalmente por segundo.
5. Atacar parcelas rivales para intentar robar parte de su producción acumulada.
6. Asignar tokens elegibles manualmente a una reserva ofensiva de wallet y a la defensa de parcelas individuales.
7. Competir por el ranking de temporada.
8. Al segundo exacto de finalización, tomar una instantánea on-chain del saldo elegible conservado en cada wallet y distribuir el pozo según las posiciones.

## Reglas centrales acordadas

- Preventa de 3 días; luego temporada productiva de 15 días, dividida en tres fases consecutivas de 5 días: preparación (producción, sin ataques y con reclamaciones), conflicto (producción, ataques y reclamaciones) y guerra total (producción y ataques, sin reclamaciones). Los horarios de inicio y cierre se fijan on-chain e inmutables.
- La compra de parcelas abre al comenzar la preventa y continúa durante los primeros 5 días productivos; se cierra exactamente al comenzar la fase de conflicto. Las parcelas compradas durante la preventa comienzan a producir al inicio productivo; las compradas durante la fase de preparación comienzan a producir al confirmarse la compra, sin producción retroactiva.
- Máximo de 18.000 parcelas por temporada, no transferibles ni vendibles entre jugadores.
- Compra de parcelas con WLD real; las parcelas son NFT soulbound permanentemente vinculados a la wallet compradora.
- Un token ERC-20 distinto por temporada.
- Cada parcela tiene cinco niveles: nivel 1 produce 1 token/hora; cada nivel duplica la producción hasta nivel 5 (1, 2, 4, 8 y 16 tokens/hora). Cada temporada reinicia las parcelas en nivel 1 y no hereda mejoras ni reservas anteriores.
- Las mejoras cuestan 10, 20, 40 y 80 tokens respectivamente; el costo equivale a diez horas de producción al nivel actual. El pago se quema y no puede recuperarse.
- Los tokens de temporada, sean comprados o elegibles, pueden asignarse a ataque o defensa bajo la misma regla de fuerza. Asignarlos solo los bloquea temporalmente; no se consumen ni cambia su elegibilidad.
- Producción proporcional por segundo, con fracciones conservadas entre reclamos y mejoras.
- Ataque y defensa no se calculan automáticamente desde todo el holding: el jugador decide cuánto token elegible asigna a cada función. 1 token = 1% de fuerza.
- La fuerza de ataque se reserva en la wallet y se compromete para cada intento; la defensa se asigna a cada parcela. Los tokens comprometidos quedan bloqueados mientras se resuelve el combate y luego se liberan, sin quemarse.
- Mover tokens desde defensa a ataque aumenta la ofensiva pero reduce la protección de la parcela de la que se retiran.
- Cinco ataques por jugador cada seis horas. Los ataques fallidos consumen intento; no se acumulan intentos no utilizados.
- Los ataques exitosos transfieren al atacante tanto el token robado como su atribución competitiva; el defensor pierde esa misma cantidad elegible.
- **Los tokens de temporada pueden transferirse libremente. Una transferencia ordinaria consume primero saldo no elegible disponible y luego elegible desbloqueado. El emisor pierde elegibilidad solo por la parte elegible transferida; el receptor recibe siempre tokens no elegibles.**
- **La única excepción son los movimientos autorizados por las reglas del juego, como un robo exitoso, que transfiere al atacante exactamente la elegibilidad correspondiente y la descuenta al defensor.**
- Comprar tokens en Uniswap o recibirlos mediante una transferencia ordinaria no genera elegibilidad. Los gastos definitivos consumen primero saldo no elegible disponible y después elegible; bloquear tokens para ataque o defensa no reduce ranking. Los robos válidos acreditan elegibilidad al atacante.
- El ranking usa una instantánea en el segundo exacto del cierre y considera exclusivamente el saldo elegible.
- El token de cada temporada tendrá un pool contra WLD en Uniswap.
- Cada venta de parcela en WLD se distribuye en tres destinos separados: 70% al pozo de premios, 20% a desarrollo y operación y 10% a la participación del creador.
- Propuesta inicial de ranking: premiar a los 20 primeros, con porcentajes por posición documentados en docs/PRIZE_POOL_AND_RANKING.md.
- Los fondos del pozo de premios, desarrollo y posiciones de liquidez son circuitos separados.

## Documentos de referencia

- docs/SEASONAL_GAMEPLAY_SPEC.md: reglas funcionales completas.
- docs/PLAYER_RULES.md: reglas públicas resumidas para jugadores.
- docs/PRIZE_POOL_AND_RANKING.md: división de ingresos de parcelas, tabla de premios, ranking y contabilidad transparente.
- docs/TECHNICAL_ARCHITECTURE.md: arquitectura técnica general.
- docs/ONCHAIN_CONTRACT_DESIGN.md: diseño detallado de contratos y flujos on-chain.

La distribución económica 70/20/10 y la tabla de premios top 30 están aprobadas. Los empates comparten el importe de las posiciones afectadas; cada premio puede reclamarse durante 30 días desde el cierre.

## Estado de implementación

Hay una primera implementación modular del núcleo estacional: NFT soulbound, venta 70/20/10, temporadas, token con saldo elegible, motor de producción con cinco niveles y mejoras quemadas, combate asíncrono parametrizado, ranking indexado y PrizeVault. El módulo de asignación manual ya está conectado a CombatEngine: cada ataque compromete la reserva elegida y captura la defensa asignada a la parcela objetivo. La curva de probabilidad y el porcentaje de botín siguen siendo provisionales. Los contratos no están desplegados ni auditados; la suite completa debe quedar en verde y el combate no puede habilitarse hasta verificar aleatoriedad compatible con World Chain.

El código recuperado inicialmente contenía una economía distinta basada en edificios, recursos y CLY común. Se conserva como material técnico reutilizable, no como implementación de las reglas estacionales.

No iniciar un despliegue de mainnet ni aceptar WLD real hasta que se aprueben los parámetros pendientes, se cierre la fuente de aleatoriedad, se complete la suite y la revisión independiente.
