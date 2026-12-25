# Especificación de juego por temporadas — WORLD COLONIES

> **ACLARACIÓN VIGENTE DE COMBATE Y COSTOS DE MEJORA — 24-12-2026**
> - **Costos de mejora de parcela:** las subidas 1→2, 2→3, 3→4 y 4→5 cuestan 10, 20, 40 y 80 CLY respectivamente. Si la parcela tiene especialización minera o defensiva, se agrega un 25% al costo base de esa subida: 12,5; 25; 50 y 100 CLY respectivamente. El recargo se calcula sobre el costo base de cada mejora, no se acumula ni se capitaliza, y no modifica los tokens necesarios para la protección.
> - **Costo de protección:** depende únicamente del nivel de la parcela, no de que sea común, minera o defensiva. Los tokens necesarios para alcanzar el 100% son: nivel 1 = 100; nivel 2 = 200; nivel 3 = 400; nivel 4 = 800; nivel 5 = 1.600. La especialización defensiva puede habilitar un máximo de 110%; la minera no. El 25% de recargo no se aplica a los costos de protección.

>
> Esta aclaración prevalece sobre las menciones históricas contradictorias más abajo, incluidas las que indiquen cinco ataques por jugador, división ofensiva entre cinco o distribución defensiva entre todas las parcelas sin distinguir nivel.
> - Fuerza ofensiva individual: `F_A = T_A / N_A`, donde `T_A` es la reserva ofensiva activa y `N_A` la cantidad de avatares de combate. Cada token equivale a 1 punto porcentual antes de distribuir. No existe divisor fijo de cinco.
> - La reserva defensiva activa se reparte en partes iguales entre **todas** las parcelas del jugador, independientemente de nivel y especialización. Luego, la defensa individual se calcula según el requisito de tokens del nivel: 100/200/400/800/1.600 tokens para niveles 1–5. La especialización defensiva puede habilitar un máximo de 110%; las demás, 100%.
> - Ejemplo: 4 parcelas y 400 tokens = 100 tokens por parcela. Una parcela nivel 1 alcanza 100%; nivel 2, 50%; nivel 3, 25%. No se pondera el reparto por nivel.
> - La cantidad de ataques disponibles por ronda corresponde a los avatares habilitados. Las rondas fijas son 22:00, 04:00, 10:00 y 16:00, horario de Argentina (UTC−3); no es un cooldown móvil.
> - Las reservas ofensiva y defensiva son explícitas, bloqueadas mientras están asignadas y mutuamente excluyentes. Un token no puede contarse en ambas reservas ni en el saldo libre.
>
> **ACTUALIZACIÓN VIGENTE — reservas explícitas de combate (23-12-2026)**
>
> Esta actualización sustituye cualquier párrafo anterior de este documento que indique que la fuerza se calcula automáticamente con el saldo total de la wallet o que la distribución es automática sin asignación del jugador.
>
> - **Fuerza de ataque:** el jugador asigna expresamente tokens CLY a una reserva de ataque. Esa reserva queda bloqueada durante 6 horas y se distribuye equitativamente entre todos los avatares soulbound que haya comprado. Solo los tokens de esa reserva generan fuerza ofensiva durante el período de bloqueo. Al cumplirse las 6 horas, la reserva se libera y deja de aportar fuerza hasta que el jugador vuelva a asignar tokens.
> - **Fuerza de defensa:** el jugador asigna expresamente tokens CLY a una reserva general de defensa. La reserva se distribuye equitativamente entre todas las parcelas que posea. Permanece bloqueada mientras esté asignada; al retirarla, los tokens vuelven a estar disponibles.
> - **Exclusividad:** un mismo token no puede estar simultáneamente en las reservas de ataque y defensa, ni puede gastarse o transferirse mientras esté bloqueado en cualquiera de ellas. Los tokens sin asignar no aportan fuerza a ninguno de los dos lados. La reserva de ataque y la de defensa son independientes de la elegibilidad para ranking y premios.
> - **Escala:** 1 CLY asignado equivale a 1 punto porcentual de fuerza antes de distribuir la reserva entre las unidades correspondientes. Se conserva precisión de 18 decimales; no se redondea la fuerza antes de compararla.
> - **Topes defensivos por parcela:** una parcela básica, minera o sin especialización tiene un máximo de 100% de defensa. Una parcela que haya elegido especialización defensiva al mejorar de nivel 1 a nivel 2 puede alcanzar un máximo de 110%. El tope se aplica individualmente a cada parcela; nunca puede mostrarse ni utilizarse una defensa superior al 110%.
> - **Especialización:** todas las parcelas se adquieren básicas. Al mejorar del nivel 1 al 2, el jugador elige minera, defensiva o ninguna. La especialización defensiva es la única que habilita el tope de 110%.
> - **Progresión de parcela por temporada:** cada parcela comienza en nivel 1. Las mejoras cuestan 10, 20, 40 y 80 CLY respectivamente (niveles 1→2, 2→3, 3→4 y 4→5); el coste se quema on-chain y no vuelve al saldo. Al pasar de nivel 1 a 2 se elige una sola especialización: ninguna, minera o defensiva. La elección queda fijada durante esa temporada. Cada temporada utiliza un módulo de progresión nuevo, por lo que todas las parcelas vuelven a nivel 1 y deben volver a especializarse si se desea el límite defensivo de 110%.
> - **Cálculo por unidad:** fuerza ofensiva = reserva de ataque activa / cantidad de avatares; fuerza defensiva = reserva general de defensa / cantidad de parcelas, con el tope individual correspondiente.
> - **Liberación al cierre:** la reserva de ataque se desbloquea al cumplir las 6 horas y, si la temporada termina antes, al cierre de temporada. La reserva de defensa también se libera automáticamente al finalizar la temporada.
> - **Sin doble contabilización:** reservar tokens para ataque los excluye de defensa y del saldo libre; reservarlos para defensa los excluye de ataque y del saldo libre. La expiración de la reserva de ataque libera los tokens automáticamente al terminar las 6 horas.
>

