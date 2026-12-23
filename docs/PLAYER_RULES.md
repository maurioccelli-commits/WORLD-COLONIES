# Reglas para jugadores — WORLD COLONIES

## 1. Temporadas y territorio

- Cada temporada comienza con una preventa de 3 días y luego tiene 15 días productivos divididos en tres fases iguales de 5 días:
  - **Preparación:** producción activa, sin ataques y con reclamaciones habilitadas.
  - **Conflicto:** producción, ataques y reclamaciones habilitados.
  - **Guerra total:** producción y ataques habilitados; las reclamaciones quedan cerradas para todos.
- Las compras abren con la preventa y cierran al comenzar la fase de conflicto. Una parcela comprada en preventa comienza a producir al inicio productivo; una comprada durante preparación produce desde la confirmación de compra, sin retroactividad.
- Cada temporada tiene un máximo independiente de 18.000 parcelas.
- Las parcelas se compran con WLD.
- Cada parcela se acuña como NFT soulbound: queda vinculada permanentemente a la wallet compradora.
- Las parcelas no se pueden transferir, vender, regalar, aprobar para operadores ni reasignar a otra wallet.
- Si se pierde el acceso a la wallet propietaria, el diseño actual no contempla recuperar o trasladar sus parcelas.

## 2. Producción

- Cada temporada tiene su propio token ERC-20.
- Las parcelas generan tokens mientras la temporada está activa.
- La producción se calcula proporcionalmente por segundo. Las fracciones se conservan entre reclamos y mejoras; al cierre se liquida hasta el timestamp exacto de fin.
- El propietario puede reclamar la producción de sus parcelas durante preparación y conflicto. Durante guerra total no se puede reclamar producción de ninguna parcela.
- Al cierre, la producción pendiente neta de cada parcela se liquida automáticamente para su propietario, descontando lo que haya sido robado. No se permiten reclamaciones posteriores ni se genera producción después del cierre.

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

- Cada jugador dispone de cinco intentos de ataque cada seis horas.
- Los ataques fallidos consumen un intento; los intentos no utilizados no se acumulan.
- No se puede atacar una parcela propia ni una parcela sin producción pendiente.
- El jugador asigna manualmente tokens elegibles a una reserva ofensiva de wallet y a la defensa de cada parcela. Cada token asignado equivale a 1 punto porcentual de fuerza.
- La regla documentada actualmente utiliza defensa por parcela y reserva ofensiva por wallet; la granularidad de defensa sigue pendiente de confirmación final.
- La producción objetivo queda bloqueada mientras se espera la resolución. Los tokens bloqueados no se pueden transferir.
- Solo un resultado exitoso puede trasladar elegibilidad mediante robo. En un fallo o expiración, los tokens bloqueados se liberan sin robo.

La fórmula definitiva, los límites de probabilidad, el porcentaje robado y el proveedor de aleatoriedad deben estar publicados y fijados antes de habilitar el combate en una temporada.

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


## Niveles y estrategia

Cada parcela tiene cinco niveles. El nivel 1 produce 1 token por hora; los siguientes producen 2, 4, 8 y 16 tokens por hora. Mejorar cuesta 10, 20, 40 y 80 tokens respectivamente (diez horas de producción al nivel actual). La producción anterior se liquida antes de subir; los tokens pagados se queman.

El jugador distribuye tokens elegibles entre ataque y defensa. Cada token asignado aporta 1 punto porcentual de fuerza. La reserva de ataque pertenece a la wallet; la defensa se asigna a cada parcela. Al atacar, el jugador elige cuántos tokens de su reserva ofensiva compromete. El contrato toma una instantánea de la defensa asignada a la parcela objetivo. Los tokens comprometidos quedan bloqueados mientras el ataque está pendiente; al resolverse, vuelven a estar disponibles en la reserva ofensiva.
