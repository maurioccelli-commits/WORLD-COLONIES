# Estado de desarrollo vigente

- Rama de preview: `demo/sepolia-rules-preview`.
- Rama candidata de implementación: `optimization/atomic-sales-merkle-ranking`.
- Red objetivo: exclusivamente World Chain. World Chain Sepolia es el entorno de pruebas; Mainnet permanece bloqueada.
- La arquitectura de premios vigente es `MerklePrizeVault` + indexador Merkle para hasta 100 ganadores.
- El cierre de premios exige quema de CLY igual a la puntuación final, en la misma transacción que entrega WLD.
- El ataque calcula su fuerza con el saldo CLY actual dividido entre avatares; no bloquea, reserva ni quema CLY. La defensa deriva del nivel y especialización de la parcela, sin reserva CLY.
- Temporadas: duración y precios seleccionados manualmente por el administrador; preventa configurable (3 días iniciales, 0–30), inicio de juego automático al finalizar preventa y ventas abiertas solo por aprobación.
- La producción empieza en el inicio de temporada, no durante preventa. Cada parcela tiene cooldown independiente de 3 horas.
- Reparto interno: 75% premios, 10% desarrollo directo, 5% liquidez dentro del 15% de desarrollo y operación, 10% creador. Comunicación pública: 75% / 25%.
- Las primeras temporadas usan una sola billetera EOA administradora. No se crea ni activa Safe.
- El orquestador cuenta con journal y recuperación limitada antes de comenzar el despliegue de módulos. Los fallos posteriores requieren reconciliación manual.
- Ningún cambio en esta rama implica merge, despliegue a blockchain o apertura de ventas.
