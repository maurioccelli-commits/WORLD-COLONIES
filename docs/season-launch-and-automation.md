# Panel de lanzamiento de temporadas y operación autónoma

## Decisión funcional

La administración crea y pone en marcha cada nueva temporada desde el panel. WORLD COLONIES no crea temporadas nuevas automáticamente. En cambio, el cierre, la liquidación, la verificación del ranking, la publicación/finalización de premios y la habilitación de reclamaciones deben ejecutarse automáticamente durante la operación ordinaria.

El panel no debe ofrecer un botón único de «lanzar todo». Cada una de las siete etapas tiene su propio botón, estado, resultado, historial de transacciones y reintento seguro. La temporada que ven los jugadores no cambia hasta que la etapa 7 se haya verificado.

## Las siete etapas del panel

### 1. Validar el cierre anterior

- Para la primera temporada, indicar que no existe una temporada anterior que bloquear.
- Para las siguientes, consultar el estado on-chain de la temporada anterior.
- Exigir producción completamente liquidada, raíz Merkle publicada y reconstruida de forma independiente, período de revisión terminado y MerklePrizeVault.seasonFinalized(previousSeason) == true.
- Mostrar bloque de snapshot, raíz, total asignado, cantidad de ganadores y hashes de las transacciones.
- No permitir avanzar si falta una condición. No existe un período de espera de 24 horas: la habilitación de claims depende exclusivamente de las tres verificaciones administrativas.

### 2. Crear la temporada

- Proponer automáticamente el siguiente seasonId consecutivo.
- Permitir definir duración, fecha de inicio, nombre y símbolo del token.
- SeasonManager.createSeason crea el SeasonToken dentro de la misma transacción; no se despliega un token aparte.
- Guardar y verificar el evento SeasonCreated, ID, dirección del token, inicio, cierre y hash de transacción.
- Esta etapa no abre ventas ni cambia la temporada que ve el juego.

### 3. Desplegar contratos exclusivos

La implementación actual despliega por temporada:

1. SeasonalLandNFT
2. CombatAvatarNFT
3. SeasonalLandSale
4. CombatAvatarSale
5. RankingEngine (compatibilidad/configuración del motor existente; no es la fuente del ranking final Merkle)
6. ProductionEngine
7. LandProgression
8. SeasonEventEngine
9. CombatEngine
10. CombatConsumables
11. AdminAssetController

No deben desplegarse de nuevo en cada temporada: SeasonManager, PlayerRegistry, el token WLD y MerklePrizeVault, que ya soporta contabilidad separada por seasonId. El SeasonToken sí es nuevo, pero lo crea la etapa 2.

Cada contrato desplegado se registra inmediatamente en un manifiesto persistente con nombre, dirección, hash de creación, bloque y estado de verificación. Antes de desplegar, el sistema busca si la etapa ya tiene una dirección confirmada. Si una operación se interrumpe, reanuda desde el último elemento confirmado; nunca vuelve a desplegar a ciegas.

### 4. Configurar y vincular contratos

Comprobar y completar, de forma granular e idempotente:

- Identidad de temporada de ambos NFT y asociación con PlayerRegistry.
- Direcciones de venta configuradas en sus NFT.
- Autorización de las ventas de parcelas, avatares y consumibles para depositar en MerklePrizeVault.
- CombatConsumables vinculado al CombatEngine correcto de la temporada; CombatEngine debe apuntar al contrato CombatConsumables correspondiente.
- AdminAssetController vinculado a los NFT, registro y progresión.
- Registro del NFT de avatares en SeasonManager.
- RankingEngine vinculado al token y al vault para las integraciones que aún lo requieren.
- SeasonEventEngine vinculado a la temporada.
- Permisos del token para producción, progresión y combate, con canMint y canMoveEligible estrictamente comprobados.
- ProductionEngine y MerklePrizeVault registrados como módulos de cierre.
- CombatEngine autorizado como controlador de combate.
- CombatConsumables vinculado como módulo 9; configurar escudo y potenciador a 0,05 WLD cada uno y aplicar el reparto aprobado 72,5/12,5/10/5. Verificar la tesorería de liquidez configurada.
- Esquema de premios y tesorerías verificados.
- Propietarios y roles finales: ningún contrato debe quedar bajo una cuenta temporal de despliegue cuando deba pertenecer a la administración.

