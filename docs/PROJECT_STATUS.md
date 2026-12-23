# Estado del proyecto — WORLD COLONIES

## Dirección funcional vigente

El diseño vigente es un juego competitivo de temporadas, no el modelo anterior de edificios y recursos. La especificación funcional está en docs/SEASONAL_GAMEPLAY_SPEC.md, el resumen en docs/GAME_DESIGN.md y la economía de premios en docs/PRIZE_POOL_AND_RANKING.md.

Reglas ya acordadas:
- Duración inicial de cada temporada: 15 días exactos (360 horas), con inicio y cierre inmutables on-chain.
- Mundo limitado a 18.000 parcelas, compradas con WLD real y acuñadas como NFT soulbound no transferibles. Los avatares de combate también son NFT soulbound: precio 2,50 WLD, sin límite por wallet, no transferibles ni reasignables.
- Token ERC-20 independiente para cada temporada.
- Producción fija por parcela y retiro por acumulación horaria.
- Ataques a parcelas rivales para robar tokens acumulados.
- Todos los tokens del saldo total, sin importar su procedencia, aportan fuerza de ataque y defensa; el saldo elegible solo determina ranking y premios.
- Escala base aprobada: 1 token asignado = 1 punto porcentual (1%). La fuerza atacante se distribuye entre avatares y la defensa entre parcelas del defensor; 100 tokens = 100% únicamente con 1 avatar atacante o 1 parcela defensora.
- El atacante puede participar con avatar sin poseer parcelas.
- Cinco ataques por jugador cada seis horas; los fallidos consumen intento y los intentos no se acumulan.
- Instantánea on-chain en el segundo exacto de cierre.
- El ranking cuenta únicamente tokens obtenidos jugando y conservados en la wallet; compras en Uniswap no cuentan, transferencias ordinarias no transmiten elegibilidad y vender tokens ganados consume primero el saldo elegible.
- Cada token de temporada tendrá un pool contra WLD en Uniswap.
- Cada venta de parcela en WLD se distribuye en tres destinos separados: 70% premios / 20% desarrollo y operación / 10% participación del creador.
- Ranking premiado: 30 puestos. La tabla proporcional y la regla de empates ya fueron acordadas funcionalmente; falta trasladar sus valores/reglas exactos a la especificación versionada y al cálculo on-chain.
- El pozo, el fondo de desarrollo y la liquidez del DEX son fondos separados.

La distribución 70/20/10 sigue vigente. El ranking de 30 puestos y la regla de empates están acordados; la implementación de premios debe reproducir la tabla proporcional exacta ya acordada. El repositorio aún conserva documentación histórica incorrecta de 20 puestos y no debe usarse para configurar una temporada.

## Migración recuperada

La versión anterior existía en el repositorio histórico maurioccelli-commits/imperio-galactico., rama worldchain-colony-v1, commit de origen 7d2cfb4b1559ae45bb53b87e084f290b1cc06593.

Se migraron al repositorio independiente maurioccelli-commits/WORLD-COLONIES contratos Solidity, configuración Hardhat, pruebas, script de despliegue, documentación inicial, interfaz web y workflow de GitHub Actions. No se copiaron componentes propios de Imperio Galáctico. Los dos proyectos permanecen separados.

## Diseño técnico estacional

