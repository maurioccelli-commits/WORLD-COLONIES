# Estado del proyecto — WORLD COLONIES

**Actualizado: 28-12-2026.** Esta sección describe la candidata actual; los documentos y notas históricos no prevalecen sobre las reglas canónicas de `PLAYER_RULES.md` y `SEASONAL_GAMEPLAY_SPEC.md`.

## 1. Rama y despliegues

- Rama candidata: `optimization/atomic-sales-merkle-ranking`.
- PR #26: abierto como draft.
- El commit vigente se consulta directamente en el encabezado del PR #26.
- No se ha fusionado ni desplegado esta rama. No se enviaron transacciones desde esta candidata.
- World Chain Sepolia (chain ID 4801) tiene un despliegue técnico anterior con MockWLD y ventas detenidas. Esta rama no modifica ese despliegue.
- No hay despliegue Mainnet ni pool Uniswap financiado.
- La Mini App objetivo usa World App sobre World Chain Mainnet (chain ID 480). El modo MetaMask/Sepolia no forma parte del cliente principal de producción.

## 2. Reglas vigentes

- 18.000 parcelas: 16.500 para venta y 1.500 reservadas para premios especiales.
- Temporadas de duración configurable (15 días por defecto), tres fases iguales: Producción; Producción y ataques; Guerra total.
- Parcelas y avatares soulbound.
- Producción base: nivel 1 = 1 CLY/h; nivel 10 = 512 CLY/h. Minería hasta +25%; especialización defensiva hasta +10% y 110% total.
- Mejoras L1→L10 con costos base 10/20/40/80/160/320/640/1.280/2.560 CLY; las especializaciones minera/defensiva pagan 25% adicional por mejora.
- Reclamo global de todas las parcelas en una transacción cada 3 horas; bloqueado durante Guerra total. La liquidación final incluye la fracción hasta `endTime`.
- Solo la producción pendiente y no reclamada en la parcela puede ser robada. El CLY reclamado en la wallet queda protegido.
- Rondas de combate argentinas fijas 22:00/04:00/10:00/16:00. Un intento por avatar y ronda; un jugador no repite objetivo en la misma ronda.
- CLY de wallet dividido entre avatares; no se reserva ni quema por atacar. Defensa automática, sin reserva de CLY.
- Umbrales de ataque 10%–100% desde 12,5 hasta 6.400 CLY por avatar; potenciador +25 puntos porcentuales, máximo125%.
- Escudo 0,05 WLD, dos usos diarios por parcela, tres horas cada uno. Potenciador con precio predeterminado 0,15 WLD, provisional y pendiente de confirmación.
- Robo: `R = P × 0,50 × ((A − D) / A)` si A>D; de lo contrario cero. El límite 50% aplica a cada ataque individual.
- Reparto de parcelas y avatares: 72,5% premios, 12,5% desarrollo/operación, 10% creador y 5% liquidez. El reparto de consumibles es independiente, configurable e inmutable; falta aprobación explícita.
- Ranking final externo con Merkle. Para cobrar, el ganador debe conservar el saldo elegible exacto del snapshot; el contrato lo valida, quema y paga atómicamente. Plazo: 30 días desde el cierre.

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

- El reparto de parcelas y avatares está implementado. El contrato de consumibles acepta cuatro BPS inmutables y exige que sumen 10.000; su distribución comercial aún no está aprobada.
- El 5% de WLD puede acumularse en los contratos o enviarse a una tesorería configurada.
- No existe todavía un gestor que cree el pool Uniswap y aporte automáticamente la contraparte CLY. Falta definir fee tier, rango, capital y fuente de CLY.
- Precio predeterminado de parcela en scripts: 10 WLD, provisional y no aprobado para Mainnet.
- Precio de avatar predeterminado: 2,50 WLD.
- Precio de escudo: 0,05 WLD.
- Precio de potenciador: 0,15 WLD, provisional.
- Precio inicial hipotético de CLY: 0,001 WLD; escenario de análisis, no parámetro aprobado.

## 6. Ranking y operación

- Documentación del ranking externo y Merkle actualizada.
- El indexador no está alojado y `rankingApiUrl` sigue vacío.
- `finalize-merkle-season.js` sigue siendo manual y requiere autoridad administrativa.
- El worker autónomo con clave operativa separada, permisos limitados y revocables no está implementado.
- La ventana de revisión de 24 horas es operativa, no un mecanismo on-chain de challenge.

## 7. Validación y pendientes

- Una ejecución de CI anterior al último conjunto de correcciones detectó errores de pruebas. Las correcciones se han incorporado después, pero **no hay una ejecución verde asociada al último commit**. No fusionar hasta volver a ejecutar y revisar la CI.
- Falta prueba end-to-end real de World App/MiniKit.
- Falta alojar el indexador y automatizar el cierre Merkle con una clave operativa limitada.
- Falta implementar el gestor de liquidez y definir la contraparte CLY.
- Falta confirmar precio de parcela para Mainnet y precio del potenciador.
- Falta auditoría externa y validación de gas en World Chain Mainnet.
- No crear infraestructura paga ni desplegar Mainnet sin autorización expresa.

## 8. Seguridad

PR #26 permanece en draft. No se ha fusionado, no se ha desplegado esta candidata, no se han enviado transacciones desde ella y no se ha modificado el despliegue Sepolia existente.
