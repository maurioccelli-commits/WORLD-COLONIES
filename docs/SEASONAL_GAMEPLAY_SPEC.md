# Especificación de juego por temporadas — WORLD COLONIES

**Estado:** diseño funcional en definición. Esta especificación distingue reglas acordadas, parámetros pendientes y componentes ya implementados en contratos aún no desplegados ni auditados.

## 1. Concepto

WORLD COLONIES es un juego competitivo territorial para World Chain. Cada temporada tiene un token propio. Los jugadores compran parcelas limitadas con WLD, producen el token de temporada, pueden atacar parcelas rivales para robar producción acumulada y compiten por un pozo de premios al cierre.

Cada temporada tendrá un máximo independiente de **18.000 parcelas**. Los IDs locales se reinician por temporada y se codifican en tokenIds globales compuestos. La disponibilidad, propiedad y producción deben ser verificables on-chain. Las parcelas se acuñan como NFT soulbound: no pueden transferirse, venderse en mercados secundarios, aprobarse ni reasignarse.

## 2. Temporadas y tokens

- Cada temporada emite un token ERC-20 distinto.
- Los tokens de temporadas diferentes no se mezclan ni se convierten automáticamente entre sí.
- Cada token de temporada puede negociarse contra WLD real en un pool de Uniswap en World Chain.
- La compra de tokens en Uniswap no concede puntos, méritos, fuerza ofensiva ni defensa.
- La venta de tokens obtenidos jugando reduce la cantidad elegible que el jugador conserva para la clasificación y para los cálculos de holding.
- **Duración productiva acordada: 15 días exactos (360 horas)** por temporada, precedidos por una preventa de 3 días.
- Cada temporada debe tener fecha/hora de inicio y finalización fijadas on-chain, además de parámetros publicados. La preventa abre en `startTime - 72 hours`; la producción va desde `startTime` hasta `endTime = startTime + 360 hours`.
- Los 15 días productivos se dividen en tres fases consecutivas e iguales de 5 días (120 horas cada una): **Preparación** (producción activa, sin ataques y con reclamaciones habilitadas), **Conflicto** (producción, ataques y reclamaciones habilitados) y **Guerra total** (producción y ataques habilitados, con reclamaciones cerradas para todos).
- Las compras de parcelas se habilitan al abrir la preventa y permanecen abiertas durante toda la fase de Preparación. Se cierran exactamente al comenzar la fase de Conflicto; no se admiten compras durante Conflicto ni Guerra total.
- Las parcelas compradas durante la preventa comienzan a producir en `startTime`. Las parcelas compradas durante Preparación comienzan a producir en el timestamp de confirmación de compra, sin producción retroactiva.
- Durante Guerra total no se puede reclamar la producción de ninguna parcela. La producción continúa acumulándose normalmente y permanece expuesta a los ataques hasta el cierre. En el cierre se liquida la producción pendiente neta de cada parcela, descontando lo robado, para el propietario correspondiente.
- Las fases productivas de temporadas consecutivas no se solapan. La temporada siguiente no abre su preventa hasta que la temporada activa haya terminado, cerrado y liquidado conforme al ciclo general aprobado.
- No se presupone paridad de precio entre el token de temporada y WLD.

## 3. Parcelas

- Cada temporada contiene como máximo 18.000 IDs locales de parcela. El ERC-721 utiliza `tokenId = (seasonId - 1) × 18.000 + localLandId` para que los IDs globales no colisionen.
- Las parcelas se adquieren pagando WLD real.
- La propiedad se representa mediante el ERC-721 soulbound. El contrato registra temporada, ID local, timestamp de acuñación y conteo de parcelas por temporada.
- Cada parcela comienza en nivel 1 y puede alcanzar como máximo nivel 5.
- Producción por parcela y hora: nivel 1 = 1 token; nivel 2 = 2; nivel 3 = 4; nivel 4 = 8; nivel 5 = 16.
- Cada mejora duplica la producción. Los costos son 10 tokens para nivel 1→2, 20 para 2→3, 40 para 3→4 y 80 para 4→5. Fórmula: costo = 10 × producción horaria del nivel actual.
- El pago de mejora se quema de forma permanente. Solo se pueden utilizar tokens disponibles y desbloqueados; tokens comprometidos en ataque o defensa no pueden gastarse en mejoras.
- La mejora liquida primero toda la producción pendiente al nivel anterior. El nuevo nivel rige únicamente desde el timestamp de confirmación de la mejora.
- Las parcelas compradas incrementan la capacidad productiva del jugador.
- La producción se acumula por tiempo en cada parcela. Durante Preparación y Conflicto el propietario puede reclamarla; durante Guerra total las reclamaciones están bloqueadas y los ataques válidos pueden robar parte de la producción pendiente.
- La producción se calcula proporcionalmente por segundo. Las fracciones se conservan entre reclamos y mejoras, sin pérdida ni doble conteo. En el cierre se liquida hasta el timestamp exacto de fin.
- La producción de una parcela comienza en el momento más tardío entre su acuñación y el inicio de la temporada.
- La producción termina en el timestamp inmutable de cierre. En ese instante, la producción pendiente neta de cada parcela se liquida automáticamente para su propietario como parte del cierre; no se habilitan reclamaciones posteriores.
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
- La regla de bloqueo impide ataques simultáneos a la misma parcela; el contrato mantiene una sola instantánea defensiva pendiente por objetivo.
- Fuente de aleatoriedad verificable, timeout y coste de resolución.
- Límites máximos operativos para tokens asignados y fuerza por wallet/parcela.

