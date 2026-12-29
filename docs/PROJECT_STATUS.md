# Estado actual del proyecto

- WORLD COLONIES se desarrolla exclusivamente para World Chain. Sepolia es el entorno de pruebas; Mainnet sigue bloqueada.
- La rama `demo/sepolia-rules-preview` contiene la preview de reglas y UI. La candidata principal es `optimization/atomic-sales-merkle-ranking`.
- El juego tiene 18.000 parcelas (16.500 para venta y 1.500 reservadas para premios especiales); parcelas y avatares son soulbound.
- La duración de temporada y los cuatro precios WLD son decisiones manuales del administrador. La preventa tiene valor inicial configurable de 3 días (0–30), no produce ni genera score y termina automáticamente por timestamp. Las ventas requieren aprobación separada.
- Producción: empieza al inicio de temporada; cooldown independiente de 3 horas por parcela.
- Combate: saldo CLY actual dividido entre avatares, sin bloqueo/reserva/quema por atacar; defensa automática por nivel y especialización, sin reservas CLY.
- Score: solo claims efectivos de producción y robos válidos. CLY comprado o recibido no genera elegibilidad.
- Premios: indexador externo y `MerklePrizeVault`, hasta 100 ganadores. Cobro WLD exige quemar CLY igual al score final en la misma transacción; revisión Merkle de 24 horas y ventana de cobro de 30 días.
- Reparto interno: 75% premios, 10% desarrollo directo, 5% liquidez (incluido dentro del 15% de desarrollo y operación), 10% creador. Presentación pública: 75% / 25%, sin desglosar al creador.
- La tesorería acumula el 5% de WLD destinado a liquidez; añadir liquidez al pool es una operación separada y no se presenta como automática.
- Las primeras temporadas usan una única billetera EOA administradora. No se crea ni se activa Safe en esta etapa.
- El orquestador prepara temporadas y módulos con journal. La recuperación tras iniciar un despliegue parcial requiere reconciliación manual; no hay reintento a ciegas.
- Los cambios de esta rama no implican merge, despliegue de contratos, transacciones reales ni apertura de ventas.
