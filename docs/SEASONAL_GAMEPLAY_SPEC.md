# Especificación de juego por temporadas — WORLD COLONIES

**Estado:** diseño funcional en definición. Esta especificación distingue reglas acordadas, parámetros pendientes y componentes ya implementados en contratos aún no desplegados ni auditados.

## 1. Concepto

WORLD COLONIES es un juego competitivo territorial para World Chain. Cada temporada tiene un token propio. Los jugadores compran parcelas limitadas con WLD, producen el token de temporada, pueden atacar parcelas rivales para robar producción acumulada y compiten por un pozo de premios al cierre.

El mundo tendrá un máximo fijo de **18.000 parcelas**. La disponibilidad, propiedad y producción deben ser verificables on-chain. Las parcelas se acuñan como NFT soulbound: no pueden transferirse, venderse en mercados secundarios, aprobarse ni reasignarse.

## 2. Temporadas y tokens

- Cada temporada emite un token ERC-20 distinto.
- Los tokens de temporadas diferentes no se mezclan ni se convierten automáticamente entre sí.
- Cada token de temporada puede negociarse contra WLD real en un pool de Uniswap en World Chain.
- La compra de tokens en Uniswap no concede puntos, méritos, fuerza ofensiva ni defensa.
- La venta de tokens obtenidos jugando reduce la cantidad elegible que el jugador conserva para la clasificación y para los cálculos de holding.
- **Duración productiva acordada: 14 días exactos (336 horas)** por temporada, precedidos por una preventa de 3 días.
- Cada temporada debe tener fecha/hora de inicio y finalización fijadas on-chain, además de parámetros publicados. La preventa abre en `startTime - 72 hours`; la producción va desde `startTime` hasta `endTime = startTime + 336 hours`. Los primeros 7 días son de producción protegida y los últimos 7 días permiten ataques sin detener la producción.
- La fecha de inicio y el cierre quedan inmutables al crear la temporada; no se pueden extender ni acortar una vez creada. La siguiente temporada puede programarse de forma independiente y no debe solaparse con la anterior.
- No se presupone paridad de precio entre el token de temporada y WLD.

## 3. Parcelas

- El mundo contiene exactamente 18.000 identificadores de parcela como máximo.
- Las parcelas se adquieren pagando WLD real.
- La propiedad se representa mediante un NFT o registro equivalente controlado por contrato.
- Cada parcela comienza en nivel 1 y puede alcanzar como máximo nivel 5.
- Producción por parcela y hora: nivel 1 = 1 token; nivel 2 = 2; nivel 3 = 4; nivel 4 = 8; nivel 5 = 16.
- Cada mejora duplica la producción. Los costos son 10 tokens para nivel 1→2, 20 para 2→3, 40 para 3→4 y 80 para 4→5. Fórmula: costo = 10 × producción horaria del nivel actual.
- El pago de mejora se quema de forma permanente. Solo se pueden utilizar tokens disponibles y desbloqueados; tokens comprometidos en ataque o defensa no pueden gastarse en mejoras.
- La mejora liquida primero toda la producción pendiente al nivel anterior. El nuevo nivel rige únicamente desde el timestamp de confirmación de la mejora.
- Las parcelas compradas incrementan la capacidad productiva del jugador.
- La producción se acumula por tiempo en cada parcela hasta que el propietario la reclama o un ataque válido roba una parte, según el motor de combate que se implemente.
- La producción se calcula proporcionalmente por segundo. Las fracciones se conservan entre reclamos y mejoras, sin pérdida ni doble conteo. En el cierre se liquida hasta el timestamp exacto de fin.
- La producción de una parcela comienza en el momento más tardío entre su acuñación y el inicio de la temporada.
- La producción termina en el timestamp inmutable de cierre. Puede reclamarse después del cierre, pero solo se liquida lo acumulado hasta ese instante.
- El contrato limita cada llamada a 50 parcelas y verifica que todas pertenezcan a la wallet que reclama.
- La tasa de producción depende del nivel individual de cada parcela y del intervalo temporal. El motor debe liquidar los tramos con el nivel que estaba vigente en cada uno.

