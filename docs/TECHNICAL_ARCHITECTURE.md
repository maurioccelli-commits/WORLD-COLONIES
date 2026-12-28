# Arquitectura técnica — WORLD COLONIES

Este documento describe la arquitectura de la candidata actual. Para las reglas exactas, consultar `SEASONAL_GAMEPLAY_SPEC.md`; para el estado de despliegue, `PROJECT_STATUS.md`.

## 1. Plataforma

- EVM sobre World Chain; objetivo de producción: chain ID 480 y World App Mini App.
- World Chain Sepolia (4801) se utiliza solo para verificación técnica. Esta rama no modifica ese despliegue.
- Solidity y Hardhat para contratos y pruebas.
- Mini App web estática, con MiniKit como única vía de firma en el cliente principal.
- World ID opcional, sin efecto en economía ni elegibilidad.

## 2. Arquitectura on-chain

### Núcleo de temporada

- `SeasonManager`: temporadas, fases, módulos y permisos.
- `SeasonToken`: ERC-20 de temporada y ledger de elegibilidad.
- `SeasonalLandNFT` / `SeasonalLandSale`: parcelas soulbound y ventas agrupadas atómicas.
- `CombatAvatarNFT` / `CombatAvatarSale`: avatares soulbound.
- `LandProgression`: niveles 1–10, especializaciones y defensa automática.
- `ProductionEngine`: producción por parcela, reclamo global cada 3 horas y liquidación exacta al cierre.
- `SeasonEventEngine`: multiplicadores configurados antes del inicio y congelados al comenzar.

### Combate y consumibles

- `CombatEngine`: rondas fijas de seis horas, intentos por avatar, límite de un objetivo por jugador/ronda, fuerza derivada del saldo de wallet y robo determinista.
- El CLY no se reserva ni se quema por atacar; se divide por la cantidad de avatares.
- La defensa se calcula por nivel y especialización; no hay reserva defensiva.
- `CombatConsumables`: escudos de tres horas y potenciadores de +25 puntos porcentuales. Se vincula al mismo `SeasonManager`, `CombatEngine`, `seasonId` y NFT de parcelas.
- El módulo `Consumables` es el módulo 9 de `SeasonManager`.

### Premios y ranking

- `MerklePrizeVault`: depósitos WLD, raíz Merkle, claims individuales y barrido de premios vencidos.
- `RankingEngine` puede existir como componente legacy/compatibilidad, pero no es la fuente autoritativa del ranking final.
- El indexador externo reconstruye el ranking en el bloque snapshot usando `rankingScoreOf`, métricas de desempate y `purchasedLandCountOf`. La puntuación histórica on-chain es la fuente de verdad.
- La hoja Merkle liga temporada, bloque, wallet, puntuación histórica, posición e importe.
- Para cobrar, el ganador debe poseer una parcela comprada en esa temporada y quemar CLY igual a su puntuación final; no necesita conservar los tokens del snapshot.
- La quema y el pago WLD son atómicos. La revisión de 24 horas es operativa, no un mecanismo de challenge on-chain.

## 3. Flujos atómicos

### Compra agrupada de parcelas

El contrato selecciona internamente los IDs disponibles, cobra el total, distribuye WLD y acuña todos los NFT en una sola transacción atómica. No recibe listas de IDs desde el navegador ni utiliza VRF. Contrato y cliente admiten de 1 a 100 parcelas por operación.

### Reclamo de producción

Una sola llamada liquida todas las parcelas de la wallet. Intervalo de 3 horas; el primer reclamo se habilita 3 horas después de acuñar la primera parcela. Se bloquea durante Guerra total. Solo el saldo no reclamado que permanece en la parcela puede ser robado.

### Ataque

El contrato calcula la fuerza por avatar desde el saldo de wallet dividido entre avatares, verifica ronda y objetivo, liquida producción pendiente, aplica la fórmula de robo y actualiza saldos/elegibilidad atómicamente.

### Consumibles

La compra cobra WLD, aplica el reparto BPS inmutable configurado para esa temporada y acredita inventario en la misma transacción. La activación de escudo verifica propiedad, ventana de temporada y máximo de dos usos diarios por parcela. El potenciador se consume al ejecutar un ataque.

### Claim de premio

El contrato verifica prueba Merkle, puntuación histórica on-chain, parcela comprada y estado de claim; quema CLY equivalente a la puntuación y transfiere WLD en la misma transacción.

## 4. Reparto de ventas y mercado

Parcelas, avatares y consumibles distribuyen 72,5% al pozo de premios, 12,5% a desarrollo/operación, 10% al creador y 5% a liquidez. Los cuatro destinos son fijos y el contrato de consumibles rechaza cualquier reparto alternativo.

El 5% WLD puede acumularse o enviarse a una tesorería configurada. No hay todavía un gestor que cree el pool Uniswap y aporte automáticamente CLY como contraparte. La elección de fee tier, rango, capital y fuente de CLY sigue pendiente.

## 5. Cliente Mini App

- Navegación: Mi colonia, Mis parcelas, Mis avatares, Mercado, Ranking y Reglas.
- El panel de actividad on-chain se muestra en administración, no en la vista principal del jugador.
- La interfaz lee producción pendiente, defensa, estado de ataques, inventario de consumibles y precios desde contratos.
- El cliente principal solo conecta dentro de World App en chain ID 480.
- Compras agrupadas y consumibles permanecen deshabilitados hasta validar el lote atómico con MiniKit en dispositivo real (`WC_WORLD_APP_BATCH_READY=false`).
- Ranking LIVE depende de `rankingApiUrl`; el indexador no está alojado.

## 6. Operación y seguridad

- El owner actual es una cuenta individual; no hay Safe 2-de-3 configurada.
- La creación de temporada y parámetros iniciales son operaciones administrativas.
- El script y workflow del worker Merkle están implementados. Permanecen desactivados hasta que se configure explícitamente la variable de habilitación, la clave operativa separada, la red y el permiso limitado/revocable por temporada.
- La pausa de módulos de juego no pausa transferencias ERC-20 ni swaps DEX externos.
- No hay auditoría externa.
- No desplegar Mainnet ni crear infraestructura paga sin autorización explícita.

## 7. Estado de la candidata

- PR #26 sigue en draft.
- World Chain Sepolia tiene un despliegue técnico anterior con MockWLD y ventas detenidas; esta rama no lo modifica.
- No hay despliegue Mainnet ni pool Uniswap financiado.
- No hay CI verde asociada al último commit. No fusionar hasta ejecutar y revisar la CI actual.
- Falta prueba end-to-end real de World App/MiniKit, indexador alojado, automatización del cierre Merkle, gestor de liquidez, confirmación de precios y auditoría externa.
