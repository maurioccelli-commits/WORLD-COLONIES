# Fases de temporada y niveles — WORLD COLONIES

**Referencia vigente de diseño.** Esta versión reemplaza los calendarios anteriores de 14 días y cualquier referencia a siete días de combate.

## 1. Ciclo de temporada

- Preventa: 72 horas.
- Temporada productiva: 15 días exactos (360 horas).
- Fase 1 — Preparación: días 1–5. Producción activa, compras y reclamos habilitados; ataques deshabilitados.
- Fase 2 — Conflicto: días 6–10. Producción, compras ya cerradas, reclamos y ataques habilitados.
- Fase 3 — Guerra total: días 11–15. Producción y ataques habilitados; reclamos cerrados para todos.
- La venta de parcelas abre con la preventa y cierra exactamente al comenzar Conflicto.
- Parcelas compradas en preventa producen desde el inicio productivo. Parcelas compradas durante Preparación producen desde la confirmación on-chain, sin retroactividad.
- En Guerra total la producción sigue acumulándose y queda expuesta a ataques.
- Al cierre se detiene la producción. La producción pendiente neta, descontando botines, se liquida para el propietario. No hay reclamos ni ataques posteriores.
- No se extiende la temporada por actividad o compras.

## 2. Transición entre temporadas

1. Finaliza la temporada activa.
2. Se detienen las operaciones y se liquida la producción pendiente de todas las parcelas en lotes.
3. Se consolida el ranking y se fijan los premios.
4. Se verifica que el cierre esté completo.
5. Se reserva una pausa de preparación intertemporada de 3 días.
6. Solo después de esa pausa comienza la preventa de 72 horas de la siguiente temporada.
7. La siguiente fase productiva comienza al finalizar su preventa.

Por tanto, el inicio productivo de la temporada siguiente no puede ser anterior a seis días después del cierre productivo anterior: tres días de preparación y tres días de preventa. No se solapan temporadas ni preventas. Si la siguiente temporada no está preparada, la venta permanece cerrada.

## 3. Parcelas y niveles

Cada temporada tiene un inventario independiente inicial de 18.000 parcelas:
- 16.500 destinadas a venta.
- 1.500 reservadas para recompensas especiales.
- La reserva es un máximo de entregas especiales, no un límite de jugadores.

Todas las parcelas se compran en nivel 1, sin especialidad. Al mejorar por primera vez (nivel 1→2), el jugador puede elegir minera, defensiva o ninguna.

| Nivel | Producción por hora | Costo de mejora al siguiente nivel |
|---:|---:|---:|
| 1 | 1 token | 10 tokens |
| 2 | 2 tokens | 20 tokens |
| 3 | 4 tokens | 40 tokens |
| 4 | 8 tokens | 80 tokens |
| 5 | 16 tokens | — |

- Cada mejora duplica la producción.
- El costo es diez horas de producción del nivel actual y se quema.
- La producción pendiente se liquida al nivel anterior antes de subir.
- El nuevo nivel rige desde la confirmación de la mejora.
- La especialización minera aumenta la producción; la defensiva aumenta la fuerza defensiva. Los bonos se suman en puntos porcentuales según el nivel.
- Las mejoras especializadas tienen un recargo del 25% sobre el costo normal.
- Las fracciones de producción se conservan con precisión de 18 decimales.

## 4. Producción y reclamos

- La producción se calcula por segundo entre la hora de inicio aplicable y el cierre inmutable.
- El primer reclamo de cada parcela requiere que haya transcurrido una hora desde el inicio de producción de esa parcela.
- Después, cada parcela puede reclamarse una vez por cada intervalo mínimo de una hora desde su último reclamo exitoso.
- Liquidar producción por ataque o mejora no reinicia ni modifica el reloj de reclamo del jugador.
- Los reclamos están abiertos durante Preparación y Conflicto, y cerrados durante Guerra total.
- El cierre final liquida la producción pendiente hasta el segundo exacto de cierre, aunque la materialización se ejecute posteriormente en lotes.

## 5. Fuerza, avatares y combate

Cada avatar comprado con WLD representa un ataque individual:
- No hay límite de compra de avatares.
- El avatar se consume al ejecutar el ataque.
- El primer ataque inicia una ventana de seis horas.
- Los avatares no usados al terminar esa ventana expiran; los comprados durante ella comparten el mismo vencimiento.
- Una wallet puede atacar una misma parcela una sola vez por ventana. Otras wallets sí pueden atacarla.
- Cada ataque se resuelve inmediatamente y de forma determinista en la misma transacción; no hay oráculo, aleatoriedad externa ni callback.

