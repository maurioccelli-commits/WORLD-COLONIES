# Diseño técnico de contratos on-chain — WORLD COLONIES

**Estado:** especificación técnica y seguimiento de implementación. Algunos contratos estacionales ya están implementados y tienen pruebas escritas; ninguno está desplegado ni auditado. El código histórico de edificios/recursos no implementa este diseño.

## 1. Objetivos

- Red objetivo: World Chain Mainnet (chain ID 480); pruebas en World Chain Sepolia (chain ID 4801).
- Pago de parcelas: WLD oficial en Mainnet y MockWLD exclusivamente en Sepolia.
- Inventario inicial: 18.000 parcelas por temporada (16.500 venta, 1.500 reserva de recompensas). El inventario es configurable por temporada antes de abrir la preventa; no hay un máximo global de 18.000 NFTs.
- Un ERC-20 independiente por temporada.
- Propiedad, producción, combate, elegibilidad, ranking y premios se resuelven on-chain.
- Backend e indexador son auxiliares de lectura; nunca deciden saldos, propiedad ni resultados.

La dirección WLD se validará contra la documentación oficial de World y el explorador antes del despliegue. Nunca se permitirá que el comprador elija el token de pago.

## 2. Contratos y responsabilidades

### 2.1 LandSale

Vende parcelas y distribuye cada pago WLD en una sola transacción.

Estado:
- WLD, LandNFT, PrizeVault, DevelopmentTreasury y CreatorTreasury.
- Precio o tabla de precios versionada.
- Contador de parcelas vendidas y estado de venta.
- Inventario independiente por temporada: total, cupo de venta y reserva de recompensas. Se configura antes de la preventa y queda bloqueado al abrirla.

Flujo:
1. Verifica venta activa, parcela disponible y precio exacto.
2. Recibe WLD del comprador mediante transferFrom.
3. Calcula premios = importe × 7000 / 10000.
4. Calcula desarrollo = importe × 2000 / 10000.
5. Calcula creador = importe - premios - desarrollo. El creador recibe el residuo de redondeo para que la suma sea exactamente el pago.
6. Transfiere a los tres destinos y acuña el NFT.
7. Emite evento con comprador, parcela, importe y tres asignaciones.

La compra es atómica: cualquier fallo revierte pago, distribución y acuñación. Se usa SafeERC20. No se admiten tokens fee-on-transfer ni rebasing. El contrato no tendrá función para retirar fondos de PrizeVault. WLD y destinos se fijan antes de activar la venta; no se cambian retroactivamente.

### 2.2 LandNFT

- ERC-721 con IDs compuestos por temporada y un rango local de hasta 999.999.999; el inventario inicial por temporada es 18.000.
- Solo LandSale puede acuñar.
- No se necesita ERC721Enumerable; los eventos permiten indexación sin coste de almacenamiento adicional.
- No se permite quemar y volver a emitir una parcela.
- **NFT soulbound e intransferible de forma permanente**: solo se permite acuñarlo al comprador original; no se permiten transferencias, ventas secundarias, aprobaciones ni transferencias administrativas.
- El NFT no puede quemarse ni reasignarse. La propiedad permanece vinculada a la wallet que lo compró.

### 2.3 SeasonEventRegistry

Registro oculto por temporada, desactivado por defecto. Guarda ventanas de fechas limitadas a la temporada, cupos, hashes de metadatos y registros de participación. No ejecuta bonificaciones ni recompensas y no tiene permisos para modificar token, producción, combate, ranking, inventario o premios.

### 2.4 SeasonManager

- Registra temporadas con ID incremental, token, inicio, final, parámetros y módulos.
- Despliega un token distinto por temporada.
- **Duración productiva: 15 días exactos (360 horas)**, precedidos por una preventa de 72 horas. `saleOpenTime = startTime - 72 hours`; `endTime = startTime + 360 hours`. Preparación: 5 días con producción y reclamos, sin ataques. Conflicto: 5 días con producción, reclamos y ataques. Guerra Total: 5 días con producción y ataques, sin reclamos. Las compras cierran al comenzar Conflicto.
- El inicio debe ser estrictamente posterior al momento de creación para permitir configurar módulos antes de abrir; la siguiente temporada no puede solaparse con la anterior.
- Inicio y final quedan inmutables desde la creación. El administrador no puede extender, acortar ni reiniciar una temporada.
- El estado activo se deriva del reloj virtual de SeasonManager: `gameTimestamp() >= startTime && gameTimestamp() < endTime`. El reloj se congela durante pausas globales.
- La finalización temporal es automática por regla, aunque la materialización del ranking pueda ejecutarse después.
- Pausas de emergencia no cambian el final ni alteran snapshots.

