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
- Un robo exitoso descuenta la cantidad robada del derecho pendiente de la parcela y acredita esa misma cantidad al atacante como token elegible. El remanente permanece pendiente y puede ser atacado de nuevo por otras wallets; al reclamar o cerrar la temporada se acredita al propietario solo lo que reste.
- Los tokens comprados en Uniswap no generan saldo elegible.
- La venta de tokens reduce la cantidad elegible que permanece en la wallet; por tanto, vender tokens ganados puede reducir la puntuación final.
- Los tokens comprados no se convierten en elegibles mediante transferencias.
- **Transferencias ERC-20 ordinarias:** al transferir tokens a otra wallet, el contrato consume primero el saldo no elegible disponible del emisor y luego el saldo elegible desbloqueado. El emisor pierde elegibilidad solo por la parte elegible transferida. El receptor recibe los tokens como no elegibles y no suma puntos por recibirlos.
- **Pérdida de elegibilidad:** la parte elegible consumida por una transferencia ordinaria deja de ser elegible; no puede recuperarse mediante transferencias posteriores, depósitos, compras ni swaps.
- **Excepción de juego:** un robo exitoso procesado por el módulo autorizado de combate mueve al atacante exactamente la elegibilidad correspondiente al importe robado y descuenta esa misma cantidad al defensor. Ninguna transferencia ordinaria puede invocar esta excepción.
- Esta política de consumo no elegible primero también se aplica cuando los tokens salen de la wallet mediante una venta o un swap; solo la parte que exceda el saldo no elegible disponible reduce elegibilidad.

## 5. Ataque y defensa: fuerza simétrica y avatares

La fuerza base se calcula con la misma escala para atacante y defensor, tomando el nivel actual de la parcela objetivo. Así, la misma cantidad de tokens produce la misma fuerza base para ambos roles.

| Nivel de la parcela objetivo | Tokens para 100% de fuerza base |
|---|---:|
| 1 | 10 |
| 2 | 20 |
| 3 | 40 |
| 4 | 80 |
| 5 | 160 |

- La fuerza base se limita a 100%. La especialización defensiva añade sus puntos porcentuales aprobados; el potenciador ofensivo añade +25 puntos porcentuales por carga.
- El empate favorece al defensor. El atacante gana únicamente si su fuerza total supera la defensa.
- El botín es `R = P × 0.50 × (FA − FD) / FA`, solo cuando `FA > FD`. `P` es la producción pendiente real en el momento del ataque. La producción robada se descuenta del defensor y se acredita al atacante como elegible; no se crea suministro.
- No se roba producción ya reclamada. Cada ataque es inmediato y se liquida en la misma transacción.

### Avatares y ventana ofensiva

- Cada avatar comprado con WLD representa un ataque individual y se consume al utilizarlo.
- No existe límite de compra de avatares.
- El primer ataque inicia la ventana de seis horas. Todos los avatares disponibles para esa ventana pueden utilizarse individualmente hasta su vencimiento.
- Los avatares no utilizados al vencer las seis horas expiran. Los avatares comprados durante una ventana activa comparten ese vencimiento.
- No se puede atacar la misma parcela más de una vez con la misma wallet durante una ventana. Otros jugadores sí pueden atacarla.
- La reserva ofensiva no tiene un límite global fijo; está limitada por el saldo libre que el jugador asigne. Comienza con el primer ataque y queda bloqueada durante las seis horas completas.
- Para cada ataque, el jugador elige una parte de la reserva hasta el coste de 100% correspondiente al nivel objetivo. Esa cantidad queda comprometida para ese ataque y permanece bloqueada hasta que vence la ventana; no puede reutilizarse para otro avatar durante las mismas seis horas. No se queman ni se consumen tokens por atacar.
- No se pueden comprometer simultáneamente los mismos tokens en dos ataques ni reutilizarlos después de resolver un ataque antes de que venza la ventana.

### Defensa por parcela