## 4. Producción y procedencia

El sistema debe distinguir entre tokens comerciales y tokens elegibles para el juego:

- **Token comercial:** ERC-20 fungible, libremente negociable.
- **Saldo elegible:** contabilidad on-chain por wallet que registra exclusivamente tokens obtenidos por producción propia o por robos exitosos y que siguen en posesión del jugador.

La contabilidad elegible no puede derivarse del saldo ERC-20 total, porque ese saldo también puede contener tokens comprados o recibidos por transferencias.

Reglas acordadas:
- La producción propia retirada genera saldo elegible.
- Un robo exitoso transfiere elegibilidad al atacante por la cantidad robada y descuenta esa misma cantidad al defensor, sin duplicación.
- Los tokens comprados en Uniswap no generan saldo elegible.
- La venta de tokens reduce la cantidad elegible que permanece en la wallet; por tanto, vender tokens ganados puede reducir la puntuación final.
- Los tokens comprados no se convierten en elegibles mediante transferencias.
- **Transferencias ERC-20 ordinarias:** al transferir tokens a otra wallet, el contrato descuenta primero del saldo elegible del emisor, hasta el importe transferido. El receptor recibe los tokens, pero la transferencia no le acredita elegibilidad. Por tanto, esos tokens recibidos no suman puntos para el ranking ni aumentan su holding competitivo.
- **Pérdida de elegibilidad:** la parte elegible consumida por una transferencia ordinaria deja de ser elegible; no puede recuperarse mediante transferencias posteriores, depósitos, compras ni swaps.
- **Excepción de juego:** un robo exitoso procesado por el módulo autorizado de combate mueve al atacante exactamente la elegibilidad correspondiente al importe robado y descuenta esa misma cantidad al defensor. Ninguna transferencia ordinaria puede invocar esta excepción.
- Esta política de consumo elegible primero también se aplica cuando los tokens salen de la wallet mediante una venta o un swap.

## 5. Ataque y defensa asignados por el jugador

La fuerza ya no se deriva automáticamente de todo el saldo elegible. El jugador decide cómo distribuir sus tokens elegibles entre ataque y defensa.

### Equivalencia de fuerza

- 1 token asignado equivale a 1 punto porcentual de fuerza.
- 100 tokens equivalen a 100% de fuerza.
- 200 tokens equivalen a 200% de fuerza.
- La cifra representa fuerza, no una probabilidad automática de victoria. La fórmula que convierte la relación entre ataque y defensa en probabilidad y botín todavía debe definirse y probarse.

### Reserva de ataque

- Cada wallet mantiene una reserva de tokens asignados a ataque.
- Al iniciar un ataque, el jugador elige cuántos tokens de esa reserva compromete.
- Cada token comprometido aporta 1% de fuerza de ataque para ese intento.
- Los tokens comprometidos quedan bloqueados hasta resolver el combate. Luego se liberan y vuelven a estar disponibles en la reserva de ataque; no se queman por atacar.
- Un mismo token no puede respaldar simultáneamente dos ataques pendientes.

### Defensa por parcela

- El jugador asigna tokens elegibles a la defensa de cada parcela individual.
- Cada token asignado aporta 1% de fuerza defensiva a esa parcela.
- La defensa de una parcela no se comparte automáticamente con las demás parcelas de la wallet.
- Si el jugador retira tokens de defensa para trasladarlos a ataque, la parcela pierde exactamente esos puntos de defensa.
- Los tokens asignados a defensa no pueden gastarse en mejoras ni transferirse mientras sigan asignados. El jugador puede retirarlos y reasignarlos, salvo que la parcela tenga un ataque pendiente: en ese caso, la instantánea defensiva queda bloqueada hasta resolver el combate.
- Una parcela sin tokens asignados a defensa tiene 0% de fuerza defensiva asignada. Esto no significa que el atacante gane automáticamente: la probabilidad y el botín se determinan con la fórmula de combate pendiente.