Cada suboperación muestra «pendiente», «confirmada» o «error», además de su transacción. El panel verifica el estado de destino antes de volver a enviar una operación.

### 5. Preparar token y liquidez

- Verificar el WLD oficial y el SeasonToken de la temporada, junto con las direcciones y balances de `SeasonLiquidityManager`.
- La primera posición se financia exclusivamente con el 5% WLD acumulado de las ventas de parcelas. Ese 5% se transfiere al gestor por lotes de 10 parcelas; al terminar la preventa configurada para esa temporada se procesa también el remanente parcial (72 horas por defecto). No se usan fondos personales ni se cuenta con el 5% de otros productos para financiar esa primera posición.
- La contraparte CLY procede de la tesorería del proyecto mediante mint administrativo previo, con destino fijo y cap explícito aprobado para esa temporada. El mint no crea elegibilidad ni ranking y no es la emisión automática del máximo de temporada.
- Parámetros aprobados: precio inicial 0,00005 WLD por CLY, fee Uniswap v4 0,30% (`3000`) y tick spacing 60. El rango amplio `-887220` a `887220` fue validado en simulación; el capital y tamaño efectivo de la posición aún requieren aprobación.
- La inicialización del pool y la creación de la primera posición son atómicas. La recepción de WLD por el gestor no añade liquidez automáticamente: la llamada `increaseLiquidity` requiere ambos activos y una operación explícita owner/Safe.
- Si la preventa termina sin CLY suficiente, el owner puede cancelar irreversiblemente el pool aún no sembrado y recuperar los fondos no utilizados conforme al contrato.
- No retirar ni reutilizar liquidez de una temporada anterior.
### 6. Pruebas de integridad

Ejecutar verificaciones de solo lectura y pruebas controladas antes de abrir ventas:

- Código desplegado, chain ID y direcciones.
- Identidad y calendario de temporada.
- Propietarios, permisos, autorizaciones y dependencias cruzadas.
- NFT soulbound, ventas cerradas y fondos dirigidos a las tesorerías correctas.
- Reparto aprobado on-chain de parcelas, avatares y consumibles: 72,5% premios, 12,5% desarrollo/operación, 10% creador y 5% liquidez. La interfaz pública de parcelas/avatares muestra 72,5% al pozo y 27,5% como otros destinos, sin desglosar el destino del creador.
- Producción, mejoras, combate, elegibilidad, ranking y reclamaciones.
- Indexador, RPC archive, cursor, reconstrucción de snapshot y proofs.
- Pool y liquidez.
- Compatibilidad de la Mini App y pruebas end-to-end en World App/MiniKit antes de habilitar lotes de compra.

Un resultado «correcto» debe provenir de una comprobación real; no basta con que una dirección esté configurada o que el panel se haya abierto.

### 7. Activar y publicar

- La apertura de ventas de parcelas sigue siendo una acción administrativa mediante openLandSales(seasonId).
- La venta de avatares queda configurada al registrar el NFT de la temporada y se abre automáticamente al inicio de fase 2 mediante el reloj on-chain de SeasonManager. No requiere keeper ni transacción administrativa de apertura. El administrador puede pausar, deshabilitar o reanudar el módulo AvatarSales.
- Confirmar que la venta de parcelas comienza cerrada y que la venta de avatares está configurada para abrir automáticamente en fase 2. Ambos módulos deben estar operativos.
- Solo después de verificar las transacciones de activación, actualizar la configuración pública para que el juego muestre la nueva temporada.
- Registrar el bloque y hashes de activación. Si la actualización pública falla, conservar la temporada anterior en la interfaz hasta reconciliarla.

