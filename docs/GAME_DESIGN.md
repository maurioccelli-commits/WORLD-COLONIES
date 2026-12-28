# Diseño de juego — WORLD COLONIES

## Fantasía central

Los jugadores compran parcelas soulbound, desarrollan su producción, obtienen CLY, adquieren avatares y compiten por producción pendiente de otras parcelas. El ranking final convierte el rendimiento de la temporada en premios WLD.

## Temporadas

- Token y contratos propios por temporada.
- Duración configurable (15 días por defecto), tres fases iguales: Producción; Producción y ataques; Guerra total.
- No hay temporadas superpuestas.
- Ventas de parcelas durante toda la temporada; avatares desde fase 2 mediante apertura explícita del owner.

## Parcelas y producción

- 18.000 parcelas: 16.500 en venta y 1.500 reservadas para premios especiales.
- Parcelas y avatares NFT soulbound.
- Niveles 1–10, producción base de 1 a 512 CLY/h, duplicando cada nivel.
- Minería hasta +25% de producción y especialización defensiva hasta +10% de defensa.
- Mejora común L1→L10 cuesta 5.110 CLY en total; parcelas especializadas pagan 25% adicional por mejora.
- El jugador reclama todas sus parcelas en una transacción global cada 3 horas.
- Solo la producción pendiente sin reclamar puede ser robada.

## Combate

- Rondas argentinas fijas de seis horas: 22:00, 04:00, 10:00 y 16:00.
- Un intento por avatar por ronda; un mismo jugador no repite objetivo en esa ronda.
- La fuerza se calcula dividiendo el saldo CLY de wallet entre los avatares; no hay reservas ofensivas ni defensivas.
- Defensa automática por nivel y especialización; no consume CLY.
- Botín determinista: `R = P × 0,50 × ((A − D) / A)` cuando A>D; en otro caso cero.
- Escudo: 0,05 WLD, 3 horas, dos usos diarios por parcela.
- Potenciador: +25 puntos porcentuales, precio predeterminado0,15 WLD provisional.

## Elegibilidad y premios

- Producción reclamada y robos válidos acreditan elegibilidad.
- Compras y transferencias entrantes no crean elegibilidad.
- Gastar, vender o transferir saldo elegible consume elegibilidad.
- Ranking final externo con raíz Merkle.
- El ganador debe conservar el saldo elegible exacto del snapshot; el contrato lo quema y paga WLD en la misma transacción.
- Top 30 con porcentajes definidos en `PRIZE_POOL_AND_RANKING.md`; reclamos por 30 días desde el cierre.

## Economía

Ventas de parcelas y avatares: 72,5% premios, 12,5% desarrollo/operación, 10% creador y 5% liquidez. El reparto de consumibles es independiente y aún no está aprobado. La reserva de liquidez en WLD no crea por sí sola el pool ni aporta la contraparte CLY.

## Identidad

World ID es opcional y solo verifica humanidad. No otorga ventajas competitivas ni modifica elegibilidad o premios.
