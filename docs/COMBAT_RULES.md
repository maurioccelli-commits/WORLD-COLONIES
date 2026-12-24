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

## 3. Reserva defensiva y fuerza por parcela

La reserva defensiva activa se **reparte en partes iguales entre todas las parcelas** que posee el jugador, sin separar por nivel ni especialización. Una vez obtenido el importe asignado a cada parcela, se calcula su defensa individual según los tokens que requiere su nivel para alcanzar el 100%.

- T_D: reserva defensiva activa total.
- N_P: cantidad total de parcelas del jugador, de cualquier nivel.
- S_D = T_D / N_P: tokens asignados por igual a cada parcela.
- Q_L: tokens requeridos para alcanzar el 100% de defensa según el nivel de la parcela.
- F_D = (S_D / Q_L) × 100: defensa individual antes de aplicar el tope de especialización.

| Nivel | Tokens para 100% |
|---:|---:|
| 1 | 100 |
| 2 | 200 |
| 3 | 400 |
| 4 | 800 |
| 5 | 1.600 |

La tabla es idéntica para parcelas comunes, mineras y defensivas. La especialización defensiva puede elevar el tope individual a 110%; las demás especializaciones mantienen el tope de 100%. El cálculo nunca permite superar el tope correspondiente.

**Ejemplos:**
- 4 parcelas y 400 tokens de reserva: cada parcela recibe 100 tokens. Si son nivel 1, cada una alcanza 100%; si una es nivel 2, esa parcela alcanza 50%; si es nivel 3, alcanza 25%.
- 7 parcelas y 700 tokens: cada parcela recibe 100 tokens. Una parcela de nivel 2 alcanza 50%, una de nivel 3 alcanza 25%, y así sucesivamente.
- La reserva se distribuye por cantidad de parcelas, no por nivel. No se asignan más tokens a una parcela de nivel alto.

## 4. Tabla de protección por nivel registrada

Los tokens necesarios para alcanzar el **100% de protección** dependen únicamente del nivel de la parcela; son iguales para parcelas comunes, mineras y defensivas:

| Nivel de parcela | Tokens para 100% de protección |
|---:|---:|
| 1 | 100 |
| 2 | 200 |
| 3 | 400 |
| 4 | 800 |
| 5 | 1.600 |

La especialización defensiva puede habilitar un máximo de 110%; las especializaciones minera y común mantienen 100%. Esta tabla es exclusivamente de protección: no representa costos de mejora. La reserva se reparte entre todas las parcelas y luego se escala por el requisito de nivel.

### Recargo de mejora para parcelas especializadas

Las mejoras de parcela tienen estos costos base, independientemente del tipo de parcela:

| Subida de nivel | Costo base | Costo con especialización minera o defensiva (+25%) |
|---|---:|---:|
| 1→2 | 10 CLY | 12,5 CLY |
| 2→3 | 20 CLY | 25 CLY |
| 3→4 | 40 CLY | 50 CLY |
| 4→5 | 80 CLY | 100 CLY |

Cuando la parcela es minera o defensiva, el 25% se calcula sobre el costo base de cada subida, de manera independiente. No se acumula ni se capitaliza. Este recargo afecta exclusivamente el costo de mejorar el nivel; no modifica los tokens necesarios para la protección. Los requisitos de protección se consultan en la tabla anterior y dependen únicamente del nivel de la parcela.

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

## 9. Estado de implementación y verificaciones pendientes

Ya están implementados en `CombatEngine` y `LandProgression`:
- fuerza ofensiva dividida entre la cantidad de avatares;
- reserva defensiva repartida en partes iguales entre todas las parcelas y convertida a defensa según el nivel;
- capacidad de ataques por ronda igual a la cantidad de avatares, sin límite fijo general de cinco;
- rondas fijas alineadas con 22:00, 04:00, 10:00 y 16:00 de Argentina (UTC−3), no ventanas UTC ni cooldown móvil;
- restricción de un intento por atacante y parcela objetivo dentro de cada ronda.

La CI del commit `c2430603aed17b5531f44c9005b4abe1765ad170` aprobó 99 pruebas de contratos y ambos trabajos de CI. La implementación de capacidad por avatar y rondas fijas está en una revisión posterior y su CI debe confirmarse antes de considerar cerrada esta etapa. Siguen pendientes pruebas de navegador/Safe App, pruebas adicionales de reservas exclusivas, integración real en Sepolia, medición de gas y auditoría independiente. No desplegar ni declarar el combate listo para producción hasta cerrar esas verificaciones.

## 10. Referencias de implementación

- `contracts/contracts/seasonal/CombatEngine.sol`
- `contracts/contracts/seasonal/CombatMath.sol`
- `contracts/test/CombatEngine.test.js`
- Diseño general: `docs/ONCHAIN_CONTRACT_DESIGN.md`