**Estado:** diseño funcional en definición. Esta especificación distingue reglas acordadas, parámetros pendientes y componentes ya implementados en contratos aún no desplegados ni auditados.

## REGLA VIGENTE DE DURACIÓN Y FASES — 24-12-2026

La duración se configura en días enteros positivos, sin máximo fijo de 90 días. El contrato calcula tres fases iguales y expone sus límites automáticamente. El valor predeterminado es 15 días. Una temporada creada no puede modificarse.

## 1. Concepto

WORLD COLONIES es un juego competitivo territorial para World Chain. Cada temporada tiene un token propio. Los jugadores compran parcelas limitadas con WLD, producen el token de temporada, pueden atacar parcelas rivales para robar producción acumulada y compiten por un pozo de premios al cierre.

El mundo tendrá un máximo fijo de **18.000 parcelas**. La disponibilidad, propiedad y producción deben ser verificables on-chain. Las parcelas se acuñan como NFT soulbound: no pueden transferirse, venderse en mercados secundarios, aprobarse ni reasignarse.

## 2. Temporadas y tokens

- Cada temporada emite un token ERC-20 distinto.
- Los tokens de temporadas diferentes no se mezclan ni se convierten automáticamente entre sí.
- Cada token de temporada puede negociarse contra WLD real en un pool de Uniswap en World Chain.
- La compra de tokens en Uniswap no concede elegibilidad para ranking ni premios. Sí aumenta el saldo total y, por tanto, cuenta para la fuerza de combate ofensiva y defensiva.
- La venta de tokens obtenidos jugando reduce la cantidad elegible que el jugador conserva para la clasificación y para los cálculos de holding.
- **Duración configurable por el administrador:** se define en días enteros positivos al crear cada temporada, sin máximo fijo de 90 días. El valor predeterminado sigue siendo 15 días si no se especifica otro.
- Cada temporada se divide automáticamente en **tres fases exactamente iguales**: (1) Producción; (2) Producción + ataques; (3) Guerra total. Los límites se calculan on-chain por timestamp.
- Ejemplos: 5 días = 40 horas por fase; 10 días = 80 horas por fase; 30 días = 10 días por fase.
- La fecha/hora de inicio y finalización quedan fijadas e inmutables al crear la temporada. No se puede extender ni acortar una temporada ya creada; la siguiente se configura de forma independiente y no puede solaparse.
- No se presupone paridad de precio entre el token de temporada y WLD.

## 3. Avatares de combate

- Cada avatar es un NFT ERC-721 soulbound acuñado directamente a la wallet compradora.
- No se puede transferir, vender, regalar, aprobar, delegar mediante operador, quemar ni reasignar, tampoco por administración.
- Precio: 2,50 WLD por avatar; no existe límite de compra por wallet.
- El pago de cada venta se distribuye 70% a premios, 20% a desarrollo/operación y 10% al creador, en una transacción atómica.
- El atacante puede participar sin parcelas. La cantidad de avatares soulbound que posee la wallet se consulta on-chain y es el divisor de la fuerza ofensiva.
- Especificación técnica: `docs/AVATAR_SYSTEM_SPEC.md`. La primera versión de `CombatAvatarNFT` y `CombatAvatarSale` ya está escrita y compiló con la suite de pruebas aprobada en CI (commit `237803c3`). La integración del recuento en `CombatEngine` sigue pendiente.

## 4. Parcelas

