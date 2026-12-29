> **Documento histórico de planificación:** la propuesta original se conserva como registro. La arquitectura implementada y las reglas actuales están en [TECHNICAL_ARCHITECTURE.md](TECHNICAL_ARCHITECTURE.md) y [ONCHAIN_CONTRACT_DESIGN.md](ONCHAIN_CONTRACT_DESIGN.md). No usar este plan para configurar despliegues actuales.

# Plan de reconstrucción arquitectónica modular — WORLD COLONIES

**Estado:** propuesta técnica basada en la auditoría estructural de `devnet-online`.
**Rama de trabajo:** `architecture/modular-foundation`.
**Fecha:** 24-12-2026.
**Alcance:** arquitectura, límites de módulos, estrategia de migración y criterios de aceptación. Este documento no autoriza despliegues ni cambios de reglas económicas.

## 1. Resultado de la auditoría inicial

La inspección del árbol de `devnet-online` confirma:

- Los contratos Solidity ya están parcialmente separados por responsabilidades bajo `contracts/contracts/seasonal/`: token/temporada, venta y NFT de parcelas, venta y NFT de avatares, producción, combate, progresión, ranking y pozo de premios.
- Hay pruebas Hardhat por contrato/módulo bajo `contracts/test/`, además de scripts y workflows de CI.
- La interfaz web estática está concentrada principalmente en `web/index.html` (aprox. 93,7 KB en la revisión del árbol). Es el candidato principal para una separación gradual en módulos de frontend.
- `devnet/server.js` es el arnés del entorno de pruebas local/remoto: inicia Hardhat, despliega contratos ficticios, inicia bots, expone health/status, faucet, proxy RPC y sirve la web. No debe confundirse con un backend de producción del juego.
- El repositorio no muestra todavía una API/backend de producción separada. La documentación del proyecto define blockchain/contratos como autoridad para propiedad, producción, combate, elegibilidad, ranking y premios; cualquier indexador/backend futuro debe ser auxiliar y reconstruible desde eventos.
- `docs/TECHNICAL_ARCHITECTURE.md` y `docs/PROJECT_STATUS.md` contienen apartados históricos. En caso de contradicción, prevalecen las reglas aprobadas más recientes y el estado vigente del proyecto; los textos obsoletos deben corregirse en una tarea documental separada, no reinterpretarse como reglas nuevas.

### Corrección arquitectónica importante

No se debe describir `devnet/server.js` como el backend productivo completo ni convertirlo automáticamente en el núcleo del juego. Es un proceso de soporte del entorno Devnet. Se modularizará para facilitar mantenimiento, pero no se diseñará la arquitectura de producción alrededor de ese archivo.

## 2. Principios no negociables

1. Un módulo por dominio funcional y una responsabilidad clara por módulo.
2. Ningún archivo central contiene todas las reglas o coordina todos los detalles.
3. Los módulos no escriben directamente en los datos internos de otros módulos.
4. Las reglas de negocio no viven en controladores, componentes visuales ni scripts de despliegue.
5. La autoridad de cada dato se declara explícitamente: contrato, evento confirmado, índice reconstruible o dato temporal de interfaz.
6. Una falla secundaria no bloquea funciones independientes.
7. Las operaciones económicas y de combate deben ser atómicas, idempotentes donde corresponda y auditables.
8. Los trabajadores pueden reiniciarse y recuperar tareas sin duplicar efectos.
9. Las reglas aprobadas se preservan durante la refactorización; cualquier cambio funcional requiere aprobación separada.
10. No se añaden microservicios, colas o bases de datos de pago hasta demostrar que son necesarios.
11. No se despliega, fusiona ni se habilita mainnet como consecuencia automática de esta reorganización.
12. Toda migración debe ser gradual, revisable y reversible.

## 3. Arquitectura objetivo por capas

### 3.1 Contratos inteligentes

Los contratos son la autoridad de las operaciones que el diseño haya asignado a blockchain. Se mantienen separados por dominio:

- Temporadas y token: `SeasonManager`, `SeasonToken`.
- Parcelas: `SeasonalLandNFT`, `SeasonalLandSale`, `LandProgression`.
- Avatares: `CombatAvatarNFT`, `CombatAvatarSale`.
- Producción: `ProductionEngine`.
- Combate: `CombatEngine`, `CombatMath`.
- Competición: `RankingEngine`.
- Premios: `MerklePrizeVault`.

No se propone crear un contrato por cada carpeta del backend ni dividir contratos sin un análisis de seguridad, llamadas cruzadas, gas y despliegue. Las fronteras on-chain deben minimizar privilegios, dependencias circulares y transacciones innecesarias.

