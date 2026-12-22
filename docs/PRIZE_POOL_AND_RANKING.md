# Economía de parcelas, pozo de premios y ranking — WORLD COLONIES

**Estado:** el reparto de ventas 70/20/10 es el criterio acordado del diseño. La tabla top 20, empates y premios no reclamados siguen pendientes. La venta enruta el 70% a la temporada actual o próxima mientras queden parcelas; el fondo de premios de temporadas posteriores al agotamiento de las 18.000 parcelas todavía requiere una fuente de financiación aprobada. Los contratos iniciales existen, pero no están desplegados ni auditados.

## 1. Origen de los fondos

Las parcelas se venden por WLD real en World Chain. Cada pago confirmado se contabiliza en el contrato de venta y se distribuye entre tres destinos separados:

- **Pozo de premios de la temporada:** reserva destinada exclusivamente a los premios del ranking.
- **Desarrollo y operación:** fondos destinados a evolución del juego, seguridad, infraestructura, marketing y atención.
- **Participación del creador:** remuneración explícita del creador, separada de los gastos y del fondo operativo.

No se debe financiar el pozo con tokens de temporada recién emitidos ni confundirlo con la liquidez de Uniswap.

### Reparto definido de cada venta

| Destino | Porcentaje definido |
|---|---:|
| Pozo de premios | 70% |
| Desarrollo y operación | 20% |
| Participación del creador | 10% |
| **Total** | **100%** |

Ejemplo: por cada 100 WLD recibidos por venta de parcelas, 70 WLD se asignan al pozo de premios de esa temporada, 20 WLD al fondo de desarrollo y operación, y 10 WLD a la participación del creador.

El reparto se ejecuta automáticamente en el contrato de venta, sin depender de una transferencia manual posterior. Los tres destinos deben quedar en contratos o tesorerías separados, con movimientos verificables. El porcentaje del creador no se registra como gasto de desarrollo.

## 2. Formación del pozo

- Cada venta de parcela durante una temporada aumenta el pozo de premios de esa temporada en el porcentaje establecido.
- El pozo se denomina y conserva en WLD real.
- Las devoluciones, cancelaciones o ventas revertidas no se contabilizan como ingresos.
- Si existen ventas primarias después del cierre o ventas extraordinarias, su tratamiento debe estar definido antes de habilitarlas.
- El pozo no se usa para aportar liquidez, pagar gastos de desarrollo ni financiar premios de otras temporadas, salvo que una regla pública futura lo autorice.
- El fondo de desarrollo tampoco se contabiliza como pozo de premios.

### Administración del fondo de desarrollo y operación

El 20% asignado a desarrollo y operación queda bajo administración del proyecto. La planificación detallada de sus usos y gastos es interna y no forma parte de la información pública del juego.

La asignación se mantiene separada del pozo de premios y de la participación del creador. Esta separación impide que los fondos reservados para premios se confundan con recursos operativos. La participación del creador (10%) constituye un destino independiente y no se contabiliza como gasto de desarrollo.

## 3. Ranking de temporada

El ranking se determina mediante la instantánea on-chain en el segundo exacto de finalización de la temporada.

La puntuación de cada jugador es el saldo elegible del token de esa temporada que continúa en su wallet en el instante de cierre:

- Cuenta la producción de sus parcelas que haya sido retirada y permanezca en su wallet.
- Cuentan los tokens robados válidamente y conservados en su wallet.
- No cuentan los tokens comprados en Uniswap.
- No cuentan tokens recibidos por transferencias ERC-20 ordinarias: el receptor obtiene los tokens, pero no su elegibilidad ni puntos para el ranking.
- Cuando una wallet realiza una transferencia ordinaria, el contrato consume primero su saldo elegible por el importe transferido. La elegibilidad consumida se pierde y no puede recuperarse reenviando los tokens a otra wallet.
- Vender tokens elegibles o utilizarlos en un swap reduce primero el saldo elegible del emisor y, por tanto, su puntuación.
- Excepción única: un robo exitoso liquidado por el módulo autorizado del juego transfiere al atacante la elegibilidad de los tokens robados y descuenta exactamente la misma cantidad al defensor.
- Los tokens que sigan acumulados dentro de una parcela y no hayan sido reclamados antes del cierre no forman parte del holding elegible de la wallet para el ranking. El contrato permite liquidarlos después, pero esos créditos posteriores al cierre no modifican la clasificación.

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
- El prototipo técnico actual ordena empates por dirección ascendente de wallet para obtener un orden determinista. No está aprobado como regla pública de premios. Debe decidirse si se mantiene ese criterio o si se comparten entre empatados los premios de las posiciones que ocupan.
- Una wallet sin saldo elegible al cierre no participa del ranking.
- Las reglas de identidad, wallets múltiples, contratos inteligentes y recuperación de acceso deben definirse para evitar duplicación o exclusión arbitraria de jugadores.
- La elegibilidad para premios debe quedar registrada en el snapshot; no puede alterarse por transferencias posteriores.
- Las transferencias ordinarias nunca trasladan elegibilidad. Solo los robos exitosos autorizados por el juego pueden moverla entre jugadores, con débito y crédito por el mismo importe.

