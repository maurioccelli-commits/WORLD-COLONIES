# Diseño de juego — WORLD COLONIES

## Fantasía central
Los jugadores compran parcelas soulbound, desarrollan su producción, obtienen CLY, adquieren avatares y compiten por la producción pendiente de otras parcelas. El incentivo económico central es el pozo de premios WLD de cada temporada.

## Temporadas
- Token y contratos propios por temporada.
- Duración configurable; tres fases iguales: Producción; Producción y ataques; Guerra total.
- No hay temporadas superpuestas.
- Las parcelas pueden comprarse durante toda la temporada.
- Los avatares se habilitan automáticamente al comenzar la fase 2 según el reloj on-chain.

## Parcelas y producción
- 18.000 parcelas: 16.500 destinadas a venta y 1.500 reservadas para premios especiales.
- Parcelas y avatares NFT soulbound.
- Niveles 1–10; producción base de 1 a 512 CLY/h, duplicando cada nivel.
- Cada parcela tiene un cooldown individual de 6 horas: la primera mejora se habilita 6 horas después de acuñarse y cada mejora posterior, 6 horas después de la anterior. Hay nueve mejoras desde nivel 1 hasta nivel 10, por lo que el tiempo mínimo desde la acuñación es de 54 horas si se mejora inmediatamente al vencer cada cooldown. No se puede acelerar pagando más CLY.
- Especialización minera hasta +25% de producción y defensiva hasta +10% de defensa en nivel 10.
- El jugador reclama la producción pendiente de todas sus parcelas en una transacción global cada 3 horas.
- La producción se acumula continuamente por segundo; las consultas y ataques no redondean a horas completas.
- La interfaz muestra una estimación. El contrato recalcula el saldo pendiente al ejecutar el ataque.
- Solo la producción pendiente sin reclamar puede ser robada. Si el propietario reclama primero, el ataque posterior solo puede robar lo que siga pendiente; si es cero, el botín es cero.

## Combate
- Rondas argentinas fijas de seis horas: 22:00, 04:00, 10:00 y 16:00.
- Un intento por avatar por ronda; un mismo jugador no repite objetivo en esa ronda.
- La fuerza se calcula con el saldo CLY de wallet dividido entre avatares; el CLY no se reserva ni se quema por atacar.
- Defensa automática por nivel y especialización; no consume CLY.
- Botín determinista: `R = P × 0,50 × ((A − D) / A)` cuando A>D; en otro caso cero.
- Escudo: 0,05 WLD, dura 3 horas, máximo dos usos diarios por parcela.
- Potenciador: 0,05 WLD y +25 puntos porcentuales fijos por ataque, con máximo 125%.

## Puntuación y ranking
- La puntuación se genera solo mediante producción efectivamente cobrada y robos válidos no nulos.
- CLY conserva 18 decimales; la comparación de puntuación del ranking usa 6 decimales.
- Para igual puntuación principal se comparan cuatro variables: A) puntuación por producción cobrada; B) puntuación por robos válidos; C) cantidad de robos válidos; D) timestamp en que se alcanzó la puntuación final.
- Cada variable otorga un punto a quien obtiene el mejor resultado. Si varios comparten el mejor valor de una variable, todos reciben ese punto.
- Gana quien acumula más puntos; si persiste igualdad, se comparan los valores A, B, C y D en ese orden.
- El desempate asigna posiciones consecutivas. Cada jugador recibe el premio de su posición; no se suman premios cuando el desempate resuelve el orden.
- El ranking final se publica mediante snapshot Merkle.
- Los ganadores cobran WLD según su puntuación y posición. No queman CLY ni necesitan conservar tokens para cobrar.

## Premios
- 100 posiciones: 15%, 10%, 7%, 5%, 4%, 3,5%, 3%, 2,5%, 2%, 1,5%; puestos 11–30: 1% cada uno; 31–50: 0,5% cada uno; 51–100: 0,33% cada uno.
- Si hay menos de 100 ganadores, los pesos de las posiciones ocupadas se normalizan para distribuir el pozo completo.
- Los residuos de redondeo en la unidad mínima de WLD se asignan a los puestos superiores.
- La hoja Merkle liga temporada, bloque snapshot, wallet, puntuación exacta, puesto e importe del premio.

## Economía
Las ventas de parcelas, avatares y consumibles distribuyen 72,5% a premios, 12,5% a desarrollo y operación, 10% al creador y 5% a tesorería de liquidez. El pozo de premios es el incentivo central; no existe obligación de sostener el precio del token de temporada al finalizar.

## Identidad
World ID es opcional y solo verifica humanidad. No otorga ventajas competitivas ni modifica puntuación, elegibilidad o premios.