- La defensa se asigna individualmente a cada parcela con la misma escala de coste por nivel indicada arriba.
- Cada asignación inicia un bloqueo de seis horas. Se pueden añadir tokens durante el bloqueo, pero el vencimiento original no se extiende.
- No se pueden retirar tokens antes del vencimiento. Al vencer, la reserva se libera y el jugador decide manualmente si renueva, aumenta, reduce o retira defensa.
- Si la parcela sube de nivel durante el bloqueo, la fuerza defensiva se recalcula inmediatamente con el coste del nuevo nivel; el reloj no se reinicia.
- Una parcela con escudo activo no puede ser atacada. El ataque rechazado no consume avatar.

### Igualdad contable

- Los tokens comprados en el mercado y los tokens elegibles tienen el mismo valor para calcular fuerza.
- Ataque y defensa utilizan el mismo mecanismo: primero se bloquean tokens no elegibles disponibles y luego tokens elegibles.
- El bloqueo no consume tokens ni modifica el saldo elegible que cuenta para el ranking. Los tokens bloqueados no se pueden transferir ni gastar hasta su liberación.
- Las mejoras, escudos y demás gastos definitivos consumen primero saldo no elegible disponible y luego elegible desbloqueado. Solo la parte elegible efectivamente gastada reduce el ranking.
- Comprar tokens o avatares no concede elegibilidad. Solo producción propia y botines válidos pueden acreditarla.

### Potenciador ofensivo

- Cada ítem contiene dos cargas de +25 puntos porcentuales.
- Una carga puede potenciar hasta cinco ataques de una ventana de seis horas.
- La segunda carga se habilita en la ventana consecutiva, seis horas después de comenzar la primera.
- Tras consumir la segunda carga, el ítem desaparece y comienza un cooldown de 12 horas desde el fin de esa segunda ventana antes de poder activar otro ítem.
- No se puede activar más de un potenciador por ventana. Perder un combate no devuelve una carga.

### Escudos

- Un escudo protege una parcela durante tres horas y cuesta 10 tokens, salvo que se use un crédito de recompensa.
- Máximo dos activaciones por parcela en cualquier ventana móvil de 24 horas.
- Después de finalizar cada escudo hay seis horas de cooldown antes de reactivarlo.
- Un escudo activo rechaza ataques antes de consumir el avatar del atacante. El botín ya obtenido antes de activar el escudo no se revierte.

## 6. Reglas de asignación y elegibilidad

- Los tokens comprados y los elegibles tienen la misma fuerza para ataque y defensa. Comprar tokens no genera elegibilidad.
- Ataque y defensa usan el mismo mecanismo de bloqueo: primero se bloquean tokens no elegibles disponibles y luego tokens elegibles desbloqueados.
- El bloqueo no consume tokens ni modifica la elegibilidad. Los tokens bloqueados siguen contando para el ranking, pero no pueden transferirse ni gastarse hasta liberarse.
- Una misma unidad no puede respaldar simultáneamente dos asignaciones o compromisos.
- Las mejoras, escudos y otros gastos definitivos consumen primero saldo no elegible disponible y después saldo elegible desbloqueado. Solo la parte elegible efectivamente gastada reduce el ranking.
- Las transferencias ERC-20 ordinarias siguen la misma prioridad: consumen primero saldo no elegible disponible y luego saldo elegible desbloqueado. El receptor recibe tokens no elegibles.
- La única transferencia que acredita elegibilidad al receptor es un robo válido ejecutado por CombatEngine: descuenta exactamente la misma cantidad elegible al defensor y la acredita al atacante.
- Al comenzar una nueva temporada, cada parcela vuelve a nivel 1 y las reservas de ataque/defensa comienzan en cero. No se trasladan tokens, niveles, asignaciones ni saldos elegibles desde temporadas anteriores.

## 7. Ranking y cierre de temporada

