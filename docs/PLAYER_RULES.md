# Reglas para jugadores — WORLD COLONIES

> **Regla vigente de asignación de fuerza**
>
> La fuerza no se calcula automáticamente con todos los tokens de la wallet. El jugador asigna los CLY expresamente:
> - **Ataque:** los CLY asignados quedan bloqueados durante 6 horas y se reparten por igual entre todos los avatares comprados. Al terminar el período se liberan y dejan de aportar fuerza hasta una nueva asignación.
> - **Defensa:** los CLY asignados a la reserva general quedan bloqueados durante 6 horas desde la última asignación o actualización y se reparten por igual entre todas las parcelas del jugador.
> - Las parcelas empiezan en nivel 1. El coste base de mejora es 10, 20, 40 y 80 CLY. Si elegís especialización minera o defensiva, cada mejora cuesta 25% más sobre el coste base de ese nivel; no es acumulativo. El coste se quema. La especialización se elige al pasar de nivel 1 a 2 y no se cambia durante la temporada.
> - **Liberación:** las reservas de ataque y defensa se desbloquean a las 6 horas de su última asignación o, si la temporada termina antes, al cierre. Esto no altera la elegibilidad de los tokens.
> - Un token no puede estar asignado a ataque y defensa al mismo tiempo. Los tokens bloqueados no se pueden gastar ni transferir; los tokens sin asignar no dan fuerza.
> - En ataque, cada CLY asignado aporta 1 punto porcentual antes de dividir la reserva entre avatares. En defensa, los CLY necesarios para alcanzar 100% dependen del nivel y de la especialización de cada parcela.
> - Defensa máxima por parcela: 100%; solo una parcela con especialización defensiva elegida al mejorar de nivel 1 a 2 puede llegar al 110%. Nunca se admite más del 110%.\n> - Tokens para 100% de protección: sin especialización, niveles 1–5 requieren 100, 200, 300, 400 y 500 CLY; con especialización minera o defensiva requieren 100, 200, 400, 800 y 1.600 CLY. La especialización defensiva permite un tope de 110%; la minera mantiene el tope de 100%.\n
> - Las parcelas empiezan básicas. En la mejora de nivel 1 a 2 se elige especialización minera, defensiva o ninguna.
>

## 1. Temporadas y territorio

- Cada temporada dura 15 días exactos (360 horas).
- El mundo tiene un máximo de 18.000 parcelas.
- Las parcelas se compran con WLD.
- Cada parcela se acuña como NFT soulbound: queda vinculada permanentemente a la wallet compradora.
- Las parcelas no se pueden transferir, vender, regalar, aprobar para operadores ni reasignar a otra wallet.
- Si se pierde el acceso a la wallet propietaria, el diseño actual no contempla recuperar o trasladar sus parcelas.

## 2. Producción

- Cada temporada tiene su propio token ERC-20.
- Las parcelas generan tokens mientras la temporada está activa.
- Durante la temporada la producción se reclama por horas completas; los segundos restantes continúan acumulándose. Al cierre, la fracción final de hora se liquida proporcionalmente.
- El propietario puede reclamar la producción de sus parcelas.
- Una reclamación posterior al cierre solo puede liquidar lo producido hasta el instante exacto de cierre. No genera producción adicional y no modifica el ranking ya cerrado.

## 3. Tokens y ranking: regla fundamental de elegibilidad

Los tokens de temporada pueden transferirse, pero **la elegibilidad para el ranking no se transfiere con una transferencia normal**.

- La producción reclamada acredita saldo elegible.
- Comprar tokens en Uniswap no acredita elegibilidad.
- Recibir tokens de otra wallet no acredita elegibilidad.
- Cuando una wallet envía tokens, el contrato descuenta primero su saldo elegible. La parte elegible transferida pierde esa condición y deja de contar para el ranking.
- El receptor obtiene los tokens, pero no obtiene la puntuación elegible asociada.
- Una transferencia posterior tampoco recupera esa elegibilidad.
- La única excepción es un robo válido ejecutado por el contrato de combate: en ese caso, la cantidad robada puede trasladar su elegibilidad del defensor al atacante.