### Resolución y límites

- Los tokens elegibles asignados a ataque o defensa siguen perteneciendo al jugador y siguen contando para el ranking, pero quedan bloqueados para impedir doble uso.
- Un ataque compromete una cantidad explícita de la reserva ofensiva y toma una instantánea de la defensa asignada a la parcela objetivo. Los tokens ofensivos comprometidos y la defensa de esa parcela quedan bloqueados hasta la resolución. No se permiten ataques simultáneos contra una parcela que ya tenga un combate pendiente.
- Al finalizar el intento, se liberan los tokens comprometidos, independientemente de que el ataque tenga éxito o fracase.
- Un ataque exitoso roba producción acumulada no reclamada, según el porcentaje de botín que se apruebe. No roba tokens ya reclamados de la wallet.
- Se mantienen cinco ataques por jugador cada seis horas. Los intentos fallidos también consumen un uso y los intentos no utilizados no se acumulan.
- No se permite atacar parcelas propias ni parcelas sin producción robable.
- La resolución debe ser atómica y utilizar aleatoriedad verificable. No usar block.timestamp ni datos controlados por el atacante como fuente única de azar.

### Ejemplo estratégico

Un jugador tiene 150 tokens elegibles disponibles para asignar. Puede dejar 100 tokens defendiendo una parcela y 50 en la reserva de ataque. Si decide mover 40 tokens de esa defensa a ataque, la parcela queda con 60% de defensa y la reserva ofensiva sube a 90%. Gana capacidad ofensiva, pero expone esa parcela.

### Parámetros aún pendientes

- Fórmula exacta de probabilidad de éxito a partir de fuerza atacante y defensa objetivo.
- Porcentaje de producción robada en un ataque exitoso y límites.
- Si se permite asignar más de 100% de fuerza (la equivalencia lo permite; falta fijar límites operativos).
- Si una misma parcela puede recibir ataques simultáneos y cómo se bloquea su botín.
- Fuente de aleatoriedad verificable, timeout y coste de resolución.
- Momento exacto en que el jugador puede retirar o redistribuir tokens asignados, especialmente mientras hay combates pendientes.

## 6. Reglas de asignación y elegibilidad

- Solo tokens elegibles pueden asignarse a ataque o defensa. Los tokens comprados o recibidos por transferencias normales no generan fuerza.
- Asignar tokens no crea ni destruye elegibilidad: el saldo sigue contando para el ranking.
- Los tokens asignados no pueden utilizarse dos veces ni quemarse para mejoras mientras estén bloqueados.
- Retirar una asignación devuelve los tokens a la reserva libre del jugador, sin cambiar su elegibilidad.
- Los tokens destinados a una mejora se queman y se descuentan del saldo elegible, por lo que reducen el ranking.
- El diseño debe garantizar que la suma de tokens libres, asignados a ataque, asignados a defensa y bloqueados en combate nunca supere el saldo elegible real de la wallet.
- Al comenzar una nueva temporada, cada parcela vuelve a nivel 1 y las reservas de ataque/defensa comienzan en cero. No se trasladan tokens, niveles, asignaciones ni saldos elegibles desde temporadas anteriores.

## 7. Ranking y cierre de temporada