### 3.2 Frontend

La interfaz se separará por funcionalidades y servicios de infraestructura. La UI solo presenta estado y recoge acciones; no es autoridad de reglas.

Estructura objetivo:

```text
web/
  index.html
  assets/
    styles/
    images/
  src/
    app/
      bootstrap
      router
      lifecycle
      session
    modules/
      world/
      parcels/
      avatars/
      production/
      combat/
      defense/
      ranking/
      rewards/
      wallet/
    services/
      contracts/
      rpc/
      refresh/
      events/
    workers/
      rpc-read.worker
    shared/
      components/
      formatting/
      validation/
      errors/
    tests/
      unit/
      browser/
```

La extracción será progresiva desde `web/index.html`. No se cambia todo el frontend en un único paso. Primero se caracterizan los comportamientos existentes; después se extraen módulos conservando las mismas interfaces y comprobando equivalencia.

### 3.3 Backend e indexación

No se presupone que deba existir un backend con autoridad sobre el juego. Si se incorpora un indexador/API, será una capa de lectura y coordinación:

- Indexar eventos confirmados de contratos.
- Mantener vistas de consulta para el mundo, feed y perfiles.
- Servir datos agregados y caché.
- Reprocesar/reconstruir sus proyecciones desde un bloque confirmado.
- Exponer estado de sincronización y último bloque indexado.
- Nunca inventar titularidad, saldos, elegibilidad, ataques ni premios.
- No custodiar claves de jugadores ni firmar transacciones en su nombre.

La base de datos del indexador es una proyección reconstruible, no el libro mayor del juego.

### 3.4 Devnet

El arnés actual `devnet/server.js` se separará de forma independiente, sin confundirlo con producción:

```text
devnet/
  src/
    app/
      create-app
      routes/
        health
        status
        faucet
        rpc-proxy
    chain/
      hardhat-process
      rpc-readiness
      deployment
    bots/
      bot-process
    config/
    logging/
    main
  test/
```

Cada archivo tendrá una responsabilidad. Los endpoints de faucet y RPC deben conservar límites y restricciones. Los secretos de prueba no se reutilizan en producción. La cadena efímera debe seguir identificándose claramente como entorno no persistente.

## 4. Dominios y propiedad de responsabilidades

| Dominio | Responsabilidad exclusiva |
|---|---|
| users / accounts | Identidad de aplicación y sesiones; no decide propiedad on-chain |
| avatars | Reglas y consultas de avatares; la propiedad definitiva se verifica en contrato |
| parcels | Compra, propiedad y mejoras; titularidad se verifica en contrato |
| production | Cálculo/consulta de producción; liquidación según contrato |
| attacks | Solicitud y lectura del resultado de ataques; no altera tokens por fuera del contrato |
| defense | Defensa calculada por nivel y especialización, sin reservas ni asignaciones de CLY |
| tokens | Lectura de saldos y procedencia; transferencias y bloqueos bajo autoridad contractual |
| economy | Parámetros económicos versionados; no puede modificar parámetros inmutables de temporada |
| rounds | Cálculo de ventanas globales y presentación; la validación contractual usa tiempo de bloque |
| ranking | Proyección/consulta del ranking; contrato define puntuaciones elegibles y finalización |
| rewards | Lectura y coordinación de reclamos; contrato controla fondos y reclamos únicos |
| blockchain | Clientes RPC, ABI, direcciones, lectura, envío firmado y seguimiento de recibos |
| indexer | Ingesta de eventos, checkpoints, reorgs y reconstrucción |
| notifications | Mensajes derivados de eventos confirmados; no participa en liquidaciones |

Los dominios de backend no implican que todos deban tener un microservicio o una tabla propia desde el primer día. Son límites de código y propiedad.

## 5. Contratos entre módulos

- Preferir interfaces públicas pequeñas y tipos explícitos.
- Evitar importaciones circulares.
- Evitar que un módulo importe implementaciones internas de otro; usar interfaces/puertos.
- Las llamadas síncronas se reservan para validaciones que necesitan respuesta inmediata.
- Los eventos se usan para efectos secundarios y proyecciones que pueden procesarse después.
- Los consumidores de eventos deben tolerar reintentos, duplicados y reorgs.
- Cada evento procesado se identifica por chainId + transactionHash + logIndex; se conserva blockNumber/blockHash para detectar reorganizaciones.
- Las proyecciones solo se marcan como confirmadas según una política explícita de confirmaciones/finalidad de World Chain.
- Los cambios de ABI y eventos se versionan y prueban.

## 6. Actualización del cliente y aislamiento de fallos

