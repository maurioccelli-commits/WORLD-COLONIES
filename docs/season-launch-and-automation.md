# Panel de lanzamiento de temporadas y operación autónoma

## Decisión funcional

La administración crea y pone en marcha cada nueva temporada desde el panel. WORLD COLONIES no crea temporadas nuevas automáticamente. En cambio, el cierre, liquidación, reconstrucción y publicación de la raíz Merkle pueden automatizarse. La habilitación de reclamaciones queda siempre bajo autorización manual de la administración, después de las tres verificaciones.

El panel no debe ofrecer un botón único de «lanzar todo». Cada una de las siete etapas tiene su propio botón, estado, resultado, historial de transacciones y reintento seguro. La temporada que ven los jugadores no cambia hasta que la etapa 7 se haya verificado.

## Las siete etapas del panel

### 1. Validar el cierre anterior

- Para la primera temporada, indicar que no existe una temporada anterior que bloquear.
- Para las siguientes, consultar el estado on-chain de la temporada anterior.
- Exigir producción completamente liquidada, raíz Merkle publicada, tres verificaciones administrativas aprobadas y MerklePrizeVault.seasonFinalized(previousSeason) == true.
- Mostrar bloque de snapshot, raíz, total asignado, cantidad de ganadores y hashes de las transacciones.
- No permitir avanzar si falta una condición. El avance depende exclusivamente de las verificaciones y de la autorización administrativa manual.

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
5. RankingEngine (componente auxiliar de compatibilidad/diagnóstico; no es la fuente del ranking final Merkle ni un requisito de cierre)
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
- RankingEngine puede permanecer vinculado como componente auxiliar/diagnóstico, pero no es fuente oficial del ranking ni requisito para cerrar producción o publicar la raíz Merkle.
- SeasonEventEngine vinculado a la temporada.
- Permisos del token para producción, progresión y combate, con canMint y canMoveEligible estrictamente comprobados.
- ProductionEngine y MerklePrizeVault registrados como módulos de cierre.
- CombatEngine autorizado como controlador de combate.
- CombatConsumables vinculado como módulo 9; configurar los precios publicados para escudo y potenciador en esa temporada y aplicar el reparto aprobado 72,5/12,5/10/5. Verificar la tesorería de liquidez configurada.
- Esquema de premios y tesorerías verificados.
- Configurar en MerklePrizeVault un EOA finalizer y un EOA auditor distintos para esa temporada; verificar `authorizedFinalizers` y `authorizedAuditors`. El finalizer no puede auditar ni administrar permisos; el auditor no puede publicar ni finalizar raíces. No se entrega ninguna clave del owner a esos workers.
- Configurar la clave del finalizer en un secreto y la dirección pública del auditor como variable (el auditor no necesita clave privada), junto con el RPC auditor independiente y el límite de gas. Mantener ambos workflows deshabilitados hasta verificar la configuración.
- Propietarios y roles finales: ningún contrato debe quedar bajo una cuenta temporal de despliegue cuando deba pertenecer a la administración.

Cada suboperación muestra «pendiente», «confirmada» o «error», además de su transacción. El panel verifica el estado de destino antes de volver a enviar una operación.

### 5. Preparar token y liquidez

- Verificar el WLD oficial, el ERC-20 de la temporada y las direcciones/balances de `SeasonLiquidityManager`.
- El 5% WLD de todas las categorías comerciales se dirige al gestor. El contador global suma parcelas, avatares, escudos, potenciadores y otros artículos; cada 10 unidades genera un lote secundario. El contador sigue activo desde la apertura de preventa hasta el segundo exacto del snapshot final. No se liquida remanente al cierre de preventa; el resto inferior a 10 se procesa solo en el snapshot definitivo.
- La posición inicial requiere **1 WLD + 20.000 tokens de la temporada**, aportados conjuntamente. La proporción define el precio de apertura, sin garantizar el precio de mercado posterior. La reserva de tesorería tiene un cupo de hasta 20.000.000 de tokens por temporada; los 20.000 tokens del seed inicial se extraen de ese mismo cupo y no constituyen una asignación adicional.
- El WLD inicial debe enviarse explícitamente a `SeasonLiquidityManager` desde la fuente autorizada. El script no transfiere WLD desde el deployer ni inicializa el pool por defecto; `SEED_INITIAL_POOL=false` hasta que exista fondeo y autorización expresa.
- `SeasonLiquidityHook` se incorpora al `PoolKey` desde la inicialización y regula el inventario del token de temporada en swaps, aportes, retiros y donaciones. Configurar `SEASON_TOKEN_MIN_POOL_RESERVE` expresamente para esa temporada; no hay un umbral económico predeterminado.
- La posición secundaria es una NFT distinta de la inicial, fee 0,30% (`3000`), tick spacing 60 y rango `-887220` a `+887220`. Los lotes consultan el precio vigente mediante `StateLibrary`, no ejecutan swaps y dejan WLD no emparejado como pendiente.
- No retirar ni reutilizar liquidez de una temporada anterior. La integración de liquidez estacional está incorporada en la candidata; el smoke test de fork y los checks deben validarse contra el commit candidato exacto. Esto no autoriza el despliegue productivo, la siembra del pool ni la apertura de ventas: esas operaciones requieren completar el preflight de Mainnet y autorización explícita.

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