- [x] Arquitectura general de módulos documentada.
- [x] Diseño detallado on-chain: venta 70/20/10, NFT de parcelas, temporadas, token con saldo elegible, producción, combate, ranking, snapshot, PrizeVault, tesorerías e invariantes.
- [x] Documentadas limitaciones técnicas del corte temporal EVM y el ranking top 30 escalable.
- [x] Implementación inicial de SeasonalLandNFT y SeasonalLandSale con reparto 70/20/10.
- [x] SeasonalLandNFT convertido a soulbound: transferencias, aprobaciones, burn y reasignaciones administrativas bloqueadas; registra timestamp de acuñación.
- [x] SeasonManager inicial: temporadas de 15 días, token individual, inicio/cierre inmutables y programación sin solapamientos.
- [x] SeasonToken inicial: ERC-20 por temporada, saldo elegible separado, consumo elegible primero y transferencia de elegibilidad reservada al módulo de combate. Incluye liquidación autorizada de producción acumulada hasta el cierre.
- [x] Pruebas unitarias escritas para ventanas temporales, permisos, producción elegible, consumo de elegibilidad, robos sin mint y consulta histórica al cierre.
- [x] GitHub Actions: 36 archivos Solidity compilados, 41 pruebas unitarias aprobadas y validación sintáctica del cliente web y scripts de despliegue aprobada (run 51148843090).
- [x] Primera versión de ProductionEngine: acumulación horaria, propiedad soulbound, lotes de hasta 50 parcelas y liquidación limitada al cierre.
- [x] CombatEngine determinista integrado: consulta `avatarCountOf`, permite atacar sin parcelas, distribuye fuerza por avatares/parcelas, aplica la fórmula de botín y liquida la elegibilidad atómicamente. Sin RNG ni callbacks.
- [x] Primera versión de RankingEngine: heap indexado O(log N), sin máximo artificial de wallets y extracción top-N después del cierre.
- [x] Primera versión de PrizeVault: depósitos WLD por temporada, ranking configurado antes del inicio, importes fijados tras cierre y reclamos únicos sin retiro administrativo.
- [x] Conectar SeasonalLandSale con PrizeVault para registrar el 70% de cada compra en la temporada configurada.
- [ ] Definir financiación de premios de temporadas posteriores y completar la codificación/verificación del calendario de 30 puestos y la regla de empates ya acordados.
- [x] Definir duración inicial de temporada: 15 días (360 horas).
- [x] Aprobar fórmula de cálculo del botín y comparación directa de fuerza de ataque/defensa (documentada en SEASONAL_GAMEPLAY_SPEC.md).\n- [x] Añadir `CombatMath.forcePerUnit`: 1 token = 1% de fuerza, distribuida entre avatares atacantes o parcelas defensoras; conservar precisión de 18 decimales. Pruebas añadidas; CI pendiente.
- [x] Aprobar el diseño funcional de avatares como NFT soulbound: no transferibles, no vendibles, no regalables, sin aprobaciones/operadores, burn ni reasignación administrativa; precio 2,50 WLD, compras ilimitadas por wallet y venta 70/20/10. Especificación en `docs/AVATAR_SYSTEM_SPEC.md`.
- [x] Implementar `CombatAvatarNFT` y `CombatAvatarSale`, con acuñación directa al comprador, soulbound permanente, precio 2,50 WLD, venta 70/20/10 y consulta on-chain `avatarCountOf(wallet)`.
- [ ] Integrar la fuerza por avatar/parcela en CombatEngine, eliminar la normalización ofensiva por parcelas, permitir atacar sin poseer parcelas y conectar la fórmula aprobada de botín. Resolver precisión, redondeo, límite por objetivo y liquidación atómica.
- [x] Verificar la suite unitaria inicial en CI.
- [ ] Añadir fuzzing, invariantes, estrés con más de 18.000 wallets y medición de gas.

## Estado técnico verificado de la versión recuperada

- [x] Repositorio independiente creado.
- [x] Código fuente histórico localizado y migrado.
- [x] Procedencia documentada.
- [x] Compilación y cinco pruebas automatizadas confirmadas en GitHub Actions para la versión histórica recuperada; esto no valida los contratos estacionales nuevos.
- [x] Correcciones preventivas del modelo histórico anterior (no forman parte del nuevo diseño soulbound).
- [x] Protección para impedir reconfigurar los contratos de juego.
- [x] Script de despliegue actual limitado a Sepolia y con bloqueo explícito de Mainnet.
- [ ] Desplegar en World Chain Sepolia.
- [ ] Verificar contratos y probar flujos desde varias wallets.
- [ ] Auditoría de seguridad.

