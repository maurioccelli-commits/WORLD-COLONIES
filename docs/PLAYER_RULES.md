# Reglas para jugadores — WORLD COLONIES

## 1. Temporadas y fases

- Cada temporada tiene su propio token ERC-20.
- La duración se define al crear la temporada. El valor predeterminado es 15 días, pero puede configurarse en días enteros.
- La temporada se divide en tres fases iguales: **Producción**, **Producción y ataques**, y **Guerra total**.
- Los ataques se habilitan en las fases 2 y 3. Las reclamaciones normales de producción se permiten en las fases 1 y 2; durante Guerra total se pausan para los jugadores.
- El cierre ocurre en el timestamp inmutable `endTime`. Después de ese instante se bloquean ataques y reclamaciones de jugadores. El motor liquida automáticamente toda la producción pendiente hasta el segundo exacto de cierre, incluida la fracción de hora.

## 2. Territorio y mejoras

- Hay 18.000 parcelas: IDs 1–16.500 destinados a venta e IDs 16.501–18.000 reservados para recompensas especiales.
- Las parcelas son NFT soulbound: quedan vinculadas permanentemente a la wallet y no se pueden transferir.
- Todas las parcelas comienzan en nivel 1. Los costos base de mejora son 10, 20, 40 y 80 CLY para subir hasta los niveles 2, 3, 4 y 5.
- Al mejorar de nivel 1 a 2 se elige una especialización: ninguna, minera o defensiva. La elección no se puede cambiar durante la temporada.
- Las parcelas mineras y defensivas pagan un recargo del 25% sobre el costo base de cada mejora. El recargo no se acumula.
- La protección del 100% requiere 100, 200, 400, 800 o 1.600 CLY según el nivel 1–5. Esta escala es igual para parcelas comunes, mineras y defensivas. Una parcela defensiva desde nivel 2 puede alcanzar un máximo de 110%; las demás tienen un máximo de 100%.

## 3. Producción y elegibilidad

- Cada parcela produce el token de la temporada mientras esta se encuentra activa.
- La producción normal se reclama por horas completas; los segundos parciales se conservan. En el cierre se liquida proporcionalmente hasta `endTime`.
- La producción liquidada se acredita al propietario de cada parcela y se acumula por wallet.
- Todos los tokens cuentan para la fuerza de ataque o defensa cuando se asignan a la reserva correspondiente, independientemente de su origen.
- La elegibilidad para ranking y premios es independiente del saldo transferible. La producción ganada jugando acredita elegibilidad; las compras y transferencias ordinarias no la crean ni la transfieren.
- Un robo válido puede mover al atacante la elegibilidad asociada a la cantidad robada, según la contabilidad del contrato.

## 4. Ataques y defensa

- Las rondas son fijas y comienzan a las **22:00, 04:00, 10:00 y 16:00**, hora de Argentina (UTC−3).
- Cada avatar proporciona un intento de ataque por ronda. Los intentos fallidos consumen el intento y no se acumulan.
- Un mismo atacante puede atacar cada parcela objetivo una sola vez dentro de la misma ronda. Al comenzar la siguiente ronda puede volver a atacarla.
- Se puede combatir con un avatar aunque no se posean parcelas.
- **Reserva de ataque:** el jugador asigna CLY expresamente. La reserva queda bloqueada durante seis horas desde su asignación y se divide por igual entre todos sus avatares. La expiración de esa reserva es independiente del límite fijo de las rondas.
- **Reserva de defensa:** el jugador asigna una reserva general bloqueada mientras esté activa. Se divide por igual entre todas sus parcelas; después, la cuota de cada parcela se convierte en porcentaje según los tokens requeridos por su nivel y se aplica el tope de protección correspondiente.
- Los tokens asignados a ataque o defensa no se pueden gastar ni transferir mientras estén bloqueados. Un mismo token no puede respaldar ambas reservas.
- El contrato calcula la fuerza usando únicamente las reservas asignadas, no el saldo libre de la wallet.
- No se puede atacar una parcela propia ni una parcela sin producción disponible.

## 5. Cálculo del botín

El botín se calcula sobre la producción acumulada que queda disponible en la parcela en el momento del ataque:

`R = P × 0.50 × ((F_A − F_D) / F_A)`

- Solo existe botín si la fuerza atacante es estrictamente superior a la defensiva.
- Si la fuerza atacante iguala o no supera la defensa, el botín es cero.
- El máximo posible es el 50% de la producción disponible.
- La resolución es determinista y on-chain; no utiliza probabilidad aleatoria.
- La producción robada se descuenta del defensor y se acredita al atacante sin crear tokens adicionales.

## 6. Eventos y premios

- Un evento X2 duplica únicamente la producción generada durante los segundos en que está activo. No duplica saldos previos, fuerza, botines, compras, mejoras ni premios.
- El calendario de eventos se configura antes del inicio de la temporada y queda congelado al comenzar. No se pueden añadir, modificar, deshabilitar ni reactivar eventos una vez iniciada la temporada.
- Cada compra de parcela distribuye el pago: 70% al pozo de premios, 20% a desarrollo y operación, y 10% al creador.
- El ranking tiene 30 posiciones y utiliza la tabla de porcentajes aprobada on-chain. Los empates comparten los premios de las posiciones ocupadas; los porcentajes de puestos vacantes se redistribuyen entre los participantes efectivos conforme a la regla del contrato.
- Los contratos son la fuente de verdad para titularidad, producción, reservas, ataques, elegibilidad, ranking y premios.