- El ranking se determina mediante una **instantánea on-chain en el límite temporal de finalización** de la temporada (14 días / 336 horas después de su inicio).
- La clasificación no se basa en el total de tokens ERC-20 de la wallet.
- Solo cuenta el saldo elegible obtenido mediante producción propia y robos exitosos que permanezca en la wallet del jugador al instante de la instantánea.
- Las compras en Uniswap no cuentan.
- Las transferencias ERC-20 ordinarias no transmiten elegibilidad: el emisor pierde primero saldo elegible por el importe transferido y el receptor recibe tokens no elegibles.
- Vender tokens ganados reduce el saldo elegible conservado y, por tanto, puede reducir la puntuación.
- La única transferencia de elegibilidad permitida es la ejecutada internamente por el módulo autorizado de combate al liquidar un robo exitoso; el importe acreditado al atacante debe descontarse exactamente al defensor.
- El sistema debe cerrar lógicamente producción, retiros, ataques y cambios de elegibilidad en el timestamp final; ninguna operación posterior puede modificar el estado competitivo de esa temporada.
- El token debe incorporar checkpoints/snapshots de balances elegibles o un mecanismo equivalente que permita reconstruir el saldo de cada wallet en el bloque de cierre. Una transacción de finalización posterior no puede sustituir el estado del instante final por el estado más reciente.
- El cierre puede ser ejecutado por cualquier cuenta después de alcanzado el timestamp, pero debe materializar exclusivamente el estado correspondiente al cierre. El diseño exacto de checkpoints y liquidación de producción pendiente debe definirse y probarse antes de implementar.
- La instantánea debe ser auditable y reproducible a partir del estado y eventos on-chain.
- En caso de empate, la regla de desempate debe publicarse antes del inicio de la temporada.

## 8. Pozo de premios y distribución de ventas

- Cada compra de parcela en WLD se divide automáticamente en tres destinos: 70% para el pozo de premios de la temporada, 20% para desarrollo y operación, y 10% para la participación del creador.
- El 20% de desarrollo y operación queda bajo administración del proyecto. El desglose de usos y gastos es información interna y no se publica.
- La participación del creador es una partida separada del fondo de desarrollo; no se presenta como gasto operativo.
- El pozo se conserva en WLD real y se distribuye según el ranking final.
- Propuesta inicial: premiar a los 20 primeros puestos con la tabla de porcentajes definida en `PRIZE_POOL_AND_RANKING.md`.
- La custodia, liberación y reparto deben estar definidos en contratos y ser verificables.
- No se deben confundir los fondos del pozo con las reservas del pool de Uniswap ni con las comisiones de los proveedores de liquidez.
- El reparto 70/20/10 es la distribución económica definida para el diseño actual. Los 20 puestos, los porcentajes por posición, los empates y los fondos de premios no reclamados requieren aprobación final y deben quedar fijados antes de iniciar cada temporada.

## 9. Uniswap y liquidez

- Cada token de temporada tendrá un mercado contra WLD real.
- El pool permite comprar y vender el token de temporada.
- Los proveedores de liquidez pueden recibir las comisiones de intercambio conforme al diseño del pool y a las reglas de la versión de Uniswap elegida.
- La tesorería puede aportar una posición propia, separada de los fondos del pozo de premios.
- La liquidez comunitaria y la de tesorería deben contabilizarse separadamente.
- Las comisiones no son ingresos garantizados: dependen del volumen, la liquidez activa, la estructura de comisiones y el comportamiento del mercado.
- La creación de un pool no garantiza precio estable ni liquidez suficiente.
- Debe elegirse la versión de Uniswap y el tipo de pool tras comprobar despliegues, compatibilidad, costes y estrategia de liquidez en World Chain.

## 10. Reglas de integridad

- Ningún saldo, producción, robo, ataque, ranking o premio puede depender de valores enviados libremente por el cliente.
- La base de datos o indexador será auxiliar; los contratos serán la fuente de verdad.
- Los movimientos de tokens comprados no pueden aumentar el saldo elegible.
- Un robo descuenta exactamente la misma cantidad que acredita.
- Una unidad de producción no puede contabilizarse dos veces.
- Los cambios de temporada no pueden alterar balances ni rankings históricos.
- Los contratos deben emitir eventos suficientes para reconstruir producción, retiros, ataques, robos, compras/ventas relevantes, snapshots y premios.

## Anexo A. Modelo matemático inicial para simulación de combate

Este modelo es una propuesta de balance para probar con simulaciones; **no está aprobado como regla definitiva**.

### Variables

