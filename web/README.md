# Cliente de desarrollo — WORLD COLONIES

Este directorio contiene la interfaz de la candidata de Mini App. El producto de producción está diseñado para ejecutarse exclusivamente dentro de World App sobre World Chain Mainnet (chain ID 480). La vista previa de Render sirve para revisar pantallas y navegación; no equivale a una Mini App jugable ni habilita operaciones reales.

Fuera de World App, el cliente principal muestra el aviso de disponibilidad exclusiva y no usa MetaMask, WalletConnect ni `window.ethereum`. World ID es opcional y no modifica reglas, saldos, producción, combate, ranking, elegibilidad ni premios.

## Estado de redes

- World Chain Sepolia (chain ID 4801) tiene un despliegue técnico previo de Season 1 con MockWLD y ventas detenidas.
- Esta candidata no modifica Sepolia y no despliega Mainnet.
- `web/config.js` mantiene las direcciones Mainnet sin configurar hasta que exista un despliegue autorizado.
- Las rutas `/sepolia.html` y `/sepolia-game.html` son demos separadas de solo lectura; no habilitan escrituras ni alteran la configuración principal.

## Navegación del jugador

- Mi colonia.
- Mis parcelas.
- Mis avatares.
- Mercado del token de temporada.
- Ranking.
- Reglas.

El panel de actividad on-chain está en administración, no en la pantalla principal del jugador. No hay pestaña principal separada de mapa de combate ni de ataque/defensa. El mapa global se abre como vista interna desde el botón de elegir parcela en Mis parcelas; los recursos y consumibles de combate están dentro de Mis parcelas.

## Funciones actuales de la interfaz

- Consultar WLD, saldo del token de temporada, puntuación histórica de ranking, temporada y estado de los módulos.
- Explorar las 18.000 parcelas y consultar propietario, nivel, especialización, producción pendiente y defensa efectiva.
- Comprar entre 1 y 100 parcelas en una operación agrupada desde Mis parcelas; el contrato elige internamente los IDs disponibles. La selección desde el mapa muestra una compra individual.
- Reclamar la producción de todas las parcelas en una sola transacción global, con intervalo de 3 horas. La interfaz muestra la próxima hora disponible y bloquea el botón durante Guerra total.
- Comprar avatares soulbound.
- Atacar en fases 2 y 3, con un intento por avatar y ronda fija de seis horas. El saldo del token de temporada en la wallet se divide entre los avatares; no se bloquea ni se quema al atacar.
- Comprar y activar escudos y potenciadores desde `CombatConsumables`. Los precios se configuran por temporada y la interfaz muestra los valores publicados y verificados on-chain.
- Usar el potenciador para sumar 25 puntos porcentuales a un ataque.
- Mejorar parcelas hasta nivel 10; la especialización se elige al pasar de nivel 1 a 2.
- Ver el ranking LIVE desde el API externo del indexador cuando `rankingApiUrl` esté configurado. El ranking final se fija con la raíz Merkle; `RankingEngine` no es la fuente autoritativa del ranking final.
- Ver el feed de ataques confirmados mediante eventos `AttackResolved`. Muestra direcciones públicas, parcela y cantidad robada; los ataques sin botín aparecen como fallidos.

## Configuración de contratos

`web/config.js` mantiene la configuración de chain ID 480 y direcciones de producción sin completar. Deben configurarse direcciones verificadas antes de habilitar el cliente:

- `contracts`: SeasonManager, SeasonalLandNFT, SeasonalLandSale, MerklePrizeVault, CombatAvatarNFT y CombatAvatarSale.
- `seasonContracts[seasonId]`: SeasonToken, ProductionEngine, LandProgression, CombatEngine, CombatConsumables, SeasonEventEngine y demás módulos de temporada.
- `rankingApiUrl`: API de ranking externo; actualmente no alojada.
- `seasonTokenPoolUrl(s)`: enlace al pool aprobado, cuando exista y esté financiado.

No incluir claves privadas, frases semilla ni secretos en la configuración web.

## Escrituras World App / MiniKit

Las escrituras de jugador se envían mediante el adaptador de transacciones de World App. Las compras agrupadas y consumibles requieren una operación atómica de aprobación + compra. `WC_WORLD_APP_BATCH_READY=false` permanece desactivado hasta validar el flujo real en un dispositivo World App, incluyendo atomicidad, recuperación y gas.

Las operaciones de un solo contrato (reclamos, ataques, mejoras, activación de escudos y claims) también requieren prueba end-to-end antes de abrir operaciones Mainnet. La existencia del adaptador no equivale a una prueba real en dispositivo ni garantiza patrocinio de gas.

## Administración

- Los contratos del juego pertenecen a la EOA administradora aprobada (`0xB893...96f8`). La Safe independiente (`0x9980305c44450fC469b307640F6861eCE6Ec2cA2`) se valida por separado y no debe configurarse como `SeasonManager.owner()`; el panel exige la EOA propietaria para las operaciones administrativas del juego.
- El panel de administración ejecuta comprobaciones reales de RPC, temporada, parcelas, avatares, producción, combate, consumibles, ranking y premios.
- El módulo de consumibles usa el ID 9 de SeasonManager y verifica vínculos entre SeasonManager, CombatEngine, CombatConsumables, temporada y NFT de parcelas.
- Las concesiones de parcelas y avatares se hacen mediante `AdminAssetController`, con verificación de PlayerRegistry y niveles 1–10.
- El feed on-chain está disponible para administración.
- El Lifecycle Keeper cierra producción; el publicador Merkle reconstruye y publica la raíz automáticamente con una clave separada y permiso revocable por temporada. Ambos workflows permanecen deshabilitados hasta su configuración y autorización explícitas. El auditor independiente es read-only. Las tres verificaciones y la activación de claims siguen siendo acciones manuales exclusivas del owner.

## Organización del código

Los scripts se mantienen separados por responsabilidad: configuración, núcleo, temporadas, tokens, billetera, parcelas, producción, avatares, combate, ranking, premios, sincronización pública y globo. La validación de módulos se ejecuta desde `contracts/` con:

```bash
npm run test:web
```

La validación completa también requiere compilación Solidity y pruebas Hardhat. La CI del último commit debe estar verde antes de fusionar.

## Demo separada de Sepolia

- `/sepolia.html` y `/sepolia-game.html` son rutas separadas que usan MetaMask en World Chain Sepolia (4801).
- Permanecen estrictamente en solo lectura.
- No se importan desde el cliente principal, no habilitan compras, reclamos, ataques, mejoras ni acciones administrativas.
- No modifican `web/config.js`, MiniKit ni los contratos desplegados.
