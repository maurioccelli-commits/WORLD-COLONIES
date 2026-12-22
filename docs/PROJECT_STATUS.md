## Nueva regla de diseño — niveles y asignación de fuerza

- Cinco niveles por parcela: producción 1, 2, 4, 8 y 16 tokens/hora.
- Mejoras: 10, 20, 40 y 80 tokens; pago quemado.
- El jugador asigna tokens elegibles a ataque (reserva de wallet) y defensa (por parcela).
- Cada token asignado aporta 1 punto porcentual de fuerza. Los tokens asignados siguen contando para ranking, pero no se pueden gastar ni comprometer dos veces.
- Los ataques comprometen tokens de la reserva ofensiva durante la resolución; después se liberan. La defensa de la parcela objetivo se toma como instantánea durante el combate.
- Pendiente de implementar: nivel por parcela, producción segmentada al mejorar, módulo de asignación/bloqueo de ataque-defensa y fórmula de probabilidad/botín.

## Actualización de diseño — fases y niveles (22-12-2026)

La rama `design/season-phases-and-land-levels` y el PR #3 incorporan la nueva definición de temporada:
- Preventa de 72 horas antes del inicio; durante ella se compran parcelas, sin producción ni ataques.
- Temporada productiva de 14 días: primeros 7 días protegidos y últimos 7 días con producción y combate.
- La producción continúa desde el inicio oficial hasta el cierre exacto.
- Cada temporada es económicamente independiente: token, parcelas, niveles, ranking y pozo nuevos; el pozo inicia en cero y se alimenta con las compras asignadas a esa temporada.
- Las parcelas comienzan en nivel 1. Mejoras pagadas con token de temporada; los tokens se queman y también se descuentan del saldo elegible.
- Ejemplo provisional de producción: nivel 1 = 1 token/hora; nivel 2 = 2; nivel 3 = 3. Costos y nivel máximo pendientes.

**Implementación parcial en PR #3:** SeasonManager define fases y ventana exacta de preventa; SeasonalLandSale solo encuentra temporada durante preventa; CombatEngine permite ataques únicamente durante fase de combate; SeasonToken incorpora quema autorizada para mejoras, descontando primero elegibilidad desbloqueada y preservando tokens bloqueados. Fixtures y scripts se ajustan a 14 días y 72 horas de antelación. CI: 36 contratos Solidity compilados y 44 pruebas aprobadas.

**Bloqueos pendientes de implementación:** NFT/registro de parcelas por temporada (el NFT actual es global y tiene límite histórico de 18.000 soulbound), sistema de niveles, producción segmentada por nivel, quema de tokens elegibles, y actualización integral de UI/documentación. El PR está en borrador, no integrado ni desplegado.

# Estado del proyecto — WORLD COLONIES

## Dirección funcional vigente

El diseño vigente es un juego competitivo de temporadas, no el modelo anterior de edificios y recursos. La especificación funcional está en docs/SEASONAL_GAMEPLAY_SPEC.md, el resumen en docs/GAME_DESIGN.md y la economía de premios en docs/PRIZE_POOL_AND_RANKING.md.

Reglas ya acordadas:
- Duración inicial de cada temporada: 15 días exactos (360 horas), con inicio y cierre inmutables on-chain.
- Mundo limitado a 18.000 parcelas, compradas con WLD real y acuñadas como NFT soulbound no transferibles.
- Token ERC-20 independiente para cada temporada.
- Producción fija por parcela y retiro por acumulación horaria.
- Ataques a parcelas rivales para robar tokens acumulados.
- Fuerza de ataque basada en el holding elegible del atacante.
- Defensa basada en el holding elegible del defensor, distribuida automáticamente entre sus parcelas.
- Cinco ataques por jugador cada seis horas; los fallidos consumen intento y los intentos no se acumulan.
- Instantánea on-chain en el segundo exacto de cierre.
- El ranking cuenta únicamente tokens obtenidos jugando y conservados en la wallet; compras en Uniswap no cuentan, transferencias ordinarias no transmiten elegibilidad y vender tokens ganados consume primero el saldo elegible.
- Cada token de temporada tendrá un pool contra WLD en Uniswap.
- Cada venta de parcela en WLD se distribuye en tres destinos separados: 70% premios / 20% desarrollo y operación / 10% participación del creador.
- Propuesta de premios: top 20, con distribución porcentual por posición documentada en docs/PRIZE_POOL_AND_RANKING.md.
- El pozo, el fondo de desarrollo y la liquidez del DEX son fondos separados.

La distribución 70/20/10 es el criterio económico vigente del diseño. La tabla del top 20, los empates y el tratamiento de premios no reclamados siguen pendientes de aprobación. También faltan la tasa económica definitiva de producción, parámetros de combate y liquidez.

## Migración recuperada

La versión anterior existía en el repositorio histórico maurioccelli-commits/imperio-galactico., rama worldchain-colony-v1, commit de origen 7d2cfb4b1559ae45bb53b87e084f290b1cc06593.

Se migraron al repositorio independiente maurioccelli-commits/WORLD-COLONIES contratos Solidity, configuración Hardhat, pruebas, script de despliegue, documentación inicial, interfaz web y workflow de GitHub Actions. No se copiaron componentes propios de Imperio Galáctico. Los dos proyectos permanecen separados.