No debe existir un `refreshAll()` que sea condición para que la pantalla funcione. Un coordinador puede solicitar actualizaciones, pero cada recurso conserva su estado y su ciclo de vida.

Estados mínimos por sección: `fresh`, `stale`, `loading`, `degraded`, `error`.

Requisitos:

- Single-flight por clave de recurso y coalescing de solicitudes equivalentes.
- Concurrencia limitada y prioridades: saldo/parcelas/estado de acción antes que ranking/feed.
- Timeout individual, retry con backoff y jitter, y circuit breaker por proveedor/recurso.
- Caché con timestamp, bloque de origen y etiqueta visible de antigüedad.
- No presentar dato stale como recién actualizado.
- Invalidar sesión, contratos y cachés al cambiar cuenta o chainId.
- Descartar respuestas tardías de una sesión/red anterior mediante un identificador de generación.
- Recuperación al volver online/visible sin recargar la Mini App.
- Un fallo del ranking o feed no bloquea saldo, parcelas ni combate.
- La UI informa éxito parcial como parcial; nunca anuncia actualización completa si alguna sección crítica falló.

El Web Worker puede descargar coordinación/lecturas del hilo visual, pero no tiene acceso directo a `window.ethereum` ni debe firmar. La wallet permanece en el hilo principal. El Web Worker no sustituye un backend persistente ni garantiza ejecución cuando la app está cerrada.

## 7. Trabajadores del lado servidor (solo si el indexador/API se incorpora)

Separar consumidores por cola/función cuando exista carga medida:

- RPC/read worker: consultas de lectura, fallback y límites de proveedores.
- Chain sync worker: bloques, logs, confirmaciones y reorgs.
- Projection workers: ranking/feed/vistas materializadas.
- Notification worker: avisos derivados de eventos confirmados.
- Recovery worker: tareas expiradas, checkpoints y reconciliación.

No crear un worker que sea dueño de todas las tareas. La cola necesita persistencia, leases/visibilidad con vencimiento, reintentos acotados, dead-letter queue, métricas e idempotencia. Para operaciones firmadas, nunca se reenvía una transacción a ciegas: se consulta primero nonce/hash/recibo/estado contractual.

## 8. Reglas críticas que la arquitectura debe preservar

Las pruebas y especificaciones vigentes deben proteger, como mínimo:

- Fuerza: todos los tokens cuentan para fuerza sin importar procedencia; elegibilidad para ranking/premios es un registro distinto.
- Escala: 1 token asignado = 1 punto porcentual antes de la distribución por avatares/parcelas.
- Ataques: fuerza calculada al ejecutar cada ataque usando el saldo CLY actual de la wallet dividido entre sus avatares; el CLY no se bloquea, reserva ni quema. La defensa deriva del nivel y especialización de la parcela y no utiliza reservas de CLY.
- Repetición: límite por atacante + parcela + ronda fija de seis horas, no cooldown móvil, conforme a la regla vigente aprobada.
- Robo: se calcula sobre producción disponible en el instante del ataque: `R = P × 0.50 × ((F_A − F_D) / F_A)`, solo cuando `F_A > F_D`; redondeo final hacia abajo a unidad mínima; débito y crédito deben ser exactamente iguales.
- Ranking: tokens comprados/transferidos normalmente no adquieren elegibilidad; la excepción de robo válido debe preservar la procedencia conforme al contrato.
- Parcelas y avatares: la propiedad se valida desde el contrato; no se deduce de una caché.
- Administración: esquema 2-de-3 bajo control del usuario, con las protecciones temporales aprobadas.
- Ninguna modificación de reglas económicas o de combate se mezcla con una refactorización estructural.

**Nota de reconciliación:** hay documentación histórica con variantes anteriores de ventanas, cooldowns, RNG, temporada y reservas. Antes de tocar contratos, crear una matriz de reglas aprobadas con referencias a la última decisión del usuario y a las pruebas vigentes. No usar un párrafo histórico aislado como autorización para cambiar el comportamiento.

## 9. Seguridad, consistencia y recuperación

- Operaciones on-chain: comprobar estado previo, estimar gas, solicitar firma del usuario, enviar y seguir la misma transacción; no duplicar por timeout.
- Backend/indexador: outbox/inbox o mecanismo equivalente para no perder eventos entre persistencia y publicación.
- Idempotencia: claves únicas para acciones de aplicación y claves de evento para ingestión.
- Base de datos: transacciones ACID para operaciones internas relacionadas; constraints únicos para evitar dobles registros.
- Reorgs: guardar blockHash y poder revertir/reproyectar eventos no finalizados.
- RPC: proveedores independientes, límites por método, timeout, circuit breaker y comparación de chainId/block height.
- Seguridad: secretos fuera del repo, permisos mínimos, CORS explícito, rate limit, validación de entrada y logs sin claves ni datos sensibles.
- Observabilidad: logs estructurados, métricas, trazas, health/readiness y alertas por retraso/errores.
- Recuperación: backup y ensayo de restauración; reinicio de worker sin duplicar efectos.