Por tanto, no es posible aumentar el ranking de una wallet reuniendo tokens ganados por otras personas mediante transferencias.

## 4. Ataques y defensa

- Cada avatar concede un ataque por ronda global fija de seis horas: 22:00–04:00, 04:00–10:00, 10:00–16:00 y 16:00–22:00, hora de Argentina (UTC−3 por ahora). El total de ataques disponibles por jugador equivale a sus avatares.
- Un jugador solo puede atacar una misma parcela una vez por ronda, pero puede atacar distintas parcelas del mismo propietario. Otro jugador sí puede atacar esa misma parcela durante la ronda.
- Al comenzar la siguiente ronda, el atacante puede volver a atacar la misma parcela. Los ataques fallidos consumen un intento; los no utilizados no se acumulan. El ancla horaria exacta de las rondas se confirmará.
- No se puede atacar una parcela propia ni una parcela sin producción pendiente.
- Todos los tokens del saldo total cuentan para fuerza de ataque y defensa, independientemente de su procedencia. Los tokens comprados o recibidos por transferencias ordinarias no generan elegibilidad para ranking ni premios.
- La fuerza ofensiva se obtiene de la reserva asignada dividida entre avatares. Para defensa, cada parcela necesita 100/200/300/400/500 CLY según nivel si es común, o 100/200/400/800/1.600 CLY si es minera o defensiva, para alcanzar 100%. La defensiva puede llegar a 110%; la minera y común, a 100%.
- Se puede atacar con un avatar sin poseer parcelas.
- La defensa depende del saldo total de tokens del defensor, incluidos todos los tokens sin importar su procedencia. La escala base es 1 token = 1% de fuerza, distribuida entre las parcelas del defensor.
- La producción objetivo queda bloqueada mientras se espera la resolución. Los tokens bloqueados no se pueden transferir.
- Solo un resultado exitoso puede trasladar elegibilidad mediante robo. En un fallo o expiración, los tokens bloqueados se liberan sin robo.

La escala de fuerza aprobada es 1 token = 1% y se distribuye entre los avatares del atacante y las parcelas del defensor. El botín se calcula mediante la comparación directa de fuerzas y la fórmula aprobada: si la fuerza atacante no supera la defensa, no hay botín; si la supera, se aplica la fórmula de la especificación. No se utiliza probabilidad aleatoria para resolver el robo. Antes de habilitar el combate deben estar implementados y probados los denominadores, la precisión, el redondeo y la contabilidad exacta del movimiento del botín.

## 5. Venta y premios

Cada compra de parcela se distribuye así:

| Destino | Porcentaje |
|---|---:|
| Pozo de premios de la temporada asignada | 70% |
| Desarrollo y operación | 20% |
| Participación del creador | 10% |

El ranking final se calcula con los saldos elegibles conservados al cierre de la temporada. La tabla porcentual por posición, los desempates y el tratamiento de premios no reclamados se publicarán y fijarán on-chain antes de la temporada correspondiente.

## 6. Transparencia de reglas

Los contratos inteligentes son la fuente de verdad para titularidad, saldos, elegibilidad, producción, ataques, ranking y premios. Las reglas y parámetros aplicables a una temporada deben estar configurados antes de su inicio y no podrán modificarse durante ella.


## 7. Cálculo del botín en los ataques

El botín se calcula sobre la producción acumulada que todavía está disponible en la parcela en el momento del ataque, no sobre la producción original.

`Botín = Producción disponible × 50% × ((Fuerza de ataque − Fuerza defensiva) / Fuerza de ataque)`

- Solo hay botín si la fuerza de ataque es estrictamente superior a la fuerza defensiva.
- Si el ataque iguala o no supera la defensa, el botín es cero.
- El máximo posible es el 50% de la producción disponible.
- Cuanto más ajustada sea la victoria, menor será el botín. Una ventaja mínima puede dar un botín muy pequeño.
- Las fuerzas se comparan con precisión decimal, sin redondearlas previamente.
- Cada atacante puede atacar el mismo objetivo una sola vez por período. No existe un tope acumulado global de robos por parcela.
- El importe se descuenta al defensor y se acredita exactamente al atacante; no se crean tokens adicionales.
