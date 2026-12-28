# Reglas para jugadores — WORLD COLONIES

Estas son las reglas vigentes de la candidata de contratos. Los parámetros económicos que figuran como provisionales deben confirmarse antes de habilitar Mainnet.

## 1. Temporadas

- Cada temporada tiene un token ERC-20 propio.
- La duración se configura al crearla; el valor predeterminado es 15 días.
- Hay tres fases de igual duración: **Producción**, **Producción y ataques**, y **Guerra total**.
- Los ataques están habilitados en las fases 2 y 3.
- Las rondas de combate son fijas y comienzan a las **22:00, 04:00, 10:00 y 16:00**, hora de Argentina (UTC−3).
- Las ventas de parcelas pueden permanecer abiertas durante toda la temporada. La venta de avatares se abre automáticamente al comenzar la fase 2 y el administrador puede pausar o reanudar el módulo.
- Las temporadas no se superponen. La siguiente se habilita después del cierre, liquidación y finalización de premios de la anterior.

## 2. Parcelas y avatares

- Hay 18.000 parcelas: IDs 1–16.500 destinados a venta e IDs 16.501–18.000 reservados para premios especiales.
- Cada parcela cuesta 1 WLD. Las parcelas y los avatares son NFT soulbound: no se pueden transferir.
- La compra agrupada de parcelas se realiza en una sola transacción atómica. El contrato elige internamente IDs disponibles de forma determinista; no promete aleatoriedad ni parcelas contiguas.
- El contrato admite hasta 100 parcelas por operación; la interfaz procesa lotes de hasta 25 para respetar los límites de World App.
- Cada avatar comprado habilita un intento de ataque por ronda de seis horas. Comprar otro avatar agrega otro intento por ronda; no significa que el mismo avatar se recompre cada seis horas.

## 3. Producción y mejoras

- Todas las parcelas comienzan en nivel 1.
- Producción base por hora: nivel 1 = 1 CLY; cada nivel duplica la producción hasta nivel 10 = 512 CLY/h.
- La especialización minera agrega 2,5 puntos porcentuales por nivel, hasta +25% en nivel 10.
- La especialización defensiva agrega 1 punto porcentual de defensa por nivel, hasta +10% en nivel 10 y 110% de defensa total.
- Al mejorar de nivel 1 a 2 se elige una especialización: ninguna, minera o defensiva. No se puede cambiar durante la temporada.
- Costos comunes para subir L1→L10: 10, 20, 40, 80, 160, 320, 640, 1.280 y 2.560 CLY.
- Las parcelas mineras y defensivas pagan un recargo de 25% en cada mejora. El recargo no se capitaliza ni se acumula.

## 4. Reclamar producción

- El jugador reclama la producción pendiente de todas sus parcelas en una sola transacción.
- Hay un intervalo de 3 horas entre reclamos. El primer reclamo se habilita 3 horas después de acuñar la primera parcela del jugador.
- Se permiten reclamos normales en las fases 1 y 2. Durante Guerra total se pausan.
- Al cerrar la temporada, el contrato liquida toda la producción pendiente hasta el segundo exacto de cierre, incluida la fracción final.
- **Solo se puede robar el CLY que sigue acumulado en la parcela y no fue reclamado.** El CLY reclamado y enviado a la billetera queda fuera del alcance de los ataques.

## 5. Ataque y defensa

- Cada avatar proporciona un intento por ronda fija de seis horas.
- Un mismo jugador puede atacar una parcela objetivo una sola vez por ronda. Otros jugadores sí pueden atacar ese mismo objetivo en la misma ronda.
- Se puede combatir aunque no se posean parcelas.
- El CLY disponible en la billetera se divide equitativamente entre todos los avatares del atacante. No se bloquea ni se quema por atacar.
- La defensa se calcula automáticamente según nivel y especialización. No se asigna ni consume CLY para defender.
- El empate favorece al defensor.
- Umbrales de ataque por avatar:

| Fuerza | CLY por avatar |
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

El potenciador agrega 25 puntos porcentuales fijos a la fuerza base, no un 25% multiplicativo. La fuerza máxima con potenciador es 125%.

## 6. Cálculo del botín

El botín se calcula sobre la producción pendiente real de la parcela en el instante del ataque:

`R = P × 0,50 × ((A − D) / A)`

- `P`: CLY acumulado sin reclamar.
- `A`: fuerza total de ataque, incluido el potenciador.
- `D`: defensa total de la parcela.
- Si A ≤ D, el robo es cero.
- El robo individual no supera el 50% del saldo pendiente. Ese límite es por ataque; varios atacantes pueden robar secuencialmente sobre el saldo que va quedando.
- El robo se descuenta al propietario y se acredita al atacante en la misma operación; no se crean tokens nuevos.

## 7. Escudos y potenciadores

- **Escudo:** 0,05 WLD por unidad. Una activación protege una parcela durante 3 horas. Máximo dos activaciones por parcela y día calendario de Argentina.
- **Potenciador de ataque:** 0,05 WLD por unidad. Se consume al ejecutar el ataque y suma 25 puntos porcentuales a la fuerza base.
- Escudos y potenciadores usan el mismo reparto que parcelas y avatares: 72,5% pozo de premios, 12,5% desarrollo y operación, 10% creador y 5% tesorería de liquidez.

## 8. Elegibilidad y premios

- La producción reclamada y los robos válidos generan saldo elegible para el ranking.
- Comprar CLY o recibirlo por una transferencia ordinaria no genera elegibilidad.
- Las transferencias, ventas o gastos de saldo elegible consumen la elegibilidad del emisor. Comprar tokens después no la restaura.
- El ranking final se calcula mediante un indexador externo y se fija con una raíz Merkle.
- Para cobrar el premio, cada ganador debe conservar íntegramente y sin cambios el saldo elegible exacto registrado en el snapshot de cierre hasta el momento de reclamar. Si vende, transfiere o gasta cualquier parte, pierde la elegibilidad y no puede cobrar; las compras entrantes no la restauran. El contrato valida la prueba, quema ese saldo y paga el WLD en la misma transacción.
- La raíz tiene una ventana de revisión operativa de 24 horas. Esa revisión no es un mecanismo on-chain de fraude/desafío.
- El plazo para reclamar es de 30 días desde el cierre de la temporada. Si hay menos de 30 ganadores, se pagan únicamente las posiciones ocupadas: los porcentajes de puestos vacantes no se redistribuyen. Los importes vacantes, los premios no reclamados y los residuos indivisibles permanecen en el vault; después de los 30 días, el saldo restante se asigna a administración.
- La distribución de las 30 posiciones está publicada en [Pozo de premios y ranking](PRIZE_POOL_AND_RANKING.md).

## 9. Ingresos de las ventas

Para las ventas de parcelas y avatares, la presentación pública informa que el **72,5%** de los ingresos va al pozo de premios y que el **27,5% restante** se destina a otros conceptos del proyecto. La interfaz pública no desglosa la participación del creador. El reparto de consumibles es el mismo que el de parcelas y avatares: 72,5/12,5/10/5.

## 10. World ID

World ID es opcional y solo verifica humanidad. Tenerlo o no tenerlo no modifica la economía, la producción, el combate, la elegibilidad, el ranking ni los premios.