## 10. Plan de migración gradual

### Fase 0 — Congelar y caracterizar
- Registrar commit base y estado de ramas.
- Inventariar archivos, responsabilidades, scripts y dependencias.
- Obtener baseline de tests y comportamiento de la UI.
- Documentar reglas aprobadas y contradicciones.
- No desplegar ni tocar mainnet.

### Fase 1 — Fundaciones de calidad
- Agregar pruebas funcionales de navegador para refrescos, lifecycle, cuenta/red y respuestas tardías.
- Crear tests de invariantes para contratos críticos.
- Añadir verificación de formato, lint, typecheck y cobertura útil donde aplique.
- Mantener CI reproducible.

### Fase 2 — Frontend modular
- Extraer configuración, wallet/session, RPC read client y coordinador de refresh.
- Separar módulos de parcelas, avatares, producción, combate, defensa, ranking y premios.
- Mantener una fachada de compatibilidad mientras se extraen funciones.
- Comparar comportamiento antiguo/nuevo y retirar código duplicado solo después de equivalencia.

### Fase 3 — Devnet modular
- Separar bootstrap Hardhat, despliegue, bots, faucet, proxy RPC, rutas y logging.
- Mantener el mismo comportamiento observable del entorno.
- Añadir pruebas de límites del faucet, métodos RPC bloqueados, health/readiness y reinicio.
- No cambiar la infraestructura Render en esta fase.

### Fase 4 — Indexador/API auxiliar (decisión condicionada)
- Solo implementar si las métricas muestran que el polling directo/carga RPC no escala.
- Diseñar esquema reconstruible y política de confirmaciones/reorgs.
- Separar API y workers por responsabilidad.
- Pruebas de reconstrucción completa desde eventos.

### Fase 5 — Rendimiento y producción
- Pruebas de carga progresivas y escenarios de ráfaga.
- Medir latencia, error rate, RPC calls, gas, DB load y costo.
- Pruebas de fallo de proveedor, worker, base de datos y reconexión masiva.
- Auditoría independiente y revisión de permisos.
- Aprobación explícita antes de cualquier despliegue real.

## 11. Puertas de aceptación

No se considera terminado un módulo por compilar solamente. Cada módulo necesita:

1. Contrato de responsabilidad y dependencias documentado.
2. Pruebas unitarias de reglas y validaciones.
3. Pruebas de integración con los módulos que consume.
4. Pruebas de errores, timeouts y recuperación cuando aplique.
5. Sin regresiones de reglas aprobadas.
6. Métricas/logs suficientes para diagnosticar fallos.
7. Revisión de seguridad de operaciones económicas.
8. Evidencia CI reproducible y revisión humana.

La carga objetivo se definirá con perfiles realistas (sesiones concurrentes, frecuencia de polling, ataques por ronda, reclamaciones, lecturas públicas). No se afirmará capacidad para miles de jugadores hasta que las pruebas la demuestren.

## 12. Protección de ramas y despliegues

- Esta reorganización se trabaja en `architecture/modular-foundation`, creada desde `devnet-online`.
- `main` y `devnet-online` permanecen intactas.
- PR #5 permanece Draft y separado; no se fusiona como parte de esta tarea.
- No ejecutar deploys de Render, Sepolia ni Mainnet como parte de la reorganización.
- Cada fase se entrega mediante commits pequeños y revisables.
- No cambiar direcciones, claves, parámetros económicos, ventas ni permisos de contratos.

## 13. Primeros entregables

1. Este plan de arquitectura y migración.
2. Inventario real de módulos/archivos y mapa de dependencias.
3. Matriz de reglas vigentes frente a documentación histórica.
4. Especificación de refresh coordinator y pruebas de navegador.
5. Diseño de modularización del arnés Devnet.
6. Propuesta de extracción del frontend en módulos ES sin cambiar comportamiento.

**Estado actual:** fase 0 documentada y primera etapa de implementación realizada en `architecture/modular-foundation`: frontend separado en módulos, coordinador de refrescos, recuperación de sesión y Devnet modularizado. Consultar `docs/IMPLEMENTATION_PROGRESS.md` para el avance y las pruebas. No se ha fusionado ni desplegado.