## Reglas económicas y de combate que deben reflejar los contratos y la interfaz

- Cada temporada configura su duración total en días enteros; las tres fases se dividen automáticamente en partes iguales: producción; producción y ataques; guerra total. El valor predeterminado es 15 días (5 por fase), pero cada temporada puede usar otro valor. La preventa de parcelas también se configura de forma independiente por temporada (72 horas por defecto), igual que los precios de parcelas, avatares, escudos y potenciadores. Las ventas de parcelas permanecen abiertas durante toda la temporada; la venta de avatares se abre automáticamente al comienzo de la fase 2 y puede pausarse desde administración.
- La producción base por parcela comienza en 1 CLY/h en nivel 1 y duplica por nivel hasta 512 CLY/h en nivel 10. La especialización minera agrega hasta 25% en nivel 10 (+2,5 puntos porcentuales por nivel); la defensiva agrega hasta 10% de defensa (+1 punto por nivel), hasta 110% de defensa total.
- Costos de mejora común L1→L10: 10, 20, 40, 80, 160, 320, 640, 1.280 y 2.560 CLY (5.110 CLY acumulados). Las parcelas mineras y defensivas pagan un recargo de 25% en cada mejora: 12,5, 25, 50, 100, 200, 400, 800, 1.600 y 3.200 CLY (6.387,5 CLY acumulados).
- Umbrales de ataque por avatar: 10% = 12,5 CLY; 20% = 25; 30% = 50; 40% = 100; 50% = 200; 60% = 400; 70% = 800; 80% = 1.600; 90% = 3.200; 100% = 6.400. El saldo disponible en billetera se divide equitativamente entre todos los avatares del jugador. Ese CLY no se reserva ni se quema por atacar.
- Si A es fuerza de ataque, D defensa y P la producción pendiente sin reclamar, el robo es cero cuando A ≤ D; si A > D, el robo es `P × 0,50 × ((A − D) / A)`. El robo individual nunca supera 50% de P; ese límite es por ataque, no un límite agregado de la ronda. Los ataques de jugadores distintos se liquidan secuencialmente sobre el saldo actualizado. El empate favorece al defensor. La defensa de nivel y especialización es automática y no consume CLY.
- El potenciador suma 25 puntos porcentuales fijos al ataque base, no un 25% multiplicativo; la fuerza máxima con potenciador es 125%. Se consume al ejecutar el ataque, incluso si no consigue botín.
- El reclamo de producción es global: el jugador reclama todas las parcelas en una sola transacción, con un intervalo de 3 horas entre reclamos. El primer reclamo se habilita 3 horas después de acuñar su primera parcela. Los reclamos quedan bloqueados durante la guerra total; al cierre se liquida también la fracción final.
- Solo se puede robar la producción que permanece sin reclamar en la parcela. El CLY ya reclamado y acreditado en la billetera no puede ser robado. Cada ataque calcula sobre el saldo pendiente real al instante de ejecutarse.
- Cada avatar permite un ataque por ronda global de 6 horas. Un mismo jugador no puede atacar dos veces la misma parcela durante esa ronda. El CLY disponible de la billetera se divide entre sus avatares; atacar no bloquea ni quema CLY.
- Escudo: cada activación protege una parcela durante 3 horas; máximo 2 usos por parcela y día calendario de Argentina. Los precios iniciales de escudo y potenciador son 0,05 WLD cada uno, pero ambos son configurables de forma independiente por temporada antes de la preventa. El potenciador suma 25 puntos porcentuales fijos por ataque. Ambos usan el mismo reparto aprobado para parcelas y avatares: 72,5% premios, 12,5% desarrollo/operación, 10% creador y 5% tesorería de liquidez. Los cuatro precios se fijan por temporada y quedan bloqueados al comenzar la preventa; el reparto 72,5/12,5/10/5 es una regla contractual fija.

## Persistencia y recuperación