La fuerza base de ataque y defensa usa exactamente la misma escala, basada en el nivel de la parcela objetivo:

| Nivel objetivo | Tokens para 100% de fuerza base |
|---:|---:|
| 1 | 10 |
| 2 | 20 |
| 3 | 40 |
| 4 | 80 |
| 5 | 160 |

- La fuerza base tiene un máximo de 100%.
- El empate favorece al defensor.
- La especialización defensiva suma sus puntos porcentuales.
- El único potenciador ofensivo adicional es +25 puntos porcentuales por carga; cada ítem tiene dos cargas y cada carga potencia hasta cinco ataques de una ventana.
- No existe especialización ofensiva permanente.

### Reserva ofensiva

- La reserva ofensiva se asigna por wallet y se bloquea durante las seis horas completas desde el primer ataque.
- No tiene un tope global fijo: el límite es el saldo libre que el jugador decida asignar.
- El jugador selecciona la fuerza para cada avatar hasta el costo de 100% del nivel objetivo.
- El compromiso individual se libera al resolverse el ataque; la misma reserva puede respaldar avatares sucesivos durante esa ventana.
- Los tokens no se queman ni se consumen por atacar. La reserva completa se desbloquea al vencer las seis horas.

### Defensa por parcela

- La defensa se asigna individualmente a cada parcela y se bloquea durante seis horas.
- Se pueden añadir tokens durante el bloqueo, sin extender el vencimiento original.
- No se pueden retirar antes de vencer.
- Al vencer, se libera la reserva y el jugador decide si renueva, aumenta, reduce o retira la defensa.
- Si la parcela sube de nivel durante el bloqueo, la fuerza se recalcula inmediatamente según el nuevo nivel; el reloj no se reinicia.
- Una parcela con escudo activo rechaza ataques sin consumir el avatar atacante.

### Botín

El botín se calcula solo si la fuerza atacante supera la defensiva:

R = P × 0.50 × (FA − FD) / FA

P es la producción pendiente real al instante del ataque. El máximo es 50% cuando el ataque tiene 100% y la defensa 0%. El botín se descuenta del derecho de producción pendiente y se acredita al atacante como elegible. No se crea suministro.

## 6. Elegibilidad y equilibrio

- Producción propia y botines válidos generan saldo elegible.
- Comprar tokens en DEX o recibir una transferencia ordinaria no genera elegibilidad.
- Tokens comprados y elegibles tienen idéntico valor para ataque y defensa.
- Asignar fuerza bloquea tokens, pero no los quema, no reduce elegibilidad ni altera ranking.
- Ataque y defensa usan la misma regla de bloqueo: primero saldo no elegible disponible y después saldo elegible.
- Los tokens bloqueados no pueden transferirse ni gastarse hasta liberarse.
- Gastos definitivos consumen primero tokens no elegibles disponibles y luego elegibles desbloqueados.
- Transferencias ordinarias descuentan elegibilidad al emisor y no la acreditan al receptor.
- Un robo válido mueve elegibilidad exactamente por la cantidad robada.

## 7. Premios y pausa

- El 70% de cada compra de parcela alimenta el pozo de premios; 20% corresponde a desarrollo/operación y 10% al creador.
- El ranking final utiliza el saldo elegible al cierre, incluyendo producción pendiente neta y botines.
- Los premios pueden reclamarse durante 30 días corridos desde el instante real de cierre de la temporada. Ese plazo no se congela durante pausas ni depende de cuándo termine la liquidación por lotes.
- La pausa de emergencia detiene el reloj virtual, la producción, las ventanas de avatares, las reservas de ataque/defensa, los escudos y los cooldowns. Al reanudar, todos continúan con el tiempo restante. El plazo de 30 días de premios sigue en tiempo real.

## 8. Estado técnico

Los contratos y el cliente están en desarrollo en la rama design/season-phases-and-land-levels y PR #3. No están desplegados ni auditados. Las pruebas de CI deben volver a ejecutarse tras cada cambio. Faltan revisión de seguridad, fuzzing, pruebas de estrés/gas y despliegue controlado en Sepolia. Mainnet permanece bloqueada.