- El lifecycle Keeper llama permissionless a openLandSales(seasonId) cuando la configuración, el cierre anterior y el seed inicial están verificados. Puede armar la venta antes de la fecha de preventa; las compras siguen bloqueadas por el reloj on-chain hasta el inicio configurado y continúan habilitadas hasta el snapshot final.
- La venta de avatares queda configurada al registrar el NFT de la temporada y se abre automáticamente al inicio de fase 2 mediante el reloj on-chain de SeasonManager. No requiere keeper ni transacción administrativa de apertura. El administrador puede pausar, deshabilitar o reanudar el módulo AvatarSales.
- Confirmar que la venta de parcelas comienza cerrada y que la venta de avatares está configurada para abrir automáticamente en fase 2. Ambos módulos deben estar operativos.
- El token de temporada se revela automáticamente en la interfaz al comenzar oficialmente la temporada. Las ventas de parcelas se abren por el lifecycle Keeper cuando los prerrequisitos están listos; las ventas de avatares se habilitan por el reloj on-chain.
- Registrar el bloque y hashes de activación. Si la actualización pública falla, conservar la temporada anterior en la interfaz hasta reconciliarla.

## Reglas económicas y de combate que deben reflejar los contratos y la interfaz

- Cada temporada tiene tres fases iguales: producción; producción y ataques; guerra total. Cada fase dura exactamente un tercio de la duración elegida por la administración al crear esa temporada; no existe un valor predeterminado. Las ventas de parcelas permanecen abiertas durante toda la temporada; la venta de avatares se abre automáticamente al comienzo de la fase 2 y puede pausarse desde administración.
- La producción base por parcela comienza en 1 token de temporada/h en nivel 1 y duplica por nivel hasta 512 token de temporada/h en nivel 10. La especialización minera agrega hasta 25% en nivel 10 (+2,5 puntos porcentuales por nivel); la defensiva agrega hasta 10% de defensa (+1 punto por nivel), hasta 110% de defensa total.
- Costos de mejora común L1→L10: 10, 20, 40, 80, 160, 320, 640, 1.280 y 2.560 token de temporada (5.110 token de temporada acumulados). Las parcelas mineras y defensivas pagan un recargo de 25% en cada mejora: 12,5, 25, 50, 100, 200, 400, 800, 1.600 y 3.200 token de temporada (6.387,5 token de temporada acumulados).
- Umbrales de ataque por avatar: 10% = 12,5 token de temporada; 20% = 25; 30% = 50; 40% = 100; 50% = 200; 60% = 400; 70% = 800; 80% = 1.600; 90% = 3.200; 100% = 6.400. El saldo disponible en billetera se divide equitativamente entre todos los avatares del jugador. Ese token de temporada no se reserva ni se quema por atacar.
- Si A es fuerza de ataque, D defensa y P la producción pendiente sin reclamar, el robo es cero cuando A ≤ D; si A > D, el robo es `P × 0,50 × ((A − D) / A)`. El robo individual nunca supera 50% de P; ese límite es por ataque, no un límite agregado de la ronda. Los ataques de jugadores distintos se liquidan secuencialmente sobre el saldo actualizado. El empate favorece al defensor. La defensa de nivel y especialización es automática y no consume token de temporada.
- El potenciador suma 25 puntos porcentuales fijos al ataque base, no un 25% multiplicativo; la fuerza máxima con potenciador es 125%. Se consume al ejecutar el ataque, incluso si no consigue botín.
- El reclamo de producción es global: el jugador reclama todas las parcelas en una sola transacción, con un intervalo de 3 horas entre reclamos. El primer reclamo se habilita 3 horas después de acuñar su primera parcela. Los reclamos quedan bloqueados durante la guerra total; al cierre se liquida también la fracción final.
- Solo se puede robar la producción que permanece sin reclamar en la parcela. El token de temporada ya reclamado y acreditado en la billetera no puede ser robado. Cada ataque calcula sobre el saldo pendiente real al instante de ejecutarse.
- Cada avatar permite un ataque por ronda global de 6 horas. Un mismo jugador no puede atacar dos veces la misma parcela durante esa ronda. El token de temporada disponible de la billetera se divide entre sus avatares; atacar no bloquea ni quema token de temporada.
- Escudo: cada activación protege una parcela durante 3 horas; máximo 2 usos por parcela y día calendario de Argentina. Los precios de escudo y potenciador se configuran por temporada y se publican en la interfaz al crearla; quedan congelados al comenzar. El potenciador suma 25 puntos porcentuales fijos por ataque. Ambos usan el mismo reparto aprobado para parcelas y avatares: 72,5% premios, 12,5% desarrollo/operación, 10% creador y 5% tesorería de liquidez. El reparto es una regla protocolaria; los precios son parámetros independientes de cada temporada.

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
6. Publicar la raíz Merkle automáticamente y dejar los claims bloqueados.
7. En la pestaña administrativa, ejecutar por separado las tres verificaciones: ranking; billeteras y elegibilidad; cálculos de premios. Cada resultado queda registrado on-chain.
8. Cuando las tres etapas estén en OK, habilitar el botón «Lanzar claim de premios». Solo la administración puede pulsarlo y ejecutar `finalizeSeason`; ningún worker puede activar los claims.
9. Cada ganador firma su propio claim; el sistema no custodia ni envía premios en nombre de los jugadores.
10. Reconciliar estados, guardar hashes y alertar solo ante fallos o discrepancias excepcionales.