- El mundo contiene exactamente 18.000 identificadores de parcela como máximo.
- Las parcelas se adquieren pagando WLD real.
- La propiedad se representa mediante un NFT o registro equivalente controlado por contrato.
- Una parcela produce una cantidad fija del token de su temporada, según una tasa que debe definirse antes del lanzamiento.
- Las parcelas compradas incrementan la capacidad productiva del jugador.
- La producción se acumula por tiempo en cada parcela hasta que el propietario la reclama o un ataque válido roba una parte, según el motor de combate que se implemente.
- Durante la temporada solo se reclaman horas completas; los segundos restantes se conservan. En el cierre, la fracción final se liquida proporcionalmente hasta el timestamp exacto de fin.
- La producción de una parcela comienza en el momento más tardío entre su acuñación y el inicio de la temporada.
- La producción termina en el timestamp inmutable de cierre. Puede reclamarse después del cierre, pero solo se liquida lo acumulado hasta ese instante.
- El contrato limita cada llamada a 50 parcelas y verifica que todas pertenezcan a la wallet que reclama.
- La tasa por parcela/hora es un parámetro inmutable de cada instancia de ProductionEngine, expresado en unidades mínimas del token. Su valor económico definitivo sigue pendiente.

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

## 5. Ataques

- Un jugador puede atacar parcelas de otros jugadores.
- Cada ataque tiene una fuerza calculada automáticamente a partir del saldo total de tokens de temporada del atacante (`balanceOf`), incluidos tokens comprados y obtenidos jugando.
- Escala base aprobada: **cada token que cuenta para combate equivale a 1 punto porcentual (1%) de fuerza**, tanto en ataque como en defensa.
- La fuerza ofensiva por avatar se calcula tomando el saldo total del atacante y distribuyéndolo entre sus avatares de combate; la fuerza defensiva por parcela se calcula tomando el saldo total del defensor y distribuyéndolo entre sus parcelas. Por tanto, 100 tokens equivalen a 100% únicamente con 1 avatar atacante o 1 parcela defensora. Con más avatares o parcelas, se aplica la distribución correspondiente.
- Se incluyen todos los tokens del saldo total, sin importar su procedencia: comprados, obtenidos jugando, recibidos o transferidos. La elegibilidad para ranking y premios se calcula por separado y no aumenta por compras ni transferencias ordinarias.
- El botín no se calcula aplicando un porcentaje fijo de la fuerza de ataque. Se determina mediante la comparación directa entre la fuerza atacante y la fuerza defensiva, conforme a la fórmula aprobada en la sección «Regla aprobada: comparación de fuerzas y cálculo del botín».
- Si la fuerza de ataque es igual o inferior a la defensa, el botín es cero. Si la supera, el botín se calcula con la fórmula aprobada; no hay una tirada aleatoria de éxito.
- La defensa del jugador atacado se calcula automáticamente a partir de su saldo total de tokens de temporada (`balanceOf`), incluidos tokens comprados y obtenidos jugando, y se distribuye equitativamente entre todas sus parcelas.
- La distribución de fuerza ofensiva y defensa es automática; los jugadores no asignan puntos manualmente.
- Los ataques y robos deben liquidarse atómicamente on-chain para impedir doble gasto, carreras y doble contabilización.
- La fórmula económica del robo no utiliza aleatoriedad. No se requiere un proveedor RNG para decidir si el botín se produce.

### Regla de simetría atacante/defensor

La fuerza ofensiva y defensiva utiliza el saldo TOTAL de tokens (`balanceOf`), incluidos todos los tokens sin importar su procedencia. El saldo elegible se utiliza exclusivamente para ranking y premios. La escala base aprobada es 1 token asignado = 1 punto porcentual (1%). Para el ataque, el saldo se distribuye entre los avatares de combate del atacante; para la defensa, se distribuye entre las parcelas del defensor. Así, 100 tokens equivalen a 100% solo con un avatar atacante o una parcela defensora. La fórmula contractual debe conservar esta escala y aplicar correctamente los respectivos denominadores.
- Los valores de ataque y defensa se expresan en la misma unidad y precisión. La regla económica aprobada compara directamente ambas fuerzas para calcular el botín; no se utiliza una probabilidad base del 50% ni límites de probabilidad aleatoria.
- La fuerza se calcula antes de liquidar la producción pendiente de la parcela objetivo. La producción aún no reclamada de ninguna parcela no aumenta la fuerza ni la defensa; así se evita que el botín que está siendo atacado fortalezca al propio defensor durante el cálculo.
- Se usa precisión de cálculo ampliada para evitar que la división entera redondee a cero saldos pequeños.
- Los tokens comprados en Uniswap o recibidos mediante transferencias ordinarias cuentan para la fuerza porque forman parte del saldo total, pero no generan elegibilidad para ranking ni premios.
- Un atacante puede participar con su avatar de combate aunque no posea parcelas. La cantidad de avatares del atacante es el divisor para calcular su fuerza por avatar; la cantidad de parcelas del defensor es el divisor para calcular la defensa por parcela.
- La regla económica aprobada compara directamente F_A y F_D; no utiliza una probabilidad aleatoria de éxito ni una tasa fija de robo.
- Un robo válido mueve exactamente la elegibilidad de la cantidad robada del defensor al atacante. No crea tokens ni duplica puntos.

