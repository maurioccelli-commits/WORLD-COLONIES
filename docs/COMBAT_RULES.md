# Reglas aprobadas de combate — WORLD COLONIES

**Estado:** especificación funcional actualizada el 24-12-2026. Esta referencia prevalece sobre fórmulas antiguas que dividan la reserva ofensiva entre cinco o utilicen el saldo total sin considerar las reservas explícitas.

## 1. Resolución determinista

Cada ataque se resuelve inmediatamente y de forma síncrona en la misma transacción on-chain. No se utiliza proveedor de aleatoriedad, oráculo, semilla externa ni sorteo.

## 2. Reserva ofensiva y fuerza individual por avatar

La reserva ofensiva activa se distribuye equitativamente entre todos los avatares de combate del jugador. No existe divisor fijo de cinco.

`F_A = T_A / N_A`

- `T_A`: total de tokens asignados a la reserva ofensiva activa.
- `N_A`: cantidad de avatares de combate del jugador.
- Cada token asignado equivale a 1 punto porcentual de fuerza antes de distribuir la reserva.
- Todos los avatares reciben la misma cantidad de tokens y, por tanto, la misma fuerza individual.
- La cantidad de avatares determina cuántos ataques puede realizar el jugador en la ronda, conforme a las reglas de disponibilidad por avatar. No se impone un límite fijo de cinco ataques.

| Avatares | Reserva ofensiva | Tokens por avatar | Fuerza por avatar |
|---:|---:|---:|---:|
| 1 | 100 | 100 | 100% |
| 2 | 200 | 100 | 100% |
| 2 | 100 | 50 | 50% |
| 4 | 100 | 25 | 25% |
| 10 | 100 | 10 | 10% |

La reserva queda bloqueada mientras esté asignada; no puede gastarse ni asignarse a defensa. No se cuenta dos veces.

## 3. Reserva defensiva y fuerza por parcela — nivel 1

Para parcelas de **nivel 1 solamente**, la reserva defensiva activa se distribuye equitativamente entre todas las parcelas de nivel 1 que posee el jugador.

`F_D = T_D / N_{P1}`

- `T_D`: total de tokens asignados a la reserva defensiva activa.
- `N_{P1}`: cantidad de parcelas de nivel 1 del jugador.
- Cada token asignado equivale a 1 punto porcentual de fuerza defensiva.
- Cada parcela recibe la misma cantidad de tokens y la misma fuerza.
- El máximo de defensa de una parcela de nivel 1 es 100%.

| Parcelas nivel 1 | Reserva defensiva | Tokens por parcela | Defensa por parcela |
|---:|---:|---:|---:|
| 1 | 100 | 100 | 100% |
| 2 | 200 | 100 | 100% |
| 4 | 100 | 25 | 25% |

**Alcance:** esta fórmula y esta tabla describen exclusivamente parcelas de nivel 1. No se debe extrapolar esta distribución a parcelas de niveles 2–5 sin aplicar la tabla y las reglas específicas aprobadas para esos niveles.

La reserva defensiva queda bloqueada mientras esté asignada; no puede gastarse ni asignarse a ataque. Una misma unidad de token no puede estar simultáneamente en ambas reservas ni en el saldo libre.

## 4. Tabla de protección por nivel registrada

La siguiente es la tabla de **costos base de mejora por nivel y tipo de parcela**. No representa tokens de defensa ni requisitos para alcanzar el 100% de protección:

| Nivel | Parcela común | Parcela minera o defensiva |
|---:|---:|---:|
| 1 | 100 | 100 |
| 2 | 200 | 200 |
| 3 | 300 | 400 |
| 4 | 400 | 800 |
| 5 | 500 | 1.600 |

La especialización defensiva puede habilitar un máximo de 110%; la especialización minera no habilita ese máximo. Esta tabla corresponde exclusivamente al costo base de las mejoras. No debe utilizarse para calcular fuerza defensiva ni tokens necesarios para alcanzar el 100% de protección. La fórmula defensiva aprobada aquí solo cubre parcelas de nivel 1; la regla de defensa para niveles 2–5 debe documentarse por separado.