- `Ha`: holding elegible del atacante en su wallet al ejecutar el ataque.
- `Hd`: holding elegible del defensor en su wallet al ejecutar el ataque.
- `Nd`: cantidad de parcelas que posee el defensor.
- `B`: tokens acumulados y robables en la parcela objetivo.

Para este modelo, el holding es el saldo elegible que ya está en la wallet. La producción todavía pendiente dentro de las parcelas no aumenta fuerza ni defensa hasta ser retirada.

### Fuerza ofensiva

La escala de los ejemplos se expresa como:

`A = Ha / 10`

El resultado se interpreta como porcentaje: 100 tokens equivalen a 10%, 200 a 20% y 300 a 30%. Debe establecerse un límite máximo para que la fuerza no supere el 100%.

### Defensa por parcela

La defensa total se distribuye automáticamente entre las parcelas:

`D = (Hd / Nd) / 10`

Ejemplo: el defensor tiene 1.000 tokens elegibles y 5 parcelas. Cada parcela recibe una defensa equivalente a 20% (200 tokens por parcela en la escala de referencia).

### Probabilidad inicial de éxito

Una primera fórmula sencilla para simular la relación entre ataque y defensa es:

`P(éxito) = 100 × A / (A + D)`

A y D se expresan en la misma escala porcentual. Si A y D son iguales, el ataque tiene 50% de probabilidad. Si la defensa aumenta, la probabilidad disminuye; si la fuerza ofensiva aumenta, la probabilidad aumenta. Los casos límite, topes y posible probabilidad mínima/máxima deben calibrarse antes de fijar la fórmula.

### Cantidad robada

Si el ataque tiene éxito:

`R = floor(B × A / 100)`

Si fracasa, `R = 0`. El contrato nunca puede robar más que el saldo disponible en la parcela.

### Ejemplo

- Atacante: 200 tokens elegibles → fuerza 20%.
- Defensor: 1.000 tokens elegibles y 5 parcelas → defensa 20% en la parcela atacada.
- Probabilidad inicial de éxito: 50%.
- Parcela objetivo: 100 tokens acumulados.
- Si gana el ataque: roba 20 tokens.
- Si pierde: roba 0 tokens.

El robo acredita 20 tokens elegibles al atacante y descuenta 20 al defensor/reserva de la parcela según la contabilidad final que se implemente. La misma unidad no puede seguir disponible para otro ataque.

### Casos que debe cubrir la simulación

- Jugador con muchas parcelas y holding pequeño: defensa repartida más fina.
- Jugador con pocas parcelas y holding alto: defensa por parcela más concentrada.
- Atacante con holding muy superior o muy inferior al defensor.
- Parcela con acumulación baja, alta o cero.
- Compra/venta en Uniswap inmediatamente antes de atacar.
- Varios ataques contra la misma parcela y ataques simultáneos.
- Redondeo de fracciones y parcelas compradas/vendidas durante la temporada.

## 11. Decisiones ya acordadas

1. Mundo limitado a 18.000 parcelas.
2. Compra de parcelas con WLD real.
3. Token diferente por temporada.
4. Producción fija por parcela en cada temporada.
5. Retiro de producción por acumulación horaria.
6. Ataques para robar tokens acumulados de parcelas rivales.
7. La fuerza ofensiva se calcula automáticamente a partir del holding elegible.
8. La defensa se calcula automáticamente a partir del holding elegible del defensor y se reparte equitativamente entre sus parcelas.
9. Cinco ataques por jugador cada seis horas; fallos también consumen intento; no hay acumulación.
10. Ranking mediante instantánea en el segundo exacto de finalización.
11. Solo cuentan tokens ganados jugando y conservados en la wallet al snapshot; comprar en Uniswap no cuenta y vender tokens ganados reduce el saldo elegible.
12. Los premios se reparten según el ranking final.
13. El token de temporada tiene pool contra WLD en Uniswap.

## 12. Pendientes antes de implementar contratos

