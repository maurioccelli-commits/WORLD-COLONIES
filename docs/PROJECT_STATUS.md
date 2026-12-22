# Estado del proyecto

Fecha de inicialización: 2026-12-22

## Estado verificado del repositorio

- Repositorio: `maurioccelli-commits/WORLD-COLONIES`
- Visibilidad: privado
- Rama principal: `main`
- Estado inicial observado: vacío (sin archivos ni código previo).
- Por lo tanto, no había código fuente, contratos ni pruebas que pudieran trasladarse desde este repositorio al momento de la primera inspección.

## Requisitos recuperados

1. Juego Web3 inspirado en el estilo de juegos de desarrollo territorial como PlayColony.
2. World Chain como red de ejecución.
3. Compra de tierras exclusivamente con WLD.
4. Cada parcela representa propiedad digital transferible mediante NFT.
5. CLY es la moneda interna para el resto de las operaciones del juego.
6. Edificios y mejoras generan/procesan recursos.
7. Inventario de recursos y producción acumulada verificable on-chain.
8. Interfaz web adaptable a móviles y escritorio.
9. Primera versión jugable de principio a fin.
10. Mercado entre jugadores, comercio avanzado y temporadas quedan fuera del primer alcance salvo decisión posterior.

## No confirmado / pendiente de definición

- Dirección y estándar exactos del token WLD en World Chain.
- Suministro, decimales, emisión, distribución y utilidad exacta de CLY.
- Precio de las parcelas y curva de precios.
- Cantidad, tipos, límites y dimensiones de parcelas.
- Catálogo de edificios, costes, tiempos y tasas de producción.
- Modelo de recursos: inventario on-chain como registros internos o tokens separados.
- Reglas de transferencia, bloqueo y uso de parcelas.
- Si la producción se calcula al reclamar (por tiempo transcurrido) o mediante otra mecánica.
- Política de actualización de contratos y permisos administrativos.
- Modelo de monetización adicional, si lo hubiera.

## Próximas etapas

### Etapa 1 — Especificación
Cerrar las reglas económicas y el modelo de datos sin inventar parámetros.

### Etapa 2 — Contratos
Implementar y probar NFT de parcelas, pago WLD, CLY, edificios, inventario y producción.

### Etapa 3 — Testnet
Desplegar en World Chain Sepolia, conectar una billetera y probar el ciclo completo con activos de prueba.

### Etapa 4 — Cliente
Construir interfaz de juego para móvil y escritorio conectada a los contratos.

### Etapa 5 — Lanzamiento
Auditoría/revisión independiente, verificación de direcciones y despliegue Mainnet solo después de superar los criterios de aceptación.
