# Sistema de avatares — WORLD COLONIES

## 1. NFT y propiedad

- Cada temporada tiene su propia colección de avatares de combate.
- Los avatares son NFT soulbound: no se pueden transferir, vender, regalar, aprobar, quemar ni reasignar.
- La acuñación se realiza directamente a la wallet compradora en la misma transacción de pago.
- Un jugador puede comprar varios avatares durante la temporada. Cada avatar adicional incrementa la capacidad de ataques por ronda.
- La ronda de seis horas es el período de combate, no una frecuencia de recompra del avatar.

## 2. Precio y venta

- Precio predeterminado de testnet: 2,50 WLD por avatar. Mainnet exige configurar `COMBAT_AVATAR_PRICE_WLD` explícitamente; el precio queda inmutable en cada contrato de venta.
- La venta de avatares se abre automáticamente al comienzo de la fase 2 según el reloj on-chain de SeasonManager; no requiere una transacción de apertura ni intervención del administrador. El administrador puede pausar, deshabilitar o reanudar el módulo AvatarSales.
- La venta usa WLD oficial configurado para la temporada.
- El reparto contractual de ventas es 75% al pozo de premios, 10% desarrollo directo, 5% liquidez dentro del 15% de desarrollo y operación y 10% creador.
- La compra por cantidad es atómica: pago, reparto y acuñación se revierten juntos si falla alguna etapa.

## 3. Capacidad de combate

- Cada avatar habilita un intento por ronda fija de seis horas.
- Rondas argentinas: 22:00, 04:00, 10:00 y 16:00 (UTC−3).
- La wallet puede ejecutar tantos intentos por ronda como avatares tenga.
- La misma wallet no puede atacar la misma parcela más de una vez durante la misma ronda.
- El jugador no necesita poseer parcelas para atacar.

## 4. Fuerza

El saldo CLY disponible de la wallet se divide equitativamente entre todos sus avatares. No hay una reserva ofensiva explícita ni un bloqueo de CLY. Los tokens comprados/transferidos pueden aportar fuerza, pero no generan elegibilidad para el ranking.

Umbrales por avatar: 12,5 CLY = 10%; 25 = 20%; 50 = 30%; 100 = 40%; 200 = 50%; 400 = 60%; 800 = 70%; 1.600 = 80%; 3.200 = 90%; 6.400 = 100%.

El potenciador suma 25 puntos porcentuales fijos, hasta 125%. Su precio lo elige manualmente el administrador para cada temporada.

## 5. Estado de implementación

- `CombatAvatarNFT` y `CombatAvatarSale` están incluidos en la candidata.
- La interfaz muestra la cantidad de avatares y calcula la fuerza por avatar.
- La venta de avatares queda programada al registrar el NFT de la temporada y se abre automáticamente en fase 2 si el módulo no está pausado.
- No se ha desplegado esta candidata en Mainnet.