### Automatización Merkle y límites de confianza

La automatización del cierre Merkle utiliza dos autoridades separadas y revocables por temporada:

- **Publicador/finalizer:** puede publicar la raíz Merkle. No puede marcar las tres etapas administrativas ni activar los claims; la activación corresponde exclusivamente al owner desde el panel.
- **Auditor:** reconstruye el snapshot desde los eventos y lecturas históricas on-chain mediante un RPC independiente; compara bloque, raíz, ganadores, asignación total y pozo. Es estrictamente read-only: no puede escribir las tres verificaciones, publicar/cancelar raíces, activar claims ni administrar permisos. Las tres verificaciones solo las marca el owner desde la pestaña administrativa.
- El administrador conserva la autoridad para asignar o revocar los roles y cancelar una raíz todavía no finalizada. Revocar al auditor no altera las verificaciones ya registradas por el owner; cancelar una raíz sí reinicia las tres verificaciones.
- El worker de publicación puede publicar la raíz, pero nunca activa claims. El auditor independiente reconstruye el snapshot en modo de solo lectura y no modifica las tres verificaciones. Las tres etapas se ejecutan individualmente desde la pestaña administrativa; al completarse 3/3, el botón manual ejecuta `finalizeSeason` con la cuenta propietaria.
- Los workflows se ejecutan cada cinco minutos y procesan todas las temporadas configuradas cuando `SEASON_ID` queda vacío; puede fijarse un ID para limitar una ejecución. Permanecen deshabilitados hasta habilitarlos expresamente en `main` y configurar sus secretos, direcciones por rol y RPC independiente.

La reconstrucción independiente reduce el riesgo de errores del indexador, pero **no es una prueba criptográfica on-chain de fraude**: el contrato no recalcula por sí mismo el ranking. Si hay discrepancias, las verificaciones administrativas no se aprueban y los claims permanecen bloqueados para que el administrador pueda revisar/cancelar la raíz.

## Diferencias y parámetros que deben corregirse antes de implementar

- Los scripts operativos `create-season.js`, `deploy-season-modules.js`, `finalize-season.js` y el verificador están restringidos a World Chain Mainnet (chain ID 480). El frontend de producción también apunta a chain ID 480; no hay fallback a otras redes.
- Los precios de parcelas, avatares, escudos y potenciadores, la duración de temporada y la duración de preventa deben configurarse explícitamente por temporada. No usar valores de fallback como parámetros de producción.
- La integración de Uniswap v4 con Hook regulador, seed dual y posición secundaria dinámica está incorporada en la candidata actual. Los checks y el smoke test de fork deben verificarse contra el commit candidato exacto. No existe una posición productiva ni pool financiado en Mainnet.
- El indexador está implementado, pero no está alojado y rankingApiUrl continúa vacío.
- La rama incorpora el ciclo automático de apertura de preventa, liquidación de producción, reconstrucción y publicación Merkle, junto con las tres verificaciones y la habilitación manual de claims desde la pestaña administrativa. No existe una acción automática de activación de claims: esa acción queda reservada al owner.

## Límites de seguridad

Preparar o probar este flujo en la rama no autoriza a fusionar el PR, cambiar contratos desplegados, ejecutar transacciones administrativas, provisionar servicios pagos, abrir ventas ni desplegar en Mainnet. Esas acciones requieren autorización separada.
