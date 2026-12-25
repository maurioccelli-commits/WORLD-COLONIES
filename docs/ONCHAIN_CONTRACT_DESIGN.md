# Diseño técnico de contratos on-chain — WORLD COLONIES

**Estado:** especificación técnica y seguimiento de implementación. Algunos contratos estacionales ya están implementados y tienen pruebas escritas; ninguno está desplegado ni auditado. El código histórico de edificios/recursos no implementa este diseño.

## 1. Objetivos

- Red objetivo: World Chain Mainnet (chain ID 480); pruebas en World Chain Sepolia (chain ID 4801).
- Pago de parcelas: WLD oficial en Mainnet y MockWLD exclusivamente en Sepolia.
- Máximo global: 18.000 parcelas.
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
- Límite inmutable de 18.000 parcelas.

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

- ERC-721, IDs del 1 al 18.000.
- Solo LandSale puede acuñar.
- No se necesita ERC721Enumerable; los eventos permiten indexación sin coste de almacenamiento adicional.
- No se permite quemar y volver a emitir una parcela.
- **NFT soulbound e intransferible de forma permanente**: solo se permite acuñarlo al comprador original; no se permiten transferencias, ventas secundarias, aprobaciones ni transferencias administrativas.
- El NFT no puede quemarse ni reasignarse. La propiedad permanece vinculada a la wallet que lo compró.

### 2.3 SeasonManager

- Registra temporadas con ID incremental, token, inicio, final, parámetros y módulos.
- Despliega un token distinto por temporada.
- **Duración predeterminada: 15 días**, configurable como cantidad positiva de días enteros sin máximo fijo de 90 días. `endTime = startTime + durationDays × 24 hours`; el timestamp resultante es inmutable.
- El inicio debe ser estrictamente posterior al momento de creación para permitir configurar módulos antes de abrir; la siguiente temporada no puede solaparse con la anterior.
- Inicio y final quedan inmutables desde la creación. El administrador no puede extender, acortar ni reiniciar una temporada.
- El estado activo se deriva del tiempo de bloque: `block.timestamp >= startTime && block.timestamp < endTime`.
- La finalización temporal es automática por regla, aunque la materialización del ranking pueda ejecutarse después.
- Pausas de emergencia no cambian el final ni alteran snapshots.

### 2.4 SeasonToken y EligibilityLedger

El ERC-20 es fungible y negociable; el saldo comercial no es puntuación.

Cada token mantiene:
- `eligibleBalanceOf(wallet)`;
- checkpoints históricos de saldo elegible por timestamp;
- controladores autorizados para producción y combate;
- bloqueo transaccional de la producción recién liquidada durante la liquidación síncrona del robo; el remanente se libera al defensor en la misma operación;
- bloqueo de nuevas emisiones elegibles y movimientos de elegibilidad al cierre.

La implementación inicial usa checkpoints ordenados por `block.timestamp` y una consulta `eligibleBalanceAtTime(wallet, endTime)` que devuelve el último saldo cuyo timestamp sea estrictamente anterior al cierre. Así, una finalización ejecutada después puede consultar el saldo lógico al cierre aunque existan transferencias comerciales posteriores. Las transferencias ERC-20 normales siguen permitidas tras el cierre, pero no pueden alterar el checkpoint histórico anterior a `endTime`.

Política anti-lavado recomendada: **consumo elegible primero**. En cualquier transferencia ERC-20 saliente, se reduce primero el saldo elegible del emisor hasta el mínimo entre importe transferido y elegibilidad disponible. Una transferencia entrante nunca acredita elegibilidad. Por tanto:
- compras en Uniswap no aumentan elegibilidad;
- transferencias entrantes no aumentan elegibilidad;
- ventas y transferencias salientes consumen primero elegibilidad;
- solo producción reclamada y robos válidos pueden acreditar elegibilidad.

Es una política conservadora: incluso si el jugador pretendía transferir tokens comprados, la salida consume primero su saldo elegible. La interfaz debe advertirlo antes de cada venta o transferencia. El robo no usa una transferencia ERC-20 ordinaria: descuenta exactamente R al defensor y acredita exactamente R al atacante. La suma de elegibilidad no aumenta.

Los checkpoints se escriben cada vez que cambia la elegibilidad. El coste de gas debe medirse. Las compras de DEX y transferencias normales no pueden llamar a funciones de acreditación.

### 2.5 ProductionEngine