La escala base y la distribución por avatares/parcelas quedan aprobadas. La implementación contractual debe respetar esos denominadores y no reutilizar una normalización del atacante por cantidad de parcelas. La fórmula de botín aprobada se especifica más abajo y no depende de probabilidad aleatoria.

### Límite de ataques acordado

- La cantidad de ataques disponibles por ronda corresponde a la cantidad de avatares habilitados del jugador; no existe un límite fijo general de cinco ataques.
- Cada avatar puede atacar una parcela objetivo como máximo una vez dentro de la ronda fija.
- Las rondas son 22:00, 04:00, 10:00 y 16:00, horario de Argentina (UTC−3); no es un cooldown móvil.
- Un intento válido consume la disponibilidad de ataque de ese avatar aunque no supere la defensa y el botín sea cero.
- No se permite atacar parcelas propias.

### Parámetros de combate aún pendientes

- Integrar la distribución ya aprobada: saldo total dividido entre cantidad de avatares atacantes y entre parcelas defensoras, conservando precisión de 18 decimales y redondeando hacia abajo solo el botín final. Falta implementar y probar la fuente on-chain verificable del número de avatares por wallet.
- No existe una fórmula de probabilidad de éxito para el resultado económico del robo: se aplica la comparación directa de fuerzas aprobada.
- Si hay protección temporal después de un ataque y cómo se evita el ataque repetido sobre la misma acumulación.
- Si una parcela sin producción acumulada puede ser atacada (la regla funcional prevista es que no hay botín si no tiene saldo robable).
- No se requiere fuente de aleatoriedad para resolver el robo; cualquier uso futuro de RNG deberá corresponder a otra mecánica aprobada expresamente.

## 6. Defensa automática

- El saldo total de tokens del defensor determina su capacidad defensiva total.
- Esa capacidad se divide automáticamente entre la totalidad de sus parcelas.
- No existe asignación manual ni posibilidad de concentrar defensa en una parcela.
- Debe definirse cómo se redondean fracciones y cómo se actualiza la distribución cuando cambia la cantidad de parcelas del defensor durante un período.
- La escala base de 1 token = 1% y la distribución entre parcelas están aprobadas; queda implementar y probar su precisión y redondeo.

## 7. Ranking y cierre de temporada

- El ranking se determina mediante una **instantánea on-chain en el timestamp de finalización configurado para esa temporada**. La duración no se presume fija: puede ser cualquier cantidad positiva de días enteros admitida por SeasonManager.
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
- El empate se resuelve conforme a la regla ya acordada para WORLD COLONIES; su implementación contractual y publicación deben coincidir exactamente con esa regla antes del inicio de la temporada.

## 8. Pozo de premios y distribución de ventas

- Cada compra de parcela en WLD se divide automáticamente en tres destinos: 70% para el pozo de premios de la temporada, 20% para desarrollo y operación, y 10% para la participación del creador.
- El 20% de desarrollo y operación queda bajo administración del proyecto. El desglose de usos y gastos es información interna y no se publica.
- La participación del creador es una partida separada del fondo de desarrollo; no se presenta como gasto operativo.
- El pozo se conserva en WLD real y se distribuye según el ranking final.
- El ranking premia 30 puestos conforme a la tabla proporcional acordada para WORLD COLONIES. No usar la tabla histórica de 20 puestos.
- La custodia, liberación y reparto deben estar definidos en contratos y ser verificables.
- No se deben confundir los fondos del pozo con las reservas del pool de Uniswap ni con las comisiones de los proveedores de liquidez.
- El reparto 70/20/10 es la distribución económica definida para el diseño actual. Los 30 puestos y la regla de empates están acordados. La tabla exacta de porcentajes debe trasladarse sin cambios desde el acuerdo funcional al calendario on-chain antes de iniciar cada temporada; la política de premios vacantes/no reclamados también debe quedar fijada.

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

## Anexo A. Modelo matemático inicial obsoleto (referencia histórica)

**Este modelo está sustituido y no debe utilizarse como regla vigente.** En particular, la escala de 100 tokens = 10%, el uso de saldo elegible para calcular fuerza y la probabilidad aleatoria de éxito son incorrectos y quedan descartados. La escala vigente es 1 token = 1% de fuerza base, distribuida entre avatares atacantes o parcelas defensoras según corresponda.

### Variables