- Precio de cada parcela y mecanismo de venta de las 18.000 parcelas.
- Valor definitivo de la tasa de producción por parcela/hora y suministro total esperado por temporada.
- Cantidad inicial, suministro máximo y política de emisión del token de cada temporada.
- Reglas de liquidez inicial y distribución de tokens al pool.
- Fórmulas completas de ataque, defensa y probabilidad de éxito (el Anexo A propone una primera fórmula para simulación, todavía no aprobada).
- Verificación de la política de procedencia ya definida: consumo elegible primero en transferencias/salidas ordinarias y transferencia de elegibilidad únicamente en robos exitosos autorizados.
- Política de recuperación ante pérdida o compromiso de wallet propietaria de parcelas soulbound.
- Protección frente a ataques coordinados, múltiples wallets y abuso de aleatoriedad. La intransferibilidad evita consolidar parcelas entre wallets después de comprarlas, pero no elimina por sí sola el uso de múltiples wallets controladas por una misma persona.
- Confirmación contractual del reparto de ventas (70% premios / 20% desarrollo y operación / 10% creador), de las posiciones premiadas y tabla de premios (propuesta top 20), desempates y reclamo de premios.
- Arquitectura del snapshot final y cierre atómico de la temporada, incluyendo checkpoints de balances elegibles y tratamiento de producción pendiente al timestamp de cierre.
- Anclaje temporal de las ventanas de seis horas de ataques.
- Auditoría y simulaciones económicas antes de mainnet.

## 13. Documentación económica relacionada

La propuesta de división de ingresos de parcelas, tabla de premios, reglas de ranking y contabilidad transparente está desarrollada en `docs/PRIZE_POOL_AND_RANKING.md`. Sus porcentajes son provisionales y no deben codificarse como definitivos sin aprobación.

## 14. Relación con el código recuperado

El código migrado inicialmente al repositorio contenía una economía de edificios, recursos y un token CLY común. Ese código no implementa este diseño estacional y no debe ampliarse suponiendo que ya cumple estas reglas. Se conserva como material técnico reutilizable, pero los contratos del juego deberán rediseñarse alrededor de temporadas, parcelas productivas, ataques, procedencia de tokens, ranking y premios.


## 15. Estado del motor de producción

La primera implementación contractual de ProductionEngine ya existe, pero todavía no está desplegada ni auditada:

- El NFT soulbound registra el timestamp de acuñación de cada parcela.
- La producción comienza en max(mintedAt, seasonStart).
- Cada parcela conserva su propio checkpoint de último reclamo.
- Se acreditan únicamente horas completas; las fracciones de hora permanecen acumuladas.
- El propietario puede reclamar varias parcelas propias en una llamada, con un máximo de 50.
- Los reclamos posteriores al cierre liquidan únicamente hasta seasonEnd; nunca generan tokens por tiempo posterior.
- La acreditación se realiza como saldo elegible del token de esa temporada.
- El permiso de minter del motor debe configurarse antes del inicio de temporada.

La tasa numérica, el límite de acumulación y la economía total de emisión siguen pendientes. El ejemplo de pruebas usa una tasa ficticia y no constituye un parámetro aprobado del juego.


## 16. Estado de la primera implementación de combate

Existe una primera versión contractual, aún no desplegada ni auditada:

- Cada ataque consume un intento de la wallet; máximo cinco por ventana UTC de seis horas en esta implementación provisional.
- La producción pendiente de la parcela se liquida al defensor y queda bloqueada mientras se espera aleatoriedad.
- El bloqueo impide transferir esos tokens, pero no reduce el saldo elegible histórico.
- En éxito se mueve al atacante el porcentaje configurado; el resto se desbloquea.
- En fallo, timeout o respuesta posterior al cierre, se desbloquea todo y no se modifica el ranking histórico.
- La fórmula, límites de probabilidad, porcentaje robado y timeout son parámetros de despliegue provisionales; no deben considerarse aprobados hasta simularlos.
- El proveedor mock solo se utiliza en tests. El combate no se puede habilitar en una red pública hasta verificar un proveedor criptográfico real y sus direcciones oficiales en World Chain.