### 2.5 SeasonToken y EligibilityLedger

El ERC-20 es fungible y negociable; el saldo comercial no es puntuación.

Cada token mantiene:
- `eligibleBalanceOf(wallet)`;
- checkpoints históricos de saldo elegible por timestamp;
- controladores autorizados para producción y combate;
- bloqueos temporales separados de saldo elegible y no elegible para reservas de ataque/defensa, sin alterar la puntuación mientras los tokens están bloqueados;
- bloqueo de nuevas emisiones elegibles y movimientos de elegibilidad al cierre.

La implementación inicial usa checkpoints ordenados por `block.timestamp` y una consulta `eligibleBalanceAtTime(wallet, endTime)` que devuelve el último saldo cuyo timestamp sea estrictamente anterior al cierre. Así, una finalización ejecutada después puede consultar el saldo lógico al cierre aunque existan transferencias comerciales posteriores. Las transferencias ERC-20 normales siguen permitidas tras el cierre, pero no pueden alterar el checkpoint histórico anterior a `endTime`.

Política simétrica y definitiva de elegibilidad y bloqueos:

- **Bloquear no es gastar.** Asignar tokens a ataque o defensa solo los reserva temporalmente. No quema tokens, no cambia su elegibilidad y no altera el ranking.
- Ataque y defensa usan exactamente la misma función de bloqueo. El contrato reserva primero el saldo no elegible disponible y, si no alcanza, reserva saldo elegible. Ambos tipos siguen perteneciendo al jugador y el saldo elegible bloqueado sigue contando para el ranking.
- Mientras estén bloqueados, esos tokens no pueden transferirse, quemarse, utilizarse para mejoras ni asignarse simultáneamente a otra función. Al liberar el bloqueo, vuelven a estar disponibles sin cambiar su origen.
- Los gastos definitivos (mejoras, escudos y otros consumos) consumen primero tokens no elegibles disponibles y después tokens elegibles desbloqueados. Solo la parte elegible efectivamente gastada reduce el ranking.
- Una transferencia ERC-20 ordinaria consume primero tokens no elegibles disponibles y después elegibles desbloqueados. El emisor pierde elegibilidad únicamente por la parte elegible transferida; el receptor recibe siempre tokens no elegibles.
- Comprar tokens en DEX o recibir transferencias ordinarias nunca crea elegibilidad. La producción propia y el botín válido sí la crean/acreditan según las reglas del juego.
- Un robo válido reduce el derecho de producción pendiente de la parcela y emite/acredita únicamente esa misma cantidad al atacante como token elegible. El remanente sigue pendiente y puede ser atacado por otras wallets; cuando el propietario reclama o se liquida el cierre, recibe solo el remanente. La suma de botines y producción finalmente acreditada nunca puede superar la producción bruta acumulada.

La regla es idéntica para atacantes y defensores: la procedencia de los tokens no altera la fuerza obtenida por una misma cantidad bloqueada. La prioridad de bloqueo de saldo no elegible es solo una regla contable uniforme para conservar disponibilidad elegible; no concede fuerza adicional ni puntos de ranking.

Los checkpoints se escriben cada vez que cambia la elegibilidad usando el reloj virtual de la temporada. El coste de gas debe medirse. Las compras de DEX y transferencias normales no pueden llamar a funciones de acreditación.

### 2.6 ProductionEngine

- Producción calculada por tasa fija y tiempo de bloque; no necesita cron central.
- Solo el dueño actual reclama la producción de su parcela.
- Se permite reclamar cuando haya transcurrido al menos una hora desde el último retiro exitoso de esa parcela.
- Actualiza el checkpoint antes de acreditar tokens y elegibilidad.
- No se puede reclamar dos veces el mismo intervalo.
- No existe liquidación por transferencia porque las parcelas son soulbound e intransferibles. La producción siempre pertenece a la wallet propietaria original.
- Al cierre, la producción se calcula solo hasta el límite de temporada.

La tasa base es 1 token/hora en nivel 1 y se duplica por nivel. Los reclamos se limitan a uno por parcela cada hora y se cierran al comenzar Guerra Total. Las compras durante Preparación empiezan a producir desde su confirmación.

### 2.7 CombatEngine

El motor activo es determinista e inmediato; no solicita aleatoriedad ni espera callbacks.