## Diferencia entre el código existente y el diseño vigente

El código migrado inicialmente implementaba una economía de edificios, recursos y un token CLY común. Esa versión histórica no implementaba el juego estacional.

El núcleo estacional se implementó por separado y cuenta con 39 pruebas unitarias aprobadas en CI. La interfaz web tiene una primera versión funcional conectada a los ABIs; aún requiere pruebas manuales con billeteras y contratos desplegados, revisión visual y pruebas de integración en Sepolia.

## Seguridad y despliegue

Hay una primera implementación modular del núcleo estacional (NFT, venta, temporadas, token, producción, combate parametrizado, ranking y PrizeVault). La suite inicial de CI compila 36 archivos Solidity y aprueba 39 pruebas; también valida la sintaxis del cliente web. El proyecto aún no está desplegado ni auditado. World Chain Sepolia sigue siendo el entorno de prueba previsto. No utilizar WLD real ni desplegar en mainnet hasta cerrar los parámetros pendientes, las pruebas de estrés/gas, las pruebas de integración y una revisión independiente.


## ProductionEngine — primera versión

- [x] Registrar en SeasonalLandNFT el timestamp de acuñación de cada parcela.
- [x] Crear ProductionEngine con tasa fija e inmutable por instancia.
- [x] Iniciar producción en el mayor valor entre acuñación e inicio de temporada.
- [x] Contabilizar horas completas durante la temporada, conservar el remanente y liquidar proporcionalmente la fracción final al cierre.
- [x] Verificar titularidad en cada reclamo y limitar lotes a 50 parcelas.
- [x] Limitar la producción al timestamp de cierre y permitir liquidar posteriormente solo lo ya acumulado.
- [x] Acreditar tokens como saldo elegible mediante el minter autorizado.
- [x] Añadir pruebas unitarias para acumulación, propiedad, reclamo duplicado, lotes y cierre.
- [x] Ejecutar y verificar las pruebas en GitHub Actions (suite completa verde).
- [ ] Revisar seguridad del permiso de minter y medir gas con lotes representativos.
- [ ] Definir tasa por parcela/hora, emisión máxima esperada y cualquier límite de acumulación.

La tasa usada por las pruebas es únicamente un valor técnico de fixture; no es una decisión económica aprobada. No hay despliegue en Sepolia/Mainnet ni auditoría de este motor.


## CombatEngine — primera versión

- [x] Crear interfaz de proveedor asíncrono de aleatoriedad.
- [x] Añadir mock local de aleatoriedad exclusivamente para pruebas.
- [x] Aplicar límite de cinco solicitudes por wallet en ventanas UTC de seis horas.
- [x] Liquidar y bloquear la producción pendiente de la parcela objetivo mientras se espera aleatoriedad.
- [x] Impedir que transferencias ERC-20 normales gasten tokens bloqueados.
- [x] Mover solo el porcentaje de botín configurado en caso de éxito.
- [x] Liberar el bloqueo en fallo, timeout o callback posterior al cierre.
- [x] Añadir pruebas unitarias de flujo exitoso, fallido, límites, locks y cierre.
- [x] Ejecutar y verificar la suite en GitHub Actions (suite completa verde).
- [ ] Confirmar proveedor criptográfico real y desplegado en World Chain.
- [x] Documentar la fórmula aprobada de botín: máximo 50% de la producción disponible, proporcional a la diferencia entre ataque y defensa; sin robo si ataque <= defensa.\n- [ ] Implementar y probar esta fórmula en CombatEngine, incluyendo precisión decimal, redondeo hacia abajo a unidad mínima, un ataque por atacante/objetivo/período y protección frente a concurrencia.

**Bloqueo de producción:** los listados oficiales de Chainlink VRF v2.5, Supra dVRF y Pyth Entropy consultados el 22-12-2026 no incluyen World Chain. La disponibilidad de LINK o el soporte EVM genérico no equivalen a un coordinador/verificador VRF desplegado en la red. El mock de pruebas no puede usarse en ninguna red pública. El combate permanece no habilitable hasta resolver este punto.