El estado del asistente no puede depender solamente del navegador ni de localStorage. Debe existir un manifiesto durable por seasonId, almacenado en un servicio backend/DB, con:
- versión del flujo y chain ID;
- parámetros aprobados de temporada;
- estado de cada etapa y suboperación;
- direcciones y hashes de despliegue/configuración;
- bloque de confirmación y resultado de lectura posterior;
- identificador de operación y clave idempotente;
- error, cantidad de reintentos y fecha de última reconciliación.

La cadena es la fuente de verdad para contratos y transacciones; el manifiesto permite recuperar el proceso y mostrar su historial. Al reiniciar, el servicio reconcilia el manifiesto con la cadena antes de decidir qué falta.

## Automatización ordinaria del cierre

El asistente de lanzamiento es manual y administrativo. El cierre de temporada es un flujo distinto y automático:

1. Detectar el endTime on-chain.
2. Liquidar producción en lotes acotados, reintentando sin duplicar.
3. Esperar confirmaciones y fijar el bloque exacto de snapshot.
4. Reconstruir ranking desde eventos y balances elegibles históricos.
5. Ejecutar una segunda reconstrucción independiente y comparar raíz, ganadores y asignación.
6. Publicar la raíz y abrir la revisión pública.
7. Esperar automáticamente el período de revisión.
8. Si la revisión y los controles de integridad terminan sin disputa válida, finalizar la temporada.
9. Habilitar las reclamaciones individuales. Cada ganador firma su propio claim; el sistema no custodia ni envía premios en nombre de los jugadores.
10. Reconciliar estados, guardar hashes y alertar solo ante fallos o discrepancias excepcionales.

### Bloqueo técnico actual que debe resolverse

Hoy finalize-merkle-season.js es un script manual. MerklePrizeVault.publishMerkleRoot usa onlySeasonAdmin y finalizeSeason no tiene un rol de automatización dedicado. Por eso, alojar el indexador no alcanza para automatizar el cierre: la publicación y finalización todavía dependen de la cuenta propietaria.

La solución debe añadir una autoridad operativa limitada y revocable, separada del owner, para liquidar y finalizar únicamente cuando se cumplan condiciones verificables. No se debe entregar la clave del owner al worker ni habilitar permisos administrativos generales. El diseño también debe resolver la verificación independiente y el tratamiento de disputas: el contrato actual verifica proofs, pero no recalcula el ranking ni ofrece un mecanismo on-chain de fraude/desafío. No se aplica una espera de 24 horas: la liberación de claims depende de las tres verificaciones administrativas y de la acción manual del owner.

## Diferencias y parámetros que deben corregirse antes de implementar

- La ruta de preparación Mainnet ya está habilitada en una rama de trabajo con confirmaciones explícitas. Debe completar CI, fork simulation, validación de WLD/tesorerías, precios y parámetros de liquidez antes de desplegar; no ejecutar transacciones públicas desde los scripts de prueba.
- El script usa por defecto 10 WLD por parcela, 1 CLY por parcela/hora y 2,5 WLD por avatar. El precio de parcela de 10 WLD sigue siendo un valor provisional del script, no un precio aprobado para Mainnet. Esos defaults no deben convertirse silenciosamente en parámetros de temporada; el panel debe mostrar y exigir confirmación de los valores aprobados antes de desplegar.
- La integración de Uniswap v4 está implementada y validada en fork local; no existe todavía una posición productiva. La primera siembra espera aprobación del cap CLY y del tamaño de posición, disponibilidad de fondos y ejecución explícita owner/Safe.
- El indexador está implementado, pero no está alojado y rankingApiUrl continúa vacío.
- La rama no contiene todavía el asistente completo de siete etapas ni el worker autónomo de cierre.

## Límites de seguridad

Preparar o probar este flujo en la rama no autoriza a fusionar el PR, cambiar contratos desplegados, ejecutar transacciones administrativas, provisionar servicios pagos, abrir ventas ni desplegar en Sepolia o Mainnet. Esas acciones requieren autorización separada.