- Producción calculada por tasa fija y tiempo de bloque; no necesita cron central.
- Solo el dueño actual reclama la producción de su parcela.
- Se permite reclamar cuando haya transcurrido al menos una hora desde el último retiro exitoso de esa parcela.
- Actualiza el checkpoint antes de acreditar tokens y elegibilidad.
- No se puede reclamar dos veces el mismo intervalo.
- No existe liquidación por transferencia porque las parcelas son soulbound e intransferibles. La producción siempre pertenece a la wallet propietaria original.
- Al cierre, la producción se calcula solo hasta el límite de temporada.

Tasa, fracciones, límite de acumulación y tratamiento de compras a mitad de temporada siguen pendientes.

### 2.6 CombatEngine

La regla económica aprobada para el combate es **determinista y síncrona**: el resultado se calcula y liquida dentro de la misma transacción. No hay proveedor de aleatoriedad, oráculo, semilla externa ni sorteo.

#### Fuerza ofensiva por avatar

La reserva ofensiva activa se distribuye equitativamente entre todos los avatares de combate del jugador. No existe divisor fijo de cinco:

`F_A = T_A / N_A`

`T_A` es la reserva ofensiva activa y `N_A` la cantidad de avatares de combate del jugador. Cada token asignado equivale a un punto porcentual antes de distribuir la reserva. Ejemplos:

| Avatares | Reserva | Tokens por avatar | Fuerza por avatar |
|---:|---:|---:|---:|
| 1 | 100 | 100 | 100% |
| 2 | 200 | 100 | 100% |
| 2 | 100 | 50 | 50% |
| 4 | 100 | 25 | 25% |
| 10 | 100 | 10 | 10% |

La cantidad de avatares determina la cantidad de ataques disponibles por ronda. No se aplica un límite fijo general de cinco ataques.

#### Fuerza defensiva por parcela: todos los niveles

La reserva defensiva activa se reparte en partes iguales entre **todas las parcelas del jugador**, sin separar por nivel o especialización.

- `T_D`: reserva defensiva activa total.
- `N_P`: cantidad total de parcelas del jugador.
- `S_D = T_D / N_P`: tokens asignados a cada parcela.
- `Q_L`: requisito de tokens para alcanzar 100% según el nivel de esa parcela.
- `F_D = (S_D / Q_L) × 100`: defensa individual antes del tope.

| Nivel | Tokens para 100% |
|---:|---:|
| 1 | 100 |
| 2 | 200 |
| 3 | 400 |
| 4 | 800 |
| 5 | 1.600 |

Ejemplo: con 4 parcelas y 400 tokens, cada una recibe 100 tokens; una parcela nivel 1 alcanza 100%, nivel 2 alcanza 50% y nivel 3 alcanza 25%. La especialización defensiva puede habilitar un máximo de 110%; las demás mantienen 100%.


**Regla de costo de mejora especializada:** las subidas de nivel cuestan 10, 20, 40 y 80 CLY (1→2, 2→3, 3→4 y 4→5). Si la parcela es minera o defensiva, se agrega un 25% sobre el costo base de cada subida: los costos finales son 12,5; 25; 50 y 100 CLY respectivamente. El recargo se calcula por separado en cada mejora, sin acumularse ni capitalizarse. No se aplica a los tokens de protección. Estos últimos dependen únicamente del nivel de la parcela y son iguales para parcelas comunes, mineras y defensivas: 100/200/400/800/1.600 tokens para los niveles 1–5.

Las reservas de ataque y defensa son exclusivas: los tokens bloqueados en una no pueden gastarse, transferirse ni asignarse a la otra.

#### Resultado y fórmula del botín

- El atacante gana únicamente si `F_A > F_D`; el empate favorece al defensor.
- `P` es la producción acumulada disponible para robo en la parcela en el instante del ataque.
- `R = P × 0.50 × ((F_A − F_D) / F_A)`, solo cuando `F_A > F_D`; en caso contrario, `R = 0`.
- El máximo botín es 50% de `P`. Se conserva la precisión de las fuerzas y se redondea hacia abajo solo el resultado final a la unidad mínima del token.
- La producción se liquida al propietario y el robo válido transfiere exactamente `R` de elegibilidad del defensor al atacante, sin acuñar tokens. La operación es atómica.

#### Rondas y repetición

Las rondas son fijas a las 22:00, 04:00, 10:00 y 16:00, horario de Argentina (UTC−3). No es un cooldown móvil. Cada avatar puede atacar una misma parcela objetivo como máximo una vez por ronda; el número de ataques disponibles por ronda corresponde a los avatares habilitados del jugador. No hay límite acumulado global de robo por parcela.

#### Diferencia pendiente entre regla aprobada y código