## RankingEngine — primera versión

- [x] Conectar SeasonToken con un observador de ranking configurado antes de la temporada.
- [x] Mantener puntuaciones mediante heap máximo indexado y actualizaciones O(log N).
- [x] Eliminar el límite artificial de 18.000 wallets; el número de participantes no se deduce del inventario de parcelas (commit `7800bb55`).
- [x] Ignorar cambios posteriores al timestamp de cierre.
- [x] Admitir 30 posiciones configurables sin recorrer todas las wallets.
- [x] Añadir pruebas de actualización, transferencias entrantes/salientes y finalización.
- [x] Ejecutar y verificar pruebas en GitHub Actions (suite completa verde).
- [ ] Fuzzing del heap, estrés con más de 18.000 wallets y medición de gas.
- [ ] Implementar la regla de empates ya acordada y validar la distribución proporcional de los 30 puestos.
- [x] Integrar RankingEngine con PrizeVault.
- [ ] Ejecutar fuzzing ampliado del heap, estrés con más de 18.000 wallets y medición de gas.

El orden por dirección ascendente solo es un orden técnico estable del heap; no sustituye la regla económica de empates acordada, que debe aplicarse en PrizeVault.


## PrizeVault — primera versión

- [x] Custodiar WLD y llevar contabilidad separada por temporada.
- [x] Aceptar depósitos solo de ventas autorizadas después de recibir realmente los WLD.
- [x] Rechazar depósitos después del cierre de la temporada.
- [x] Configurar ranking y calendario de premios antes del inicio.
- [x] Finalizar el ranking después del cierre y fijar importes por wallet.
- [x] Permitir un reclamo único por ganador.
- [x] No incluir funciones administrativas de retiro del pozo.
- [x] Conectar venta primaria y registro automático del 70% de cada compra.
- [x] Añadir pruebas iniciales de reparto, depósitos, finalización, reclamo único y fondos no asignados.
- [x] Ejecutar y verificar suite en CI (suite completa verde).
- [ ] Transcribir la tabla proporcional aprobada para 30 puestos y aplicar la regla de empates acordada; verificar además la política ya definida para premios vacantes/no reclamados.
- [x] Enrutar automáticamente cada 70% de venta a la temporada actual o a la próxima programada mediante búsqueda binaria en SeasonManager.
- [ ] Configurar RankingEngine y calendario de premios de cada temporada antes de que reciba ventas.
- [ ] Definir la financiación de premios para temporadas posteriores al agotamiento de las 18.000 parcelas, cuando ya no haya ventas primarias que alimenten el 70%.


## Despliegue controlado

- [x] Reemplazar el script heredado de despliegue CLY/edificios por un script del núcleo estacional.
- [x] Bloquear chain ID 480 en el script de despliegue mientras no haya auditoría y proveedor verificable de aleatoriedad.
- [x] Limitar el script actual a World Chain Sepolia (4801).
- [x] Preparar script de despliegue del core modular, con temporada futura, ranking, PrizeVault, venta y ProductionEngine.
- [ ] Ejecutar el despliegue real de prueba en Sepolia.
- [x] No iniciar automáticamente la venta.
- [x] Añadir runbook con variables, comandos y comprobaciones manuales.
- [ ] Ejecutar el despliegue real de prueba en Sepolia tras completar la suite.
- [ ] Verificar contratos y flujos con varias wallets.


## Validación CI de la implementación estacional

- Run Contracts CI: https://github.com/maurioccelli-commits/WORLD-COLONIES/actions/runs/51148843090
- Run workflow histórico/compatibilidad: https://github.com/maurioccelli-commits/WORLD-COLONIES/actions/runs/51146597346
- Resultado: compilación de 36 archivos Solidity, 41 pruebas unitarias aprobadas y validación sintáctica del JavaScript del cliente web y de los scripts de despliegue aprobada.
- Esto valida compilación y pruebas unitarias, pero no sustituye fuzzing, pruebas de estrés/gas, auditoría, despliegue Sepolia ni pruebas de integración con un proveedor real de aleatoriedad.