- `Ha`: saldo total de tokens del atacante en su wallet al ejecutar el ataque.
- `Hd`: saldo total de tokens del defensor en su wallet al ejecutar el ataque.
- `Nd`: cantidad de parcelas que posee el defensor.
- `B`: tokens acumulados y robables en la parcela objetivo.

En este modelo histórico se utilizó erróneamente el saldo elegible. La regla vigente utiliza siempre el saldo total para fuerza; la elegibilidad solo sirve para ranking y premios.

### Fuerza ofensiva

La escala de los ejemplos se expresa como:

`A = Ha / 10`

Esta escala de 10% por cada 100 tokens queda expresamente obsoleta. No debe reutilizarse en cálculos, interfaz ni contratos.

### Defensa por parcela

La defensa total se distribuye automáticamente entre las parcelas:

`D = (Hd / Nd) / 10`

Ejemplo: el defensor tiene 1.000 tokens elegibles y 5 parcelas. Cada parcela recibe una defensa equivalente a 20% (200 tokens por parcela en la escala de referencia).

### Probabilidad inicial de éxito (descartada; no vigente)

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
7. La fuerza ofensiva se calcula automáticamente a partir del saldo total de tokens, incluidos los comprados.
8. La defensa se calcula automáticamente a partir del saldo total de tokens del defensor, incluidos los comprados, y se reparte equitativamente entre sus parcelas.
9. Los ataques disponibles por ronda corresponden a los avatares habilitados; cada avatar puede atacar cada parcela objetivo una vez por ronda fija.
10. Ranking mediante instantánea en el segundo exacto de finalización.
11. Solo cuentan tokens ganados jugando y conservados en la wallet al snapshot; comprar en Uniswap no cuenta y vender tokens ganados reduce el saldo elegible.
12. Los premios se reparten según el ranking final.
13. El token de temporada tiene pool contra WLD en Uniswap.

## 12. Pendientes antes de implementar contratos

- Precio de cada parcela y mecanismo de venta de las 18.000 parcelas.
- Valor definitivo de la tasa de producción por parcela/hora y suministro total esperado por temporada.
- Cantidad inicial, suministro máximo y política de emisión del token de cada temporada.
- Reglas de liquidez inicial y distribución de tokens al pool.
- Reglas de distribución defensiva específicas para parcelas de niveles 2–5; la fórmula documentada en la actualización vigente se limita al nivel 1.
- Verificación de la política de procedencia ya definida: consumo elegible primero en transferencias/salidas ordinarias y transferencia de elegibilidad únicamente en robos exitosos autorizados.
- Política de recuperación ante pérdida o compromiso de wallet propietaria de parcelas soulbound.
- Protección frente a ataques coordinados, múltiples wallets y abuso de aleatoriedad. La intransferibilidad evita consolidar parcelas entre wallets después de comprarlas, pero no elimina por sí sola el uso de múltiples wallets controladas por una misma persona.
- Confirmación contractual del reparto de ventas (70% premios / 20% desarrollo y operación / 10% creador), de las posiciones premiadas y tabla proporcional de premios para 30 puestos, implementación de la regla de empates acordada y reclamo de premios.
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


## 16. Estado vigente de CombatEngine

La implementación vigente es síncrona y determinista; no requiere aleatoriedad externa. Los párrafos históricos sobre espera de callbacks, timeout, bloqueo asíncrono y porcentaje fijo no describen la versión actual.

- La reserva ofensiva activa se divide equitativamente entre todos los avatares del jugador: fuerza por avatar = reserva ofensiva / cantidad de avatares.
- La reserva defensiva activa se divide equitativamente entre todas las parcelas del jugador; la defensa de cada parcela se convierte a porcentaje según el requisito de tokens de su nivel.
- La cantidad de ataques disponibles por ronda corresponde a los avatares habilitados; cada avatar puede atacar el mismo objetivo una sola vez por ronda fija.
- Las rondas son 22:00, 04:00, 10:00 y 16:00, horario de Argentina (UTC−3).
- El atacante necesita un avatar soulbound, pero no necesita parcelas.
- La fuerza se calcula antes de liquidar la producción pendiente.
- La fórmula aprobada determina el botín de forma determinista.
- El movimiento de botín y elegibilidad se liquida atómicamente, sin crear tokens adicionales.

El contrato y las pruebas están incorporados en CI, pero no están desplegados ni auditados. Faltan integración real en Sepolia, mediciones de gas del combate y revisión independiente.

## Regla aprobada: comparación de fuerzas y cálculo del botín

Esta regla prevalece sobre cualquier fórmula anterior de robo incluida como ejemplo, propuesta provisional o anexo de simulación.

El botín se calcula siempre sobre la producción acumulada que permanece disponible en la parcela **en el instante del ataque**, después de considerar los retiros y robos anteriores. No se calcula sobre la producción original ni sobre el acumulado histórico bruto.

