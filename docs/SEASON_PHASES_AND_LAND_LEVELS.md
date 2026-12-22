# Fases de temporada y niveles de parcelas — WORLD COLONIES

**Estado:** reglas funcionales de niveles y costos fijadas e implementadas en la rama del PR #3. El modelo de defensa por parcela está documentado como provisional. Documento de diseño; no autoriza despliegue.

## 1. Calendario de temporada

Cada temporada tiene una preventa de 72 horas y una fase productiva de 336 horas. El ciclo completo desde apertura de preventa hasta cierre dura 408 horas (17 días).

| Fase | Duración | Compras | Producción | Ataques |
|---|---:|---|---|---|
| Preventa | 72 h antes del inicio | Sí, solo para esa temporada | No | No |
| Producción protegida | Primeras 168 h | No | Sí | No |
| Producción + combate | Siguientes 168 h | No | Sí | Sí |
| Cierre | Desde endTime | No | No | No |

- La temporada comienza exactamente en `startTime` y termina en `endTime = startTime + 14 days`.
- La preventa abre exactamente en `saleOpenTime = startTime - 3 days` y cierra en `startTime`.
- No se produce token durante la preventa.
- Toda parcela de la temporada produce desde `startTime`, aunque haya sido comprada antes.
- La producción continúa durante los 14 días completos, incluidos los siete días de combate.
- Los ataques solo se aceptan cuando `startTime + 7 days <= block.timestamp < endTime`.
- Al cierre se detienen producción y combate. La producción acumulada hasta el instante exacto de cierre se puede liquidar posteriormente, sin alterar el ranking histórico.
- El frontend no controla las fases: los contratos validan cada operación según el reloj de bloque.

### Calendario de temporadas consecutivas

La temporada siguiente puede abrir su preventa durante los últimos tres días de la temporada activa. Esa preventa no habilita producción ni ataques de la nueva temporada. Cada compra debe registrar inequívocamente el `seasonId` cuyo pozo recibe el 70%.

## 2. Economía independiente por temporada

Cada temporada es un universo económico separado. Al iniciar una nueva:

- Se crea un ERC-20 nuevo.
- Se crea un ranking nuevo y vacío.
- El pozo de premios empieza en cero.
- Las parcelas de esa temporada comienzan en nivel 1.
- Producción, saldos elegibles, locks, ataques, defensas, estadísticas y mejoras comienzan en cero.
- No se trasladan tokens, niveles, botines, fuerza, defensa, posiciones ni recursos de temporadas anteriores.
- El historial anterior puede consultarse, pero no concede ventajas en la temporada nueva.
- El pozo se financia únicamente con el 70% de las compras de parcelas asignadas a esa temporada. Al distribuirse los premios, el pozo queda en cero; no se arrastra remanente a la siguiente temporada.

El reparto de cada compra continúa siendo 70% premios de la temporada correspondiente, 20% desarrollo/operación y 10% creador.

## 3. Parcelas por temporada: decisión arquitectónica necesaria

El contrato actual `SeasonalLandNFT` es global, soulbound y limita el total histórico a 18.000 NFTs. Eso entra en conflicto con la regla de que cada temporada debe tener parcelas nuevas y reiniciadas: un NFT soulbound de una temporada anterior no puede reutilizarse ni reasignarse.

**Diseño requerido para respetar ambas reglas:** cada temporada debe tener su propio registro/contrato de parcelas (o un identificador compuesto `seasonId + landId`) y su propio límite de 18.000 parcelas. El NFT/registro de una temporada anterior permanece inmutable como historial; la temporada nueva crea IDs nuevos desde 1. La venta debe acuñar en el contrato de parcelas correspondiente a la temporada que está en preventa.

No se debe reutilizar ni quemar/reasignar una parcela soulbound antigua para simular un reinicio. La definición del límite total (18.000 por temporada o 18.000 para toda la vida del juego) debe reflejarse en el despliegue y la documentación; para independencia real, este diseño adopta provisionalmente 18.000 por temporada.

## 4. Niveles de parcelas

Cada parcela tiene nivel individual. En el ejemplo inicial:

| Nivel | Producción |
|---|---:|
| 1 | 1 token por hora |
| 2 | 2 tokens por hora |
| 3 | 4 tokens por hora |
| 4 | 8 tokens por hora |
| 5 | 16 tokens por hora |

- Todas las parcelas nacen en nivel 1 al acuñarse durante la preventa.
- Los niveles solo existen dentro de su temporada y no se heredan.
- Cada mejora se paga con el token ERC-20 de esa misma temporada.
- Los tokens pagados por mejoras se queman permanentemente: disminuyen el saldo ERC-20 y el total supply.
- Los costos de las transiciones 1→2, 2→3, 3→4 y 4→5 son 10, 20, 40 y 80 tokens respectivamente.
- La fórmula es costo = 10 × producción horaria del nivel actual. El nivel máximo es 5.

## 5. Contabilidad de mejora y producción

