# Reglas aprobadas de combate — WORLD COLONIES

**Estado:** reglas económicas recuperadas de las decisiones del 22 y 23 de diciembre de 2026. Esta especificación es la referencia funcional; no debe inferirse una regla diferente a partir de una implementación antigua.

## 1. Resolución determinista

Cada ataque se resuelve inmediatamente y de forma síncrona en la misma transacción on-chain. No se utiliza proveedor de aleatoriedad, oráculo, semilla externa ni sorteo.

## 2. Reserva ofensiva y fuerza por ataque

Cada wallet tiene un máximo de cinco intentos por ventana fija de seis horas. La reserva ofensiva total se divide entre cinco:

`F_A = T_A / 5`

`T_A` es la cantidad total de tokens asignados a la reserva ofensiva. Un token equivale a un punto porcentual antes de dividir entre los cinco ataques.

| Reserva ofensiva total | Fuerza por ataque |
|---:|---:|
| 100 tokens | 20% |
| 200 tokens | 40% |
| 300 tokens | 60% |
| 400 tokens | 80% |
| 500 tokens | 100% |

La fuerza máxima de un ataque es 100%.

## 3. Defensa y resultado

La reserva defensiva se distribuye entre las parcelas del defensor. Cada parcela aplica su límite defensivo individual. La equivalencia base es 1 token defensivo = 1 punto porcentual, con límite general de 100%; las mejoras defensivas aprobadas pueden elevar el límite de una parcela especializada hasta 110%.

- Atacante gana solo si `F_A > F_D`.
- Defensor gana si `F_A <= F_D`; el empate favorece al defensor.
- La fuerza se determina antes de liquidar la producción del objetivo.

## 4. Fórmula del botín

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

## 5. Límites de intentos

- Máximo cinco intentos por wallet en cada ventana fija de seis horas.
- Cada atacante puede atacar cada parcela objetivo una sola vez dentro de esa ventana.
- No existe un límite acumulado global de robo por parcela.
- Un intento válido consume intento aunque el atacante no supere la defensa y robe cero.
- Los intentos no se acumulan entre ventanas.

La ventana debe ser la ronda fija aprobada para el juego; no debe convertirse en un cooldown móvil de seis horas.

## 6. Liquidación

El ataque liquida la producción disponible al propietario de la parcela. Si hay robo, mueve exactamente `R` de elegibilidad del defensor al atacante; el remanente queda al defensor. La operación es atómica y el robo no acuña tokens.

## 7. Brecha detectada en el contrato actual

En la rama `architecture/modular-foundation`, `CombatMath.calculateLoot` implementa la fórmula de botín, pero `CombatEngine` calcula actualmente la fuerza ofensiva dividiendo la reserva activa por la cantidad de avatares. La regla aprobada exige dividir la reserva total entre cinco. La tabla de 100/200/300/400/500 tokens aún no está implementada fielmente en el contrato.

Por lo tanto:
- Esta documentación registra la regla acordada, no certifica que el contrato ya la cumpla.
- Corregir el cálculo del contrato y agregar pruebas específicas para cada fila de la tabla antes de desplegar.
- Verificar también el anclaje de las ventanas de seis horas contra las rondas fijas vigentes.

## 8. Referencias de implementación

- `contracts/contracts/seasonal/CombatEngine.sol`
- `contracts/contracts/seasonal/CombatMath.sol`
- `contracts/test/CombatEngine.test.js`
- Diseño general: `docs/ONCHAIN_CONTRACT_DESIGN.md`
