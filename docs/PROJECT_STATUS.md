# Estado del proyecto — WORLD COLONIES

## Migración recuperada

La versión inicial existía en el repositorio histórico `maurioccelli-commits/imperio-galactico.`, rama `worldchain-colony-v1`, commit de origen `7d2cfb4b1559ae45bb53b87e084f290b1cc06593`.

Se migraron al repositorio independiente `maurioccelli-commits/WORLD-COLONIES`:
- Contratos Solidity: `WorldColony.sol` y `MockWLD.sol`.
- Configuración Hardhat, dependencias y variables de entorno de ejemplo.
- Script de despliegue.
- Suite de tres pruebas automatizadas.
- Especificación World Chain v1.
- Interfaz web y configuración de contratos.
- Workflow de GitHub Actions para compilar y probar contratos.

No se copiaron los componentes de Imperio Galáctico (servidor, Prisma, economía, base de datos ni endpoints). Los dos proyectos permanecen separados.

## Estado verificado

- [x] Repositorio independiente creado.
- [x] Código fuente de World Colonies localizado en la rama histórica.
- [x] Contratos, pruebas, interfaz y documentación migrados.
- [x] Procedencia documentada.
- [ ] Reejecutar compilación y pruebas en el repositorio nuevo.
- [ ] Revisar y corregir hallazgos de seguridad y economía.
- [ ] Verificar dirección oficial de WLD para World Chain.
- [ ] Desplegar en World Chain Sepolia.
- [ ] Verificar contratos y probar el flujo completo con billeteras.
- [ ] Auditoría antes de mainnet.

## Alcance funcional recuperado

- Compra de tierras NFT ERC-721 con WLD.
- Token CLY con cap máximo configurable.
- Kit inicial único por billetera propietaria de tierra.
- Cuatro edificios productivos.
- Inventario y producción acumulada liquidados on-chain.
- Interfaz web responsive para billeteras EVM.

## Advertencias

La rama original documentaba tres pruebas y la suite migrada contiene tres casos. Esto no equivale a afirmar que las pruebas pasaron ahora: deben ejecutarse de nuevo desde este repositorio. No hay evidencia de despliegue de contratos ni de auditoría. No utilizar WLD real ni mainnet hasta completar las tareas pendientes.
