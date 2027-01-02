# Producción en vivo y liquidación al momento del ataque

**Estado:** la acumulación continua y el cálculo al momento de ejecución están implementados en `ProductionEngine.sol`. Hay pruebas para la vista de cinco minutos, producción fraccionaria, ataque tras una espera, ataque con botín cero después de un cobro y liquidación de lo que queda pendiente. La validación final queda sujeta a CI de esta actualización.

## Producción continua
- Cada parcela acumula producción continuamente según el tiempo transcurrido y su tasa efectiva.
- Las lecturas del mapa y los ataques no esperan ni redondean a horas completas.
- El mapa puede mostrar una estimación en vivo, pero no reserva ni congela saldo.
- El token de temporada conserva 18 decimales. La puntuación del ranking usa una precisión separada de 6 decimales; no se redondean los balances ERC-20.

## El ataque se calcula al ejecutarse
Cuando se ejecuta una transacción de ataque, el contrato acumula la producción pendiente de la parcela objetivo hasta el timestamp de ejecución y determina el saldo robable en ese mismo momento.

1. El atacante consulta una parcela y observa un saldo estimado.
2. Pasa tiempo mientras compara otros objetivos.
3. Envía el ataque.
4. El contrato actualiza producción hasta el bloque de ejecución y lee el saldo pendiente actual.
5. Aplica la fórmula de robo aprobada únicamente a ese saldo.

## Carrera entre cobro y ataque
Si el defensor cobra la producción antes de que se ejecute el ataque, ese importe deja de estar pendiente y no puede robarse. Como la producción sigue en marcha, puede acumularse una cantidad nueva entre el cobro y el ataque: el atacante solo puede robar esa nueva producción. Si ambos movimientos se ejecutan con el mismo timestamp y no hay producción posterior, el botín es cero.

El orden inverso también queda determinado por la blockchain: si el ataque se ejecuta primero, calcula el saldo de ese instante; un cobro posterior solo puede retirar lo que quede.

## Invariantes
- Nunca robar producción futura.
- Nunca robar producción ya reclamada o retirada del saldo pendiente.
- Nunca congelar producción al abrir, seleccionar o consultar una parcela.
- Calcular el botín desde el estado contractual al ejecutar el ataque, no desde datos enviados por el cliente, caché o una lectura RPC anterior.
- Mantener la fórmula de robo y las restricciones de combate ya aprobadas.
- Un ataque que cumpla las reglas puede registrarse aunque robe cero; un botín cero no genera puntuación por robo ni incrementa el contador de robos válidos.

## Métricas para desempates
- La producción reclamada se registra como puntuación por producción.
- Un robo válido no nulo se registra como puntuación por robo y aumenta el contador de robos válidos.
- El contrato registra el timestamp del último incremento que aumenta la puntuación a seis decimales; al cierre identifica cuándo el jugador alcanzó la puntuación total con la que terminó. La producción liquidada automáticamente se fecha al endTime de la temporada para que el orden de los lotes de finalización no dé ventajas.