La defensa igualitaria por nivel está implementada en `CombatEngine` y `LandProgression`. La revisión `89df76068b17463e40a3b83c398c80ac77141d96` sustituye el límite fijo de cinco ataques por capacidad equivalente a la cantidad de avatares y alinea las rondas con el horario argentino (UTC−3). CI aprobada: 100 pruebas de contratos y ambos jobs. Aún faltan pruebas de reservas exclusivas, integración real en Sepolia, medición de gas y auditoría independiente. No declarar el combate completo ni desplegarlo hasta cerrar esas brechas.

El contrato está en `contracts/contracts/seasonal/CombatEngine.sol`; la matemática está en `contracts/contracts/seasonal/CombatMath.sol`. No está desplegado ni auditado.

### 2.7 RankingEngine

La primera implementación está en `contracts/contracts/seasonal/RankingEngine.sol` y utiliza un heap máximo indexado:
- `SeasonToken` notifica cada cambio de saldo elegible al RankingEngine configurado antes del inicio.
- La puntuación se actualiza en O(log N), con índice por wallet para impedir duplicados.
- El máximo de parcelas es 18.000. No se debe inferir de ello un máximo de wallets participantes: un atacante puede participar con avatares sin poseer parcelas. La elegibilidad para ranking/premios es independiente del saldo total que determina fuerza de combate.
- En el cierre, las actualizaciones posteriores se ignoran. Cualquier cuenta puede ejecutar `finalize()` después de `endTime`.
- Se extraen hasta `maxWinners` (máximo 30 posiciones) en O(30 log N), sin recorrer las 18.000 parcelas.
- Para puntuaciones iguales, la dirección ascendente solo ordena técnicamente las wallets. La regla económica de empate ya acordada debe aplicarse en PrizeVault y no puede sustituirse por ese orden técnico.

La implementación tiene pruebas escritas para actualizaciones, transferencias entrantes no elegibles, transferencias salientes que consumen elegibilidad y finalización. La suite completa aún debe ejecutarse en CI. No se aceptará una raíz Merkle calculada por backend como única prueba del ranking sin verificación y disputa on-chain.

### 2.8 Límite técnico del cierre exacto

Una blockchain EVM solo observa transacciones incluidas en bloques. No se puede garantizar que exista un bloque con timestamp exactamente igual al segundo civil configurado. La regla implementable será:

- Operaciones competitivas válidas solo si block.timestamp < endTime.
- En el primer bloque con block.timestamp >= endTime, todas las operaciones competitivas quedan bloqueadas.
- El estado final es el último estado válido de los bloques cuyo timestamp sea anterior a endTime.
- La finalización posterior usa checkpoints y heap congelados, nunca saldos actuales mutables.

Esto implementa el segundo de corte como límite lógico, aunque no garantiza un bloque físico en ese segundo. Ninguna transacción posterior puede alterar el ranking.

### 2.9 PrizeVault

La primera implementación existe en `contracts/contracts/seasonal/PrizeVault.sol`:
- Recibe exclusivamente WLD ya transferido por ventas autorizadas y registra el depósito por temporada.
- La venta consulta SeasonManager y asigna cada contribución a la temporada actual o a la próxima temporada programada. La búsqueda binaria evita recorrer todas las temporadas; si no existe una temporada vigente/futura o su PrizeVault no está configurado, la compra se revierte antes de cobrar.
- Mantiene contabilidad separada por temporada y no presta, invierte ni aporta liquidez con el pozo.
- Antes del inicio se configura un RankingEngine y un calendario de porcentajes por posición. El calendario debe cubrir todas las posiciones que puede producir el ranking.
- Tras el cierre, cualquier cuenta puede finalizar el ranking y fijar los importes de cada ganador.
- Cada wallet ganadora puede reclamar una sola vez mediante SafeERC20 y ReentrancyGuard.
- No existe función administrativa de retiro. Las posiciones vacantes y los importes no asignados permanecen en el contrato.

El calendario se fija por temporada para 30 puestos. La tabla proporcional y la regla de empates ya están acordadas funcionalmente, pero sus valores exactos deben copiarse desde el acuerdo vigente al calendario on-chain. PrizeVault aún no implementa el reparto económico de los empates.

### 2.10 DevelopmentTreasury y CreatorTreasury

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
CombatEngine → verifica ataque → descuenta botín de parcela → elegibilidad del defensor menos R → elegibilidad del atacante más R.

