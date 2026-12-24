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
- **Duración inicial fija: 15 días exactos (360 horas)**. `endTime = startTime + 360 hours`.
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

#### Fuerza de ataque: reserva distribuida entre cinco ataques

Cada wallet dispone de un máximo de **cinco intentos de ataque por ventana fija de seis horas**. La fuerza ofensiva por ataque se obtiene dividiendo la reserva ofensiva total asignada entre cinco:

`F_A = T_A / 5`

Donde `T_A` es el total de tokens ofensivos asignados a la reserva. Un token equivale a un punto porcentual de fuerza antes de distribuir la reserva entre los cinco ataques.

| Reserva ofensiva total | Fuerza por ataque |
|---:|---:|
| 100 tokens | 20% |
| 200 tokens | 40% |
| 300 tokens | 60% |
| 400 tokens | 80% |
| 500 tokens | 100% |

La fuerza máxima de un ataque es 100%. La tabla representa la fuerza por ataque resultante de la reserva dividida entre cinco; no significa que cada uno de los cinco intentos pueda reutilizar el total de la reserva.

#### Fuerza defensiva y resolución

- La defensa se calcula a partir de la reserva defensiva asignada y se distribuye entre las parcelas del defensor; la parcela objetivo aplica su propio límite defensivo.
- Un token defensivo equivale a un punto porcentual de fuerza, con límite general de 100%; las mejoras defensivas aprobadas pueden elevar el límite de la parcela especializada hasta 110%.
- El atacante gana únicamente cuando `F_A > F_D`. Si `F_A <= F_D`, gana el defensor y no hay robo. El empate favorece siempre al defensor.
- Las fuerzas se toman como snapshot antes de liquidar la producción pendiente del objetivo, para impedir que el botín fortalezca la defensa durante el mismo ataque.
- Cada atacante puede atacar un mismo objetivo una sola vez por ventana fija de seis horas. El límite de cinco intentos es global por wallet, no cinco intentos por parcela; los intentos válidos consumen intento aunque no superen la defensa y el botín sea cero. Los intentos no se acumulan para la siguiente ventana.

#### Fórmula y tabla de botín

`R = P × 0.50 × ((F_A − F_D) / F_A)`

Se aplica solo cuando `F_A > F_D`; en caso contrario, `R = 0`.

- `P` es la producción acumulada disponible y liquidable en la parcela en el instante del ataque, no la producción original ni una cantidad histórica anterior.
- El botín máximo es el 50% de `P`, cuando la defensa es 0%.
- Se conserva la precisión de las fuerzas durante el cálculo y se redondea hacia abajo únicamente el resultado final a la unidad mínima del token.
- No hay un límite global acumulado de robo por parcela; cada atacante está limitado por su propia regla de intentos por objetivo y ventana.

Tabla de referencia cuando la fuerza atacante es 100%:

| Fuerza defensiva | Porcentaje de P robado |
|---:|---:|
| 0% | 50% |
| 25% | 37,5% |
| 50% | 25% |
| 75% | 12,5% |
| 100% | 0% |

#### Liquidación

La producción se liquida al propietario de la parcela y el robo válido transfiere exactamente `R` de elegibilidad del defensor al atacante. El remanente queda para el defensor. El movimiento es atómico y no acuña tokens por el robo.

#### Diferencia pendiente entre regla aprobada y código

En la revisión de esta rama, `CombatMath.calculateLoot` implementa la fórmula de botín descrita y `CombatEngine` resuelve de forma síncrona. Sin embargo, el código actual calcula la fuerza ofensiva como `activeAttackReserve / avatarCount`, mientras que la regla aprobada documentada arriba es `T_A / 5`. Por tanto, **la tabla de reserva ofensiva todavía no está implementada fielmente en el contrato**. No declarar el combate conforme ni desplegarlo hasta corregir esta diferencia y añadir pruebas que cubran los cinco valores de la tabla.

También debe verificarse que el contador de cinco intentos y el bloqueo de repetición por objetivo utilicen exactamente la ventana fija aprobada para el juego. El comportamiento del código debe cotejarse con la definición vigente de rondas antes de producción.

El contrato vigente está en `contracts/contracts/seasonal/CombatEngine.sol`; la matemática está en `contracts/contracts/seasonal/CombatMath.sol`. No está desplegado ni auditado.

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
8. No más de cinco intentos por jugador y ventana.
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

La implementación vigente es síncrona y determinista. La documentación histórica sobre callbacks, timeout, bloqueo asíncrono y proveedor mock corresponde a una versión anterior y no describe el contrato actual.

- Cinco ataques por wallet en ventanas UTC de seis horas; fallidos consumen intento.
- Un atacante necesita avatar soulbound, pero no parcelas.
- Fuerza ofensiva: saldo total dividido por cantidad de avatares.
- Fuerza defensiva: saldo total del defensor dividido por cantidad de parcelas.
- El snapshot de fuerza se toma antes de liquidar la producción pendiente.
- El botín usa la fórmula determinista aprobada; no hay RNG ni porcentaje fijo.
- La liquidación del botín conserva tokens y elegibilidad en una sola transacción.

El contrato y sus pruebas unitarias están en CI, pero aún no están desplegados ni auditados. Faltan integración real en Sepolia, estrés/gas específico del combate y revisión independiente.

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
