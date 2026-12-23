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
- Cada parcela puede reclamar producción una vez por hora. Una mejora que acredita producción pendiente también reinicia ese intervalo; los ataques no lo reinician.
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

- Cada avatar comprado con WLD concede un ataque y se consume al utilizarlo. No hay límite de compra de avatares.
- El primer ataque inicia una ventana de seis horas. Los avatares no utilizados al vencer la ventana expiran; los comprados durante ella comparten el mismo vencimiento.
- Cada wallet puede atacar una misma parcela una vez por ventana. Otros jugadores pueden atacar esa parcela; cada ataque se resuelve inmediatamente.
- No se puede atacar una parcela propia, una parcela con escudo activo ni una parcela sin producción pendiente. Un ataque rechazado por escudo no consume avatar.
- La fuerza base de ataque y defensa usa la misma escala según el nivel objetivo: 10, 20, 40, 80 o 160 tokens para alcanzar 100% en niveles 1 a 5. Empates favorecen al defensor.
- La reserva ofensiva no tiene un tope global fijo: queda limitada por el saldo libre que el jugador asigne. Se bloquea al comenzar la ventana de seis horas y permanece bloqueada durante toda ella.
- La defensa se asigna por parcela y queda bloqueada seis horas; al vencer, se libera. Las mejoras recalculan la fuerza defensiva según el nivel nuevo sin reiniciar el reloj.
- Bloquear tokens no cambia su elegibilidad ni el ranking. Ataque y defensa usan la misma prioridad: primero tokens no elegibles disponibles y luego elegibles.
- Un robo exitoso descuenta esa cantidad de la producción pendiente y la acredita al atacante como token elegible. El remanente continúa pendiente y puede recibir ataques de otras wallets. No se genera producción adicional: botines y reclamos comparten el mismo derecho de producción acumulado.

El botín se calcula como `R = P × 0.50 × (FA − FD) / FA`, solo si `FA > FD`.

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

El jugador puede usar tokens comprados o elegibles tanto para atacar como para defender. Para ambos roles, la fuerza base usa idéntica escala: 10/20/40/80/160 tokens para 100% en parcelas de nivel 1/2/3/4/5. El atacante puede asignar cualquier cantidad disponible a una reserva global de seis horas. Cada ataque compromete la cantidad elegida y esa parte permanece bloqueada hasta que vence la ventana de seis horas; no puede reutilizarse en otro ataque durante esa ventana. Los tokens nunca se queman ni se gastan por atacar. Se pueden añadir más tokens a la reserva durante la ventana, y esos nuevos tokens también quedan bloqueados hasta el vencimiento original. Los avatares determinan cuántos ataques puede ejecutar. Los tokens bloqueados siguen contando para el ranking y no se consumen.

## Pausa de emergencia

El administrador puede pausar globalmente el juego ante una incidencia. Mientras está pausado no se pueden comprar parcelas ni avatares, transferir tokens de temporada, reclamar producción, mejorar parcelas, atacar, asignar o retirar fuerza, activar escudos o potenciadores ni reclamar objetivos. La producción, las ventanas de ataque, los bloqueos de defensa, los escudos, los cooldowns y el calendario quedan congelados. Al reanudar, continúan con el tiempo restante que tenían. Si la temporada ya había terminado, se permite completar la liquidación final, consolidar el ranking y fijar premios durante la pausa; no se reanudan las acciones de juego. El plazo de 30 días para reclamar premios WLD sigue contando en tiempo real y los premios ya fijados pueden reclamarse durante la pausa. Cada pausa y reanudación registra administrador, hora real, hora del juego y motivo.