La contabilidad del botín debe escoger un modelo único: tokens custodiados en contrato o saldo interno respaldado por emisión/transferencia. No se pueden mezclar modelos sin reconciliación que impida duplicación.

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
2. Nunca existen más de 18.000 NFTs ni se vende dos veces un ID.
3. PrizeVault solo aumenta con su asignación y no puede ser retirado por módulos operativos.
4. Compras DEX y transferencias entrantes no aumentan elegibilidad.
5. Toda salida consume primero elegibilidad del emisor.
6. Cada intervalo de producción se reclama como máximo una vez.
7. El defensor pierde exactamente lo que el atacante recibe; el suministro no aumenta.
8. La disponibilidad de ataques por ronda corresponde a los avatares habilitados; cada avatar solo puede atacar una vez al mismo objetivo por ronda fija.
9. No hay cambios de elegibilidad después del límite de temporada.
10. El heap coincide con el orden real de puntuaciones en simulaciones aleatorias.
11. Ninguna posición cobra dos veces ni un administrador puede cambiar ganadores.
12. Tesorerías de desarrollo y creador no pueden retirar desde PrizeVault.

## 6. Orden de implementación

1. Proyecto de contratos limpio y versiones fijadas de Solidity, Hardhat y OpenZeppelin.
2. MockWLD, LandNFT y LandSale con reparto 70/20/10.
3. Tests de 18.000 IDs, compras, redondeos, inventario y separación de tesorerías.
4. SeasonManager y SeasonToken con checkpoints y consumo elegible primero.
5. ProductionEngine sin liquidación por transferencias: las parcelas son soulbound e intransferibles.
6. RankingEngine y heap indexado; medición de gas a diferentes tamaños.
7. CombatEngine determinista con fórmulas y fuerza por avatar/parcela ya implementadas.
8. PrizeVault implementado con depósitos por temporada, ranking autorizado y reclamos únicos; ejecutar pruebas económicas y aprobar reglas de empate/no reclamados.
9. Uniswap en módulo separado, tras validar versión y despliegues oficiales en World Chain.
10. Suite completa, fuzzing, invariantes y despliegue de prueba en Sepolia.
11. Revisión de seguridad antes de Mainnet.

## 7. Decisiones pendientes antes de producción

- Precio de parcela, tarifa única o etapas.
- Direcciones definitivas de las tesorerías.
- Implementar la regla de empates ya acordada y verificar el tratamiento de premios no reclamados.
- La financiación de premios de temporadas futuras depende de que cada nueva temporada tenga RankingEngine y calendario de premios configurados antes de aceptar compras.
- Tasas de producción y suministro de cada temporada.
- Modelo contable del botín acumulado.
- No se requiere VRF para el resultado económico del combate vigente; cualquier RNG futuro requiere una mecánica aprobada por separado.
- Fórmulas y ventanas de combate.
- 
- Validación del ranking de 30 puestos, implementación de la regla de empates acordada y límites de gas.
- Versión de Uniswap desplegada en World Chain y estrategia de liquidez.

No desplegar ni aceptar WLD real hasta resolver parámetros críticos, completar pruebas y realizar revisión de seguridad.


## 16. Estado vigente de CombatEngine

La implementación vigente debe ser síncrona y determinista. La documentación histórica sobre callbacks, timeout, bloqueo asíncrono y proveedor mock corresponde a una versión anterior.

- Fuerza ofensiva individual: reserva ofensiva activa dividida entre la cantidad de avatares.
- La reserva defensiva activa se divide por igual entre todas las parcelas; cada cuota se convierte en defensa según el requisito de tokens del nivel de la parcela.
- La cantidad de ataques disponibles por ronda corresponde a los avatares habilitados; no existe límite fijo general de cinco ataques.
- Cada avatar puede atacar el mismo objetivo una sola vez por ronda fija: 22:00, 04:00, 10:00 y 16:00, horario de Argentina (UTC−3).
- El snapshot de fuerza se toma antes de liquidar la producción pendiente.
- El botín usa la fórmula determinista aprobada; no hay RNG ni porcentaje fijo.
- La liquidación del botín conserva tokens y elegibilidad en una sola transacción.

El cálculo de defensa igualitaria por nivel ya está incorporado y cuenta con prueba de integración para una cartera mixta. La CI de esa revisión aprobó 99 pruebas de contratos. La capacidad por avatar y la alineación horaria argentina también están implementadas y cubiertas por CI aprobada. El combate no está desplegado ni auditado. Faltan pruebas de reservas exclusivas, integración real en Sepolia, medición de gas y revisión independiente.

## 17. Estado de RankingEngine — primera implementación

El heap indexado ya está implementado y conectado a los cambios de elegibilidad del SeasonToken. El observador se configura una sola vez antes del inicio de temporada. El contrato mantiene puntuaciones en O(log N), no impone un máximo de wallets derivado del inventario de parcelas y está configurado para 30 posiciones; el tratamiento económico de empates debe integrarse con PrizeVault. Las actualizaciones posteriores al cierre no modifican el ranking.

