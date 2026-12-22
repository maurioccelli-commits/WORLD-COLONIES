# Arquitectura técnica propuesta

Este documento registra una propuesta inicial, no una implementación ya existente.

## Red y contratos

- Red objetivo: World Chain (EVM).
- Entorno de pruebas: World Chain Sepolia.
- Lenguaje: Solidity.
- Framework de contratos y pruebas: Foundry.
- Bibliotecas: OpenZeppelin, fijando versiones auditables.
- Estándares a evaluar:
  - ERC-721 para parcelas.
  - ERC-20 para CLY.
  - Inventario como estado interno del juego inicialmente, salvo que el diseño requiera activos transferibles.
- Pago de tierras: transferencia de WLD verificado en World Chain; dirección y decimales deben confirmarse con fuentes oficiales.

## Contratos candidatos

1. `LandNFT`: emisión y propiedad de parcelas.
2. `LandSale`: precios, disponibilidad y cobro WLD.
3. `GameToken`: token CLY y política de emisión.
4. `GameCore`: edificios, niveles, recursos, inventario y producción.
5. `GameConfig` (opcional): parámetros del juego con cambios transparentes y límites.

La separación final se decidirá para minimizar complejidad, coste de gas y riesgos de autorización.

## Producción

Modelo a evaluar para la primera versión:
- Guardar último instante de cálculo/claim y parámetros de producción.
- Calcular producción pendiente usando tiempo de bloque y estado del edificio.
- Actualizar el checkpoint al reclamar o ejecutar una acción que consuma producción.
- Aplicar límites de almacenamiento y reglas de capacidad.
- Evitar doble reclamación y cambios retroactivos de tasas.

No asumir tasas, intervalos ni límites hasta que se apruebe el balance económico.

## Frontend

- Aplicación web TypeScript.
- Framework propuesto: Next.js.
- Interacción EVM mediante viem y wagmi.
- Conexión con billeteras compatibles con World Chain.
- Diseño responsive para Android y escritorio.
- Lectura de eventos y estado on-chain; cualquier caché/backend será auxiliar y reconstruible.

## Backend

La primera versión debe evitar un backend custodial para las operaciones críticas. Un servicio auxiliar puede indexar eventos, servir metadatos y mejorar rendimiento, pero no puede ser fuente de verdad para propiedad, saldos o producción.

## Seguridad y despliegue

- Tests unitarios, fuzz y invariantes.
- Pruebas de integración en World Chain Sepolia.
- Validación de direcciones de tokens y chain ID.
- Roles administrativos mínimos y eventos para cambios de configuración.
- Verificación de código fuente en explorador compatible.
- No desplegar Mainnet ni aceptar WLD real antes de revisión de seguridad y pruebas integrales.
