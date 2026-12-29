# Arquitectura vigente de WORLD COLONIES

Este documento describe la arquitectura actual. No conservar ni reintroducir implementaciones históricas de reservas CLY, premios por 30 puestos, reparto económico anterior o temporadas con valores predeterminados.

## Componentes persistentes

- `SeasonManager`: calendario no solapado, parámetros administrativos explícitos, fases, estados de módulos y aperturas de venta con aprobación.
- `MerklePrizeVault`: custodia y contabilización del pozo WLD por temporada, revisión de raíz Merkle, reclamación individual y quema atómica de CLY igual al score final.
- `PlayerRegistry`: registro permanente de jugadores.
- WLD y el resto de infraestructura compartida.

## Componentes de temporada

`SeasonManager.createSeason` crea el `SeasonToken`. El orquestador despliega y vincula los módulos de temporada: NFT de parcelas, NFT de avatares, ventas, motor de ranking/score, producción, progresión, eventos, combate, consumibles y controlador administrativo.

La temporada tiene 18.000 parcelas: 16.500 disponibles para venta y 1.500 reservadas para premios especiales. Los NFT de parcelas y avatares son soulbound.

## Calendario y producción

La duración de temporada y los precios son decisiones explícitas del administrador. No hay defaults económicos ni de duración. La preventa tiene un valor inicial configurable de 3 días (rango 0–30), separado del juego. La transición de preventa a temporada es automática por timestamp; abrir ventas requiere aprobación administrativa.

Las parcelas acuñadas durante preventa no producen ni puntúan antes de `seasonStartTime`. El cooldown inicial se cuenta desde ese inicio; luego es independiente de 3 horas por parcela.

## Combate y score

El ataque usa el saldo CLY actual de la wallet dividido entre sus avatares. No se bloquea, reserva ni quema CLY por atacar. La defensa depende del nivel y especialización de cada parcela, sin reservas de CLY. Las rondas son globales de seis horas y no usan VRF.

Solo claims efectivos de producción y robos válidos generan puntuación elegible. Los tokens comprados o recibidos no generan score.

## Premios

El ranking externo produce hasta 100 posiciones y publica una raíz Merkle en `MerklePrizeVault`. Tras 24 horas de revisión, el cierre permite reclamaciones individuales. Cada ganador debe quemar CLY exactamente igual a su score final en la misma transacción que paga WLD. La ventana de cobro es de 30 días.

## Reparto de ventas

Reparto interno: 75% premios, 10% desarrollo directo, 5% liquidez y 10% creador. El 5% de liquidez está incluido dentro del 15% total de desarrollo y operación. Presentación pública: 75% premios / 25% desarrollo y operación, sin desglosar al creador. La tesorería de liquidez acumula WLD; añadir liquidez al pool requiere una operación separada.

## Límites operativos

Las primeras temporadas de prueba usan una billetera administradora EOA. El orquestador no decide parámetros económicos, no abre ventas y no despliega Mainnet. Si el despliegue parcial de módulos falla, se detiene y requiere reconciliación manual; no reintenta a ciegas.