El orden por dirección ascendente es únicamente técnico. La regla de empates y la tabla proporcional de 30 puestos ya están acordadas funcionalmente, pero todavía no están implementadas en PrizeVault. Faltan pruebas de estrés y medición de gas.


## 18. Estado de PrizeVault — primera implementación

Se incorporó `PrizeVault.sol` y se conectó a `SeasonalLandSale`:

- La venta transfiere el 70% en WLD y registra el depósito con ID de temporada.
- El contrato verifica que los fondos estén realmente recibidos y que la temporada siga abierta.
- El calendario de premios y el RankingEngine se configuran antes del inicio.
- Después del cierre se finaliza el ranking y se fijan importes por wallet.
- Cada ganador reclama una sola vez; no hay retiro administrativo.
- Los premios de puestos vacantes o no asignados permanecen en el contrato.

La tabla proporcional de 30 puestos y la regla de empates están acordadas; falta incorporarlas exactamente a PrizeVault. La política de premios no reclamados debe verificarse contra el acuerdo funcional antes de producción. La venta enruta cada 70% al pozo de la temporada actual o a la siguiente programada mientras queden parcelas por vender. Como el inventario está limitado a 18.000, la financiación de temporadas posteriores al agotamiento del inventario requiere una regla adicional.


## Regla aprobada para CombatEngine: comparación de fuerzas y liquidación del botín

Esta regla prevalece sobre las menciones anteriores a tasa de robo parametrizada, fórmula provisional o probabilidad aleatoria de éxito cuando se trate del cálculo del resultado económico del combate.

En el instante de resolver el ataque, `P` representa exclusivamente la producción acumulada que sigue disponible para robo en la parcela objetivo, después de retiros y robos anteriores. No se utiliza la producción original ni el acumulado histórico bruto.

- `F_A`: fuerza de ataque calculada para el atacante.
- `F_D`: fuerza defensiva calculada para la parcela objetivo.
- `P`: producción disponible al instante del ataque.
- `R`: importe del botín.

`R = P × 0.50 × ((F_A − F_D) / F_A)`, solo si `F_A > F_D`. Si `F_A <= F_D`, `R = 0`. El porcentaje máximo es 50% de P.

La comparación es directa: una ventaja mínima puede ganar y generar un botín mínimo; empate o desventaja no generan robo. No se debe aplicar una probabilidad aleatoria para cambiar este resultado económico. Las fuerzas no se redondean antes de compararse. La implementación debe usar punto fijo con precisión suficiente y redondear hacia abajo únicamente el importe final a la unidad mínima del token. No se permite redondeo hacia arriba.

No hay límite acumulado global de robos por parcela. Cada atacante puede atacar cada objetivo una sola vez por período, además del límite general de intentos por jugador. Los intentos fallidos consumen el intento conforme a la regla general.

La liquidación debe ser atómica: reducir exactamente R de la cantidad robable/elegible del defensor y acreditar exactamente R al atacante, sin aumentar el suministro ni duplicar elegibilidad. Si el ataque no supera la defensa, no se transfiere botín. La misma producción disponible no puede quedar reservada o ser liquidada por dos ataques simultáneos.

Tabla de referencia con fuerza de ataque 100%:

| Fuerza de ataque | Fuerza defensiva | Botín sobre P |
|---:|---:|---:|
| 100% | 0% | 50% |
| 100% | 25% | 37,5% |
| 100% | 50% | 25% |
| 100% | 75% | 12,5% |
| 100% | 100% | 0% |

Ejemplos con P = 1.000: defensa 99,9% produce 0,5 tokens de botín; defensa 99% produce 5; defensa 98% produce 10. La fórmula completa y sus reglas funcionales se encuentran también en `docs/SEASONAL_GAMEPLAY_SPEC.md`.

Esta especificación define el cálculo del botín. No declara que el CombatEngine actual ya lo implemente: el código debe revisarse y actualizarse, y sus pruebas deben cubrir precisión, límites, concurrencia, doble ataque al mismo objetivo y conservación exacta de elegibilidad.

## Administración, multisig y salvaguardas