Variables:
- `P`: producción acumulada disponible y robable en la parcela al instante del ataque.
- `F_A`: fuerza de ataque del atacante.
- `F_D`: fuerza defensiva aplicable a la parcela objetivo.
- `R`: cantidad de tokens que se trasladan como botín.

Fórmula:

`R = P × 0.50 × ((F_A − F_D) / F_A)`

Condición:
- La fórmula se aplica únicamente si `F_A > F_D`.
- Si `F_A <= F_D`, el ataque no obtiene botín: `R = 0`.
- La comparación no se redondea previamente. Una ventaja mínima puede producir una victoria y un botín muy pequeño; una fuerza igual o inferior a la defensa no roba nada.
- El porcentaje máximo del botín es 50% de `P`, cuando la defensa es 0% y el ataque es superior a cero.

Tabla de referencia cuando `F_A = 100%`:

| Fuerza de ataque | Fuerza defensiva | Botín sobre P |
|---:|---:|---:|
| 100% | 0% | 50% |
| 100% | 25% | 37,5% |
| 100% | 50% | 25% |
| 100% | 75% | 12,5% |
| 100% | 100% | 0% |

Ejemplos con `P = 1.000` y ataque de 100%:
- Defensa 99,9%: botín 0,5 tokens.
- Defensa 99%: botín 5 tokens.
- Defensa 98%: botín 10 tokens.
- Defensa 95%: botín 25 tokens.

La precisión de las fuerzas debe conservarse durante la comparación y el cálculo. No se deben convertir anticipadamente a porcentajes enteros ni redondear antes de determinar el resultado. En contratos, se utilizará aritmética de punto fijo con precisión suficiente y el resultado final se redondeará hacia abajo a la unidad mínima del token; nunca se redondeará hacia arriba ni se crearán tokens por redondeo.

No existe un límite acumulado global de robos por parcela. Cada atacante puede atacar un mismo objetivo como máximo una vez por período. Este límite individual por objetivo se suma al límite general de intentos de ataque por jugador ya definido para cada período.

El robo válido descuenta exactamente `R` de la producción/saldo robable del defensor y acredita exactamente `R` al atacante, conservando la elegibilidad correspondiente. El robo no crea suministro ni permite contabilizar dos veces la misma unidad.

La regla anterior determina el resultado económico de la comparación de fuerzas y el importe del botín; no debe sustituirse por una probabilidad aleatoria de éxito ni por un porcentaje fijo de robo. La fuente de aleatoriedad solo será necesaria para otras mecánicas que se aprueben expresamente, no para alterar esta fórmula.


## Reparto defensivo igualitario y defensa por nivel (24-12-2026)

- Confirmación del usuario: la reserva defensiva se reparte en partes iguales entre todas las parcelas del jugador, sin importar su nivel o especialización.
- Después del reparto, la defensa de cada parcela se calcula usando el requisito para alcanzar 100%: nivel 1 = 100 tokens; nivel 2 = 200; nivel 3 = 400; nivel 4 = 800; nivel 5 = 1.600.
- Fórmula: tokens por parcela = reserva activa / cantidad total de parcelas; defensa individual = tokens por parcela / requisito del nivel × 100, limitada a 100% o 110% si la parcela tiene especialización defensiva.
- `LandProgression` expone el requisito de protección por nivel. `CombatEngine` aplica el reparto global igualitario y convierte la cuota en fuerza porcentual de la parcela atacada.
- El límite de asignación de reserva permite hasta 1.760 tokens por parcela (1.600 para nivel 5 y 10% adicional defensivo); la fuerza efectiva siempre queda limitada por el tope de cada parcela.
- Se agregaron pruebas de integración para el cálculo de defensa de una parcela de nivel 2 dentro de una cartera con parcelas de distintos niveles, y se ajustó la prueba de límite defensivo de 110% para el requisito del nivel 2.
- Pendiente: ejecutar CI de esta revisión. Sin despliegues ni transacciones en redes.


## Motor de eventos y token individual por temporada — 24-12-2026

### Decisiones de arquitectura
- Cada temporada tiene un ERC-20 propio, desplegado por `SeasonManager.createSeason`. La dirección del token, el ID y la ventana temporal quedan registrados en `SeasonManager.seasons(seasonId)`. No se comparte ni se reutiliza el token entre temporadas.
- Los módulos de producción, ranking, combate y progresión se construyen para un `seasonId` y resuelven/verifican la dirección del token de esa temporada. El token comprueba además que los módulos autorizados corresponden a su propio manager/temporada. La configuración debe rechazar cruces entre temporadas.
- `SeasonManager` ya ofrece duración por temporada: 15 días por defecto y una sobrecarga que admite días enteros positivos, sin máximo fijo de 90 días. Inicio y final son inmutables después de crear la temporada y las temporadas no pueden solaparse. Una duración diferente se decide al crear la siguiente temporada; no se extenderá ni acortará retroactivamente una temporada ya iniciada.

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


