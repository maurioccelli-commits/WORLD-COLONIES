# Estado vigente de implementación — WORLD COLONIES

Este documento reemplaza el registro histórico de cambios. **No usar versiones, reglas o decisiones antiguas como especificación.** Las reglas vigentes se mantienen aquí y en las especificaciones de jugador, combate, temporadas y premios enlazadas al final.

## Reglas de producto vigentes

- Red objetivo única: **World Chain**. Sepolia es el entorno de prueba; Mainnet permanece bloqueada hasta autorización explícita.
- Cada temporada tiene duración elegida manualmente por el administrador. No existe duración predeterminada. Las tres fases tienen la misma duración.
- La preventa de parcelas es independiente del reloj de juego: valor inicial configurable de 3 días, rango 0–30. Al terminar, la temporada empieza automáticamente por timestamp. Las ventas solo se abren con aprobación administrativa separada.
- Las parcelas compradas durante preventa no producen CLY ni generan puntos antes del inicio de temporada. El primer cooldown de producción comienza en `seasonStartTime`; después, cada parcela tiene cooldown propio de 3 horas.
- Hay 18.000 parcelas: 1–16.500 para venta y 16.501–18.000 reservadas para premios especiales. Parcelas y avatares son NFT soulbound y no transferibles.
- Precios de parcelas, avatares, escudos y potenciadores: decisión manual del administrador para cada temporada. El sistema debe detenerse si falta un valor; no debe insertar precios predeterminados.
- Reparto interno de ventas: 75% premios, 10% desarrollo directo, 5% liquidez y 10% creador. El 5% de liquidez forma parte del 15% total de desarrollo y operación. Presentación pública: 75% premios / 25% desarrollo y operación, sin desglosar el 10% del creador.
- El 5% de liquidez se acumula en su tesorería. La aportación emparejada de CLY y la creación del pool son operaciones administrativas separadas; no presentar la recaudación como liquidez ya añadida.
- Fuerza de ataque: saldo CLY actual de la wallet dividido equitativamente entre los avatares. Atacar no bloquea, reserva ni quema CLY. La fuerza ya registrada no cambia retroactivamente.
- Defensa: deriva del nivel y la especialización de la parcela. No existe reserva defensiva ni defensa basada en CLY bloqueado.
- El combate usa rondas globales fijas de seis horas. No utiliza VRF, oráculos ni aleatoriedad paga.
- La puntuación elegible procede de producción efectivamente reclamada y robos válidos. Comprar o recibir CLY no crea puntuación.
- El ranking final tiene hasta 100 ganadores y se calcula mediante indexador externo con raíz Merkle. Para cobrar WLD, el ganador debe quemar en la misma transacción CLY exactamente igual a su puntuación final; quema y pago son atómicos. Hay 24 horas de revisión de raíz y 30 días de ventana de cobro.
- No hay temporadas solapadas. El cierre liquida producción, publica el ranking y finaliza premios antes de permitir abrir la siguiente temporada.

## Arquitectura actual

- Contratos persistentes: `SeasonManager`, `MerklePrizeVault`, `PlayerRegistry` e infraestructura compartida.
- `SeasonManager.createSeason` crea el `SeasonToken` de esa temporada.
- Preparación por temporada: 11 módulos, incluyendo NFT de parcelas y avatares, ventas, ranking, producción, progresión, eventos, combate, consumibles y controlador administrativo.
- El orquestador prepara y verifica contratos, vinculaciones, autorizaciones, calendario y journal. No decide precios ni duración, no abre ventas y no despliega a Mainnet.
- El finalizador actual usa exclusivamente `MerklePrizeVault`, requiere una temporada explícita y confirmación administrativa. Está limitado a World Chain Sepolia en esta etapa.

## Administración y despliegue

- Las primeras temporadas de prueba usan una única billetera EOA administradora. No se crea ni se activa una Safe en esta etapa.
- Los workflows de CI pueden compilar, probar y simular forks; una simulación local no es un despliegue público.
- La recuperación automática del orquestador cubre la temporada creada antes de comenzar el despliegue de módulos. Si el despliegue parcial ya empezó y falla, se detiene para reconciliación manual; no vuelve a desplegar a ciegas.
- No se ha autorizado merge, despliegue de contratos a blockchain ni apertura de ventas por el mero hecho de actualizar esta rama.

## Especificaciones vigentes

- [Reglas para jugadores](PLAYER_RULES.md)
- [Reglas de combate](COMBAT_RULES.md)
- [Especificación de temporadas](SEASONAL_GAMEPLAY_SPEC.md)
- [Pozo de premios y ranking](PRIZE_POOL_AND_RANKING.md)
- [Operación y lanzamiento de temporadas](season-launch-and-automation.md)
- [Orquestador de temporadas](../contracts/SEASON_ORCHESTRATOR.md)
