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

Los tokens pueden ser elegibles o no elegibles. La elegibilidad no se transmite mediante compras de mercado ni transferencias normales.

- La producción propia y los botines obtenidos en ataques exitosos acreditan tokens elegibles.
- Comprar tokens en Uniswap o recibir tokens mediante una transferencia ordinaria no acredita elegibilidad.
- Los tokens elegibles cuentan para el ranking mientras permanezcan en la wallet, incluso si están temporalmente bloqueados para ataque o defensa.
- Asignar tokens a ataque o defensa no los consume, no cambia su elegibilidad y no reduce el ranking. Ataque y defensa aplican exactamente la misma regla: se bloquea primero saldo no elegible disponible y, si no alcanza, saldo elegible.
- Mientras estén bloqueados, los tokens no pueden transferirse, gastarse ni utilizarse en otra asignación. Al vencer o retirarse el bloqueo, vuelven a estar disponibles sin cambios en su elegibilidad.
- En gastos definitivos (mejoras, escudos u otros consumos), el contrato utiliza primero tokens no elegibles disponibles y luego tokens elegibles desbloqueados. Solo los tokens elegibles realmente gastados reducen el ranking.
- En una transferencia ordinaria, el emisor pierde elegibilidad solo por la parte elegible transferida; el receptor recibe tokens no elegibles.
- Un robo válido es la única excepción a la regla de transferencias: el atacante recibe como elegible exactamente el botín sustraído de la producción pendiente y el defensor pierde esa misma cantidad.

Por lo tanto, comprar tokens no da puntos de ranking ni una ventaja de fuerza distinta. Una misma cantidad bloqueada produce la misma fuerza para atacante y defensor.

## 4. Ataques y defensa

- Cada jugador dispone de cinco intentos de ataque cada seis horas.
- Los ataques fallidos consumen un intento; los intentos no utilizados no se acumulan.
- No se puede atacar una parcela propia ni una parcela sin producción pendiente.
- El jugador puede asignar tokens comprados o elegibles a la reserva ofensiva y a la defensa de cada parcela. El bloqueo es temporal y neutral para el ranking; la misma cantidad produce la misma fuerza en ataque y defensa.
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

El jugador distribuye tokens comprados o elegibles entre ataque y defensa. El bloqueo no los consume ni reduce su puntuación. Cada token asignado aporta 1 punto porcentual de fuerza. La reserva de ataque pertenece a la wallet; la defensa se asigna a cada parcela. Al atacar, el jugador elige cuántos tokens de su reserva ofensiva compromete. El contrato toma una instantánea de la defensa asignada a la parcela objetivo. Los tokens comprometidos quedan bloqueados mientras el ataque está pendiente; al resolverse, vuelven a estar disponibles en la reserva ofensiva.