- Los contratos con autoridad administrativa deben quedar bajo una Safe compatible con exactamente tres propietarios distintos y umbral 2-de-3. No se aceptan módulos habilitados que puedan ejecutar operaciones por fuera del umbral.
- El despliegue configura primero todos los contratos con la cuenta de despliegue, valida la Safe y transfiere al final la propiedad de SeasonManager, PrizeVault, SeasonalLandNFT, SeasonalLandSale, CombatAvatarNFT y CombatAvatarSale. Cada transferencia se verifica leyendo `owner()`.
- La pestaña administrativa puede mostrar diagnósticos a los firmantes reconocidos, pero las transacciones administrativas requieren conectar la propia Safe y ejecutarse a través de ella.
- La entrega manual de un premio es una salvaguarda, no una corrección arbitraria del ranking. `PrizeVault.claimPrizeFor(seasonId, winner)` solo paga un importe ya asignado por el proceso finalizado; comparte `prizeClaimed` y `totalAccounted` con el reclamo normal, usa protección anti-reentrada y emite un evento administrativo.
- No existe una función administrativa para cambiar ganadores, puntuaciones o importes después del cierre. Una disputa de ranking debe resolverse con un procedimiento específico, evidencia verificable y un cambio contractual revisado; no con edición discrecional de saldos.
- La concesión de parcelas o avatares requiere PlayerRegistry y funciones de emisión administrativa con límites, eventos y autorización 2-de-3. Hasta que esos componentes estén implementados y probados, las concesiones permanecen deshabilitadas; los NFT siguen siendo soulbound.


## Registro de jugadores y concesiones administrativas

- `PlayerRegistry` permite que cada wallet se registre por sí misma una sola vez. No hay baja ni reasignación de identidad. La concesión administrativa exige que el destinatario ya esté registrado.
- `AdminAssetController` termina bajo propiedad de la Safe 2-de-3; el deployer solo conserva propiedad temporal durante el cableado inicial. Es el único controlador autorizado para emitir parcelas y avatares administrativos; cada operación emite eventos y valida el registro del destinatario.
- La concesión de una parcela es atómica: se emite el NFT soulbound y se asigna su nivel (1–5) y tipo (común, minera o defensiva) en el contrato de progresión de esa temporada. Si falla cualquiera de los pasos, toda la transacción se revierte.
- Cada parcela conserva su ID único dentro del máximo global de 18.000. No se puede volver a conceder una parcela ya emitida. Las concesiones de avatares aceptan de 1 a 100 por transacción; el contrato de NFT no admite transferencias ni aprobaciones.
- El controlador puede asociar una sola progresión por temporada. Para temporadas futuras, el nuevo `LandProgression` debe pertenecer a la misma Safe y quedar vinculado por una transacción de la Safe antes de conceder parcelas.
- El registro no se exige para compras normales; se exige específicamente para las concesiones administrativas. Los compradores pueden registrarse desde la pestaña Mi colonia.


## Regla vigente de reparto defensivo

La reserva defensiva activa se reparte en partes iguales entre todas las parcelas del jugador, sin importar su nivel o especialización. La defensa de cada parcela se calcula luego con el requisito de protección de su nivel (100/200/400/800/1.600 tokens para niveles 1–5), aplicando el tope de 100% o 110% para especialización defensiva.


### 2.10 Administración y evolución de permisos

- **Etapa inicial:** una única dirección administradora, controlada por el propietario del proyecto. No se exige Safe ni tres billeteras independientes.
- La misma dirección es propietaria de los contratos administrativos `Ownable`; el frontend habilita acciones únicamente cuando la billetera conectada coincide con el propietario on-chain. Los contratos de juego siguen ejecutando producción, combate, ranking y reglas de premios sin firmas humanas por partida.
- La configuración de despliegue usa `ADMIN_OWNER_ADDRESS`. Si se omite, se utiliza la dirección de la cuenta operadora. La dirección puede ser una EOA en la etapa actual o una cuenta inteligente compatible (por ejemplo Safe) en una etapa posterior.
- **Futuro multisig:** se podrá transferir la propiedad de los contratos a una Safe configurada con los firmantes y umbral que se aprueben en ese momento. La Safe será el propietario on-chain; no se introduce un contrato de permisos propio ni se cambia la semántica de `onlyOwner`.
- La transición de EOA a Safe requiere verificar la dirección, los propietarios, el umbral y los módulos habilitados, y ejecutar/confirmar las transferencias de propiedad de todos los contratos pertinentes. No basta con cambiar una variable del frontend.
- El flujo de creación y configuración de temporadas futuras todavía contiene pasos específicos para Safe Transaction Builder; debe adaptarse para admitir ejecución directa por el propietario individual antes de considerarse completo en esta etapa.


## Motor de eventos y token individual por temporada — 24-12-2026