## Uniswap y liquidez de temporada

- [x] Verificar las direcciones oficiales de Uniswap v3 en World Chain Mainnet.
- [x] Confirmar que Uniswap v4 también publica despliegues en World Chain Mainnet.
- [x] Documentar un pool independiente SeasonToken/WLD por temporada y la separación frente al pozo de premios.
- [ ] Elegir y aprobar versión (v3 recomendada para primera versión), fee tier, precio inicial y rango de liquidez.
- [ ] Crear pools solo después del despliegue auditado de los SeasonToken en Mainnet.
- [ ] Probar swaps y verificar que comprar tokens no acredita elegibilidad y vender consume primero saldo elegible.

No hay despliegue oficial de Uniswap v3/v4 identificado en World Chain Sepolia en los listados consultados. No se ha creado ningún pool ni aportado liquidez.


**Bloqueo de bootstrap de liquidez:** SeasonToken no realiza premint. El pool SeasonToken/WLD necesita tokens iniciales producidos y aportados por un proveedor de liquidez, o una decisión explícita sobre una asignación inicial no elegible. No se añadirá emisión especial ni se utilizarán fondos de las tres tesorerías sin aprobación.


## Hosting web

- [x] Preparar `render.yaml` para publicar la carpeta `web` como Static Site.
- [x] Configurar despliegues automáticos solo cuando pasen los checks de CI.
- [ ] Validar el Blueprint con Render y crear/aprobar el primer sync desde el Dashboard.
- [ ] Publicar la URL y completar pruebas con una wallet en Sepolia.

No se ha creado ningún recurso en Render ni se ha desplegado el frontend.


## Gestión de temporadas posteriores

- [x] Añadir `SeasonManager.nextSeasonForSale()` con búsqueda binaria sobre temporadas secuenciales.
- [x] Enrutar automáticamente cada compra al pozo de la temporada actual o a la siguiente programada.
- [x] Añadir prueba de transición entre temporadas y bloqueo si no existe una temporada lista.
- [x] Añadir `create-season.js` y `npm run create:season` para desplegar token, ranking y producción de cada temporada posterior.
- [ ] Ejecutar el script de segunda temporada en Sepolia y validar el cambio automático de destino de premios.
- [ ] Configurar módulos de combate únicamente cuando exista aleatoriedad verificable.


**Alternativa en investigación para aleatoriedad:** Chainlink publica soporte CCIP para World Chain y World Chain Sepolia. Está confirmada la ruta saliente World Chain Sepolia → Ethereum Sepolia; falta confirmar la ruta inversa y probar el round-trip para solicitar VRF en Ethereum y devolver el resultado a World Chain. No se habilita combate hasta verificar ambas rutas, costes, latencia y autenticidad de mensajes.
\n\n## Selección libre de parcela\n- [x] El comprador elige cualquier ID libre entre 1 y 18.000.\n- [x] El NFT permite acuñación de IDs fuera de orden y evita duplicados.\n- [x] La venta recibe el ID elegido y mantiene el reparto de pago 70/20/10.\n- [x] El cliente indexa eventos de acuñación para representar ocupación real aunque existan huecos en los IDs.\n- [ ] Ejecutar CI completo y desplegar una nueva versión de contratos en Sepolia antes de usar esta función con una wallet real.\n

## Regla aprobada de botín — documentación completada

- [x] Fórmula: `R = P × 0.50 × ((F_A − F_D) / F_A)`, solo si `F_A > F_D`; en caso contrario `R = 0`.
- [x] Base de cálculo: producción acumulada disponible en la parcela en el instante del ataque.
- [x] Máximo: 50%; una ventaja mínima puede generar un botín mínimo.
- [x] Precisión: no redondear fuerzas antes de comparar; redondear hacia abajo solo el resultado final a la unidad mínima del token.
- [x] Sin límite global acumulado por parcela; cada atacante puede atacar cada objetivo una vez por período, además del límite general de intentos.
- [ ] Actualizar CombatEngine y añadir pruebas de frontera, precisión, concurrencia, doble ataque y conservación exacta de elegibilidad.

