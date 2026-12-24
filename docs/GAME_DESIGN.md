# Diseño del juego — WORLD COLONIES

## Visión

WORLD COLONIES es un juego Web3 competitivo de temporadas sobre World Chain, con un mundo limitado a 18.000 parcelas. Los jugadores compran parcelas con WLD real; cada parcela produce el token de la temporada. Los jugadores pueden atacar parcelas rivales para robar producción acumulada y compiten por un pozo de premios al cierre.

Cada temporada tiene un token propio, negociable contra WLD en un pool de Uniswap. Todos los tokens del saldo total aportan fuerza de ataque y defensa, independientemente de su procedencia; comprar tokens no concede elegibilidad para ranking ni premios. La competición reconoce únicamente el saldo elegible conservado en la wallet al instante de cierre.

## Ciclo principal

1. Conectar una wallet compatible con World Chain.
2. Comprar una o más parcelas pagando WLD real.
3. Acumular producción del token vigente en las parcelas.
4. Retirar la producción acumulada, con disponibilidad por intervalos horarios.
5. Atacar parcelas rivales para intentar robar parte de su producción acumulada.
6. Administrar el saldo total de tokens, que determina la fuerza de ataque distribuida entre los avatares y la defensa distribuida entre las parcelas.
7. Competir por el ranking de temporada.
8. Al segundo exacto de finalización, tomar una instantánea on-chain del saldo elegible conservado en cada wallet y distribuir el pozo según las posiciones.

## Reglas centrales acordadas

- Duración inicial de temporada: 15 días exactos (360 horas), con inicio y cierre fijados on-chain e inmutables una vez creada.
- Mundo de máximo 18.000 parcelas, no transferibles ni vendibles entre jugadores.
- Los avatares de combate también son NFT soulbound: se acuñan directamente al comprador, no se pueden transferir, vender, regalar, aprobar, quemar ni reasignar, ni siquiera por administración. Precio 2,50 WLD por avatar, sin límite por wallet; el pago se distribuye 70/20/10. El atacante no necesita parcelas.
- Compra de parcelas con WLD real; las parcelas son NFT soulbound permanentemente vinculados a la wallet compradora.
- Un token ERC-20 distinto por temporada.
- Producción fija por parcela, con tasa por definir.
- Retiro de producción por acumulación horaria.
- Todos los tokens del saldo total cuentan por igual para fuerza ofensiva y defensiva, sin importar su procedencia. La elegibilidad se mantiene separada y solo se usa para ranking y premios.
- La reserva ofensiva se distribuye entre los avatares. La reserva defensiva se distribuye entre las parcelas y se normaliza según los tokens necesarios para 100% de protección en cada nivel: sin especialización 100/200/300/400/500 CLY; con especialización minera o defensiva 100/200/400/800/1.600 CLY. La especialización defensiva mantiene el tope de 110%; la minera y común, 100%.
- El atacante no necesita poseer parcelas: puede atacar con su avatar. La implementación debe usar la cantidad de avatares como divisor ofensivo y la cantidad de parcelas del defensor como divisor defensivo.
- Cada avatar concede un ataque por ronda global fija de seis horas: 22:00–04:00, 04:00–10:00, 10:00–16:00 y 16:00–22:00, hora de Argentina (UTC−3 por ahora). Un jugador puede atacar cada parcela una sola vez por ronda, aunque tenga más avatares; sí puede atacar distintas parcelas del mismo propietario. Otro jugador puede atacar esa misma parcela durante la misma ronda. Los ataques fallidos consumen intento; los no utilizados no se acumulan.
- Los ataques exitosos transfieren al atacante tanto el token robado como su atribución competitiva; el defensor pierde esa misma cantidad elegible.
- **Los tokens de temporada pueden transferirse libremente, pero una transferencia ERC-20 ordinaria consume primero el saldo elegible del emisor. El receptor recibe tokens no elegibles: la transferencia no transmite ni crea puntos para el ranking.**
- **La única excepción son los movimientos autorizados por las reglas del juego, como un robo exitoso, que transfiere al atacante exactamente la elegibilidad correspondiente y la descuenta al defensor.**
- Comprar, recibir o transferir tokens ordinariamente no genera elegibilidad para ranking ni premios. Todos esos tokens sí cuentan para fuerza de combate al integrar el saldo total. Vender o transferir tokens ganados reduce primero el saldo elegible del emisor.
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

La distribución económica 70/20/10 es el criterio vigente del diseño. La tabla top 20, empates y premios no reclamados siguen pendientes de aprobación final.

## Estado de implementación

Hay una primera implementación modular del núcleo estacional: NFT soulbound, venta 70/20/10, temporadas, token con saldo elegible, producción horaria, una primera versión provisional de combate, ranking indexado y PrizeVault. El combate actual no refleja las reglas vigentes y debe reemplazarse por comparación determinista de fuerzas y cálculo aprobado del botín. Ya existe una primera implementación de `CombatAvatarNFT` y `CombatAvatarSale`, compilada y probada en CI; falta integrar `avatarCountOf(wallet)` en `CombatEngine`. Los contratos aún no están desplegados ni auditados.

El código recuperado inicialmente contenía una economía distinta basada en edificios, recursos y CLY común. Se conserva como material técnico reutilizable, no como implementación de las reglas estacionales.

No iniciar un despliegue de mainnet ni aceptar WLD real hasta que se aprueben los parámetros pendientes, se cierre la fuente de aleatoriedad, se complete la suite y la revisión independiente.
\n\n### Selección de parcelas\nCada jugador puede comprar cualquier parcela libre del mapa, eligiendo su número entre 1 y 18.000. Una parcela ocupada no puede volver a comprarse. El orden de compra no está ligado al número de parcela.\n


## Regla aprobada de combate: comparación de fuerzas y botín

El botín se calcula sobre la producción acumulada que permanece disponible en la parcela al instante del ataque:

`R = P × 0.50 × ((F_A − F_D) / F_A)`

`P` es la producción disponible; `F_A`, la fuerza de ataque; `F_D`, la fuerza defensiva; `R`, el botín. La fórmula se aplica únicamente cuando `F_A > F_D`; si `F_A <= F_D`, el botín es cero. El máximo es 50% de la producción disponible. Una ventaja mínima puede producir un botín muy pequeño. No se redondean las fuerzas antes de compararlas; el cálculo contractual conserva precisión de punto fijo y redondea hacia abajo solo al final, a la unidad mínima del token. Cada atacante puede atacar cada parcela una sola vez por ronda global fija de seis horas según el horario de Argentina; el registro se identifica por atacante + parcela + ronda. Otro atacante puede atacar la misma parcela durante esa ronda, y el mismo atacante puede volver a atacarla al comenzar la siguiente. La cantidad total de ataques disponibles por jugador en la ronda equivale a sus avatares. El importe descontado al defensor debe ser exactamente el acreditado al atacante. La especificación completa y la tabla de referencia están en `docs/SEASONAL_GAMEPLAY_SPEC.md`.