- Cada avatar comprado con WLD representa un ataque, se consume al utilizarlo y no existe límite de compra.
- La primera ofensiva inicia una ventana móvil de seis horas. Los avatares no utilizados expiran al terminar esa ventana; los adquiridos durante ella comparten el mismo vencimiento.
- No se exige que el atacante posea parcelas. Cada wallet puede atacar una misma parcela una vez por ventana; otros atacantes pueden hacerlo y cada combate se resuelve en orden on-chain.
- La reserva ofensiva queda bloqueada durante seis horas desde el primer ataque. La reserva ofensiva no tiene un tope global fijo; está limitada por el saldo libre asignado. Para cada ataque, la fuerza base utiliza la misma escala por nivel que la defensa: 10/20/40/80/160 tokens para 100% en niveles 1 a 5. La cantidad comprometida por cada ataque permanece bloqueada hasta el vencimiento de la ventana y no puede reutilizarse en otro ataque. No se quema ni se consume del saldo total.
- La defensa se bloquea por parcela durante seis horas y se calcula por nivel: 10/20/40/80/160 tokens para 100% de fuerza base en niveles 1 a 5.
- Empate favorece al defensor. El botín es `R = P × 0.50 × (FA − FD) / FA`, solo cuando `FA > FD`. ProductionEngine descuenta R de la producción pendiente acumulada y acredita R al atacante; el resto permanece pendiente para ataques posteriores o reclamo del propietario. Cada unidad de producción se liquida una sola vez.
- Bloquear tokens no altera su elegibilidad. Gastos definitivos consumen primero saldo no elegible y luego elegible; transferencias normales no transmiten elegibilidad.

Escudos y especialización defensiva están integrados en la rama. Antes de producción faltan auditoría, pruebas de estrés/gas y despliegue controlado en Sepolia.

### 2.8 RankingEngine

La primera implementación está en `contracts/contracts/seasonal/RankingEngine.sol` y utiliza un heap máximo indexado:
- `SeasonToken` notifica cada cambio de saldo elegible al RankingEngine configurado antes del inicio.
- La puntuación se actualiza en O(log N), con índice por wallet para impedir duplicados.
- El número de participantes elegibles no se limita por el inventario de parcelas: un combatiente sin parcelas puede obtener elegibilidad mediante botines válidos.
- En el cierre, las actualizaciones posteriores se ignoran. Cualquier cuenta puede liquidar parcelas en lotes de hasta 50 después de `endTime`; RankingEngine solo permite `finalize()` cuando todas las parcelas acuñadas se han liquidado.
- Se extraen hasta `maxWinners` (máximo 30) en O(20 log N), sin recorrer todas las parcelas.
- Las direcciones solo ordenan determinísticamente las wallets empatadas en la vista; PrizeVault agrupa los puntajes iguales y divide por igual la suma de los premios de las posiciones ocupadas.

La implementación tiene pruebas automatizadas para actualizaciones, transferencias entrantes no elegibles, transferencias salientes que consumen elegibilidad, liquidación parcial de botín, ranking y cierre. La suite de contratos y la validación sintáctica del cliente se ejecutan en GitHub Actions. No se aceptará una raíz Merkle calculada por backend como única prueba del ranking sin verificación y disputa on-chain.

### 2.9 Límite técnico del cierre exacto

Una blockchain EVM solo observa transacciones incluidas en bloques. No se puede garantizar que exista un bloque con timestamp exactamente igual al segundo civil configurado. La regla implementable será:

- Operaciones competitivas válidas solo si `gameTimestamp() < endTime` y el juego no está pausado.
- Cuando `gameTimestamp() >= endTime`, todas las operaciones competitivas quedan bloqueadas.
- El estado final es el último estado válido de los bloques cuyo timestamp sea anterior a endTime.
- La finalización posterior usa checkpoints y heap congelados, nunca saldos actuales mutables.

Esto implementa el segundo de corte como límite lógico, aunque no garantiza un bloque físico en ese segundo. Ninguna transacción posterior puede alterar el ranking.

### 2.10 PrizeVault

La primera implementación existe en `contracts/contracts/seasonal/PrizeVault.sol`:
- Recibe exclusivamente WLD ya transferido por ventas autorizadas y registra el depósito por temporada.
- La venta consulta SeasonManager y asigna cada contribución a la temporada actual o a la próxima temporada programada. La búsqueda binaria evita recorrer todas las temporadas; si no existe una temporada vigente/futura o su PrizeVault no está configurado, la compra se revierte antes de cobrar.
- Mantiene contabilidad separada por temporada y no presta, invierte ni aporta liquidez con el pozo.
- Antes del inicio se configura un RankingEngine y un calendario de porcentajes por posición. El calendario debe cubrir todas las posiciones que puede producir el ranking.
- Tras el cierre, cualquier cuenta puede finalizar el ranking y fijar los importes de cada ganador.
- Cada wallet ganadora puede reclamar una sola vez mediante SafeERC20 y ReentrancyGuard.
- No existe función administrativa de retiro. Las posiciones vacantes y los importes no asignados permanecen en el contrato.

