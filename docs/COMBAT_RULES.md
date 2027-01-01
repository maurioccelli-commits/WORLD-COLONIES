# Reglas de combate — WORLD COLONIES

Este documento refleja las reglas vigentes de la candidata. Las reglas históricas de reservas explícitas de ataque y defensa están obsoletas: el combate actual no bloquea token de temporada en reservas.

## 1. Rondas y capacidad

- Ataques habilitados en fases 2 y 3.
- Rondas globales fijas de seis horas: 22:00, 04:00, 10:00 y 16:00 hora Argentina (UTC−3).
- Cada avatar habilita un intento por ronda. El máximo de intentos de una wallet en una ronda es su cantidad de avatares.
- El mismo atacante puede atacar cada parcela objetivo una sola vez por ronda. Otros jugadores pueden atacar el mismo objetivo durante esa ronda.
- Se puede atacar sin poseer parcelas.
- Los ataques no se resuelven por azar ni VRF.

## 2. Fuerza de ataque

En cada ataque, el contrato consulta el saldo token de temporada actual de la wallet y lo divide equitativamente entre todos los avatares del jugador. No existe una asignación fija por ronda: vender o transferir token de temporada después de un ataque reduce la fuerza de los ataques posteriores; recibir o comprar token de temporada puede aumentarla. La fuerza ya registrada en un ataque ejecutado no cambia retroactivamente. El token de temporada nunca se bloquea, reserva ni quema por atacar.

| Fuerza base | token de temporada por avatar |
|---:|---:|
| 10% | 12,5 |
| 20% | 25 |
| 30% | 50 |
| 40% | 100 |
| 50% | 200 |
| 60% | 400 |
| 70% | 800 |
| 80% | 1.600 |
| 90% | 3.200 |
| 100% | 6.400 |

Los tokens comprados o recibidos pueden contribuir a la fuerza, pero no crean elegibilidad para premios.

## 3. Defensa

La defensa es automática y no consume token de temporada:

- Defensa base: 10 puntos porcentuales por nivel, hasta 100% en nivel 10.
- Especialización defensiva: +1 punto porcentual por nivel, hasta 110% en nivel 10.
- Las parcelas sin especialización defensiva tienen un máximo de 100%.
- El empate favorece al defensor.

## 4. Producción expuesta

Solo puede robarse el token de temporada que sigue acumulado y no reclamado en la parcela. El token de temporada reclamado y acreditado en la wallet queda fuera del alcance de los ataques. Cada ataque liquida la producción pendiente real y calcula sobre el saldo actualizado, evitando doble conteo entre atacantes.

## 5. Fórmula de botín

Si `A > D`:

`R = P × 0,50 × ((A − D) / A)`

Si `A ≤ D`, el botín es cero.

- `P`: producción pendiente sin reclamar en el momento del ataque.
- `A`: fuerza de ataque, incluido potenciador.
- `D`: defensa de la parcela.
- El 50% es el máximo por ataque individual, no un límite agregado de toda la ronda.
- Los ataques de jugadores distintos se liquidan secuencialmente; cada uno opera sobre el saldo que queda.
- El botín se descuenta de la producción pendiente del defensor y se acredita como token de temporada al atacante en la misma operación; no se duplica la producción ni queda disponible para reclamar por el defensor.

## 6. Potenciador

- Suma 25 puntos porcentuales fijos a la fuerza base; no multiplica por 1,25.
- Fuerza máxima: 125%.
- Se consume al ejecutar el ataque, aunque no haya botín.
- Precio: se configura explícitamente para cada temporada antes de su inicio; no hay precio predeterminado.

## 7. Escudo

- Precio: se configura explícitamente para cada temporada antes de su inicio; no hay precio predeterminado.
- Cada activación protege una parcela propia durante 3 horas.
- Máximo dos activaciones por parcela y día calendario de Argentina.
- Un escudo activo bloquea ataques durante su ventana.

## 8. Relación con puntuación y premios

La producción reclamada y los robos válidos actualizan la puntuación histórica. Los tokens comprados o recibidos no crean puntos. Gastar, vender o transferir token de temporada no reduce la puntuación acumulada, pero sí puede reducir la fuerza de los ataques siguientes porque el combate consulta el saldo actual de la wallet. Para reclamar un premio Merkle, el ganador debe disponer en ese momento de token de temporada libre suficiente para quemar exactamente el importe de su puntuación; no existe saldo bloqueado ni reserva de token de temporada para combate.