La mejora debe ser atómica y no puede recalcular producción pasada a la nueva tasa.

Flujo obligatorio de una mejora:
1. Validar que la temporada esté activa y que la parcela pertenezca a la wallet que ejecuta la operación.
2. Liquidar hasta el timestamp de la transacción la producción pendiente de esa parcela usando el nivel/tasa anterior.
3. Validar que el jugador tenga suficientes tokens disponibles y elegibles para el costo, excluyendo tokens bloqueados por ataques.
4. Quemar el costo desde el saldo del jugador y descontarlo también de su saldo elegible.
5. Incrementar el nivel de la parcela.
6. La nueva tasa se aplica únicamente desde el timestamp efectivo de la mejora.

Si cualquiera de los pasos falla, toda la transacción revierte: no se quema token ni cambia el nivel.

La producción debe calcularse por segmentos temporales entre mejoras. Ejemplo: si una parcela produce 1 token/hora y se mejora a nivel 2 a mitad de la temporada, el tiempo anterior se liquida a 1 token/hora y el tiempo posterior a 2 tokens/hora. Nunca se aplica retroactivamente el nivel nuevo.

Las fracciones horarias deben conservarse entre reclamos y cambios de nivel sin pérdida ni doble conteo. El cierre liquida proporcionalmente hasta `endTime`.

## 6. Elegibilidad, ranking y combate

- El saldo elegible es el holding competitivo utilizado por ranking, ataque y defensa, conforme a las fórmulas de combate que se aprueben.
- Una mejora consume tokens elegibles y tokens comerciales en la misma cantidad, pero nunca puede consumir tokens bloqueados.
- El consumo elegible debe reducir el checkpoint de ranking y actualizar el RankingEngine.
- Quemar tokens de mejora no concede puntos, no transfiere elegibilidad y no permite recuperar elegibilidad por otra vía.
- La quema reduce la fuerza de ataque/defensa basada en holding elegible y el puntaje de ranking del jugador.
- Los tokens de temporadas anteriores no tienen utilidad ni elegibilidad en la temporada actual.
- La mejora de nivel no debe alterar directamente el saldo elegible; aumenta únicamente la producción futura.

## 7. Distribución de responsabilidades técnicas

- Solidity/EVM: autoridad final para propiedad, fases, compras, niveles, liquidación de producción, quema, saldos elegibles, combate, ranking y premios.
- Rust: servicio auxiliar opcional para indexación, simulaciones, analítica, cálculos de presentación y monitoreo. No puede decidir unilateralmente un ataque, cambiar balances ni adjudicar premios.
- El frontend muestra el estado, pero no es fuente de verdad.
- Los resultados económicos deben ser verificables y ejecutados/validados on-chain.

## 8. Estado de implementación y trabajo pendiente

Ya incorporado en la rama del PR #3:
1. `SeasonManager`: preventa de 72 horas, producción protegida durante 7 días y combate durante los 7 días finales.
2. `SeasonalLandSale`: enrutamiento de compra limitado a la preventa.
3. `SeasonToken`: quema autorizada para mejoras, con reducción de saldo elegible desbloqueado y respeto de locks.
4. `ProductionEngine`: niveles 1–5, tasas 1/2/4/8/16, costos 10/20/40/80, liquidación segmentada, fracciones conservadas y actualización atómica del nivel.
5. `ForceAllocationEngine`: reserva ofensiva por wallet, defensa por parcela, bloqueos, límites de compromiso y snapshots defensivos.
6. `CombatEngine`: consume fuerza manual, captura defensa de la parcela y libera reservas al resolver o expirar; la curva de probabilidad y el botín siguen pendientes de aprobación.
7. Cliente web: muestra niveles, mejoras, costos, asignación de ataque/defensa y respeta la preventa/fases.
8. Script de despliegue: tasa base fijada en 1 token/hora, burner autorizado y módulo de asignación desplegado.

Pendiente:
1. NFT/registro de parcelas independiente por temporada; el NFT actual sigue siendo global.
2. Fórmula definitiva de probabilidad, límites de fuerza y porcentaje de botín.
3. Proveedor de aleatoriedad verificable.
4. Completar invariantes, fuzzing, estrés, medición de gas y auditoría.
5. Pruebas de integración con proveedor real, despliegue de CombatEngine y configuración final de temporada.

## 9. Parámetros todavía pendientes

- Precio WLD de una parcela.
- Confirmación final del límite de 18.000 parcelas por temporada.
- Confirmación final de que la defensa se asigna individualmente por parcela y no se comparte por wallet.
- Fórmulas definitivas de ataque, defensa y robo.
- Fuente verificable de aleatoriedad en World Chain.
- Tabla final de premios y reglas de desempate.
- Fuente de premios después de agotarse las parcelas disponibles.
- Parámetros de pool y liquidez del token.

Ninguno de estos parámetros debe inventarse durante la implementación. Los contratos pueden recibir tablas y límites configurables antes de iniciar la temporada, pero deben quedar bloqueados al comenzar.