La tabla top 30, el reparto de premios por posición, los empates que promedian las posiciones afectadas y el plazo de 30 días desde el cierre real están implementados en RankingEngine y PrizeVault. Deben mantenerse pruebas de regresión y validación de gas.

### 2.11 DevelopmentTreasury y CreatorTreasury

- Reciben 20% y 10% respectivamente.
- Son destinos separados de PrizeVault.
- El fondo de desarrollo queda bajo administración del proyecto; su desglose de gastos es interno y no se publica como obligación del juego.
- Ninguna función de DevelopmentTreasury o CreatorTreasury puede mover fondos desde PrizeVault.
- Las direcciones se fijan antes de activar la venta y se publican para verificación.

## 3. Flujos on-chain

Compra:
Wallet comprador → LandSale → 70% PrizeVault (con registro en la temporada configurada) + 20% DevelopmentTreasury + 10% CreatorTreasury → mint LandNFT.

Producción:
Wallet propietaria permanente del LandNFT → ProductionEngine → SeasonToken → saldo elegible del jugador.

Robo:
CombatEngine → verifica ataque → ProductionEngine descuenta R del derecho pendiente → emite/acredita R al atacante como elegible → el remanente continúa pendiente.

El modelo de botín es una liquidación parcial del derecho de producción: el atacante recibe tokens elegibles por R y el contador de botín acumulado reduce en R la futura liquidación de la parcela. Los reclamos, mejoras y cierre emiten únicamente el remanente.

## 4. Seguridad obligatoria

- OpenZeppelin Contracts con versión fijada.
- SafeERC20, ReentrancyGuard y controles de acceso mínimos.
- Roles separados para venta, temporada, producción, combate y emergencia.
- Configuración crítica bloqueada al comenzar la temporada.
- No existe mint arbitrario para administradores.
- Solo ProductionEngine puede emitir tokens por producción; el robo no crea suministro.
- Checks-effects-interactions y protección contra reentrancia.
- Pausa de emergencia acotada: no cambia saldos históricos, premios ni fecha de cierre.
- Tests unitarios, fuzzing, invariantes, integración y medición de gas.
- Sepolia con MockWLD primero; revisión independiente antes de Mainnet.

## 5. Invariantes obligatorias

1. Pago recibido = 70% + 20% + 10%, exacto hasta la unidad mínima.
2. El inventario de cada temporada no se reduce por debajo de parcelas ya emitidas/entregadas; un ID usado nunca vuelve a estar disponible.
3. PrizeVault solo aumenta con su asignación y no puede ser retirado por módulos operativos.
4. Compras DEX y transferencias entrantes no aumentan elegibilidad.
5. Toda salida consume primero elegibilidad del emisor.
6. Cada intervalo de producción se reclama como máximo una vez.
7. El defensor pierde exactamente lo que el atacante recibe; el suministro no aumenta.
8. No más de un ataque por wallet contra la misma parcela en cada ventana móvil de seis horas; la cantidad de ataques disponibles depende de los avatares adquiridos.
9. No hay cambios de elegibilidad después del límite de temporada.
10. El heap coincide con el orden real de puntuaciones en simulaciones aleatorias.
11. Ninguna posición cobra dos veces ni un administrador puede cambiar ganadores.
12. Tesorerías de desarrollo y creador no pueden retirar desde PrizeVault.

## 6. Orden de implementación

1. Proyecto de contratos limpio y versiones fijadas de Solidity, Hardhat y OpenZeppelin.
2. MockWLD, LandNFT y LandSale con reparto 70/20/10.
3. Tests de IDs compuestos, compras, redondeos, inventario por temporada y separación de tesorerías.
4. SeasonManager y SeasonToken con checkpoints, bloqueos neutrales y consumo no elegible primero.
5. ProductionEngine sin liquidación por transferencias: las parcelas son soulbound e intransferibles. Los ataques solo liquidan parcialmente la producción pendiente; el remanente permanece atacable.
6. RankingEngine y heap indexado; medición de gas a diferentes tamaños.
7. CombatEngine determinista, AvatarShop y ShieldEngine después de validar precios, destinatarios y pruebas.
8. PrizeVault implementado con depósitos por temporada, ranking autorizado y reclamos únicos; ejecutar pruebas económicas y aprobar reglas de empate/no reclamados.
9. Uniswap en módulo separado, tras validar versión y despliegues oficiales en World Chain.
10. Suite completa, fuzzing, invariantes y despliegue de prueba en Sepolia.
11. Revisión de seguridad antes de Mainnet.

