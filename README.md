# WORLD COLONIES

Juego Web3 independiente para World Chain. Este repositorio contiene el código migrado de la rama `worldchain-colony-v1` del repositorio histórico `maurioccelli-commits/imperio-galactico.`, sin copiar el backend ni los sistemas propios de Imperio Galáctico.

## Primera versión recuperada

- Tierras ERC-721 adquiridas con WLD.
- Token de utilidad CLY con suministro máximo configurable.
- Kit inicial único por billetera que posea tierra.
- Cuatro edificios: solar, mina, granja y fábrica.
- Inventario y producción liquidados on-chain.
- Interfaz web responsive con conexión a billetera EVM.
- Pruebas automatizadas de los flujos principales y workflow de CI.

## Estructura

- `contracts/contracts/WorldColony.sol`: CLY, NFT de tierras y motor de colonia.
- `contracts/contracts/MockWLD.sol`: WLD simulado, solo para pruebas.
- `contracts/test/WorldColony.test.js`: pruebas automatizadas.
- `contracts/scripts/deploy.js`: despliegue en World Chain Sepolia o mainnet.
- `web/`: interfaz del jugador.
- `docs/WORLDCHAIN_V1.md`: reglas de la versión recuperada.

## Compilar y probar

Desde `contracts/`:

```bash
npm install
npm run compile
npm test
```

## Estado de despliegue y seguridad

El código migrado está preparado para revisión y pruebas locales. La migración no demuestra que las pruebas se hayan vuelto a ejecutar en este repositorio, ni que existan contratos desplegados, verificados o auditados. El despliegue en World Chain Sepolia sigue pendiente de ejecución y comprobación.

No uses WLD real ni despliegues en mainnet hasta verificar la dirección oficial del token WLD, ejecutar todas las pruebas, revisar la lógica económica y realizar una revisión de seguridad. En Sepolia se puede desplegar un token WLD simulado.

## Procedencia

Origen: repositorio `maurioccelli-commits/imperio-galactico.`, rama `worldchain-colony-v1`, commit `7d2cfb4b1559ae45bb53b87e084f290b1cc06593`.

Solo se migraron archivos propios de World Colonies: contratos, pruebas, configuración de Hardhat, script de despliegue, documentación específica, interfaz web y workflow de CI. Se excluyeron el servidor, Prisma, economía, base de datos y archivos de Imperio Galáctico.