### Recargo de mejora para parcelas especializadas

Al subir de nivel una parcela con especialización **minera o defensiva**, se aplica un **recargo del 25% sobre el costo base de esa mejora**. El recargo se calcula únicamente sobre el costo base correspondiente al nivel al que se mejora; no se acumula con recargos de niveles anteriores ni se capitaliza. Por lo tanto, el costo total de cada mejora especializada es el costo base de esa mejora más su 25% adicional.

| Costo base de mejora especializada | Recargo del 25% | Costo total de esa mejora |
|---:|---:|---:|
| 100 | 25 | 125 |
| 200 | 50 | 250 |
| 400 | 100 | 500 |
| 800 | 200 | 1.000 |
| 1.600 | 400 | 2.000 |

Este recargo se aplica a ambas especializaciones, minera y defensiva, solo al realizar cada subida de nivel. No altera por sí mismo la fuerza defensiva ni la cantidad de tokens requeridos para alcanzar el 100% de protección.

## 5. Resultado del combate

- El atacante gana únicamente si `F_A > F_D`.
- El defensor gana si `F_A <= F_D`; el empate favorece al defensor.
- La fuerza defensiva aplicable es la de la parcela objetivo.
- Las fuerzas se determinan antes de liquidar la producción pendiente del objetivo.

## 6. Fórmula del botín

`R = P × 0.50 × ((F_A − F_D) / F_A)`, solo cuando `F_A > F_D`.

Si `F_A <= F_D`, `R = 0`.

`P` es la producción acumulada disponible en el momento exacto del ataque. El máximo que puede robarse es 50% de esa producción. Se conserva la precisión durante el cálculo y se redondea hacia abajo únicamente el resultado final a la unidad mínima del token.

### Tabla de referencia con ataque al 100%

| Fuerza defensiva | Porcentaje de P robado |
|---:|---:|
| 0% | 50% |
| 25% | 37,5% |
| 50% | 25% |
| 75% | 12,5% |
| 100% | 0% |

## 7. Límites y rondas

- La cantidad de ataques disponibles por ronda se corresponde con la cantidad de avatares habilitados del jugador; no existe un límite fijo general de cinco ataques.
- Cada avatar puede atacar una parcela objetivo como máximo una vez dentro de la ronda fija.
- Las rondas son fijas: 22:00, 04:00, 10:00 y 16:00, horario de Argentina (UTC−3).
- No es un cooldown móvil de seis horas.
- No existe un límite acumulado global de robo por parcela.
- Un intento válido consume la disponibilidad de ataque de ese avatar aunque no supere la defensa y robe cero.

## 8. Liquidación

El ataque liquida la producción disponible al propietario de la parcela. Si hay robo, mueve exactamente `R` de elegibilidad del defensor al atacante; el remanente queda al defensor. La operación es atómica y el robo no acuña tokens.

## 9. Brechas de implementación que deben verificarse

La documentación anterior no certifica que el contrato actual ya cumpla estas reglas. La implementación debe:
- calcular la fuerza ofensiva como reserva activa dividida por cantidad de avatares;
- calcular, para parcelas de nivel 1, la fuerza defensiva como reserva activa dividida por cantidad de parcelas de nivel 1;
- aplicar los límites y reglas específicos de nivel/especialización sin extrapolar la fórmula de nivel 1;
- eliminar cualquier contador global fijo de cinco ataques y aplicar disponibilidad por avatar y las rondas fijas;
- probar las filas de las tablas anteriores, el empate a favor del defensor, la conservación de reservas y la liquidación exacta del botín.

No declarar el combate conforme ni desplegarlo hasta que el código y las pruebas reflejen estas reglas.

## 10. Referencias de implementación

- `contracts/contracts/seasonal/CombatEngine.sol`
- `contracts/contracts/seasonal/CombatMath.sol`
- `contracts/test/CombatEngine.test.js`
- Diseño general: `docs/ONCHAIN_CONTRACT_DESIGN.md`
