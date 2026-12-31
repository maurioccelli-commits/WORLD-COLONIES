> **Snapshot histórico del 24-12-2026:** esta auditoría registra el estado del repositorio en esa fecha. No refleja los cambios posteriores de la rama candidata. Para estado actual, consultar [PROJECT_STATUS.md](PROJECT_STATUS.md).

# Auditoría estructural del repositorio — 24-12-2026

**Repositorio:** `maurioccelli-commits/WORLD-COLONIES`
**Rama de referencia para arquitectura:** `devnet-online`
**Rama de código examinada para los cambios pendientes:** `fix/attack-round-avatar-limit`, commit `2a176f9eccb47c837753a62bd505712c138abb0c` (PR #5, Draft).
**Rama de documentación:** `architecture/modular-foundation`.

Esta auditoría es estructural y estática. No afirma que se hayan ejecutado pruebas locales ni pruebas de carga.

## 1. Inventario real observado

| Área | Estado observado | Consecuencia |
|---|---|---|
| Contratos | Ya separados en contratos estacionales por dominio | Preservar la separación; no reescribirlos por estética |
| Pruebas Solidity | Tests individuales para avatar sale, combate, matemática, premios, producción, ranking, temporada y venta de parcelas | Ampliar invariantes, fuzz y concurrencia |
| Frontend | `web/index.html` concentra markup, estilos y lógica JS; en el head de PR #5 mide 100.679 bytes / 1.340 líneas y tiene tres etiquetas script | Principal candidato a modularización gradual |
| Configuración frontend | `web/config.js` separada | Mantener configuración fuera de la lógica |
| Validación frontend | `web/validate.js` ejecutado por `test:web` | No confundir validación sintáctica con pruebas funcionales |
| Devnet | `devnet/server.js` mide 7.350 bytes / 62 líneas comprimidas y combina arranque Hardhat, despliegue, bots, health/status, faucet, proxy RPC y hosting estático | Separar por responsabilidades dentro de Devnet |
| Backend productivo | No se observa una API/indexador productivo independiente en el árbol revisado | No inventar ahora un backend obligatorio; evaluar indexador con métricas |
| Documentación | Hay documentos de arquitectura, estado, reglas, despliegue y especificación on-chain | Resolver contradicciones históricas y establecer una jerarquía documental |

## 2. Contratos existentes: conservar límites

En `contracts/contracts/seasonal/` ya existen, entre otros:

- `SeasonManager.sol` y `SeasonToken.sol`: temporadas y token/elegibilidad.
- `SeasonalLandNFT.sol`, `SeasonalLandSale.sol`, `LandProgression.sol`: parcelas y mejoras.
- `CombatAvatarNFT.sol`, `CombatAvatarSale.sol`: avatares.
- `ProductionEngine.sol`: producción.
- `CombatEngine.sol`, `CombatMath.sol`: combate.
- `RankingEngine.sol`: ranking.
- `PrizeVault.sol`: pozo y premios.

La próxima tarea no es dividir cada contrato en más contratos. Es verificar que las dependencias y permisos sean mínimos, que las responsabilidades coincidan con las reglas vigentes y que las invariantes económicas estén probadas. Una separación on-chain incorrecta puede aumentar gas y superficie de ataque.

## 3. Frontend: problemas concretos identificados en PR #5

En el commit examinado:

1. `web/index.html` sigue concentrando decenas de funciones: conexión de wallet, lecturas de contratos, compras, parcelas, producción, combate, ranking, feed, globo, refrescos y acciones de temporada.
2. `refreshAll()` coordina datos críticos y secundarios en el mismo flujo. Aunque hay intentos de aislamiento por panel, no existe aún un coordinador robusto con estado y error por recurso.
3. `transientRetry` aparece en la condición y asignación del bloque de error de `refreshAll()`, pero no aparece ninguna declaración en el archivo. El propio manejo de error puede provocar un `ReferenceError` en vez de completar el reintento.
4. `refreshPublicLiveViews()` usa `Promise.allSettled()`, registra fallos y resuelve normalmente. Por eso el llamador no puede inferir que ranking y feed se actualizaron correctamente.
5. `manualRefresh()` solo puede evaluar rechazos que llegan a su nivel. Si una función interna absorbe los fallos, puede informar una finalización que no fue completa.
6. No se encontraron listeners `accountsChanged`, `chainChanged`, `online` ni `visibilitychange` en el código examinado. Existe un comentario que deja la reconexión manual al jugador tras cambiar cuenta/red.
7. No se encontraron pruebas funcionales de navegador para concurrencia, timeout, respuesta tardía, cambio de cuenta/red, recuperación de pestaña o errores parciales en la validación actual.

Estos hallazgos mantienen PR #5 bloqueado para integración. No se corrigen mezclándolos con esta rama de arquitectura: deben resolverse en el PR o en una rama correctiva separada, con pruebas específicas y revisión.

## 4. Devnet: responsabilidades que deben extraerse

El archivo `devnet/server.js` reúne tareas distintas:

- configuración del proceso y Express;
- inicio y supervisión del nodo Hardhat;
- espera de disponibilidad RPC;
- despliegue de contratos ficticios;
- inicio y supervisión de bots;
- health y estado/logs;
- faucet con cooldown;
- proxy RPC con rate limit y lista de métodos prohibidos;
- entrega de archivos estáticos.

Objetivo de extracción:

| Nuevo módulo | Responsabilidad |
|---|---|
| `devnet/src/main.js` | Arranque y apagado ordenado |
| `devnet/src/app/create-app.js` | Construcción de Express y middleware común |
| `devnet/src/routes/health.js` | Health/readiness |
| `devnet/src/routes/status.js` | Estado y logs acotados |
| `devnet/src/routes/faucet.js` | Faucet ficticio, validación y cooldown |
| `devnet/src/routes/rpc-proxy.js` | Proxy RPC, rate limit y métodos bloqueados |
| `devnet/src/chain/hardhat-process.js` | Inicio/supervisión del nodo local |
| `devnet/src/chain/deployment.js` | Despliegue de contratos de prueba |
| `devnet/src/bots/bot-process.js` | Inicio/supervisión de bots |
| `devnet/src/logging/logger.js` | Logs estructurados y límites |

Criterio: conservar endpoints, chainId, respuestas, restricciones y comportamiento del entorno actual. Añadir pruebas antes de cambiar la implementación. No desplegar Render como parte de esta extracción.

## 5. Orden recomendado de trabajo

1. **Cerrar el inventario y las reglas:** mantener una matriz de reglas aprobadas y detectar documentos históricos que contradigan la especificación vigente.
2. **Resolver y probar el refresco del cliente:** corregir el error de `transientRetry`, propagar resultados parciales, separar recursos y añadir lifecycle de wallet/red/online/visible.
3. **Extraer frontend por dominios:** primero wallet/session y cliente RPC; luego parcelas, avatares, producción, combate/defensa y ranking/feed; finalmente mundo/globo y UI común.
4. **Modularizar Devnet:** solo después de tests de caracterización de health, faucet, RPC proxy, bots y despliegue efímero.
5. **Evaluar indexador/API:** decisión basada en medición de RPC, número de sesiones y coste; no crear infraestructura por anticipado.
6. **Escala y seguridad:** pruebas de carga, recuperación, reorgs, idempotencia y revisión independiente.

## 6. Fuera de alcance de esta rama

- No fusionar PR #5.
- No cambiar `main` ni `devnet-online`.
- No desplegar ni provisionar infraestructura de producción.
- No modificar ventas, parámetros económicos, contratos desplegados o claves.
- No alterar reglas aprobadas durante una refactorización.
- No afirmar capacidad para miles de jugadores sin pruebas de carga reproducibles.

## 7. Estado

- Rama aislada creada desde `devnet-online`.
- Documento de arquitectura y auditoría estructural incorporados.
- Frontend separado en módulos por responsabilidad; coordinador de refrescos integrado.
- Servidor Devnet separado en módulos de rutas, configuración, logging y runtime.
- Pruebas CI de contratos, frontend y módulos Devnet ejecutadas; el estado actualizado y las evidencias se registran en `docs/IMPLEMENTATION_PROGRESS.md`.
- No se ha fusionado ni desplegado código.