La regla funcional está documentada en `docs/SEASONAL_GAMEPLAY_SPEC.md`, `docs/PLAYER_RULES.md`, `docs/GAME_DESIGN.md`, `docs/TECHNICAL_ARCHITECTURE.md` y `docs/ONCHAIN_CONTRACT_DESIGN.md`. Documentarla no significa que el contrato ya esté actualizado ni desplegado.


## CombatMath — cálculo determinista del botín

- [x] Añadir biblioteca aislada `CombatMath.sol` con la fórmula aprobada: `floor(P × 0.50 × (F_A − F_D) / F_A)`, únicamente si `F_A > F_D`.
- [x] Usar `Math.mulDiv` de OpenZeppelin para evitar overflow en el producto intermedio.
- [x] Redondear hacia abajo a la unidad mínima del token; empate, derrota o producción cero devuelven cero.
- [x] Añadir harness y pruebas para la tabla de referencia, victorias mínimas, empate, derrota, saldo cero, redondeo y magnitudes grandes.
- [ ] Confirmar CI de los commits `7295c675`, `500f5fad` y `1e8138c0`.
- [ ] Integrar CombatMath en CombatEngine una vez que las fuentes exactas de `F_A` y `F_D` estén cerradas y aprobadas.
- [ ] Retirar del flujo activo la probabilidad aleatoria y el parámetro fijo `stealBps`; la aleatoriedad no debe decidir el resultado económico de esta regla.

**Estado importante:** CombatMath es por ahora una biblioteca matemática aislada. No está conectada al flujo de ataque y no debe describirse como combate implementado. La escala aprobada es 1 token asignado = 1 punto porcentual de fuerza, distribuida entre avatares atacantes y parcelas defensoras. Todos los tokens del saldo total cuentan para ataque y defensa, mientras que solo el saldo elegible cuenta para ranking y premios. El contrato todavía no refleja correctamente esta regla: actualmente normaliza también el ataque por parcelas y exige que el atacante posea una parcela. La integración y sus pruebas siguen pendientes; no desplegar como combate definitivo.


## Escala de fuerza — helper matemático inicial

- [x] Añadir `CombatMath.forcePerUnit(totalTokenBalance, unitCount)`, que distribuye el saldo total entre avatares atacantes o parcelas defensoras.
- [x] Añadir pruebas: 1 token/1 unidad = 1%; 100 tokens/1 unidad = 100%; 100 tokens/2 unidades = 50%; 100 tokens/4 unidades = 25%; unidad cero rechazada.
- [x] Confirmar integración de `CombatMath.forcePerUnit` y `calculateLoot` en CombatEngine; CI aprobada en commit `fb74d2a7`.

**Estado actual:** CombatEngine ya aplica la fórmula determinista, consulta el NFT soulbound de avatares y permite ataques sin parcelas. No está desplegado ni auditado.


## Dependencia de avatares para el combate

La dependencia está implementada: `CombatAvatarNFT.avatarCountOf(wallet)` es la fuente verificable on-chain del número de avatares soulbound y `CombatEngine` la consulta directamente. El atacante puede participar sin parcelas. La fuerza defensiva se distribuye entre las parcelas del defensor. El contrato histórico `WorldColony.sol` no se reutiliza para este registro.


## Avatares soulbound — implementación inicial