## Diseño técnico estacional

- [x] Arquitectura general de módulos documentada.
- [x] Diseño detallado on-chain: venta 70/20/10, NFT de parcelas, temporadas, token con saldo elegible, producción, combate, ranking, snapshot, PrizeVault, tesorerías e invariantes.
- [x] Documentadas limitaciones técnicas del corte temporal EVM y el ranking top 20 escalable.
- [x] Implementación inicial de SeasonalLandNFT y SeasonalLandSale con reparto 70/20/10.
- [x] SeasonalLandNFT convertido a soulbound: transferencias, aprobaciones, burn y reasignaciones administrativas bloqueadas; registra timestamp de acuñación.
- [x] SeasonManager inicial: temporadas de 15 días, token individual, inicio/cierre inmutables y programación sin solapamientos.
- [x] SeasonToken inicial: ERC-20 por temporada, saldo elegible separado, consumo elegible primero y transferencia de elegibilidad reservada al módulo de combate. Incluye liquidación autorizada de producción acumulada hasta el cierre.
- [x] Pruebas unitarias escritas para ventanas temporales, permisos, producción elegible, consumo de elegibilidad, robos sin mint y consulta histórica al cierre.
- [x] GitHub Actions: 36 archivos Solidity compilados, 41 pruebas unitarias aprobadas y validación sintáctica del cliente web y scripts de despliegue aprobada (run 51148843090).
- [x] Primera versión de ProductionEngine: acumulación horaria, propiedad soulbound, lotes de hasta 50 parcelas y liquidación limitada al cierre.
- [x] Primera versión de CombatEngine: solicitudes asíncronas, 5 intentos por wallet/ventana UTC de 6h, bloqueo de producción, resolución, timeout y cancelación post-cierre; usa mock solo en pruebas.
- [ ] Integrar un proveedor criptográfico real de aleatoriedad compatible con World Chain.
- [x] Primera versión de RankingEngine: heap indexado O(log N), máximo 18.000 wallets y extracción top-N después del cierre.
- [x] Primera versión de PrizeVault: depósitos WLD por temporada, ranking configurado antes del inicio, importes fijados tras cierre y reclamos únicos sin retiro administrativo.
- [x] Conectar SeasonalLandSale con PrizeVault para registrar el 70% de cada compra en la temporada configurada.
- [ ] Definir financiación de premios de temporadas posteriores y aprobar calendario definitivo de premios/desempates.
- [x] Definir duración inicial de temporada: 15 días (360 horas).
- [ ] Aprobar fórmula, probabilidad, porcentaje de robo, timeout y alineación UTC de ventanas de combate; tasa de producción, desempate del ranking y parámetros de premios.
- [x] Verificar la suite unitaria inicial en CI.
- [ ] Añadir fuzzing, invariantes, estrés con 18.000 wallets y medición de gas.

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

Hay una primera implementación modular del núcleo estacional (NFT, venta, temporadas, token, producción, combate parametrizado, ranking y PrizeVault). La suite inicial de CI compila 36 archivos Solidity y aprueba 39 pruebas; también valida la sintaxis del cliente web. El proyecto aún no está desplegado ni auditado. World Chain Sepolia sigue siendo el entorno de prueba previsto. No utilizar WLD real ni desplegar en mainnet hasta cerrar los parámetros, la aleatoriedad, las pruebas de estrés/gas, las pruebas de integración y una revisión independiente.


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
- [ ] Aprobar fórmula y parámetros económicos antes de desplegar.

**Bloqueo de producción:** los listados oficiales de Chainlink VRF v2.5, Supra dVRF y Pyth Entropy consultados el 22-12-2026 no incluyen World Chain. La disponibilidad de LINK o el soporte EVM genérico no equivalen a un coordinador/verificador VRF desplegado en la red. El mock de pruebas no puede usarse en ninguna red pública. El combate permanece no habilitable hasta resolver este punto.


## RankingEngine — primera versión

- [x] Conectar SeasonToken con un observador de ranking configurado antes de la temporada.
- [x] Mantener puntuaciones mediante heap máximo indexado y actualizaciones O(log N).
- [x] Limitar el registro a 18.000 wallets elegibles.
- [x] Ignorar cambios posteriores al timestamp de cierre.
- [x] Finalizar hasta 20 posiciones sin recorrer todas las wallets.
- [x] Añadir pruebas de actualización, transferencias entrantes/salientes y finalización.
- [x] Ejecutar y verificar pruebas en GitHub Actions (suite completa verde).
- [ ] Fuzzing del heap, estrés con 18.000 wallets y medición de gas.
- [ ] Aprobar regla de desempate y número final de puestos.
- [x] Integrar RankingEngine con PrizeVault.
- [ ] Ejecutar fuzzing del heap, estrés con 18.000 wallets y medición de gas.

El desempate actual por dirección ascendente es un mecanismo técnico provisional, no una regla de premios aprobada.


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
- [ ] Aprobar tabla de porcentajes, desempate y regla de premios no reclamados.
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