## 6. Reglas de asignación y elegibilidad

- Solo tokens elegibles pueden asignarse a ataque o defensa. Los tokens comprados o recibidos por transferencias normales no generan fuerza.
- Asignar tokens no crea ni destruye elegibilidad: el saldo sigue contando para el ranking.
- Los tokens asignados no pueden utilizarse dos veces ni quemarse para mejoras mientras estén bloqueados.
- Retirar una asignación devuelve los tokens a la reserva libre del jugador, sin cambiar su elegibilidad.
- Los tokens destinados a una mejora se queman y se descuentan del saldo elegible, por lo que reducen el ranking.
- El diseño debe garantizar que la suma de tokens libres, asignados a ataque, asignados a defensa y bloqueados en combate nunca supere el saldo elegible real de la wallet.
- Al comenzar una nueva temporada, cada parcela vuelve a nivel 1 y las reservas de ataque/defensa comienzan en cero. No se trasladan tokens, niveles, asignaciones ni saldos elegibles desde temporadas anteriores.

## 7. Ranking y cierre de temporada

- El ranking se determina mediante una **instantánea on-chain en el límite temporal de finalización** de la temporada (15 días / 360 horas después de su inicio).
- La clasificación no se basa en el total de tokens ERC-20 de la wallet.
- Solo cuenta el saldo elegible obtenido mediante producción propia y robos exitosos que permanezca en la wallet del jugador al instante de la instantánea.
- Las compras en Uniswap no cuentan.
- Las transferencias ERC-20 ordinarias no transmiten elegibilidad: el emisor pierde primero saldo elegible por el importe transferido y el receptor recibe tokens no elegibles.
- Vender tokens ganados reduce el saldo elegible conservado y, por tanto, puede reducir la puntuación.
- La única transferencia de elegibilidad permitida es la ejecutada internamente por el módulo autorizado de combate al liquidar un robo exitoso; el importe acreditado al atacante debe descontarse exactamente al defensor.
- En el timestamp final se detienen la producción y los ataques, y se cierra la posibilidad de reclamar. La producción pendiente neta se liquida para cada propietario como parte del cierre; ninguna operación posterior puede modificar el estado competitivo de esa temporada.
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

## Anexo A. Modelo de probabilidad pendiente de aprobación

La implementación actual calcula una probabilidad provisional a partir de los tokens ofensivos comprometidos y la defensa snapshot de la parcela:

`P = attackTokens / (attackTokens + defenseSnapshot)`

El resultado se convierte a puntos básicos y se limita por los parámetros mínimo/máximo configurados en CombatEngine. Esta curva es solo una base técnica para pruebas; **no está aprobada como fórmula económica definitiva**. El porcentaje de producción robada también permanece pendiente de aprobación.

La equivalencia de fuerza sí está fijada en el diseño: 1 token asignado = 1 punto porcentual de fuerza. El jugador elige explícitamente la cantidad ofensiva por ataque y la defensa se asigna individualmente por parcela (esta granularidad permanece marcada como provisional hasta confirmación final).

La producción objetivo se liquida y bloquea antes de solicitar aleatoriedad. El contrato impide ataques simultáneos sobre la misma parcela y libera el botín bloqueado cuando el intento se resuelve, expira o se cancela al cierre de temporada.

## 12. Pendientes antes de completar, auditar y desplegar

- Precio de cada parcela y parámetros finales de venta de las 18.000 parcelas por temporada.
- Confirmación de la granularidad defensiva por parcela o wallet y límites máximos de asignación.
- Cantidad inicial, suministro máximo y política de emisión del token de cada temporada.
- Reglas de liquidez inicial y distribución de tokens al pool.
- Fórmula definitiva de probabilidad, límites de fuerza y porcentaje de botín (la fórmula implementada en esta rama es provisional y no está aprobada).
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