- [x] Crear `CombatAvatarNFT.sol`: ERC-721 soulbound; acuñación solo por venta; contador `avatarCountOf(wallet)` y `totalMinted`.
- [x] Bloquear transferencias, safe transfers, aprobaciones, operadores y burn; sin función de reasignación administrativa.
- [x] Crear `CombatAvatarSale.sol`: precio fijo 2,50 WLD (18 decimales), compras por cantidad sin límite por wallet, reparto 70/20/10 y registro del 70% en PrizeVault.
- [x] Añadir `CombatAvatarSale.test.js` para compra múltiple, recuento on-chain, distribución, restricciones soulbound, permisos y pausa.
- [x] CI de Contracts y World Colonies contracts aprobadas en commit `237803c3` (compilación y pruebas completas).
- [ ] Integrar el recuento de avatares en CombatEngine y permitir atacar sin parcelas.
- [ ] Reemplazar el combate aleatorio provisional por la fórmula determinista de botín y la distribución de fuerza aprobadas.
- [ ] Ejecutar pruebas de integración y revisión de seguridad antes de cualquier despliegue.


## Combate determinista — integración actual

- [x] Reemplazar el flujo aleatorio asíncrono de `CombatEngine` por liquidación síncrona determinista.
- [x] Consultar `avatarCountOf` on-chain y permitir atacar sin parcelas propias.
- [x] Calcular fuerza atacante por avatar y defensa por parcela a partir de `balanceOf` total.
- [x] Aplicar el botín aprobado sobre la producción disponible, sin RNG ni porcentaje fijo.
- [x] Mantener cinco intentos por wallet y período de seis horas, más un intento por objetivo por período.
- [x] Preservar la elegibilidad: mover al atacante exactamente el botín y liberar el remanente al defensor.
- [x] CI de Contracts y World Colonies contracts aprobadas en commit `fb74d2a7`; suite de 56 pruebas aprobada.
- [ ] Añadir fuzzing/invariantes y pruebas de estrés/concurrencia; revisar gas para 18.000 parcelas.
- [ ] Auditoría independiente y despliegue en World Chain Sepolia; no desplegar en mainnet todavía.
- [x] Actualizar `contracts/scripts/deploy.js` para desplegar `CombatAvatarNFT`, `CombatAvatarSale` y el `CombatEngine` determinista en World Chain Sepolia; ambas ventas permanecen sin iniciar y Mainnet sigue bloqueada.

## Estado técnico actualizado — 23-12-2026

Este apartado refleja el estado vigente del código y sustituye las listas históricas anteriores cuando describan tareas como pendientes que ya están implementadas.

### Temporadas y calendario
- La ventana on-chain de cada token estacional es de 15 días exactos (360 horas): preparación, conflicto y guerra total, cinco días cada fase.
- La preventa de tres días es previa al inicio on-chain. Por tanto, el ciclo completo de calendario comprende 18 días, pero el token y la producción competitiva operan durante los 15 días posteriores a la preventa.
- `SeasonManager.SEASON_DURATION = 15 days` coincide con la ventana competitiva de 360 horas.

### Implementación verificada
- [x] Avatares soulbound ERC-721, compra a 2,50 WLD, sin límite por wallet, reparto 70/20/10 y recuento on-chain.
- [x] CombatEngine síncrono y determinista, fuerza por avatar/parcela, atacante sin parcelas, fórmula aprobada y límites por ventana/objetivo.
- [x] Liquidación de producción pendiente y traslado de botín con conservación de tokens y elegibilidad en una única transacción.
- [x] Producción limitada al cierre, con horas completas y liquidación proporcional de la fracción final.
- [x] Tests de conservación de oferta/elegibilidad, ausencia de producción pendiente, transferencias ordinarias y consumo elegible primero.
- [x] Tests de compras de avatares con cantidad excesiva, permisos administrativos y liquidación fraccionaria/duplicada de producción.
- [x] Test de heap de ranking con 128 participantes sintéticos y secuencias de inserción, aumento, reducción, eliminación y verificación de top 3.
- [x] Corregido `SeasonalLandSale.buyLand`: ahora devuelve el ID de parcela acuñado, en lugar de declarar un retorno sin asignarlo.
- [x] Conservada la firma ABI de `currentAttackWindow(address)`; documentado que la ventana de seis horas es global.

