# Economía de parcelas, pozo de premios y ranking — WORLD COLONIES

**Reglas aprobadas:** 70/20/10 en la venta de parcelas; ranking top 30; reparto porcentual definitivo; desempates compartiendo las posiciones afectadas; plazo de reclamo de 30 días corridos desde el cierre real de temporada. Los contratos están en desarrollo y no están desplegados ni auditados.

## 1. Origen y distribución de fondos

Las parcelas se compran con WLD real en World Chain. Cada compra se distribuye automáticamente en una sola transacción:

| Destino | Porcentaje |
|---|---:|
| Pozo de premios de la temporada | 70% |
| Desarrollo y operación | 20% |
| Participación del creador | 10% |
| **Total** | **100%** |

Los tres destinos se contabilizan por separado. El pozo no se usa para liquidez, desarrollo ni premios de otras temporadas. El fondo de operación y la participación del creador no se mezclan con el pozo.

Precio de diseño por parcela: 1 WLD. Inventario inicial: 16.500 parcelas para venta y 1.500 reservadas para recompensas especiales, sobre 18.000 parcelas totales por temporada.

## 2. Ranking y saldo elegible

El ranking se calcula por wallet a partir del saldo elegible de la temporada al cierre:
- Producción propia liquidada.
- Producción pendiente neta liquidada automáticamente al cierre, descontando los robos.
- Botines válidos recibidos por ataques exitosos.

No generan elegibilidad:
- Compras de tokens en Uniswap.
- Transferencias ERC-20 ordinarias.
- Tokens recibidos por transferencia ordinaria desde otra wallet.

En una transferencia ordinaria, el emisor pierde elegibilidad por la parte elegible transferida y el receptor recibe tokens no elegibles. Gastos definitivos consumen primero saldo no elegible disponible y después saldo elegible desbloqueado. Los tokens bloqueados para ataque o defensa siguen contando para el ranking y no cambian su elegibilidad.

Un robo válido es la única transferencia entre jugadores que mueve elegibilidad: el atacante recibe como elegible exactamente el importe robado y el defensor pierde esa misma cantidad. No se crea suministro ni elegibilidad neta.

El ranking se congela al timestamp de cierre. Las operaciones posteriores no alteran la instantánea histórica.

## 3. Tabla definitiva de premios — top 30

Los porcentajes se aplican al pozo de premios total de la temporada:

| Puesto | Porcentaje del pozo |
|---:|---:|
| 1.º | 20% |
| 2.º | 15% |
| 3.º | 10% |
| 4.º | 8% |
| 5.º | 7% |
| 6.º | 6% |
| 7.º | 5% |
| 8.º | 4% |
| 9.º | 3% |
| 10.º | 2% |
| 11.º–20.º | 1,5% cada uno |
| 21.º–30.º | 0,5% cada uno |
| **Total** | **100%** |

### Empates

- Los jugadores con el mismo saldo elegible comparten la posición.
- Se suman los porcentajes de premio de todas las posiciones que ocuparía el grupo empatado y se dividen en partes iguales.
- El siguiente jugador ocupa la posición posterior al grupo empatado.
- En el límite del top 30, solo se comparten los porcentajes correspondientes a posiciones que estén dentro de los 30 puestos; no se agregan porcentajes externos.

### Pocos participantes y posiciones vacantes

Solo las wallets elegibles participan. Los premios de posiciones vacantes no se redistribuyen automáticamente. Permanecen reservados durante 30 días desde el cierre real de temporada; vencido ese plazo, el administrador puede disponer de ellos según las reglas on-chain.

## 4. Reclamo y vencimiento

- Cada ganador reclama desde su propia wallet.
- El premio se envía directamente a la wallet ganadora.
- El plazo es de 30 días corridos desde el instante real de cierre de temporada, no desde la fecha en que se ejecute la liquidación final o se materialice el ranking.
- El plazo corre en tiempo real y no se congela durante pausas de emergencia.
- Una vez vencido el plazo, el ganador pierde el derecho de reclamo y el administrador puede disponer de los premios no reclamados.
- El premio no pasa al siguiente jugador.
- El administrador no puede retirar ni disponer de los premios antes de vencer el plazo.

## 5. Separación de Uniswap

1. La venta primaria de parcelas recibe WLD y distribuye el pago 70/20/10.
2. El mercado del token de temporada/WLD en Uniswap es independiente. Comprar tokens no genera elegibilidad.
3. El pozo de premios conserva exclusivamente WLD reservado para los ganadores.

La tesorería puede aportar liquidez propia, pero la liquidez y sus comisiones no se presentan como parte del pozo.

## 6. Estado contractual

- SeasonalLandSale distribuye cada compra 70/20/10 y registra el depósito del pozo.
- PrizeVault conserva WLD, configura el ranking y la tabla de premios, fija importes tras el cierre y permite un único reclamo por ganador.
- RankingEngine mantiene las puntuaciones elegibles y materializa hasta 30 ganadores después de que toda la producción pendiente se haya liquidado por lotes.
- La liquidación final de producción puede ejecutarse por cualquier cuenta en lotes; el ranking no finaliza hasta que todas las parcelas acuñadas estén finalizadas.
- No hay contratos estacionales desplegados ni auditados. La implementación debe superar CI, pruebas de invariantes/estrés, auditoría y despliegue de prueba antes de habilitar ventas o premios.