### Decisiones de arquitectura
- Cada temporada tiene un ERC-20 propio, desplegado por `SeasonManager.createSeason`. La dirección del token, el ID y la ventana temporal quedan registrados en `SeasonManager.seasons(seasonId)`. No se comparte ni se reutiliza el token entre temporadas.
- Los módulos de producción, ranking, combate y progresión se construyen para un `seasonId` y resuelven/verifican la dirección del token de esa temporada. El token comprueba además que los módulos autorizados corresponden a su propio manager/temporada. La configuración debe rechazar cruces entre temporadas.
- `SeasonManager` ya ofrece duración por temporada: 15 días por defecto y una sobrecarga que admite días enteros positivos sin máximo fijo de 90 días. Inicio y final son inmutables después de crear la temporada y las temporadas no pueden solaparse. Una duración diferente se decide al crear la siguiente temporada; no se extenderá ni acortará retroactivamente una temporada ya iniciada.

### Motor de eventos
- `SeasonEventEngine` registra eventos por `seasonId`, con tipo, inicio, fin, parámetro y estado habilitado. Limita cada temporada a 32 eventos y valida que el intervalo esté dentro de la temporada.
- La primera clase implementada es `ProductionMultiplier`; 10.000 BPS = producción normal y 20.000 BPS = X2. El contrato evita solapamientos de eventos de multiplicador habilitados y no permite cambiar el evento una vez iniciado. El propietario puede deshabilitar un evento antes de su inicio.
- El script `deploy-season-modules.js` despliega una instancia de `SeasonEventEngine` por temporada, con el mismo propietario administrativo que los demás módulos.
- `SeasonManager.setSeasonEventEngine` enlaza una única instancia por temporada antes de `startTime`; verifica que el motor apunte al mismo SeasonManager, que comparta el propietario administrativo y bloquea una segunda configuración.
- `ProductionEngine` consulta ese motor y calcula producción ponderada por segundos exactos dentro de cada intervalo. 20.000 BPS duplica exclusivamente la producción generada durante la ventana X2; el resto del tiempo conserva la tarifa normal. No multiplica saldos previos, botines, fuerza, premios, compras ni otras operaciones.
- El residuo de la división temporal se conserva por parcela entre reclamaciones, de modo que dividir una ventana X2 en varias reclamaciones no pierde fracciones. El mismo `_settleLand` sirve para reclamos, liquidación previa al combate y cierre global.
- `deploy-season-modules.js` despliega el motor por temporada y lo conecta: el modo propietario individual ejecuta la configuración; el lote Safe incorpora la llamada `setSeasonEventEngine` (ocho transacciones en total).
- Pruebas nuevas cubren intervalos que empiezan/terminan dentro de una hora, reclamaciones separadas con residuo, producción normal fuera del evento, liquidación X2 al cierre, liquidación previa al combate, propiedad del motor y prevención de solapamientos al reactivar eventos. La prueba de integración invoca `settleForCombat` durante un evento X2 y verifica que el crédito adicional se limita a producción.
- El motor queda extensible para futuros tipos de eventos. La duración variable de temporadas se gestiona en `SeasonManager` al crear cada temporada; no se modifica el final inmutable mediante un evento.

### Pruebas añadidas
- `SeasonEventEngine.test.js`: programación X2 y lectura dentro/fuera de ventana, rechazo de solapamientos, ventanas inválidas, multiplicadores fuera de rango, deshabilitación previa y control de propietario.
- `SeasonManager.test.js`: token distinto por temporada, duración corta y larga, y rechazo de duración cero y de desbordamiento del timestamp.
- CI aprobada en https://github.com/maurioccelli-commits/WORLD-COLONIES/actions/runs/51704093237: 48 archivos Solidity compilados, 120 pruebas de contratos aprobadas, validaciones web/scripts/Safe/Devnet correctas y ranking-stress con 18.050 participantes en Hardhat local.
- No se desplegó ningún contrato en Sepolia/Mainnet ni se ejecutaron transacciones de usuario.


## Duración configurable y fases automáticas de temporada — 24-12-2026