## 7. Decisiones pendientes antes de producción

- Precio de parcela, tarifa única o etapas.
- ID elegido por comprador o asignación automática.
- Direcciones definitivas de las tesorerías.
- Regla de empates y premios no reclamados.
- La financiación de premios de temporadas futuras depende de que cada nueva temporada tenga RankingEngine y calendario de premios configurados antes de aceptar compras.
- Tasas de producción y suministro de cada temporada.
- Pruebas de estrés y gas del modelo de producción pendiente parcialmente robable.
- Pruebas de combate determinista, avatares, escudos y límites de gas.
- Fórmulas y ventanas de combate.
- 
- Completar y validar el top 30, reparto por empate, caducidad de premios y límites de gas.
- Versión de Uniswap desplegada en World Chain y estrategia de liquidez.

No desplegar ni aceptar WLD real hasta resolver parámetros críticos, completar pruebas y realizar revisión de seguridad.


## 16. Estado de combate, avatares y escudos

El flujo activo ya no depende de oráculos. Cada avatar comprado en WLD concede un ataque y se consume al usarlo; no hay límite de compra. La primera ofensiva inicia la ventana móvil de seis horas y los avatares no usados expiran al vencer. La reserva de ataque se bloquea durante esa misma ventana; cada ataque compromete una parte distinta y esa parte no se reutiliza hasta el siguiente período. No se queman tokens. El combate es inmediato y determinista, con una sola ofensiva por wallet contra cada parcela durante la ventana. Los escudos duran tres horas, cuestan 10 tokens si no se usa un crédito de recompensa, tienen un máximo de dos activaciones por parcela en 24 horas y seis horas de cooldown después de cada activación. Los ataques contra escudo activo se rechazan antes de consumir el avatar.


## 17. Estado de RankingEngine y liquidación final

El heap indexado ya está implementado y conectado a los cambios de elegibilidad del SeasonToken. El observador se configura una sola vez antes del inicio de temporada. El contrato mantiene puntuaciones en O(log N), admite hasta 18.000 wallets y materializa hasta 30 ganadores tras el cierre. Las actualizaciones posteriores al cierre no modifican el ranking.

El ranking conserva el orden por puntuación y aplica el desempate aprobado: las wallets empatadas comparten por igual la suma de los porcentajes de los puestos ocupados; el siguiente participante ocupa la posición posterior al grupo. En el corte del top 30 solo se comparten los porcentajes incluidos en esas 30 posiciones.


## 18. Estado de PrizeVault — primera implementación

Se incorporó `PrizeVault.sol` y se conectó a `SeasonalLandSale`:

- La venta transfiere el 70% en WLD y registra el depósito con ID de temporada.
- El contrato verifica que los fondos estén realmente recibidos y que la temporada siga abierta.
- El calendario de premios y el RankingEngine se configuran antes del inicio.
- Después del cierre se finaliza el ranking y se fijan importes por wallet.
- Cada ganador reclama una sola vez; no hay retiro administrativo.
- Los premios de puestos vacantes o no asignados permanecen en el contrato.

La tabla top 30, el desempate y el plazo de 30 días están implementados. Los puestos vacantes no se redistribuyen: permanecen reservados durante el mismo plazo y, vencido este, el administrador puede disponer del remanente mediante sweep. La venta enruta cada 70% al pozo de la temporada que SeasonManager haya declarado abierta y lista; cada temporada tiene su propio inventario de hasta 18.000 parcelas.

## Pausa global y reloj virtual

SeasonManager mantiene `gamePaused`, `pausedAt` y `totalPausedSeconds`. `gameTimestamp()` resta el tiempo acumulado de pausa y se mantiene constante mientras la pausa está activa. Cada temporada registra sus módulos de cierre; `verifySeasonClose()` solo marca el cierre después de que toda la producción, el ranking y PrizeVault estén finalizados. `nextSeasonForSale()` no abre la siguiente preventa antes de esa verificación y de la preparación/readiness de la nueva temporada. Los contratos estacionales usan ese reloj para todos los temporizadores y las operaciones de juego consultan el estado de pausa. Los eventos `GamePaused` y `GameResumed` registran wallet administradora, timestamp real, timestamp virtual, duración y motivo. PrizeVault usa tiempo real para el plazo de 30 días contado desde el cierre real de temporada, no desde la fecha en que se ejecute la liquidación final. El script finalize-season.js procesa la liquidación en lotes de hasta 50, fija ranking y premios y registra la verificación on-chain.
