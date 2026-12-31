# Estado del proyecto — WORLD COLONIES

**Actualizado: 31-12-2026.** Esta sección describe la candidata actual; los documentos y notas históricos no prevalecen sobre las reglas canónicas de `PLAYER_RULES.md` y `SEASONAL_GAMEPLAY_SPEC.md`.

## 1. Rama y despliegues

- Rama candidata: `mainnet-season-readiness`.
- PR #29: abierto, aún sin fusionar.
- HEAD validado antes de esta actualización documental: `548d96c3efc3fd6430ad62caaf479f477aa2687f`.
- No se ha fusionado ni desplegado esta rama. No se enviaron transacciones desde esta candidata.
- World Chain Sepolia (chain ID 4801) tiene un despliegue técnico anterior con MockWLD y ventas detenidas. Esta rama no modifica ese despliegue.
- No hay despliegue Mainnet ni pool Uniswap financiado.
- La Mini App objetivo usa World App sobre World Chain Mainnet (chain ID 480). El modo MetaMask/Sepolia no forma parte del cliente principal de producción.

## 2. Reglas vigentes

- 18.000 parcelas: 16.500 para venta y 1.500 reservadas para premios especiales.
- Temporadas de duración configurable (15 días por defecto), tres fases iguales: Producción; Producción y ataques; Guerra total.
- Parcelas y avatares soulbound.
- Venta de avatares automática al comenzar la fase 2 según el reloj de SeasonManager; el módulo puede pausarse, deshabilitarse o reanudarse desde administración.
- Producción base: nivel 1 = 1 CLY/h; nivel 10 = 512 CLY/h. Minería hasta +25%; especialización defensiva hasta +10% y 110% total.
- Mejoras L1→L10 con costos base 10/20/40/80/160/320/640/1.280/2.560 CLY; las especializaciones minera/defensiva pagan 25% adicional por mejora.
- Reclamo global de todas las parcelas en una transacción cada 3 horas; bloqueado durante Guerra total. La liquidación final incluye la fracción hasta `endTime`.
- Solo la producción pendiente y no reclamada en la parcela puede ser robada. El CLY reclamado en la wallet queda protegido.
- Rondas de combate argentinas fijas 22:00/04:00/10:00/16:00. Un intento por avatar y ronda; un jugador no repite objetivo en la misma ronda.
- CLY de wallet dividido entre avatares; no se reserva ni quema por atacar. Defensa automática, sin reserva de CLY.
- Umbrales de ataque 10%–100% desde 12,5 hasta 6.400 CLY por avatar; potenciador +25 puntos porcentuales, máximo125%.
- Escudo y potenciador: 0,05 WLD cada uno. Escudo: dos usos diarios por parcela, tres horas cada uno. Potenciador: +25 puntos porcentuales fijos por ataque.
- Robo: `R = P × 0,50 × ((A − D) / A)` si A>D; de lo contrario cero. El límite 50% aplica a cada ataque individual.
- Reparto de parcelas, avatares y consumibles: 72,5% premios, 12,5% desarrollo/operación, 10% creador y 5% liquidez.
- Ranking final externo con Merkle, hasta 100 ganadores. Para cobrar, se exige una parcela comprada en la temporada y quemar CLY equivalente a la puntuación histórica exacta; no se exige conservar saldo del snapshot. La quema y el pago WLD son atómicos. Los pesos ocupados se normalizan para distribuir el pozo completo; plazo de claim: 30 días.

## 3. Contratos de la candidata

- `SeasonManager`, `SeasonToken`, `SeasonalLandNFT`, `SeasonalLandSale`.
- `CombatAvatarNFT`, `CombatAvatarSale`, `CombatEngine`, `CombatConsumables`.
- `LandProgression`, `ProductionEngine`, `SeasonEventEngine`.
- `MerklePrizeVault`, `RankingEngine` (componente legacy/compatibilidad, no fuente autoritativa del ranking final).
- `AdminAssetController`.

La candidata incluye selección de parcelas en el contrato y compra agrupada atómica, reclamo global, cálculo de combate con wallet/avatares, consumibles por temporada, validaciones de vínculo entre SeasonManager/CombatEngine/CombatConsumables y salud administrativa del módulo 9.

## 4. Interfaz

