> **Documento histórico:** este registro describe la rama y el PR de reconstrucción anteriores. No representa el estado actual ni las reglas vigentes. Consultar [PROJECT_STATUS.md](PROJECT_STATUS.md), [SEASONAL_GAMEPLAY_SPEC.md](SEASONAL_GAMEPLAY_SPEC.md) y [PLAYER_RULES.md](PLAYER_RULES.md). Cualquier referencia a reservas de combate, niveles 1–5 o reparto 70/20/10 está obsoleta.

# Avance de reconstrucción — WORLD COLONIES

**Rama:** `architecture/modular-foundation`
**Pull request:** [#6 — Modular architecture foundation and resilient refresh recovery](https://github.com/maurioccelli-commits/WORLD-COLONIES/pull/6)
**Estado:** Draft; no fusionado ni desplegado.

## Hecho en esta rama

### Interfaz del jugador
- El antiguo bloque JavaScript incrustado en `web/index.html` se separó en archivos por responsabilidad:
  - `core.js`: configuración, contratos ABI, estado compartido y utilidades.
  - `seasons.js`: temporadas y selección de temporada.
  - `tokens.js`: carga y lectura del token de temporada.
  - `wallet.js`: conexión, cambio de red/cuenta y faucet de pruebas.
  - `parcels.js`: propiedad, compras y paneles de parcelas.
  - `production.js`: reclamación y acciones de producción.
  - `avatars.js`: paneles, disponibilidad y autorizaciones de avatares.
  - `combat.js`: estado de combate y feed de ataques.
  - `ranking.js`: clasificación personal y pública.
  - `rewards.js`: cierre de temporada y reclamo de premios.
  - `live-data.js`: coordinación de datos públicos.
  - `globe.js`: globo, selección de parcelas y ciclo de vida de la interfaz.
  - `refresh-coordinator.js`: coordinación de lecturas y recuperación.
- `web/index.html` conserva la estructura visual y carga los módulos en un orden explícito.
- Se añadió validación automática del orden, existencia, sintaxis y ámbito global compartido de los scripts. También se comprueba que cada botón visible tenga una función asociada, que no haya IDs HTML duplicados y que exista el indicador de actualización.

### Actualizaciones y reconexión
- Consultas equivalentes simultáneas se agrupan para no duplicar llamadas.
- Los fallos de ranking/feed se informan como actualización parcial, sin detener el resto.
- Se incorporaron reintentos, tiempos máximos y señales de cancelación cooperativa.
- Al invalidar el contexto se cancelan las lecturas activas y se rechazan respuestas antiguas.
- La interfaz intenta recuperarse al volver online, al volver a primer plano y al cambiar cuenta/red.
- Las consultas de parcelas, saldo, autorizaciones, combate y ranking personal comprueban que siguen perteneciendo a la sesión vigente antes de actualizar la pantalla.

### Servidor de pruebas Devnet
- `devnet/server.js` se redujo a un punto de entrada pequeño.
- El servidor HTTP, rutas, configuración, logging y proceso Hardhat/bots se separaron en módulos.
- Se mantuvieron el chainId ficticio 31338, faucet de pruebas, proxy RPC, límites y rutas existentes.
- Se añadieron pruebas para configuración aislada, redacción de claves de prueba, estado de salud, configuración pública, rechazo de direcciones inválidas del faucet, bloqueo/reenvío correcto del proxy RPC y arranque/uso/apagado real del servidor Devnet.

### Integración continua
- Los cambios de frontend y Devnet ahora activan las verificaciones correspondientes.
- Se añadieron pruebas de comportamiento para el coordinador de refrescos.
- Se añadieron validaciones de sintaxis y pruebas de los módulos Devnet.

## Evidencia de pruebas

- **CI final aprobada** sobre el head de código `544c5f52fc9a23e37bc9ca96cc2d46a643a8ab68`: run [51715400653](https://github.com/maurioccelli-commits/WORLD-COLONIES/actions/runs/51715400653).
- Compilación de 50 archivos Solidity y 132 pruebas Hardhat aprobadas.
- 16 scripts web validados; 12 pruebas web/admin-health; 2 pruebas Safe Transaction Builder; 6 pruebas de cableado de automatización y keeper.
- 10 pruebas Devnet aprobadas, incluido el smoke test real contra una cadena Hardhat local; audit npm del runtime Devnet con cero vulnerabilidades.
- Ranking stress procesó 18.050 participantes en Hardhat local. Esto no garantiza gas ni rendimiento en World Chain.
- El stress de producción liquidó 100 parcelas con 32 ventanas X2 y un grupo de empate grande en cuatro transacciones de 25 IDs. El contrato permite hasta100; el keeper usa25 por defecto.
- El toolchain Hardhat conserva un aviso low de `elliptic` sin parche upstream, documentado en `docs/SECURITY_AUDIT_NOTES.md`.
- Los commits posteriores al head validado solo modificaron documentación.

## Pendiente; no se debe declarar listo para producción

1. Pruebas de navegador con proveedores y billeteras simulados, y luego con extensiones reales: cambio de cuenta/red, pestaña suspendida, RPC lento, respuesta tardía, compra en curso y recuperación.
2. Revisión visual de la Mini App en móvil y escritorio.
3. Prueba de carga con perfiles realistas y medición de gas sobre fork local de World Chain Mainnet; el benchmark local no sustituye mediciones de producción.
4. Importar y ejecutar los lotes Safe reales en la interfaz Safe, si se migra a esa modalidad.
5. Revisión interna final de permisos e invariantes, junto con pruebas automatizadas y análisis estático. No se contratará auditoría externa paga.
6. Revisar GitHub Secret Scanning y reglas de protección de ramas desde una cuenta con permisos; la integración usada aquí no permitió leer esos endpoints protegidos.
7. Configurar y monitorizar el keeper en `main`, con alertas operativas. Sigue deshabilitado hasta que se configuren explícitamente los secretos y variables.
8. Medir si hacen falta indexador/API y trabajadores persistentes compartidos; hoy no se crea un backend de producción ficticio.
9. Para una futura migración de EOA a Safe, transferir los Ownable dependientes y verificar sus propietarios antes de transferir SeasonManager al final. Los contratos fallan cerrados ante una migración parcial; aún no hay un script automático y reanudable.

## Seguridad de despliegue

- No se modificó `main` ni `devnet-online`.
- Se incorporó en `PrizeVault` una función de pago manual restringida a ganadores e importes ya asignados. No se cambiaron direcciones, claves ni parámetros económicos.
- No se desplegó ni provisionó infraestructura de producción.
- PR #6 sigue en Draft. No fusionar hasta decidir y completar las validaciones externas requeridas para el siguiente entorno.

## Panel administrativo y salud operativa (implementado)

- La pestaña administrativa es visible para el propietario directo o para firmantes de una Safe compatible 2-de-3 sin módulos habilitados. La etapa actual usa propietario individual; los firmantes de una Safe futura tienen acceso de consulta.
- El panel incorpora comprobaciones independientes de RPC, seguridad administrativa/multisig, temporadas, parcelas/ventas, avatares, producción, combate, ranking y PrizeVault. Los resultados distinguen OK, DEGRADADO, FALLO, SIN CONFIGURAR y SIN COMPROBAR, con detalle y hora de la última comprobación.
- Las comprobaciones son de lectura y consultan funciones reales de los contratos configurados. Se agregaron diagnósticos separados para registro de jugadores y concesiones administrativas; una progresión de temporada sin vincular se informa como DEGRADADO.
- Se añadieron pruebas unitarias para la clasificación y el resumen de estados.
- **Registro y concesiones administrativas implementados:** `PlayerRegistry` permite el registro permanente de cada wallet. `AdminAssetController`, propiedad del administrador configurado, solo concede a destinatarios registrados. La concesión de parcelas emite el NFT y asigna tipo/nivel en una sola transacción; los avatares se conceden en lotes de 1–100.
- La corrección manual de ganadores o puntuaciones sigue bloqueada: no se permite alterar el ranking final. La entrega manual de un premio ya asignado sí está implementada en `PrizeVault` y en la interfaz; requiere temporada finalizada, importe on-chain pendiente y conectar la propia Safe verificada. Los firmantes individuales solo pueden consultar.
- La vista administrativa admite al propietario directo de `SeasonManager` o a firmantes de la Safe verificada con umbral 2-de-3 y sin módulos habilitados. En modo EOA, las acciones se ejecutan desde la billetera propietaria; en modo Safe, las llamadas `onlyOwner` deben ejecutarse desde la Safe.


- **Salvaguarda contractual de premios:** `PrizeVault.claimPrizeFor(seasonId, winner)` permite al propietario autorizado pagar manualmente solo el importe ya asignado a un ganador tras finalizar la temporada. Comparte el mismo indicador `prizeClaimed`, reduce `totalAccounted`, usa protección anti-reentrada y emite `AdminPrizeClaimed`; no permite modificar ranking ni importe. La ejecución administrativa debe realizarse mediante el propietario/multisig configurado.

- **Propiedad administrativa de despliegue:** `deploy.js` usa `ADMIN_OWNER_ADDRESS`, opcional y por defecto la cuenta operadora. Acepta una EOA para la etapa actual o una Safe compatible con tres propietarios distintos, umbral 2 y cero módulos; valida la Safe antes de transferir propiedad. La red principal continúa bloqueada.

## Registro y concesiones administrativas (implementado)

- Se agregó `PlayerRegistry`: cada wallet se registra por sí misma una sola vez. No existe una función de baja ni de transferencia del registro.
- Se agregó `AdminAssetController`, cuya propiedad se transfiere al administrador configurado (EOA actual o Safe futura) al finalizar el despliegue verificado (el deployer la conserva temporalmente durante el cableado inicial). Los contratos NFT solo aceptan acuñación administrativa desde este controlador, no desde el owner ni desde el navegador.
- La concesión de parcela verifica registro, ID único y rango de 18.000; luego acuña el NFT y guarda nivel 1–5 y especialización común/minera/defensiva en la progresión de la temporada dentro de la misma transacción. Si una parte falla, toda la operación revierte.
- Las concesiones de avatares requieren registro y limitan cada operación a 100 unidades. Los NFT mantienen su carácter soulbound.
- Las progresiones futuras deben desplegarse bajo el administrador configurado y asociarse una sola vez mediante `setSeasonProgression` antes del inicio; el panel verifica la asociación antes de permitir una concesión.
- La interfaz incluye registro de jugador, previsualización de destinatario y operación, confirmación explícita y ejecución solo cuando la propia Safe está conectada. Los firmantes individuales mantienen acceso de diagnóstico de solo lectura.
- El flujo de temporadas futuras admite ejecución directa cuando el propietario es una EOA y preparación de lotes Safe cuando el propietario es una Safe compatible. La guía operativa está en `contracts/SAFE_SEASON_WORKFLOW.md`; la importación y ejecución real en la interfaz Safe aún no se ha probado.
- **Verificación CI actual:** el commit `6af44e2324435e6975305135f9b61408a29ebcc0` completó correctamente 96 pruebas de contratos, `npm run test:web`, las pruebas del coordinador de refrescos y del panel de salud, y la prueba de estrés del ranking. También compiló los 45 archivos Solidity.
- **Pendiente:** pruebas de navegador/Safe App reales, flujo completo de creación/configuración de temporadas futuras desde la Safe, revisión visual en móvil/escritorio, pruebas de carga realistas y revisión interna final de los nuevos contratos. No desplegar en Mainnet hasta terminar esas verificaciones.

- **Recuperación del cierre:** el panel administrativo muestra estado del ranking y cursores del reparto. Después del fin de temporada permite llamar a `PrizeVault.processSeasonFinalization(seasonId, 100)` en lotes. La función es permissionless: cualquier wallet puede ayudar a completar el cálculo, no cambia resultados ni requiere privilegios Safe. Se añadió una tabla de revisión de los 100 puestos premiados con puntaje, importe asignado y estado de cobro; si un empate amplía el grupo, el panel informa el total efectivo de ganadores. La entrega manual de premio sigue siendo una operación separada, exclusiva del propietario configurado, y solo para importes ya asignados; si el propietario es una Safe, debe ejecutarse desde ella.

- **Panel de salud ampliado:** el diagnóstico separa 17 áreas: RPC, billetera/sesión, economía/token, seguridad administrativa, registro, concesiones, temporadas, parcelas/ventas, avatares, producción, coordinador de refrescos, globo/mapa, ataques/defensa, ranking, cierre, consulta de recompensas y premios. Cada módulo muestra `OK`, `DEGRADADO`, `FALLO`, `SIN CONFIGURAR` o `SIN COMPROBAR`, con detalle y hora de la última revisión. Las pruebas verifican que el registro de diagnóstico no omita secciones esenciales.
- Los chequeos son consultas de lectura salvo la comprobación interna del coordinador de refrescos, que solo consulta el número de bloque. El panel no ejecuta compras, ataques, pagos ni concesiones al diagnosticar.


## Reglas de combate recuperadas y documentadas (24-12-2026)

- La fuerza ofensiva por avatar se calcula como reserva ofensiva activa dividida entre la cantidad de avatares: `F_A = T_A / N_A`. No existe divisor fijo de cinco. Se documentaron ejemplos para 1, 2, 4 y 10 avatares.
- La reserva defensiva activa se reparte en partes iguales entre todas las parcelas del jugador, sin separar por nivel o especialización. Después se calcula la defensa individual según el requisito de tokens de su nivel (100/200/400/800/1.600 para niveles 1–5).
- La distribución defensiva se realiza entre todas las parcelas, con defensa individual escalada por requisito de nivel. El requisito de tokens para alcanzar 100% depende únicamente del nivel y es igual para parcelas comunes, mineras y defensivas: 100/200/400/800/1.600 para niveles 1–5. La especialización defensiva puede habilitar un máximo de 110%; las demás, 100%.
- Las rondas fijas son 22:00, 04:00, 10:00 y 16:00, horario de Argentina (UTC−3). La cantidad de ataques disponibles por ronda corresponde a los avatares habilitados; no se documenta un límite fijo general de cinco.
- Se conserva la fórmula de botín `R = P × 0.50 × ((F_A − F_D) / F_A)`, solo si `F_A > F_D`; el empate favorece al defensor y el robo mueve elegibilidad sin acuñar tokens.
- **Pendiente en esa etapa:** se identificaron brechas de implementación en el divisor defensivo, niveles superiores, reservas exclusivas, disponibilidad por avatar y rondas fijas. La defensa por reparto igualitario entre todas las parcelas y escalado por nivel se incorporó posteriormente; las demás brechas siguen pendientes.

## Costos de mejora y protección de parcelas documentados (24-12-2026)

- Costos base de mejora por subida: nivel 1→2 = 10 token de temporada; 2→3 = 20 token de temporada; 3→4 = 40 token de temporada; 4→5 = 80 token de temporada.
- Si la parcela es minera o defensiva, cada mejora suma un 25% sobre su costo base: 12,5; 25; 50 y 100 token de temporada respectivamente. Se calcula de forma independiente en cada subida, sin acumulación ni capitalización.
- Los tokens necesarios para alcanzar el 100% de protección dependen únicamente del nivel de la parcela y son iguales para parcelas comunes, mineras y defensivas: niveles 1–5 = 100/200/400/800/1.600 tokens.
- La especialización defensiva puede habilitar un máximo de 110%; la minera no. Ese límite no altera el costo de mejora ni aplica un recargo a los tokens de protección.
- `LandProgression.sol` calcula el costo base de cada subida (10/20/40/80 token de temporada) y agrega el 25% cuando la parcela tiene especialización minera o defensiva. La tarifa queda registrada en `LandUpgraded` y se quema mediante `SeasonToken.burnFree` en la misma transacción.
- Se añadieron pruebas en `AdminAssetController.test.js` para verificar las cuatro tarifas especializadas en ambas especializaciones y las cuatro tarifas base de parcelas comunes. Se actualizaron dos pruebas de combate que necesitaban más saldo al aplicarse el nuevo costo especializado.
- **CI aprobada en el commit `d300a48`:** compilación de 45 archivos Solidity; 98 pruebas de contratos aprobadas; validación frontend, scripts de despliegue, Safe Transaction Builder y Devnet aprobadas; prueba de estrés del ranking con 18.050 participantes aprobada. El benchmark es local de Hardhat, no una garantía de gas/rendimiento en World Chain.
- No se desplegó ni se ejecutaron transacciones en redes.


## Implementación del reparto defensivo igualitario por nivel (24-12-2026)

- Regla confirmada: dividir la reserva defensiva activa en partes iguales entre todas las parcelas del jugador, sin ponderar por nivel ni especialización.
- Para cada ataque, `CombatEngine` calcula la cuota por parcela (`reserva activa / cantidad total de parcelas`) y luego la convierte a porcentaje usando el requisito del nivel de la parcela objetivo.
- `LandProgression.defenseTokensForFullProtectionOf(landId)` devuelve 100, 200, 400, 800 o 1.600 tokens según nivel 1–5; es independiente de especialización.
- Se mantiene el tope de 100%, salvo parcelas con especialización defensiva que pueden alcanzar 110%. `maximumDefenseReserveOf` permite una reserva máxima de 1.760 tokens por parcela como límite superior técnico; la fuerza efectiva se limita individualmente.
- Se añadió una prueba de cartera mixta para verificar el reparto global y la conversión por nivel. La prueba del tope defensivo se ajustó para el requisito de nivel 2.
- Estado de verificación: cambios documentales y de contratos guardados en `architecture/modular-foundation`; CI todavía no visible para estos commits. No se fusionó ni desplegó; no hubo transacciones en redes.


## Capacidad de ataque por avatar y rondas fijas de Argentina (24-12-2026)

- Se eliminó el límite global fijo de cinco ataques por ronda. La capacidad de cada jugador ahora es igual a la cantidad de avatares que posee; cada intento válido consume una unidad de esa capacidad.
- Se mantiene la restricción de un ataque por atacante y parcela objetivo dentro de la misma ronda.
- El índice de ronda usa el desfase horario argentino UTC−3: los cambios se producen exactamente a las 22:00, 04:00, 10:00 y 16:00 hora argentina. No es un cooldown móvil ni una ventana alineada a medianoche UTC.
- La reserva de ataque sigue siendo un bloqueo separado de seis horas desde su asignación; no se cambia esa regla al ajustar el calendario de rondas.
- Se actualizaron las pruebas para demostrar que seis avatares permiten seis intentos, que el límite cambia al comenzar la siguiente ronda y que el índice público y el control interno cambian exactamente en el segundo de inicio de cada ronda argentina. La primera CI detectó y permitió corregir una discrepancia entre ambos índices; la revisión corregida queda pendiente de CI.
- CI aprobada en commit `89df76068b17463e40a3b83c398c80ac77141d96`: 100 pruebas de contratos; compilación, validación frontend, scripts de despliegue, Safe Transaction Builder, Devnet y ranking-stress completados correctamente.
- Sin despliegues ni transacciones en redes. PR #6 permanece Draft.


## Interfaz de combate alineada con la cantidad de avatares (24-12-2026)

- `web/modules/combat.js` ya no muestra el máximo fijo de cinco ataques. El contador, los ataques restantes y el estado del botón se derivan de `avatarCountOf(wallet)` y `attacksUsedInWindow(wallet)`.
- Se añadió `combatAttackAvailability` como cálculo puro para evitar límites fijos en la interfaz.
- Se agregó `web/modules/combat.test.js` y se incorporó a `web/validate.js`; verifica carteras de 1 y 6 avatares, capacidad agotada, valores defensivos si el contador supera la capacidad y que `refreshCombat` use el cálculo dinámico sin referencias al límite fijo 5.
- CI aprobada en https://github.com/maurioccelli-commits/WORLD-COLONIES/actions/runs/51671117208: 100 pruebas de contratos, validación de frontend y el resto de jobs completados correctamente. No se desplegó ni fusionó.


## Modelo administrativo actual y evolución a multisig (24-12-2026)

- Decisión del propietario del proyecto: por ahora la administración queda bajo **una sola billetera**, controlada exclusivamente por el usuario. No se requieren tres billeteras ni una Safe para operar en esta etapa.
- `web/modules/admin.js` permite acceso y ejecución administrativa cuando la billetera conectada coincide con el propietario on-chain. Si el propietario es una Safe, conserva la verificación 2-de-3 y el acceso de consulta de firmantes; las acciones solo se habilitan al conectar la propia cuenta propietaria.
- `contracts/scripts/deploy.js` acepta `ADMIN_OWNER_ADDRESS` (opcional; por defecto usa la cuenta operadora). La dirección puede ser una EOA hoy o una cuenta inteligente/Safe en el futuro. La propiedad `Ownable` no depende del tipo de cuenta; `PlayerRegistry`, `AdminAssetController` y los demás controles terminan bajo la misma dirección administradora.
- No se agrega un contrato multisig propio ni se crean firmantes ficticios. La futura multisig se incorporará usando Safe como propietario de los contratos, sin modificar la lógica del juego ni sus permisos `onlyOwner`.
- `create-season.js` y `deploy-season-modules.js` ya contemplan ambos modos: ejecución directa cuando el operador coincide con el propietario individual, y generación/validación de lotes Safe cuando el propietario es una Safe compatible. La rama Safe conserva el preflight de tres firmantes, umbral 2 y cero módulos habilitados.
- No se desplegó, no se ejecutaron transacciones en redes públicas y no se fusionó el PR. La compatibilidad de propiedad con Safe es una base arquitectónica, no una multisig ya configurada ni auditada.


## Motor de eventos y token individual por temporada — 24-12-2026

### Decisiones de arquitectura
- Cada temporada tiene un ERC-20 propio, desplegado por `SeasonManager.createSeason`. La dirección del token, el ID y la ventana temporal quedan registrados en `SeasonManager.seasons(seasonId)`. No se comparte ni se reutiliza el token entre temporadas.
- Los módulos de producción, ranking, combate y progresión se construyen para un `seasonId` y resuelven/verifican la dirección del token de esa temporada. El token comprueba además que los módulos autorizados corresponden a su propio manager/temporada. La configuración debe rechazar cruces entre temporadas.
- `SeasonManager` recibe la duración explícita al crear cada temporada mediante `durationDays`; no hay un valor predeterminado de 15 días ni un máximo fijo de 90 días. Inicio y final son inmutables después de crear la temporada y las temporadas no pueden solaparse. Una duración diferente se decide al crear la siguiente temporada; no se extenderá ni acortará retroactivamente una temporada ya iniciada.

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
- No se desplegó ningún contrato en redes públicas ni se ejecutaron transacciones de usuario.


## Duración configurable y fases automáticas de temporada — 24-12-2026

- La duración se configura al crear cada temporada como una cantidad positiva de días enteros, sin máximo fijo de 90 días. La duración debe indicarse expresamente al crear la temporada; no existe un valor predeterminado.
- El contrato calcula automáticamente tres fases iguales en tiempo exacto: **Producción**, **Producción + ataques** y **Guerra total**. Las transiciones ocurren al cumplirse un tercio y dos tercios de la duración total.
- Ejemplos: 5 días = 40 horas por fase; 10 días = 80 horas por fase; 30 días = 10 días por fase.
- Las fechas de inicio y fin son inmutables después de crear la temporada. La duración de una temporada activa no puede cambiarse; se configura la siguiente temporada de forma independiente.
- Cada temporada sigue teniendo su propio token ERC-20, sin reutilización ni mezcla entre temporadas.
- SeasonManager expone phaseAt(seasonId, timestamp) y currentSeasonPhase(seasonId) para consultar la fase derivada del calendario.
- El script create-season.js acepta SEASON_DURATION_DAYS; si se omite, usa 15. La creación directa y los lotes Safe incluyen el mismo valor.
- Se añadieron pruebas para duraciones de 5, 10, 30 y 365 días, límites exactos de transición, temporada predeterminada y rechazo de duración cero.
- La implementación debe pasar CI antes de considerarse validada. No se despliega ni fusiona automáticamente.


### Integración de las fases de temporada — 24-12-2026

- `ProductionEngine.claimProduction` bloquea reclamaciones en fase 3; mantiene reclamaciones habilitadas en fases 1 y 2 y permite liquidar la producción final después del cierre.
- `ProductionEngine.settleForCombat` queda limitado a fases 2 y 3 y exige que quien lo llame sea un controlador de combate autorizado en el token de esa temporada. Esto evita que un usuario eluda la pausa de reclamaciones de Guerra total llamando directamente a la función de liquidación.
- `CombatEngine.attack` rechaza ataques en fase 1 y los permite en fases 2 y 3.
- Se añadieron pruebas para el bloqueo de ataques en fase 1, ataques activos en fase 3, pausa de reclamaciones y liquidación final tras el cierre.
- `deploy-season-modules.js` despliega también `CombatEngine` y añade su autorización al lote Safe o la configura directamente cuando el propietario es una EOA. Usa `AVATAR_NFT_ADDRESS` (acepta `COMBAT_AVATAR_NFT_ADDRESS` como alias) y verifica los vínculos de temporada del motor.
- CI aprobada en https://github.com/maurioccelli-commits/WORLD-COLONIES/actions/runs/51676175919 (commit de código `37ae332e`): 110 pruebas de contratos, compilación de 46 archivos Solidity, validación de 16 scripts frontend, 5 pruebas de salud/refresco, 2 pruebas Safe Transaction Builder y 7 validaciones Devnet. Ranking-stress procesó 18.050 participantes en Hardhat local. Este benchmark no garantiza gas ni rendimiento en World Chain. La guía y documentación recibieron después ajustes documentales; hay otra ejecución CI en curso sobre el head actualizado. Sin despliegues ni transacciones en redes.


### Cierre global y snapshot final del ranking — implementación en rama

- `SeasonalLandNFT` registra `highestMintedLandId` para recorrer el rango real emitido sin depender de que los IDs sean contiguos.
- `ProductionEngine.finalizeSeason(1..100)` recorre parcelas en lotes persistentes después de `endTime`, liquida la producción hasta el segundo exacto de cierre, incluye la fracción de hora y agrupa los créditos por propietario dentro de cada lote.
- Los reclamos de jugadores quedan cerrados al final de temporada. Durante el cierre, SeasonToken bloquea transferencias ordinarias hasta que RankingEngine finalice la instantánea.
- La última tanda marca `productionFinalized` en ProductionEngine y SeasonToken y comienza RankingEngine en la misma transacción, después de acreditar todas las parcelas.
- RankingEngine acepta las puntuaciones de liquidación posteriores a `endTime`, pero solo hasta iniciar la instantánea. La finalización y los empates grandes se procesan en lotes de 100.
- Se agregó `contracts/scripts/finalize-season.js` y `npm run finalize:season` en una versión preliminar. El ejecutor vigente está restringido a World Chain Mainnet y protegido por `CONFIRM_SEASON_FINALIZATION=YES`. Falta desplegar/configurar un keeper/cron monitorizado; el contrato no puede generar la transacción que lo despierta.
- Se agregó `.github/workflows/season-finalizer.yml`: consulta cada cinco minutos en `main`, evita ejecuciones simultáneas y solo envía transacciones si el secreto `CONFIRM_SEASON_FINALIZATION` vale `YES`. Requiere además configurar la clave operadora, RPC y variables de temporada. Aún no está activo porque el PR sigue Draft y no está fusionado en `main`; no se configuraron secretos ni variables desde aquí.
- CI del commit de código `df724496` aprobó todos los pasos, incluidos tests Hardhat, compilación, validaciones de frontend/scripts/Safe/Devnet y ranking-stress. La última actualización incluye el workflow keeper y su CI completa está aprobada: https://github.com/maurioccelli-commits/WORLD-COLONIES/actions/runs/51678550927. Sin despliegues ni transacciones ejecutadas.


## Endurecimiento de permisos de emisión — 24-12-2026

- Revisión interna detectó que `SeasonToken` aceptaba a cualquier módulo marcado como minter para acuñar tokens, liquidar producción final y marcarla como terminada. La configuración prevista solo autorizaba a `ProductionEngine`, pero el contrato no imponía esa exclusividad.
- Se corrigió `SeasonToken`: existe un único `productionEngine`; al autorizar un segundo minter distinto, la configuración revierte con `ProductionEngineAlreadyConfigured`. Las funciones `mintEligible`, `mintEligibleForProduction` y `markProductionFinalized` exigen que el llamador sea ese motor único y siga autorizado.
- Se agregó una prueba de regresión que intenta autorizar un segundo minter y ejecutar las tres operaciones desde una cuenta no autorizada. Debe comprobar también que el motor legítimo siga siendo el único y que el suministro no cambie.
- La configuración del motor sigue siendo administrada por `SeasonManager` y solo puede modificarse antes del inicio de la temporada, como ya exige el contrato.
- CI disparada para el commit `6710875bdf49ff63c07624e70df7ff0fcbc2aff1`: ejecución [Contracts CI #981](https://github.com/maurioccelli-commits/WORLD-COLONIES/actions/runs/51680664579), actualmente en curso al redactar esta nota. No se declara la corrección validada hasta que termine.
- Revisión adicional de código en curso: permisos de combate, progresión, ranking, premios, NFTs, ventas, scripts y flujos administrativos. Esta revisión no es una auditoría independiente ni una garantía de ausencia de vulnerabilidades.
- No se desplegó, no se fusionó y no se ejecutaron transacciones en ninguna red.

- **Resultado final CI #981:** aprobada en https://github.com/maurioccelli-commits/WORLD-COLONIES/actions/runs/51680664579. Compilación de 46 archivos Solidity, **112 pruebas de contratos aprobadas**, validación web, scripts, Safe Transaction Builder y Devnet (7/7); ranking-stress completó 18.050 participantes en Hardhat local. La prueba nueva de exclusividad del motor de producción pasó. Esta CI validó el commit de código `6710875bdf49ff63c07624e70df7ff0fcbc2aff1`; el commit posterior `1050e253f512eb51a1cc4c0e26c5e6635182e637` solo añadió documentación.

## Revisión de dependencias y endurecimiento de CI — 24-12-2026

- Se actualizaron las dependencias de contratos OpenZeppelin a 5.6.1 y el compilador Solidity a 0.8.39, manteniendo el objetivo EVM Cancun. También se fijaron versiones corregidas de dependencias transitivas usadas por Hardhat: glob, diff, minimatch, serialize-javascript, cookie y tmp.
- La instalación de CI usa `npm ci` con los lockfiles para reproducir las mismas versiones; se retiró el paso que intentaba escribir automáticamente cambios de dependencias en la rama y se redujeron permisos del workflow.
- La ejecución CI [51685593028](https://github.com/maurioccelli-commits/WORLD-COLONIES/actions/runs/51685593028) terminó correctamente: 112 pruebas de contratos, validaciones web y Safe, validaciones Devnet y ranking-stress completados. Devnet informó cero vulnerabilidades en npm audit.
- El análisis automático del paquete de contratos sigue informando 10 vulnerabilidades de gravedad baja en la cadena antigua de compatibilidad Ethers v5 que llega a través de Hardhat 2. No se forzó Hardhat 3 porque implica un cambio mayor que debe migrarse y probarse por separado. Se deja como pendiente explícito, no como riesgo resuelto.
- Se observaron avisos de paquetes obsoletos y APIs Node antiguas en dependencias transitivas; no se eliminaron a ciegas. La siguiente etapa debe determinar si cada paquete sigue siendo requerido, y migrar o retirar el componente padre antes de quitarlo.
- La CI aprobada es una validación automatizada, no una auditoría independiente ni garantía absoluta de seguridad. Sin despliegues, fusiones ni transacciones.


## Endurecimiento del control de dependencias en CI — 24-12-2026

- La revisión del último run del PR #6 confirmó que el código compila y que los dos trabajos de CI terminaron correctamente en el commit `e27fd4bfb248009740ca4b34be158ed2fe15d704`: 48 archivos Solidity compilados, 112 pruebas de contratos aprobadas y ranking-stress completado.
- Se detectó una debilidad en el propio control: `npm audit || true` ocultaba cualquier resultado de seguridad, incluso alertas graves. Se corrigió para que CI permita las alertas bajas conocidas, pero falle ante vulnerabilidades de gravedad alta o crítica. Se aplicó el mismo criterio a Devnet.
- La auditoría actual sigue mostrando 10 alertas bajas heredadas de la compatibilidad Ethers v5 incluida por Hardhat 2. No se fuerza Hardhat 3: es una migración mayor y debe probarse por separado antes de sustituir la herramienta actual.
- La CI verde no equivale a una auditoría independiente. No se fusionó, desplegó ni ejecutó ninguna transacción en redes.


## Administración modular independiente y cierre desacoplado (25-12-2026)

- SeasonManager define nueve módulos: ventas de parcelas, ventas de avatares, producción, combate, mejoras, ranking, procesamiento de premios, cobro de premios y concesiones administrativas.
- Cada módulo puede quedar ACTIVE, PAUSED, DISABLED o COMPLETED por temporada. La pausa global bloquea operaciones protegidas sin sobrescribir los estados individuales.
- Los cambios administrativos registran actor, temporada, módulo, estado anterior/nuevo, timestamp y hash del motivo.
- Las ventas tienen aperturas separadas: parcelas durante los primeros siete días; avatares desde el día ocho. El día ocho no abre automáticamente la venta de avatares.
- La siguiente temporada no puede abrir ventas hasta que producción y asignación de premios de la anterior estén finalizadas. No se añade una espera arbitraria.
- Producción, combate, mejoras, ranking, reparto/cobro de premios y concesiones comprueban su propio estado operativo. Las puntuaciones siguen sincronizadas con los saldos mientras el procesamiento final del ranking está pausado.
- La finalización de producción ya no inicia el ranking en la misma transacción. El ranking puede iniciarse y continuar de forma independiente, evitando que un fallo del ranking revierta el último lote de producción.
- finalize-season.js usa lote configurable de producción (1–100, predeterminado 100), inicia ranking en una etapa separada y respeta pausas de producción, ranking y premios.
- Se añadieron pruebas de apertura explícita, día ocho, pausa/reanudación independiente y pausa global. La compilación y suite completa deben verificarse en CI.
- Sin despliegues ni transacciones en redes.


- La interfaz administrativa prepara lotes JSON compatibles con Safe Transaction Builder cuando el propietario es una Safe 2-de-3; no intenta ejecutar directamente desde la billetera de un firmante. El lote requiere importación, dos firmas y ejecución en Safe.
- El diagnóstico de ventas combina el estado del módulo en SeasonManager con el estado local de cada contrato de venta. Los módulos COMPLETED no ofrecen reactivación desde la interfaz.


## Creador visual de temporadas en Administración (25-12-2026)

- Se añadió un creador visual que reutiliza `SeasonManager.createSeason(name,symbol,startTime,durationDays)`; no añade otro contrato ni modifica temporadas ya creadas.
- Ofrece opciones de duración en días enteros positivos, pero no debe preseleccionar un valor. La persona administradora debe elegir y confirmar la duración de esa temporada.
- La vista previa consulta el último bloque, el contador de temporadas y el cierre anterior. Propone el mayor entre 24 horas de preparación y el final de la temporada anterior, evitando solapamientos.
- Muestra ID, token, inicio, cierre y las tres fases exactas: Producción, Producción + ataques y Guerra total. Cada fase ocupa un tercio de la duración total.
- Con propietario individual, requiere confirmación y firma explícita. Con Safe compatible, solo prepara el JSON para Transaction Builder y exige dos firmas. No abre ventas ni despliega módulos automáticamente.
- Limitado al entorno de prueba de aquella etapa; no habilitaba Mainnet.
- Se añadieron pruebas unitarias para presets, valores personalizados, límites uint64, cálculo de fases y separación de temporadas.
- Pendiente: CI y validación manual de importación Safe. Esta modificación no envió transacciones ni desplegó contratos.


## Estado COMPLETED terminal en los módulos (25-12-2026)

- Revisión de los controles modulares detectó que la interfaz ya bloqueaba la reactivación de un módulo COMPLETED, pero el contrato todavía permitía que el propietario lo reactivara mediante `setModuleState` o, en ventas, mediante `openLandSales`/`openAvatarSales`.
- Se endureció `SeasonManager._setModuleState`: una vez que el estado on-chain llega a COMPLETED, ninguna ruta puede devolverlo a ACTIVE, PAUSED o DISABLED. El estado terminal queda impuesto por contrato, no solo por la interfaz.
- Se añadió prueba para reactivación directa de combate y reapertura explícita de venta de parcelas; ambas deben revertir.
- CI aprobada en https://github.com/maurioccelli-commits/WORLD-COLONIES/actions/runs/51852971914: compilación, pruebas de contratos, validación frontend, scripts, Safe, pruebas de integración de solo lectura y simulación local World Chain y ranking-stress completados correctamente. No se modificó ningún contrato desplegado ni se envió una transacción.


## Corrección de reglas comerciales y apertura automática de avatares (28-12-2026)

- Los precios de escudo y potenciador se configuran y publican por temporada; ambos usan el reparto 72,5/12,5/10/5.
- La venta de avatares se determina directamente desde el reloj on-chain de SeasonManager y se habilita al entrar en fase 2, sin llamada manual de apertura ni transacción `startSale`.
- El módulo AvatarSales mantiene controles administrativos de pausa, deshabilitación y reanudación.
- Se actualizaron pruebas, scripts de Devnet, controles administrativos y documentación para eliminar la apertura manual.
- La compilación falló inicialmente por visibilidad interna de `nextSeasonForSale`; se corrigió cambiando su visibilidad a `public`. Después, la CI de los tres workflows terminó correctamente en el commit `f24c511aed64bc759edb6d5015b60cba754a6ddc4`, incluyendo pruebas completas y verificación de integración de solo lectura. Los commits posteriores fueron solo documentación.