- El ranking se determina con el saldo elegible al timestamp exacto de cierre (15 días / 360 horas después del inicio).
- La clasificación no se basa en el total de tokens ERC-20 de la wallet.
- Solo cuentan producción propia y botines válidos que permanezcan elegibles en la wallet al instante de cierre.
- La compra de tokens, los avatares y las transferencias ordinarias no generan elegibilidad.
- Los gastos y transferencias ordinarias consumen primero tokens no elegibles disponibles y luego elegibles desbloqueados; la parte elegible gastada o transferida deja de puntuar.
- En el timestamp final se detienen la producción y los ataques, y se cierran las reclamaciones. La producción pendiente neta se liquida por lotes para cada propietario.
- El token mantiene checkpoints de saldos elegibles. El ranking no puede finalizar hasta que se hayan liquidado todas las parcelas acuñadas de esa temporada.
- En caso de empate, se suman los premios de las posiciones ocupadas por el grupo y se dividen por igual. Si el empate alcanza el límite del top 30, todos los participantes con ese mismo saldo comparten solo los premios de posiciones comprendidas dentro del top 30; no se crean porcentajes adicionales.
- La instantánea y el cierre deben ser auditables y reproducibles a partir del estado y eventos on-chain.

## 8. Pozo de premios y distribución de ventas

- Cada compra de parcela en WLD se divide automáticamente en tres destinos: 70% para el pozo de premios de la temporada, 20% para desarrollo y operación, y 10% para la participación del creador.
- El 20% de desarrollo y operación queda bajo administración del proyecto. El desglose de usos y gastos es información interna y no se publica.
- La participación del creador es una partida separada del fondo de desarrollo; no se presenta como gasto operativo.
- El pozo se conserva en WLD real y se distribuye según el ranking final.
- Se premian hasta 30 posiciones con la tabla aprobada en `PRIZE_POOL_AND_RANKING.md`.
- La custodia, liberación y reparto deben estar definidos en contratos y ser verificables.
- No se deben confundir los fondos del pozo con las reservas del pool de Uniswap ni con las comisiones de los proveedores de liquidez.
- El reparto 70/20/10, los 30 puestos, los porcentajes por posición, el tratamiento de empates y el plazo de reclamo de 30 días están aprobados y se configuran on-chain antes de iniciar cada temporada.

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

## Anexo A. Fórmula determinista de combate

El combate no usa aleatoriedad ni probabilidad. Ataque y defensa utilizan la misma fuerza base según el nivel de la parcela objetivo: `FA_base = min(tokensAtaque / costeNivel × 100%, 100%)` y `FD_base = min(tokensDefensa / costeNivel × 100%, 100%)`, donde `costeNivel` es 10, 20, 40, 80 o 160 tokens para niveles 1 a 5. La especialización defensiva y los potenciadores se suman en puntos porcentuales después de calcular la fuerza base.

El atacante gana solo si `FA > FD`; el empate favorece al defensor. El botín es `R = P × 0.50 × (FA − FD) / FA`. `P` es la producción pendiente exacta al resolver el ataque. La transferencia de elegibilidad es atómica, descuenta al defensor y acredita al atacante sin crear suministro.

## 12. Pendientes antes de auditar y desplegar

- Configuración operativa del precio fijo aprobado de 1 WLD por parcela y parámetros de inventario.

- Cantidad inicial, suministro máximo y política de emisión del token de cada temporada.
- Reglas de liquidez inicial y distribución de tokens al pool.
- Configuración comercial de precio de avatares y destino de los ingresos.
- Verificación de la contabilidad simétrica: bloqueo neutral para ranking, gastos y transferencias consumen primero saldo no elegible y después elegible; solo los robos válidos mueven elegibilidad al atacante.
- Política de recuperación ante pérdida o compromiso de wallet propietaria de parcelas soulbound.
- Protección frente a ataques coordinados y múltiples wallets. La intransferibilidad evita consolidar parcelas entre wallets después de comprarlas, pero no elimina por sí sola el uso de múltiples wallets controladas por una misma persona.
- Auditoría y pruebas de gas del reparto 70/20/10, tabla top 30, desempates y plazo de reclamo de 30 días.
- Pruebas de estrés del cierre por lotes, checkpoints de elegibilidad y liquidación de producción pendiente.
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
- Cada parcela conserva su propio checkpoint de producción y su propio timestamp del último reclamo del jugador.
- La producción se acumula proporcionalmente por segundo con precisión de 18 decimales; no se descartan fracciones de hora.
- Cada parcela puede reclamarse como máximo una vez por hora. El primer reclamo se habilita una hora después de su acuñación (o del inicio productivo, si fuera posterior); cada reclamo exitoso reinicia el intervalo de una hora.
- Si una mejora liquida y acredita producción pendiente, reinicia también el intervalo de reclamo de esa parcela. Un robo de producción no lo reinicia.
- El propietario puede reclamar varias parcelas propias en una llamada, con un máximo de 50.
- Los reclamos posteriores al cierre liquidan únicamente hasta seasonEnd; nunca generan tokens por tiempo posterior.
- La acreditación se realiza como saldo elegible del token de esa temporada.
- El permiso de minter del motor debe configurarse antes del inicio de temporada.