- Navegación principal: Mi colonia, Mis parcelas, Mis avatares, Mercado, Ranking y Reglas.
- El panel de actividad on-chain se movió de la vista del jugador a administración.
- Se añadieron controles de compra/activación de escudos y potenciadores y ataque con potenciador.
- La compra atómica de consumibles y los lotes de compra permanecen deshabilitados hasta completar validación real en World App/MiniKit (`WC_WORLD_APP_BATCH_READY=false`).
- La interfaz de combate usa la cantidad real de avatares, la ronda vigente y el límite de un objetivo por ronda.

## 5. Economía y liquidez

- El reparto contractual documentado para las ventas de parcelas, avatares y consumibles es 72,5/12,5/10/5; la presentación pública de reglas informa 72,5% al pozo de premios y 27,5% a otros destinos del proyecto, sin desglosar el destino del creador.
- Para la primera posición Uniswap v4, el WLD procede exclusivamente del 5% acumulado de las ventas de parcelas. Se transfiere por lotes de 10 ventas; al cierre de la preventa de 3 días se procesa también el remanente parcial. No se utiliza capital personal.
- La contraparte CLY procede de la tesorería del proyecto mediante la ruta administrativa limitada, previa al inicio de temporada, con destino fijo y cap explícito aún pendiente de aprobación. No es una emisión automática del máximo de temporada.
- Existe SeasonLiquidityManager integrado con Uniswap v4. Precio de referencia aprobado: 0,00005 WLD por CLY; fee 0,30% (3000); tick spacing 60. El contrato valida el precio exacto y permite cancelar un pool aún no sembrado para recuperar fondos no utilizados.
- La recepción del lote WLD no añade liquidez automáticamente: el owner/Safe debe ejecutar explícitamente la posición o su aumento con ambos activos. No están aprobados todavía el cap de CLY, el capital ni el tamaño efectivo de la posición.
- Precio de parcela confirmado: 1 WLD. Precio inicial de avatar: 2,50 WLD. Escudo y potenciador: 0,05 WLD cada uno; los valores por temporada se configuran antes del inicio y quedan congelados.
## 6. Ranking y operación

- Documentación del ranking externo y Merkle actualizada.
- El indexador no está alojado y `rankingApiUrl` sigue vacío.
- `finalize-merkle-season.js` recorre todas las temporadas configuradas y resuelve los módulos desde SeasonManager; puede publicar la raíz con la wallet administradora o una wallet autorizada por temporada.
- El worker de GitHub Actions está implementado y desactivado por defecto. La wallet operativa solo puede publicar la raíz de las temporadas autorizadas; el administrador puede revocar el permiso y cancelar una raíz no finalizada.
- No existe una ventana temporal obligatoria de revisión. Tras publicar la raíz, administración ejecuta inmediatamente las tres verificaciones internas y habilita manualmente el claim cuando todas están en OK.

## 7. Validación y pendientes

- Falta prueba end-to-end real de World App/MiniKit; WC_WORLD_APP_BATCH_READY=false debe permanecer así hasta validar aprobación + compra agrupada en dispositivo real.
- El cliente `web/sepolia-game.html` es legado y apunta al despliegue Sepolia anterior; el workflow histórico de despliegue está fijado al commit `1b6dac455d2acde53f47447062fcc55a42da95ec`. No es una vía de despliegue de esta candidata.
- Falta alojar el indexador y configurar rankingApiUrl. El worker Merkle está incorporado pero desactivado por defecto; falta configurar su wallet, conceder el permiso limitado y revocable por temporada y activar el workflow expresamente.
- La integración Uniswap v4 está implementada y validada en fork local de World Chain Mainnet. No hay pool productivo sembrado. Antes de hacerlo faltan la aprobación del cap CLY, capital/tamaño de la primera posición y ejecución administrativa explícita. El precio 0,00005 WLD/CLY, fee 0,30% y tick spacing 60 ya están fijados.
- El CI completo de Contracts CI, Devnet CI y World Colonies contracts está aprobado para HEAD 3aef845c7dc6b0ba0d6c049906f4118cc72230ba. La simulación de fork usa tokens mock y no equivale a desplegar ni mover fondos reales.
- Repetir el análisis de gas con las tarifas del día de despliegue y completar la revisión interna final de permisos e invariantes; no se contratará auditoría externa paga.
- No crear infraestructura paga ni desplegar Mainnet sin autorización expresa.
## 8. Seguridad

PR #29 permanece sin fusionar. No se ha desplegado esta candidata, no se han enviado transacciones desde ella y no se ha modificado el despliegue Sepolia existente.
