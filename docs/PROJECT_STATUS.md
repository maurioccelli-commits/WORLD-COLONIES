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
- Temporadas con duración elegida manualmente por el administrador, divididas en tres fases iguales: Producción; Producción y ataques; Guerra total.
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

- El reparto de parcelas, avatares y consumibles es 72,5/12,5/10/5. CombatConsumables recibe cuatro BPS inmutables y exige que sumen 10.000.
- El 5% de WLD puede acumularse en los contratos o enviarse a una tesorería configurada.
- No existe todavía un gestor que cree el pool Uniswap y aporte automáticamente la contraparte CLY. La fuente CLY está definida: tesorería del proyecto. Siguen pendientes fee tier, rango, capital y política de gestión.
- Precio de parcela confirmado: 1 WLD; los scripts usan 1 WLD por defecto en testnet y exigen valor explícito en Mainnet.
- Precio de avatar predeterminado: 2,50 WLD.
- Precio de escudo: 0,05 WLD.
- Precio de potenciador: 0,05 WLD.
- Precio inicial hipotético de CLY: 0,001 WLD; escenario de análisis, no parámetro aprobado.

## 6. Ranking y operación

- Documentación del ranking externo y Merkle actualizada.
- El indexador no está alojado y `rankingApiUrl` sigue vacío.
- `finalize-merkle-season.js` recorre todas las temporadas configuradas y resuelve los módulos desde SeasonManager; puede publicar la raíz con la wallet administradora o una wallet autorizada por temporada.
- El worker de GitHub Actions está implementado y desactivado por defecto. La wallet operativa solo puede publicar la raíz de las temporadas autorizadas; el administrador puede revocar el permiso y cancelar una raíz no finalizada.
- La ventana de revisión de 24 horas es operativa, no un mecanismo on-chain de challenge.

## 7. Validación y pendientes

- CI completada correctamente en los tres workflows para el head de código `31df19a4223e87bc24f9f68b81d8806ccaef1284`: compilación y pruebas de contratos, Devnet, Contracts CI, ranking-stress, simulaciones en forks locales de World Chain Mainnet/Sepolia y verificación Sepolia de solo lectura. El commit posterior solo actualizó este estado.
- Falta prueba end-to-end real de World App/MiniKit.
- Falta alojar el indexador y configurar `rankingApiUrl`. El worker Merkle y el workflow están incorporados; la publicación usa un permiso limitado y revocable por temporada. Falta configurar la wallet, autorizarla en cada temporada y activar explícitamente el workflow.
- Falta implementar el gestor de liquidez AMM; la contraparte CLY saldrá de la tesorería del proyecto.
- La simulación de despliegue en fork Mainnet estimó 45 transacciones y 0,000046978200394695 ETH en tarifas al snapshot del 28-12-2026; no incluye el gestor/pool AMM ni operaciones futuras. Repetir con parámetros y tarifas del día de despliegue y completar revisión interna final; no se contratará auditoría externa paga.
- No crear infraestructura paga ni desplegar Mainnet sin autorización expresa.

## 8. Seguridad

PR #26 permanece en draft. No se ha fusionado, no se ha desplegado esta candidata, no se han enviado transacciones desde ella y no se ha modificado el despliegue Sepolia existente.
