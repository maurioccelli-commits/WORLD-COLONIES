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
- bloqueo temporal de saldo elegible reservado para ataques pendientes, sin alterar la puntuación histórica mientras se espera aleatoriedad;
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

Existe una primera implementación asíncrona en `contracts/contracts/seasonal/CombatEngine.sol`, con proveedor de aleatoriedad inyectable y un mock exclusivo para pruebas locales.

- Cinco intentos por wallet en ventanas alineadas a UTC de seis horas; una solicitud consume intento y no se devuelve si expira.
- Solo se puede atacar una parcela rival con producción pendiente.
- La implementación actual liquida la producción pendiente al propietario y bloquea esa cantidad elegible mientras espera una respuesta del proveedor aleatorio. Este flujo es provisional y no representa todavía la regla económica aprobada.
- La fuerza de combate debe calcularse con el saldo TOTAL (`balanceOf`), incluidos tokens comprados; la elegibilidad separada solo determina ranking y premios.
- Escala aprobada: cada token aporta 1 punto porcentual de fuerza. La fuerza ofensiva total se distribuye equitativamente entre los avatares de combate del atacante; la fuerza defensiva total se distribuye equitativamente entre las parcelas del defensor. En unidades de porcentaje con precisión de 18 decimales, la fuerza por unidad es `balanceOf(wallet) / cantidadDeUnidades`. Por ejemplo, 100 tokens son 100% con un avatar o una parcela, 50% por unidad con dos y 25% por unidad con cuatro.
- `CombatMath.forcePerUnit` implementa y prueba esta operación matemática aislada, pero todavía no está conectada a `CombatEngine`.
- **Dependencia pendiente:** el repositorio todavía no contiene un contrato/registro on-chain de avatares ni una interfaz que permita consultar cuántos avatares de combate posee una wallet. La regla ya está definida en `docs/AVATAR_SYSTEM_SPEC.md`: los avatares son NFT ERC-721 soulbound, permanentemente intransferibles, no vendibles, no regalables, sin aprobaciones, operadores, burn ni reasignación administrativa. Precio: 2,50 WLD por avatar, sin límite por wallet; venta con reparto 70/20/10. No se debe inventar el recuento ni sustituirlo por parcelas del atacante. Antes de integrar la fuerza ofensiva hay que implementar `avatarCountOf(wallet)` como fuente verificable on-chain. El atacante no necesita poseer parcelas para atacar.
- La regla aprobada no utiliza una probabilidad aleatoria ni una tasa fija de robo: compara directamente fuerza de ataque y defensa, y calcula R = P × 0.50 × ((F_A − F_D) / F_A) solo cuando F_A > F_D. Si F_A <= F_D, R = 0.
- El CombatEngine actual todavía conserva randomnessProvider, successChanceBps y stealBps; por tanto, aún NO implementa la regla aprobada. No desplegarlo como combate definitivo.
- Los bloqueos no cambian el saldo elegible ni los checkpoints. Un movimiento competitivo solo se realiza si la aleatoriedad llega antes del cierre; así un callback tardío no modifica el snapshot histórico.
- La tasa de robo, límites de probabilidad y timeout se fijan al desplegar cada instancia. La fórmula actualmente codificada es provisional y no constituye una regla económica aprobada.