## 6. Verificación de premios y asignaciones

La información pública debe permitir verificar las reglas económicas y los movimientos on-chain relevantes para el pozo de premios:

- Porcentajes de cada venta asignados a premios, desarrollo y operación, y participación del creador.
- Saldo disponible del pozo de cada temporada.
- Instantánea final, puntuación y posición de cada jugador premiado.
- Porcentaje y cantidad de WLD asignados a cada puesto.
- Premios reclamados y pendientes.

La publicación de esta información no implica publicar presupuestos internos, categorías de gasto, comprobantes ni el detalle de la administración del fondo de desarrollo. El contrato de venta debe emitir eventos separados para la compra y la asignación a cada destino. Los contratos de premios deben permitir reclamar lo asignado sin que una misma posición cobre dos veces.

## 7. Separación respecto de Uniswap

La economía contiene tres circuitos distintos:

1. **Venta de parcelas:** recibe WLD y divide cada pago entre pozo, desarrollo/operación y participación del creador según la proporción publicada.
2. **Mercado del token de temporada:** pool del token de la temporada/WLD en Uniswap (el símbolo definitivo del token se define por temporada); las comisiones corresponden a los proveedores de liquidez según el tipo de pool.
3. **Pozo de premios:** conserva WLD reservado para distribuir a los ganadores del ranking.

La tesorería puede mantener una posición de liquidez propia, pero no debe retirar fondos del pozo ni presentar las comisiones del pool como parte del porcentaje de premios.

## 8. Parámetros que requieren aprobación antes del despliegue o de iniciar una temporada

- Reparto de ventas definido: 70% premios / 20% desarrollo y operación / 10% participación del creador.
- Administración y uso del fondo de desarrollo y operación: planificación interna del proyecto; no se publica un desglose de gastos.
- Número de posiciones premiadas: propuesta 20.
- Tabla de porcentajes por puesto.
- Tratamiento de posiciones vacantes.
- Regla de desempate.
- Si se permite reclamar premios durante un plazo y qué ocurre con los no reclamados.
- Si el precio de las parcelas es fijo, escalonado o variable.
- Si todas las parcelas cuestan lo mismo y si habrá fases de venta.
- Qué ocurre con el pozo si no se venden todas las parcelas o si una temporada se cancela.
- Custodia y administración interna del fondo de desarrollo.

Ningún porcentaje debe modificarse una vez iniciada la venta de una temporada. Los parámetros económicos se publican y quedan fijados antes de la primera compra.


## 9. Estado contractual inicial

- `SeasonalLandSale` distribuye cada compra 70/20/10 en una sola transacción y registra el 70% en `PrizeVault`.
- La venta consulta SeasonManager en cada compra y enruta el 70% a la temporada actual o a la próxima temporada programada. Si no existe una temporada con PrizeVault listo, la compra se revierte antes de cobrar. Esta ruta solo genera fondos mientras queden parcelas del inventario inicial por vender; las temporadas posteriores al sellout necesitan una fuente adicional de premios aún no definida.
- `PrizeVault` conserva WLD, configura un ranking y una tabla de porcentajes por temporada, fija los importes tras el cierre y permite un único reclamo por ganador.
- No hay función administrativa para retirar el pozo. Las posiciones vacantes y montos no asignados permanecen en el contrato.

Antes de habilitar ventas de cada temporada se debe configurar su RankingEngine y calendario de premios. La tabla de premios y la regla de empates deben aprobarse antes de fijar el calendario on-chain.