La tasa aprobada es 1 token por hora en nivel 1, duplicándose en cada nivel. La emisión depende de la producción real acumulada y liquidada; no hay premint de tokens.


## 16. Estado de la implementación de combate

La rama contiene el flujo contractual determinista e inmediato, aún no desplegado ni auditado:

- Cada avatar comprado con WLD concede un ataque, se consume al usarlo y no hay límite de compra.
- El primer ataque inicia la ventana de seis horas; los avatares no usados expiran al vencerla.
- No existe un máximo global fijo de reserva ofensiva; el límite es el saldo libre asignado. Los tokens se bloquean desde el primer ataque; cada ataque compromete una parte distinta de la reserva y las cantidades usadas no se reutilizan durante esa ventana. Todo se libera al vencer las seis horas. Ningún ataque quema tokens.
- Ataque y defensa usan la misma curva de fuerza base por nivel objetivo: 10/20/40/80/160 tokens para 100% en niveles 1 a 5. La fuerza base se limita a 100%.
- La especialización defensiva y el potenciador ofensivo se suman en puntos porcentuales.
- El empate favorece al defensor. El botín se calcula con la fórmula aprobada y se descuenta de producción pendiente real.
- Los escudos, potenciadores, objetivos y sus créditos de recompensa están conectados.
- Los ataques contra escudo activo se rechazan antes de consumir el avatar.
- Las reservas ofensivas y defensivas son bloqueos neutrales para el ranking; los tokens comprados y elegibles tienen idéntica fuerza.

La implementación debe superar CI tras los últimos cambios, revisión de seguridad, pruebas de estrés y auditoría antes de desplegarse. No depende de oráculos ni de aleatoriedad externa.

## Pausa global de emergencia

SeasonManager expone un reloj virtual único. El administrador puede detenerlo y reanudarlo con motivo obligatorio y eventos auditables. Todos los temporizadores del juego usan ese reloj: preventa, fases de temporada, producción, reclamos, ventanas de avatares, reservas ofensivas/defensivas, escudos, cooldowns y potenciadores. Mientras la pausa está activa, las acciones de juego y transferencias del token de temporada se rechazan. Al reanudar, el reloj continúa desde el instante congelado. Los reclamos de premios WLD y su vencimiento de 30 días usan tiempo real y no se congelan. Si la temporada ya terminó, las operaciones exclusivas de cierre (liquidación final, ranking, fijación de premios y verificación de cierre) pueden ejecutarse durante la pausa para no privar a los ganadores de su plazo real de reclamo. Las operaciones de juego siguen bloqueadas.

## Eventos futuros (infraestructura oculta)

Cada temporada despliega un `SeasonEventRegistry`, desactivado por defecto y sin eventos creados al lanzamiento. El registro puede almacenar fechas dentro de la temporada, límite de participantes, metadatos de bonificación/recompensa y registro de participantes. No aplica bonificaciones, no emite tokens, no entrega premios y no modifica producción, combate, inventario, ranking, pozo ni duración de temporada. No se muestra ninguna sección de eventos en el cliente inicial. Cualquier efecto jugable futuro requiere una especificación y aprobación separadas, y nunca puede alterar retroactivamente resultados ni exceder los límites de temporada.