**Bloqueo de producción:** el contrato de combate usa una interfaz genérica `IRandomnessProvider`. `MockRandomnessProvider` es solo para tests y nunca debe usarse en una red pública. A fecha de 22-12-2026, ni los listados oficiales de Chainlink VRF v2.5, Supra dVRF ni Pyth Entropy incluyen World Chain entre las redes con un servicio RNG disponible. Que exista LINK en World Chain o que un proveedor soporte otras EVM no demuestra que haya un coordinador/verificador desplegado en World Chain. No se debe sustituir por `block.timestamp`, `block.prevrandao` aislado ni una clave de operador. El combate queda deshabilitado en despliegue real hasta verificar una fuente de aleatoriedad con prueba criptográfica y direcciones oficiales en World Chain. Como alternativa técnica, se está evaluando solicitar Chainlink VRF en Ethereum y transportar la solicitud/respuesta mediante Chainlink CCIP. CCIP publica soporte para World Chain y World Chain Sepolia, y el directorio confirma la ruta saliente World Chain Sepolia → Ethereum Sepolia; todavía falta confirmar la ruta inversa Ethereum → World Chain y sus límites antes de implementar el puente. No se considera una solución disponible hasta verificar ambos sentidos y probar la latencia/fees. Referencias: [Chainlink VRF — redes soportadas](https://docs.chain.link/vrf/v2-5/supported-networks), [Supra dVRF — redes y direcciones](https://docs.supra.com/dvrf/learn-supra-dvrf/networks) y [Pyth Entropy — Chainlist y tarifas](https://docs.pyth.network/entropy/chainlist).

La fórmula del botín y la comparación directa de fuerzas ya están aprobadas y se especifican en la sección «Regla aprobada para CombatEngine». Se añadió y probó de forma aislada la función `forcePerUnit`, pero no está integrada. Sigue pendiente definir la fuente on-chain del número de avatares, conectar el cálculo de F_A y F_D con saldo total, eliminar aleatoriedad y `stealBps` del resultado económico, y probar la liquidación atómica y la conservación exacta de elegibilidad.

### 2.7 RankingEngine

La primera implementación está en `contracts/contracts/seasonal/RankingEngine.sol` y utiliza un heap máximo indexado:
- `SeasonToken` notifica cada cambio de saldo elegible al RankingEngine configurado antes del inicio.
- La puntuación se actualiza en O(log N), con índice por wallet para impedir duplicados.
- El máximo de parcelas es 18.000. No se debe inferir de ello un máximo de wallets participantes: un atacante puede participar con avatares sin poseer parcelas. La elegibilidad para ranking/premios es independiente del saldo total que determina fuerza de combate.
- En el cierre, las actualizaciones posteriores se ignoran. Cualquier cuenta puede ejecutar `finalize()` después de `endTime`.
- Se extraen hasta `maxWinners` (máximo 20) en O(20 log N), sin recorrer las 18.000 parcelas.
- Para puntuaciones iguales, el prototipo usa dirección ascendente como desempate técnico determinista. Esta regla no está aprobada para el reparto económico y debe confirmarse antes del lanzamiento.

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

El calendario se puede fijar por temporada, pero la tabla top 20, el desempate y el tratamiento de fondos no reclamados siguen pendientes de aprobación. El prototipo del RankingEngine desempata por dirección ascendente; el reparto por empate no está implementado.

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
7. CombatEngine después de seleccionar aleatoriedad verificable y cerrar fórmulas.
8. PrizeVault implementado con depósitos por temporada, ranking autorizado y reclamos únicos; ejecutar pruebas económicas y aprobar reglas de empate/no reclamados.
9. Uniswap en módulo separado, tras validar versión y despliegues oficiales en World Chain.
10. Suite completa, fuzzing, invariantes y despliegue de prueba en Sepolia.
11. Revisión de seguridad antes de Mainnet.

## 7. Decisiones pendientes antes de producción

- Precio de parcela, tarifa única o etapas.
- Direcciones definitivas de las tesorerías.
- Regla de empates y premios no reclamados.
- La financiación de premios de temporadas futuras depende de que cada nueva temporada tenga RankingEngine y calendario de premios configurados antes de aceptar compras.
- Tasas de producción y suministro de cada temporada.
- Modelo contable del botín acumulado.
- Fuente VRF/aleatoriedad compatible y disponible en World Chain.
- Fórmulas y ventanas de combate.
- 
- Confirmación del top 20, regla de desempate y límites de gas.
- Versión de Uniswap desplegada en World Chain y estrategia de liquidez.

No desplegar ni aceptar WLD real hasta resolver parámetros críticos, completar pruebas y realizar revisión de seguridad.


## 16. Estado de CombatEngine — primera implementación

Se incorporó una máquina de estados asíncrona:

- La solicitud consume uno de los cinco intentos de la wallet en la ventana UTC de seis horas.
- Se liquida la producción pendiente de la parcela objetivo y se bloquea la cantidad elegible mientras se espera la respuesta.
- Los tokens bloqueados no se pueden transferir, pero siguen contando en el saldo elegible y en checkpoints históricos.
- Un resultado exitoso mueve exactamente la fracción configurada al atacante; un fallo devuelve todo al defensor.
- Timeout y callbacks posteriores al cierre liberan el bloqueo sin modificar el ranking histórico.
- La tasa de robo y los límites de probabilidad son parámetros inmutables de cada instancia; la fórmula actual es provisional.

Hay pruebas unitarias escritas para éxito, fallo, bloqueo contra transferencias, expiración, límite de intentos y callback posterior al cierre. La ejecución en CI debe verificarse. El mock de aleatoriedad no es apto para testnet pública ni mainnet. La implementación no está lista para producción hasta seleccionar y verificar el proveedor criptográfico.


## 17. Estado de RankingEngine — primera implementación

El heap indexado ya está implementado y conectado a los cambios de elegibilidad del SeasonToken. El observador se configura una sola vez antes del inicio de temporada. El contrato mantiene puntuaciones en O(log N), admite hasta 18.000 wallets y materializa hasta 20 ganadores tras el cierre. Los callbacks posteriores al cierre no modifican el ranking.

El desempate por dirección ascendente es provisional y no debe considerarse una decisión de premios aprobada. PrizeVault y la distribución efectiva de premios todavía no están implementados; faltan también pruebas de estrés y medición de gas.


## 18. Estado de PrizeVault — primera implementación

Se incorporó `PrizeVault.sol` y se conectó a `SeasonalLandSale`:

- La venta transfiere el 70% en WLD y registra el depósito con ID de temporada.
- El contrato verifica que los fondos estén realmente recibidos y que la temporada siga abierta.
- El calendario de premios y el RankingEngine se configuran antes del inicio.
- Después del cierre se finaliza el ranking y se fijan importes por wallet.
- Cada ganador reclama una sola vez; no hay retiro administrativo.
- Los premios de puestos vacantes o no asignados permanecen en el contrato.

La tabla porcentual definitiva, el desempate y los premios no reclamados siguen pendientes. La venta enruta cada 70% al pozo de la temporada actual o a la siguiente programada mientras queden parcelas por vender. Como el inventario está limitado a 18.000, la financiación de temporadas posteriores al agotamiento del inventario requiere una regla adicional.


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
