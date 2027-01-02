# Reglas para jugadores — WORLD COLONIES

Estas son las reglas vigentes de la candidata de contratos. Los parámetros económicos que figuran como provisionales deben confirmarse antes de habilitar Mainnet.

## 1. Temporadas

- Cada temporada tiene un token ERC-20 propio.
- La administración decide al crear cada temporada su duración, la duración de la preventa y los precios; no hay valores predeterminados. La interfaz gráfica muestra los períodos y precios configurados y publicados para esa temporada.
- Hay tres fases de igual duración: **Producción**, **Producción y ataques**, y **Guerra total**.
- Los ataques están habilitados en las fases 2 y 3.
- Las rondas de combate son fijas y comienzan a las **22:00, 04:00, 10:00 y 16:00**, hora de Argentina (UTC−3).
- La preventa y el ciclo de temporada avanzan automáticamente una vez configurados y lanzados. El sistema abre las ventas al cumplirse los prerrequisitos y el calendario on-chain; no hace falta que la administración abra manualmente cada venta. Las ventas de parcelas permanecen abiertas hasta el segundo exacto del snapshot final. La venta de avatares se abre automáticamente al comenzar la fase 2 y el administrador puede pausar o reanudar el módulo.
- Las temporadas no se superponen. La siguiente se habilita después del cierre, liquidación y finalización de premios de la anterior.

## 2. Parcelas y avatares

- Hay 18.000 parcelas: IDs 1–16.500 destinados a venta e IDs 16.501–18.000 reservados para premios especiales.
- El precio de las parcelas es el publicado para esa temporada en la interfaz gráfica; se configura al crearla y queda congelado al comenzar. Las parcelas y los avatares son NFT soulbound: no se pueden transferir.
- La compra agrupada de parcelas se realiza en una sola transacción atómica. El contrato elige internamente IDs disponibles de forma determinista; no promete aleatoriedad ni parcelas contiguas.
- La compra agrupada permite adquirir de 1 a 100 parcelas en una sola operación atómica; el contrato asigna los IDs disponibles y cobra el total en esa misma operación.
- Cada avatar comprado habilita un intento de ataque por ronda de seis horas. Comprar otro avatar agrega otro intento por ronda; no significa que el mismo avatar se recompre cada seis horas.

## 3. Producción y mejoras

- Todas las parcelas comienzan en nivel 1.
- Producción base por hora: nivel 1 = 1 token de temporada; cada nivel duplica la producción hasta nivel 10 = 512 token de temporada/h.
- La especialización minera agrega 2,5 puntos porcentuales por nivel, hasta +25% en nivel 10.
- La especialización defensiva agrega 1 punto porcentual de defensa por nivel, hasta +10% en nivel 10 y 110% de defensa total.
- Al mejorar de nivel 1 a 2 se elige una especialización: ninguna, minera o defensiva. No se puede cambiar durante la temporada.
- Costos comunes para subir L1→L10: 10, 20, 40, 80, 160, 320, 640, 1.280 y 2.560 token de temporada.
- Las parcelas mineras y defensivas pagan un recargo de 25% en cada mejora. El recargo no se capitaliza ni se acumula.
- Cada parcela tiene su propio calendario de progresión. La primera mejora (L1→L2) puede ejecutarse **inmediatamente al inicio oficial de la temporada**, si el jugador tiene token de temporada suficiente. Las ocho mejoras restantes requieren un cooldown individual de **6 horas** entre mejoras consecutivas; el nivel 10 se alcanza como mínimo a las **48 horas desde el inicio oficial de la temporada**. La preventa es exclusivamente comercial: no se puede producir ni mejorar y ningún tiempo de preventa cuenta para los cooldowns. No se puede acelerar pagando más token de temporada. Este cooldown es independiente del intervalo de 3 horas entre reclamos de producción.

## 4. Reclamar producción

- Cada parcela tiene un cooldown de claim independiente de 3 horas. El primer reclamo se habilita 3 horas después de acuñar esa parcela; los siguientes, 3 horas después de su último claim exitoso.
- Se puede reclamar una parcela, todas las parcelas que ya sean elegibles (saltando las que sigan en cooldown) o un lote elegido de 1–100 parcelas elegibles en una sola transacción. El cooldown de una parcela no bloquea las demás.
- Se permiten reclamos normales en las fases 1 y 2. Durante Guerra total se pausan.
- Al cerrar la temporada, el contrato liquida toda la producción pendiente hasta el segundo exacto de cierre, incluida la fracción final.
- **Solo se puede robar el token de temporada que sigue acumulado en la parcela y no fue reclamado.** El token de temporada reclamado y enviado a la billetera queda fuera del alcance de los ataques.