### Funcionamiento obligatorio de las tres fases

- **Fase 1 — Producción:** la producción se acumula normalmente; no se permiten ataques; se permite reclamar producción.
- **Fase 2 — Producción + ataques:** la producción continúa; se habilitan los ataques; se permiten reclamaciones.
- **Fase 3 — Guerra total:** la producción continúa y los ataques siguen habilitados; se bloquean las reclamaciones. La producción no retirada queda expuesta a los ataques hasta el cierre.
- Al terminar la temporada se liquida únicamente la producción acumulada hasta el timestamp exacto de cierre. El bloqueo de reclamaciones corresponde a la fase 3, no a una modificación retroactiva del cierre.
- La aplicación efectiva de las fases se implementó en ProductionEngine y CombatEngine: reclamaciones en fases 1–2, ataques en fases 2–3 y pausa de reclamaciones en fase 3. El cierre definitivo liquida la producción global y congela el ranking mediante el procedimiento descrito en la sección siguiente.


### Integración contractual de las fases — actualización 24-12-2026

- `ProductionEngine.claimProduction` consulta la fase actual y rechaza reclamaciones durante Guerra total (fase 3). En las fases 1 y 2 las reclamaciones siguen habilitadas.
- Después del cierre (fase `Ended`), el propietario puede reclamar la liquidación final, incluida la fracción proporcional hasta el timestamp exacto de cierre.
- `ProductionEngine.settleForCombat` solo admite fases 2 y 3 y exige que el llamador esté registrado como controlador de combate autorizado en el token de esa temporada. Esto evita que una llamada pública directa se use para eludir el bloqueo de reclamaciones de fase 3.
- `CombatEngine.attack` rechaza ataques en fase 1 y permite ataques en fases 2 y 3. La asignación de reservas conserva su ventana propia de seis horas.
- Las pruebas de combate sitúan las operaciones normales en fase 2 y añaden un caso de ataque durante Guerra total. La prueba de producción verifica el bloqueo en fase 3, el rechazo de liquidación por un llamador no autorizado y la liquidación final después del cierre.
- La configuración de despliegue todavía debe garantizar que la instancia correcta de `CombatEngine` quede autorizada como controlador de combate para el mismo `seasonId`. No se debe considerar completa la integración operacional hasta verificar ese wiring en el script de despliegue y en pruebas de extremo a extremo.
- La CI anterior detectó una llamada de prueba de `SeasonEventEngine` que pasaba segundos donde la nueva API espera días y usaba una llamada sobrecargada ambigua. Se corrigió para seleccionar explícitamente la sobrecarga de cuatro argumentos y pasar `7` días. La integración X2 posterior quedó validada por la CI indicada en la sección del motor de eventos.
- Estos cambios siguen en la rama de trabajo/PR; no hubo despliegue ni transacciones en Sepolia/Mainnet.


## Cierre automático de temporada, liquidación global e instantánea del ranking — regla aprobada 24-12-2026

El cierre se determina por el timestamp inmutable `endTime` de SeasonManager. En ese instante se cierra la actividad económica de la temporada: no se admiten nuevas reclamaciones de jugadores, ataques, reservas ni movimientos que puedan alterar la elegibilidad que alimenta el ranking.

El proceso de cierre debe cumplir este orden:

1. **Corte exacto:** toda producción se calcula hasta `endTime`, nunca hasta el momento posterior en que se ejecute el proceso. La fracción de hora final se calcula proporcionalmente a los segundos transcurridos.
2. **Liquidación global:** ProductionEngine recorre todos los IDs de parcelas emitidos hasta `highestMintedLandId`, omite huecos/no emitidos y liquida el saldo pendiente de cada parcela. Lo ya reclamado o liquidado por combate se descuenta mediante `lastClaimedAt`; no puede duplicarse.
3. **Acreditación por propietario:** cada importe se acredita al propietario permanente de la parcela. Las cantidades de varias parcelas del mismo usuario se acumulan en su saldo elegible del token de esa temporada. La acumulación puede acreditarse por lotes, pero el ranking no se congela hasta que se procesaron todas las parcelas.
4. **Congelación:** durante el cierre, los usuarios no pueden reclamar, atacar ni transferir/mover saldos elegibles antes de completar la instantánea. Las únicas modificaciones de elegibilidad permitidas después de `endTime` son los créditos finales ejecutados por ProductionEngine.
5. **Instantánea del ranking:** en la misma transacción que liquida la última tanda de parcelas, ProductionEngine marca la producción como finalizada y llama a RankingEngine. RankingEngine inicia la finalización sobre los saldos ya completos; desde ese momento rechaza cualquier cambio de puntuación. El ranking final conserva los ganadores y puntuaciones correspondientes a las posiciones premiadas, incluyendo todos los empates en el último puesto premiado. Si el grupo de empate requiere más de una tanda, su lectura se completa en llamadas acotadas sobre el heap ya congelado; no se aceptan cambios de saldo mientras tanto.
6. **Cierre irreversible:** SeasonToken impide nuevas emisiones de producción una vez marcado `productionFinalized`. Después de que RankingEngine termina de procesar los ganadores, el ranking queda inmutable. Las transferencias ordinarias pueden volver a operar, pero no modifican la instantánea ya finalizada.

