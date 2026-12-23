# Economía de parcelas, pozo de premios y ranking — WORLD COLONIES

**Estado:** el reparto de ventas 70/20/10 está acordado. El ranking vigente tiene 30 puestos. La tabla aprobada suma exactamente el 100% del pozo y los empates agrupan los premios de los puestos ocupados y los dividen por igual entre todos los jugadores empatados. La tabla histórica top 20 quedó retirada y no debe utilizarse. Los premios no reclamados y la financiación de temporadas posteriores al agotamiento de las 18.000 parcelas deben verificarse antes de producción. Los contratos no están desplegados ni auditados.



## Tabla aprobada de premios y regla de empates

La tabla de 30 puestos se expresa en puntos básicos (BPS), sobre un total de 10.000:

| Puesto | Premio por puesto | BPS |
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

**Regla de empate:** se suman los porcentajes de todos los puestos que ocuparía el grupo empatado y el total se divide en partes iguales entre todos sus integrantes. Por ejemplo, empate en 2.º–3.º: (15% + 10%) / 2 = 12,5% para cada jugador. No se usa la dirección de wallet ni otro criterio técnico para alterar el premio individual.

Si el empate alcanza el puesto 30, todos los jugadores con esa misma puntuación se incluyen en el grupo, incluso si el número total de ganadores supera 30. El grupo comparte únicamente los porcentajes de las posiciones premiadas que ocupa. Los redondeos se hacen hacia abajo a la unidad mínima de WLD; cualquier residuo indivisible permanece contabilizado en el vault.

**Consideración de escalabilidad pendiente antes de producción:** la implementación actual materializa todos los integrantes del empate del corte en una única finalización y PrizeVault procesa los grupos en esa misma transacción. Como no existe un máximo de wallets, un empate masivo podría superar el límite de gas de una transacción. Antes de desplegar se debe convertir esta fase en finalización/reparto paginado o en cálculo de premios reclamable por grupo, sin imponer un máximo arbitrario de jugadores.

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

## 4. Distribución del pozo por posición — 30 puestos

El acuerdo funcional vigente establece **30 puestos premiados** y una distribución proporcional del pozo entre las posiciones. La tabla anterior de 20 puestos que aparece en el historial de este documento está obsoleta y **no debe utilizarse** para configurar contratos ni temporadas.

La tabla exacta de porcentajes aprobada para los 30 puestos debe transcribirse aquí desde el acuerdo funcional original antes de configurar `PrizeVault`. No se deben estimar porcentajes, extrapolar la antigua tabla de 20 ni sustituirla por una distribución nueva. El calendario on-chain debe sumar como máximo 10.000 puntos básicos y reproducir exactamente los porcentajes aprobados.

## 5. Empates y elegibilidad

- El saldo elegible se expresa en la unidad mínima del token, sin redondeos visuales para decidir posiciones.
- La regla económica de empates ya está acordada para WORLD COLONIES. El orden por dirección ascendente que utiliza el heap es solo técnico y no puede reemplazar la regla económica aprobada. La implementación de PrizeVault debe reflejar exactamente el acuerdo, sin crear un desempate alternativo.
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
- Número de posiciones premiadas: 30 (acordado).
- Tabla proporcional exacta para los 30 puestos: transcribir desde el acuerdo funcional al calendario versionado.
- Aplicación on-chain de la regla de empates ya acordada.
- Tratamiento de posiciones vacantes y premios no reclamados: verificar contra el acuerdo funcional antes de activar una temporada.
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

Antes de habilitar ventas de cada temporada se debe configurar su RankingEngine y calendario de premios. La tabla de 30 puestos y la regla de empates ya están acordadas funcionalmente; deben transcribirse sin cambios antes de fijar el calendario on-chain.