## 5. Ataque y defensa

- Cada avatar proporciona un intento por ronda fija de seis horas.
- Un mismo jugador puede atacar una parcela objetivo una sola vez por ronda. Otros jugadores sí pueden atacar ese mismo objetivo en la misma ronda.
- Se puede combatir aunque no se posean parcelas.
- El token de temporada disponible en la billetera se divide equitativamente entre todos los avatares del atacante. No se bloquea ni se quema por atacar.
- La defensa se calcula automáticamente según nivel y especialización. No se asigna ni consume token de temporada para defender.
- El empate favorece al defensor.
- Umbrales de ataque por avatar:

| Fuerza | token de temporada por avatar |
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

- `P`: token de temporada acumulado sin reclamar.
- `A`: fuerza total de ataque, incluido el potenciador.
- `D`: defensa total de la parcela.
- Si A ≤ D, el robo es cero.
- El robo individual no supera el 50% del saldo pendiente. Ese límite es por ataque; varios atacantes pueden robar secuencialmente sobre el saldo que va quedando.
- El botín se descuenta de la producción pendiente del propietario y se acredita al atacante como token de temporada en la misma operación; la producción no se duplica ni queda disponible para reclamar por el propietario.

## 7. Escudos y potenciadores

- **Escudo:** precio configurado y publicado para esa temporada. Solo puede activarse desde la fase 2, cuando comienza el combate. Una activación protege una parcela durante 3 horas. Máximo dos activaciones por parcela y día calendario de Argentina.
- **Potenciador de ataque:** precio configurado y publicado para esa temporada. Cada unidad se consume al ejecutar un ataque de un solo avatar y suma 25 puntos porcentuales a ese ataque; no se reutiliza con otros avatares.
- Todos los ingresos de la DApp —parcelas, avatares, escudos, potenciadores y cualquier otra venta— siguen una única distribución: 72,5% pozo de premios, 12,5% desarrollo y operación (incluido el gas de la DApp), 10% creador y 5% liquidez.

## 8. Puntuación y premios

- La producción efectivamente reclamada y los robos válidos con botín positivo generan puntos de ranking.
- Comprar token de temporada o recibirlo por una transferencia no genera puntos. Vender, transferir o gastar token de temporada tampoco reduce la puntuación histórica. Las transferencias ERC-20 permanecen habilitadas después del cierre.
- La puntuación final se calcula mediante un indexador externo y se fija con una raíz Merkle.
- Para cobrar, el ganador debe poseer al menos una parcela comprada durante esa temporada y disponer de token de temporada suficiente para quemar exactamente el importe de su puntuación final (18 decimales). No necesita conservar un saldo elegible del snapshot ni mantener los tokens originales: puede reunir token de temporada después. La quema y el pago WLD ocurren en la misma transacción.
- La raíz publicada se somete a las tres verificaciones administrativas independientes. No existe una espera ni un período de revisión obligatorio de 24 horas.
- Hay hasta 100 posiciones premiadas. Si hay menos de 100 ganadores, los pesos de las posiciones ocupadas se normalizan para distribuir el pozo completo; el residuo indivisible se asigna a los puestos superiores.
- El plazo para reclamar es de 30 días desde la activación manual de los claims por la administración, una vez aprobadas las tres verificaciones. Después, los premios no reclamados y cualquier importe vacante se asignan a administración.
- La distribución completa de 100 posiciones está publicada en [Pozo de premios y ranking](PRIZE_POOL_AND_RANKING.md).

## 9. Ingresos de las ventas

La distribución contractual única se aplica a todos los ingresos de la DApp: parcelas, avatares, escudos, potenciadores y cualquier otra venta. En la presentación pública se muestra el **72,5%** destinado al pozo de premios y el **27,5% restante** agregado a otros conceptos del proyecto, sin desglosar los destinos internos.

## 10. World ID

World ID es opcional y solo verifica humanidad. Tenerlo o no tenerlo no modifica la economía, la producción, el combate, la elegibilidad, el ranking ni los premios.
