# WORLD COLONIES — registro de continuidad

Última actualización: 2026-12-31 (UTC-03:00)  
Repositorio: maurioccelli-commits/WORLD-COLONIES  
PR de integración: [#29](https://github.com/maurioccelli-commits/WORLD-COLONIES/pull/29)  
Rama: `mainnet-season-readiness`

## Estado actual

- HEAD validado antes de esta actualización documental: `548d96c3efc3fd6430ad62caaf479f477aa2687f`.
- PR #29 está abierto y todavía no está fusionado.
- No se han enviado transacciones desde esta candidata ni se ha modificado el despliegue Sepolia existente.
- No hay despliegue WORLD COLONIES en World Chain Mainnet.
- La rama está preparada para completar la revisión e integración de código; no debe confundirse con una versión productiva lista para abrir ventas.

## CI y pruebas aprobadas para ese HEAD

- Contracts CI: success.
- Devnet CI: success.
- World Colonies contracts: success.
- World Colonies preview checks: success.
- Compilación Solidity, pruebas unitarias, ranking stress, indexador/Merkle, validación JS, diario persistente de compras, scripts de despliegue, lotes de gas, Safe batches, tipos de owner EOA/Safe/Smart Account y wiring de finalización Sepolia: success.
- Simulación de despliegue World Chain Mainnet en fork local y validación de su informe: success.
- Benchmark de 1.000 parcelas en fork local Mainnet: success; 10 jugadores, 100 parcelas por jugador, 1.000 parcelas compradas, 10 lotes de finalización de producción de 100 y 10 claims de premios.
- Benchmark de 100 jugadores: success.
- Benchmark de 1.000 jugadores: success en EVM local; no es una medición de tarifas ni una simulación de fork World Chain.
- Simulación de despliegue World Chain Sepolia: success.
- Verificación read-only de la integración Sepolia existente: success.
- Los informes y lockfiles están guardados como artefactos de GitHub Actions.

## Límites de lo que demuestran las pruebas

- Los forks y la EVM local no transmiten transacciones a redes públicas.
- El benchmark de 1.000 parcelas no cubre una carga masiva de ataques, mejoras y consumibles; los escenarios de 1.000 jugadores son una prueba separada en EVM local.
- Los benchmarks no sustituyen una prueba de compra/aprobación real con World App/MiniKit.
- `web/config.js` mantiene las direcciones Mainnet sin configurar; no existe despliegue Mainnet que la Mini App pueda consultar.
- El indexador no está alojado y `rankingApiUrl` sigue vacío.
- El worker Merkle permanece desactivado hasta configurar y autorizar una wallet operativa separada.
- El flag `WC_WORLD_APP_BATCH_READY` debe permanecer desactivado hasta validar en dispositivo real la compra agrupada.
- `web/sepolia-game.html` / `web/sepolia-game-config.js` corresponden a un cliente legado del despliegue anterior y contienen flujos/reglas antiguos; no son una UI de prueba válida para esta candidata.
- `.github/workflows/deploy-worldchain-sepolia.yml` está fijado a la revisión antigua `1b6dac455d2acde53f47447062fcc55a42da95ec`; no despliega el HEAD de PR #29.

## Condiciones antes de una prueba pública en World App

1. Preparar un workflow de despliegue Sepolia específico para el HEAD aprobado, con confirmación manual, verificación de wallet, token de prueba y chain ID 4801.
2. Desplegar una nueva instancia de contratos en Sepolia sin reutilizar el SeasonManager anterior ni sus contratos incompatibles.
3. Actualizar `sepolia-game-config.js` o crear un cliente de prueba compatible con los contratos actuales; no apuntar la Mini App Mainnet a direcciones de testnet.
4. Ejecutar pruebas reales de conexión, autorización administrativa, aprobación WLD, compra agrupada, producción, combate, consumibles y claims.
5. Desplegar y probar el indexador/API antes de abrir una temporada que dependa del ranking externo.
6. Mantener ventas detenidas hasta aprobar los parámetros de temporada, destinos de tesorería y checklist administrativo.

## Seguridad y alcance

- No desplegar en Mainnet, abrir ventas, sembrar liquidez ni enviar fondos sin autorización expresa.
- No compartir claves privadas ni secretos en el repositorio.
- No contratar auditoría externa paga; mantener la revisión interna de permisos, invariantes y pruebas.
- La fusión del código no implica que los parámetros económicos, el capital/cap de liquidez ni el lanzamiento estén aprobados.

Los registros de desarrollo anteriores se conservan en `docs/IMPLEMENTATION_PROGRESS.md` como historial; no prevalecen sobre esta continuidad ni sobre las reglas canónicas.