- La duración se configura al crear cada temporada como una cantidad positiva de días enteros, sin máximo fijo de 90 días. El valor predeterminado, si no se indica otro, es 15 días.
- El contrato calcula automáticamente tres fases iguales en tiempo exacto: **Producción**, **Producción + ataques** y **Guerra total**. Las transiciones ocurren al cumplirse un tercio y dos tercios de la duración total.
- Ejemplos: 5 días = 40 horas por fase; 10 días = 80 horas por fase; 30 días = 10 días por fase.
- Las fechas de inicio y fin son inmutables después de crear la temporada. La duración de una temporada activa no puede cambiarse; se configura la siguiente temporada de forma independiente.
- Cada temporada sigue teniendo su propio token ERC-20, sin reutilización ni mezcla entre temporadas.
- SeasonManager expone phaseAt(seasonId, timestamp) y currentSeasonPhase(seasonId) para consultar la fase derivada del calendario.
- El script create-season.js acepta SEASON_DURATION_DAYS; si se omite, usa 15. La creación directa y los lotes Safe incluyen el mismo valor.
- Se añadieron pruebas para duraciones de 5, 10, 30 y 365 días, límites exactos de transición, temporada predeterminada y rechazo de duración cero.
- La implementación debe pasar CI antes de considerarse validada. No se despliega ni fusiona automáticamente.


### Reglas contractuales de fases de temporada

- `ProductionEngine` permite reclamar en fases 1 y 2, bloquea reclamos de jugador durante fase 3 y permite la liquidación final después del cierre exacto.
- La liquidación de producción previa a un combate solo se acepta en fases 2 y 3 y desde una dirección registrada como `combatController` en el token de esa temporada.
- `CombatEngine.attack` solo puede ejecutarse en fases 2 y 3; fase 1 es exclusivamente productiva.
- El script `deploy-season-modules.js` despliega el `CombatEngine` específico de temporada y debe autorizarlo en el token mediante `SeasonManager.setSeasonModule(seasonId, combatEngine, false, true)`. Para el despliegue se requiere `COMBAT_AVATAR_NFT_ADDRESS`.
- Estas reglas tienen pruebas unitarias/de integración aprobadas por CI: 110 pruebas de contratos y compilación de 46 archivos Solidity en https://github.com/maurioccelli-commits/WORLD-COLONIES/actions/runs/51676175919 (commit de código `37ae332e`). La verificación operacional en Sepolia y la auditoría independiente siguen pendientes.


## Cierre de temporada: liquidación global y ranking congelado

El timestamp `endTime` es el límite exacto de producción. Al llegar, se bloquean reclamaciones de jugadores, ataques y movimientos de elegibilidad que pudieran alterar la clasificación. ProductionEngine liquida cada parcela hasta `endTime`, incluyendo la fracción proporcional de la última hora y descontando lo ya reclamado/liquidado.

La liquidación recorre los IDs emitidos hasta `SeasonalLandNFT.highestMintedLandId()` en lotes de hasta 100. Los importes se agrupan por propietario dentro de cada lote y se acreditan a su saldo elegible; los lotes posteriores se acumulan en el mismo saldo del usuario. Solo al procesar todas las parcelas se marca `productionFinalized` en ProductionEngine y SeasonToken. En esa misma transacción se inicia RankingEngine con las puntuaciones completas. La instantánea congela cambios de puntuación; conserva el top premiado y todos los empates en el último puesto. La lectura de empates excepcionalmente grandes continúa en lotes de hasta 100, sin permitir cambios de elegibilidad mientras tanto.

`ProductionEngine.finalizeSeason(maxLandIds)` es permissionless y solo funciona después de `endTime`. `RankingEngine.continueFinalization(maxEntries)` también es permissionless después de que la producción se haya marcado finalizada. `SeasonToken` no permite nuevas emisiones de producción una vez completada la liquidación y bloquea transferencias ordinarias durante el intervalo entre el cierre y la instantánea final.

**Límite EVM:** los contratos no pueden iniciar transacciones sin una llamada externa y una liquidación de 18.000 parcelas no cabe en una sola transacción. Se incorpora `scripts/finalize-season.js` como ejecutor/keeper que envía las tandas en Sepolia; el entorno de producción deberá programar y monitorizar ese keeper. Cualquier cuenta puede actuar como fallback permissionless. El resultado y todos los cálculos permanecen on-chain.


### Keeper programado para cierre de temporada

`.github/workflows/season-finalizer.yml` consulta cada cinco minutos la temporada configurada en `main` y ejecuta el script de cierre por lotes. No envía transacciones mientras no esté definido el secreto `CONFIRM_SEASON_FINALIZATION=YES`. Requiere también `DEPLOYER_PRIVATE_KEY`, `WORLDCHAIN_SEPOLIA_RPC_URL` y las variables `SEASON_MANAGER_ADDRESS`, `PRODUCTION_ENGINE_ADDRESS`, `PRIZE_VAULT_ADDRESS` y `SEASON_ID`. El workflow todavía no está activo: requiere que el código llegue a `main` y que el propietario configure los secretos/variables. El keeper es solo el disparador externo; la liquidación, acreditación y snapshot se ejecutan en los contratos.
