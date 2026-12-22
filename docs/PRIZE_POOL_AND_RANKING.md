# Economía de parcelas, pozo de premios y ranking — WORLD COLONIES

**Estado:** propuesta económica inicial para simulación. Los porcentajes de este documento son parámetros sugeridos, no reglas aprobadas ni contratos desplegados.

## 1. Origen de los fondos

Las parcelas se venden por WLD real en World Chain. Cada pago confirmado se contabiliza en el contrato de venta y se distribuye entre dos destinos separados:

- **Pozo de premios de la temporada:** reserva destinada exclusivamente a los premios del ranking.
- **Desarrollo del proyecto:** fondos destinados a desarrollo, infraestructura, mantenimiento, seguridad, auditorías y operación.

No se debe financiar el pozo con tokens de temporada recién emitidos ni confundirlo con la liquidez de Uniswap.

### Reparto propuesto de cada venta

| Destino | Porcentaje propuesto |
|---|---:|
| Pozo de premios | 60% |
| Desarrollo | 40% |
| **Total** | **100%** |

Ejemplo: por cada 100 WLD recibidos por venta de parcelas, 60 WLD se asignan al pozo de premios de esa temporada y 40 WLD al fondo de desarrollo.

El reparto se ejecuta automáticamente en el contrato de venta, sin depender de una transferencia manual posterior. Los fondos deben quedar en contratos o tesorerías separadas, con movimientos verificables.

## 2. Formación del pozo

- Cada venta de parcela durante una temporada aumenta el pozo de premios de esa temporada en el porcentaje establecido.
- El pozo se denomina y conserva en WLD real.
- Las devoluciones, cancelaciones o ventas revertidas no se contabilizan como ingresos.
- Si existen ventas primarias después del cierre o ventas extraordinarias, su tratamiento debe estar definido antes de habilitarlas.
- El pozo no se usa para aportar liquidez, pagar gastos de desarrollo ni financiar premios de otras temporadas, salvo que una regla pública futura lo autorice.
- El fondo de desarrollo tampoco se contabiliza como pozo de premios.

## 3. Ranking de temporada

El ranking se determina mediante la instantánea on-chain en el segundo exacto de finalización de la temporada.

La puntuación de cada jugador es el saldo elegible del token de esa temporada que continúa en su wallet en el instante de cierre:

- Cuenta la producción de sus parcelas que haya sido retirada y permanezca en su wallet.
- Cuentan los tokens robados válidamente y conservados en su wallet.
- No cuentan los tokens comprados en Uniswap.
- No cuentan tokens recibidos por transferencias externas.
- Vender tokens elegibles reduce el saldo elegible conservado y la puntuación.
- Los tokens que sigan acumulados dentro de una parcela y no hayan sido retirados antes del cierre no forman parte del holding de la wallet para el ranking, salvo que el diseño final permita liquidarlos automáticamente en el snapshot sin alterar el instante de corte.

El ranking se ordena de mayor a menor saldo elegible. La instantánea y sus reglas deben ser verificables y no modificables por administradores después del cierre.

## 4. Distribución propuesta del pozo por posición

Propuesta inicial: premiar a los **20 primeros puestos**. Los porcentajes se aplican al total del pozo de premios de la temporada, no al total de ventas.

| Posición | Porcentaje del pozo |
|---:|---:|
| 1.º | 25% |
| 2.º | 15% |
| 3.º | 10% |
| 4.º | 8% |
| 5.º | 7% |
| 6.º | 6% |
| 7.º | 5% |
| 8.º | 4% |
| 9.º | 3% |
| 10.º | 2% |
| 11.º al 20.º | 1,5% cada uno |
| **Total** | **100%** |

Si no existen 20 jugadores elegibles, los porcentajes correspondientes a posiciones vacantes permanecen sin reclamar en el contrato del pozo. No se redistribuyen automáticamente hasta que exista una regla expresa aprobada antes de la temporada.

### Ejemplo ilustrativo

Con un pozo de 10.000 WLD:
- 1.º: 2.500 WLD.
- 2.º: 1.500 WLD.
- 3.º: 1.000 WLD.
- 4.º: 800 WLD.
- 5.º: 700 WLD.
- 6.º: 600 WLD.
- 7.º: 500 WLD.
- 8.º: 400 WLD.
- 9.º: 300 WLD.
- 10.º: 200 WLD.
- Cada puesto del 11.º al 20.º: 150 WLD.

## 5. Empates y elegibilidad

- El saldo elegible se expresa en la unidad mínima del token, sin redondeos visuales para decidir posiciones.
- El criterio de desempate debe fijarse antes de abrir la temporada. Propuesta a evaluar: compartir entre los empatados la suma de los premios de las posiciones que ocupan, y dejar vacantes las posiciones siguientes.
- Una wallet sin saldo elegible al cierre no participa del ranking.
- Las reglas de identidad, wallets múltiples, contratos inteligentes y recuperación de acceso deben definirse para evitar duplicación o exclusión arbitraria de jugadores.
- La elegibilidad para premios debe quedar registrada en el snapshot; no puede alterarse por transferencias posteriores.

## 6. Contabilidad transparente

El sistema debe publicar y permitir verificar:

- Total de WLD recaudado por ventas de parcelas.
- WLD asignado al pozo y al desarrollo.
- Saldo disponible del pozo de cada temporada.
- Instantánea final, puntuación y posición de cada jugador premiado.
- Porcentaje y cantidad de WLD asignados a cada puesto.
- Premios reclamados y pendientes.
- Movimientos del fondo de desarrollo, con tesorería identificable y política de uso pública.

El contrato de venta debe emitir eventos separados para la compra, la asignación al pozo y la asignación a desarrollo. Los contratos de premios deben permitir reclamar lo asignado sin que una misma posición cobre dos veces.

## 7. Separación respecto de Uniswap

La economía contiene tres circuitos distintos:

1. **Venta de parcelas:** recibe WLD y divide cada pago entre pozo y desarrollo según la proporción publicada.
2. **Mercado del token de temporada:** pool CLY/Sx-WLD en Uniswap (el símbolo definitivo del token se define por temporada); las comisiones corresponden a los proveedores de liquidez según el tipo de pool.
3. **Pozo de premios:** conserva WLD reservado para distribuir a los ganadores del ranking.

La tesorería puede mantener una posición de liquidez propia, pero no debe retirar fondos del pozo ni presentar las comisiones del pool como parte del porcentaje de premios.

## 8. Parámetros que requieren aprobación antes de programar

- Reparto de ventas: propuesta 60% premios / 40% desarrollo.
- Número de posiciones premiadas: propuesta 20.
- Tabla de porcentajes por puesto.
- Tratamiento de posiciones vacantes.
- Regla de desempate.
- Si se permite reclamar premios durante un plazo y qué ocurre con los no reclamados.
- Si el precio de las parcelas es fijo, escalonado o variable.
- Si todas las parcelas cuestan lo mismo y si habrá fases de venta.
- Qué ocurre con el pozo si no se venden todas las parcelas o si una temporada se cancela.
- Custodia, gobernanza y límites de gasto del fondo de desarrollo.

Ningún porcentaje debe modificarse una vez iniciada la venta de una temporada. Los parámetros económicos se publican y quedan fijados antes de la primera compra.
