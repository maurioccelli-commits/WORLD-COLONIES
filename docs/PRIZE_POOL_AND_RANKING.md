# Pozo de premios y ranking — WORLD COLONIES

**Estado:** reglas económicas del ranking aprobadas; implementación contractual inicial presente; escalabilidad de empates masivos pendiente antes de producción. No desplegado ni auditado.

## 1. Financiación del pozo

Cada venta de parcela en WLD se distribuye automáticamente:
- 70% al pozo de premios de la temporada.
- 20% a desarrollo y operación.
- 10% a la participación del creador.

Los tres destinos permanecen separados. El pozo se conserva en WLD y no se mezcla con liquidez del token de temporada ni con fondos operativos.

La parcela cuesta 1 WLD. La reserva de 1.500 parcelas para recompensas especiales es independiente de las 16.500 parcelas destinadas a venta.

## 2. Tabla aprobada de premios

La tabla de 30 posiciones, expresada en BPS sobre 10.000, es fija:

| Puesto | Premio | BPS |
|---|---:|---:|
| 1.º | 20% | 2.000 |
| 2.º | 15% | 1.500 |
| 3.º | 10% | 1.000 |
| 4.º | 8% | 800 |
| 5.º | 7% | 700 |
| 6.º | 6% | 600 |
| 7.º | 5% | 500 |
| 8.º | 4% | 400 |
| 9.º | 3% | 300 |
| 10.º | 2% | 200 |
| 11.º–20.º | 1,5% cada uno | 150 cada uno |
| 21.º–30.º | 0,5% cada uno | 50 cada uno |
| **Total** | **100%** | **10.000** |

No se puede sustituir por la tabla histórica top 20 ni modificar los BPS durante una temporada. PrizeVault valida los 30 valores exactos y su total.

## 3. Regla de ranking y elegibilidad

El ranking se ordena por saldo elegible del token de la temporada que cada wallet conserva. Cuentan:
- Producción reclamada y conservada.
- Tokens obtenidos mediante robos válidos y conservados.

No cuentan:
- Tokens comprados en Uniswap.
- Tokens recibidos por transferencias ERC-20 ordinarias.
- Tokens elegibles que se hayan vendido o transferido, porque la transferencia ordinaria consume primero la elegibilidad del emisor.

La excepción es el robo válido del juego: el módulo autorizado descuenta y acredita la misma elegibilidad en una operación atómica.

Todos los tokens, incluidos los comprados o recibidos, sí cuentan para calcular fuerza de ataque y defensa. La elegibilidad de ranking es un ledger separado.

## 4. Empates

Los jugadores con la misma puntuación ocupan conjuntamente los puestos consecutivos correspondientes. Se suman los porcentajes de esos puestos y el total se divide por igual entre todos los integrantes del grupo. No se usa la dirección de wallet para decidir premios.

Ejemplos:
- Empate en 2.º–3.º: (15% + 10%) / 2 = 12,5% para cada jugador.
- Empate en 4.º–6.º: (8% + 7% + 6%) / 3 = 7% para cada uno.
- Empate en 10.º–13.º: (2% + 1,5% + 1,5% + 1,5%) / 4 = 1,625% para cada uno.
- Si el empate llega al puesto 30, se incluyen todos los jugadores empatados, aunque el total de ganadores supere 30. El grupo comparte únicamente los premios de las posiciones pagadas que ocupa.

Si hay menos de 30 participantes efectivos, los porcentajes de los puestos vacantes se suman y se redistribuyen en partes exactamente iguales entre todos los participantes efectivos, además del premio que les corresponda por su posición. Por ejemplo, con 20 participantes, los puestos 21.º–30.º liberan un 5% del pozo y cada participante recibe un 0,25% adicional. Esta regla se aplica también a grupos empatados: primero se distribuyen los puestos ocupados del empate y luego cada participante recibe la misma bonificación por vacantes. Con 30 o más participantes no existe bonificación por puestos vacantes. Si no hay participantes, no se asigna ningún premio.
 
El cálculo de cada cuota se redondea hacia abajo a la unidad mínima de WLD. Los residuos indivisibles que resulten de las divisiones permanecen contabilizados en el vault; el importe correspondiente a posiciones vacantes no permanece retenido cuando hay participantes efectivos.

## 5. Ranking LIVE en la web

La tabla pública muestra el top 30 durante la temporada, no solo al cierre. La web consulta RankingEngine.topEntries(30) cada 15 segundos. La lectura:
- No modifica el heap.
- No finaliza la temporada ni congela el ranking.
- Devuelve como máximo las 30 mejores wallets actuales.
- Mantiene el orden de puntuación; el orden de dirección dentro de empates es únicamente visual.

Objetivo de frescura: retraso aproximado no superior a un minuto. La disponibilidad efectiva depende del RPC, la inclusión de transacciones y la confirmación de bloques. El ranking LIVE es informativo durante la temporada; el resultado final y los premios se determinan con las reglas on-chain de cierre.

## 6. Feed LIVE de ataques

El mundo muestra el evento AttackResolved emitido por CombatEngine después de la ejecución confirmada. La interfaz muestra la dirección completa de atacante y defensor, nunca nombres de usuario.

Formato:
- atacante 0x... atacó a defensor 0x... y robó 0.25 CLY
- atacante 0x... atacó a defensor 0x... y falló.

El valor robado proviene de stolenAmount del evento. Un ataque sin botín se muestra como fallo. No se publican solicitudes pendientes, resultados simulados ni datos de perfil.

## 7. Estado contractual y riesgos pendientes

- RankingEngine mantiene un heap máximo indexado y expone una vista acotada topEntries para el ranking LIVE.
- PrizeVault fija los premios tras el cierre, aplica la tabla exacta, agrupa por puntuación y redistribuye equitativamente entre todos los participantes los porcentajes de las posiciones vacantes cuando hay menos de 30.
- RankingEngine.finalize() procesa un lote de hasta 100 entradas. continueFinalization(maxEntries) permite avanzar el cierre en llamadas sucesivas, incluyendo a todos los jugadores empatados en el puesto de corte. No existe un máximo de wallets.
- PrizeVault.finalizeSeason() avanza un lote por llamada. processSeasonFinalization(seasonId, maxSteps) permite seleccionar entre 1 y 100 pasos. El contrato descubre cada grupo de puntuación y asigna los premios a sus integrantes por lotes; no procesa un empate entero en una única transacción.
- Los reclamos permanecen bloqueados hasta que seasonFinalized(seasonId) sea true. El evento SeasonFinalizationProgress informa el avance y SeasonPrizesFinalized marca el fin del proceso.
- La suite incluye pruebas de redistribución de puestos vacantes con 1 y 20 participantes, además de una prueba con 205 wallets empatadas más allá de las 30 posiciones premiadas. Los empates se reparten igualitariamente y los procesos permanecen acotados por lotes.

**Pendiente antes de producción:** validar límites de gas y rendimiento de estos lotes en World Chain, ampliar pruebas con empates más grandes y completar revisión independiente/auditoría. No introducir un máximo arbitrario de wallets ni desplegar producción antes de esas verificaciones.

## 8. Transparencia y fondos no reclamados

La web debe permitir consultar:
- Pozo WLD de la temporada.
- Tabla aprobada y reglas de empate.
- Ranking LIVE y ranking final.
- Premios asignados, reclamados y pendientes cuando el vault los publique.

La política de plazo y destino de premios no reclamados requiere cierre económico antes de producción. No se debe crear una función administrativa de extracción del pozo ni redirigir premios a otra temporada sin una regla aprobada.