### Ejecución técnica y límite de automatización de blockchain

Un contrato no puede iniciar una transacción por sí mismo al llegar `endTime`: EVM ejecuta código únicamente cuando recibe una transacción. Además, liquidar hasta 18.000 parcelas en una sola transacción excedería límites prácticos de gas. Por eso el cierre se implementa como un proceso contractual permissionless, por lotes de hasta 100 IDs:

- Cualquier cuenta puede llamar `ProductionEngine.finalizeSeason(100)` después de `endTime`. El cursor persistente permite continuar sin repetir parcelas.
- La última tanda acredita los últimos propietarios, marca `productionFinalized` en ProductionEngine y SeasonToken e inicia la instantánea de RankingEngine en esa misma transacción.
- Si hay más de 100 ganadores empatados en el último puesto premiado, cualquier cuenta puede continuar con `RankingEngine.continueFinalization(100)`.
- `contracts/scripts/finalize-season.js` y el comando `npm run finalize:season` ejecutan las tandas secuencialmente en World Chain Sepolia, con confirmación explícita `CONFIRM_SEASON_FINALIZATION=YES`. El script es el ejecutor/keeper; no cambia las reglas ni calcula saldos fuera de la cadena.

**Requisito operativo antes de producción:** se agregó `.github/workflows/season-finalizer.yml`, que consulta cada cinco minutos en `main` y ejecuta las tandas cuando se configura el keeper. Solo queda habilitado con el secreto `CONFIRM_SEASON_FINALIZATION=YES`, la clave operadora, el RPC y las variables de dirección/temporada. La automatización todavía no está activa: el PR no está fusionado en `main` y esos secretos/variables no se han configurado aquí. El fallback es que cualquier cuenta pueda continuar el proceso. On-chain, el cálculo, los créditos, el cursor y la instantánea son ejecutados y verificados por los contratos.


## Distribución inmutable de parcelas: venta y reserva de recompensas — 24-12-2026

- El suministro total de parcelas es de **18.000** IDs.
- La venta pública solo puede acuñar IDs **1–16.500**, inclusive: exactamente 16.500 parcelas.
- La reserva de recompensas especiales comprende IDs **16.501–18.000**, inclusive: exactamente 1.500 parcelas.
- `SeasonalLandSale` aplica el límite superior 16.500 en cadena y rechaza cualquier compra de un ID reservado, aunque todavía no esté acuñado.
- `SeasonalLandNFT.adminMintTo`, usado por el controlador administrativo de concesiones, solo admite IDs de la reserva 16.501–18.000. Las parcelas reservadas no se pueden consumir accidentalmente mediante la venta, ni los IDs de venta mediante concesiones administrativas.
- La unicidad de IDs y el máximo global de 18.000 siguen aplicándose a ambos mecanismos. No se altera la cantidad total ni se crean parcelas adicionales.


## Cierre administrativo de temporada y redistribución de premios — 24-12-2026

- Al alcanzar el timestamp inmutable `endTime`, `AdminAssetController.grantLand` y `grantAvatars` rechazan nuevas concesiones para esa temporada. La validación se ejecuta on-chain y no depende de que el cierre global de producción/ranking ya haya terminado.
- `grantAvatars` recibe explícitamente `seasonId`. El controlador comprueba que la temporada exista y que no haya alcanzado su cierre. Una temporada futura puede recibir concesiones aunque una anterior ya haya terminado.
- La tabla fija de premios conserva los porcentajes aprobados para los puestos 1.º–30.º. Si hay menos de 30 participantes efectivos, los porcentajes de los puestos vacantes se acumulan y se reparten en partes iguales entre todos los participantes efectivos, además de sus premios por posición. Ejemplo: con 20 participantes, el 5% de los puestos 21.º–30.º se divide en 20 bonificaciones iguales de 0,25% del pozo.
- Los empates mantienen la regla existente: los participantes empatados comparten por igual los porcentajes de las posiciones que ocupan; cada participante recibe además la misma bonificación por posiciones vacantes. Con 30 o más participantes no se redistribuye ningún porcentaje por vacantes. Las fracciones inferiores a la unidad mínima de WLD permanecen en el vault.