### CI más reciente
- Commit: `3bb16daee4e0b876d477db86e24c842381161e23`.
- Contracts CI: correcto — run [51394831608](https://github.com/maurioccelli-commits/WORLD-COLONIES/actions/runs/51394831608).
- World Colonies contracts: correcto — run [51394831742](https://github.com/maurioccelli-commits/WORLD-COLONIES/actions/runs/51394831742).
- Suite: 63 pruebas aprobadas.
- Compilación: sin advertencias Solidity en el último run. Permanecen avisos deprecación de Node/punycode provenientes de herramientas/acciones del pipeline; no son fallos de los contratos.

### Pendiente técnico real
- Ampliar fuzzing e invariantes del heap de ranking, elegibilidad y conservación de balances; ya se añadieron casos iniciales de conservación.
- Pruebas de carga y medición de gas, incluidos escenarios de 18.000 parcelas y grandes cantidades de avatares.
- Revisión de permisos y configuración de módulos en el despliegue.
- Despliegue y pruebas de integración en World Chain Sepolia, aún no ejecutados.
- Auditoría independiente antes de Mainnet.
- Decisiones funcionales pendientes: financiación de temporadas futuras, premios no reclamados si su política aún no está codificada, y parámetros de liquidez/tasa económica. El número de puestos es 30 y la regla de empates ya está acordada.

**Estado de seguridad:** los contratos no están desplegados ni auditados. Las pruebas verdes no equivalen a auditoría. No se han iniciado ventas ni se ha utilizado WLD real.


## Validación técnica ampliada — 23-12-2026

- RankingEngine admite hasta 30 posiciones y mantiene heap máximo indexado con actualizaciones O(log N).
- PrizeVault admite calendarios de hasta 30 posiciones y ahora verifica que el RankingEngine pertenezca al mismo SeasonManager y tenga el mismo cierre de temporada.
- Los scripts de despliegue exigen exactamente 30 porcentajes en `PRIZE_SCHEDULE_BPS`; no existe una tabla predeterminada de 20 puestos.
- La regla económica de empates y la tabla proporcional de 30 puestos están acordadas funcionalmente, pero la distribución efectiva de premios por empate aún debe codificarse en PrizeVault. La dirección de wallet solo es un orden técnico del heap.
- Fuzz/estrés local Hardhat: 18.050 participantes sintéticos, 1.805 transacciones batch de 10 actualizaciones, heap completo verificado y finalización de 30 posiciones. Gas acumulado de inserción: 3.287.415.345; finalización: 4.406.061; tiempo local medido: 24,84 s. No equivale a una garantía de gas ni rendimiento en World Chain.
- Estimaciones de gas local Hardhat: acuñación de parcela 95.901; claim de producción para 1 parcela 197.519; 10 parcelas 481.473; 50 parcelas 1.743.417.
- Invariantes añadidas para conservación de suministro y elegibilidad, consumo elegible en transferencias ordinarias, bloqueo/desbloqueo y movimientos de combate sin mint.
- PrizeVault: pruebas para evitar contabilizar dos veces el mismo WLD, rechazar un ranking ligado a otro manager y aceptar 30 entradas de calendario.
- CI: 71 pruebas unitarias aprobadas en Contracts CI; el job de estrés de 18.050 participantes también completó correctamente (run 51397904492). Los avisos de `punycode` proceden del tooling Node y no son advertencias Solidity.
- Preparación Sepolia: añadido `npm run verify:sepolia`, verificador de solo lectura para revisar conexiones, permisos, 30 puestos y ventas detenidas. Aún no ejecutado porque no hay despliegue Sepolia confirmado ni direcciones desplegadas.
- Ningún contrato se ha desplegado en Sepolia/Mainnet durante esta tarea. Las ventas siguen sin iniciar. Mainnet permanece bloqueado por auditoría y cierre de la implementación económica del ranking.

