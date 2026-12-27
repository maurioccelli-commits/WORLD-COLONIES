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
- No permitir avanzar si falta una condición. El período de 24 horas, por sí solo, no se presenta como prueba de que el ranking sea correcto.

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
10. AdminAssetController

No deben desplegarse de nuevo en cada temporada: SeasonManager, PlayerRegistry, el token WLD y MerklePrizeVault, que ya soporta contabilidad separada por seasonId. El SeasonToken sí es nuevo, pero lo crea la etapa 2.

Cada contrato desplegado se registra inmediatamente en un manifiesto persistente con nombre, dirección, hash de creación, bloque y estado de verificación. Antes de desplegar, el sistema busca si la etapa ya tiene una dirección confirmada. Si una operación se interrumpe, reanuda desde el último elemento confirmado; nunca vuelve a desplegar a ciegas.

### 4. Configurar y vincular contratos

Comprobar y completar, de forma granular e idempotente:

- Identidad de temporada de ambos NFT y asociación con PlayerRegistry.
- Direcciones de venta configuradas en sus NFT.
- Autorización de ambas ventas para depositar en MerklePrizeVault.
- AdminAssetController vinculado a los NFT, registro y progresión.
- Registro del NFT de avatares en SeasonManager.
- RankingEngine vinculado al token y al vault para las integraciones que aún lo requieren.
- SeasonEventEngine vinculado a la temporada.
- Permisos del token para producción, progresión y combate, con canMint y canMoveEligible estrictamente comprobados.
- ProductionEngine y MerklePrizeVault registrados como módulos de cierre.
- CombatEngine autorizado como controlador de combate.
- Esquema de premios y tesorerías verificados.
- Propietarios y roles finales: ningún contrato debe quedar bajo una cuenta temporal de despliegue cuando deba pertenecer a la administración.

Cada suboperación muestra «pendiente», «confirmada» o «error», además de su transacción. El panel verifica el estado de destino antes de volver a enviar una operación.

### 5. Preparar token y liquidez

- Verificar el token de temporada y sus parámetros.
- Crear o localizar el pool de Uniswap correspondiente al token nuevo y WLD.
- Añadir liquidez inicial solo después de mostrar el importe de WLD, cantidad de tokens, precio inicial, dirección del pool y slippage.
- Verificar que el pool sea el correcto y que el intercambio funcione.
- No retirar ni reutilizar liquidez de una temporada anterior.
- Esta etapa necesita importes aprobados explícitamente por la administración; el panel no inventa financiación ni ejecuta aportes por defecto.

### 6. Pruebas de integridad

Ejecutar verificaciones de solo lectura y pruebas controladas antes de abrir ventas:

- Código desplegado, chain ID y direcciones.
- Identidad y calendario de temporada.
- Propietarios, permisos, autorizaciones y dependencias cruzadas.
- NFT soulbound, ventas cerradas y fondos dirigidos a las tesorerías correctas.
- División de ventas de parcelas 75/15/10 en contrato y presentación pública 75/25.
- Producción, mejoras, combate, elegibilidad, ranking y reclamaciones.
- Indexador, RPC archive, cursor, reconstrucción de snapshot y proofs.
- Pool y liquidez.
- Compatibilidad de la Mini App y pruebas end-to-end en World App/MiniKit antes de habilitar lotes de compra.

Un resultado «correcto» debe provenir de una comprobación real; no basta con que una dirección esté configurada o que el panel se haya abierto.

### 7. Activar y publicar

- Acción separada para abrir ventas de parcelas mediante openLandSales(seasonId).
- Acción separada para abrir ventas de avatares mediante openAvatarSales(seasonId), habilitada únicamente desde el día ocho por la regla on-chain.
- Confirmar que ambas ventas comienzan cerradas y que los módulos requeridos están operativos.
- Solo después de verificar las transacciones de activación, actualizar la configuración pública para que el juego muestre la nueva temporada.
- Registrar el bloque y hashes de activación. Si la actualización pública falla, conservar la temporada anterior en la interfaz hasta reconciliarla.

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

La solución debe añadir una autoridad operativa limitada y revocable, separada del owner, para liquidar y finalizar únicamente cuando se cumplan condiciones verificables. No se debe entregar la clave del owner al worker ni habilitar permisos administrativos generales. El diseño también debe resolver la verificación independiente y el tratamiento de disputas: el contrato actual verifica proofs, pero no recalcula el ranking ni ofrece un mecanismo on-chain de fraude/desafío. La revisión de 24 horas no sustituye esa protección.

## Diferencias y parámetros que deben corregirse antes de implementar

- El script actual deploy-season-modules.js está bloqueado explícitamente a World Chain Sepolia (chain ID 4801), mientras web/config.js apunta a World Chain Mainnet (chain ID 480). El panel web de creación también rechaza cualquier red distinta de Sepolia. Hay que separar los entornos y no cambiar la red objetivo por accidente.
- El script usa por defecto 10 WLD por parcela, 10 tokens por parcela/hora y 2,5 WLD por avatar. Esos defaults no deben convertirse silenciosamente en parámetros de temporada; el panel debe mostrar y exigir confirmación de los valores aprobados antes de desplegar.
- El script de despliegue actual no crea ni añade liquidez al pool de Uniswap.
- El indexador está implementado, pero no está alojado y rankingApiUrl continúa vacío.
- La rama no contiene todavía el asistente completo de siete etapas ni el worker autónomo de cierre.

## Límites de seguridad

Preparar o probar este flujo en la rama no autoriza a fusionar el PR, cambiar contratos desplegados, ejecutar transacciones administrativas, provisionar servicios pagos, abrir ventas ni desplegar en Sepolia o Mainnet. Esas acciones requieren autorización separada.
