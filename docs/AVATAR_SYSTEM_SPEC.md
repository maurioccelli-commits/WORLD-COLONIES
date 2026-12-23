# Sistema de avatares de combate — WORLD COLONIES

**Estado:** primera implementación de NFT y venta completada; integración de combate y pruebas unitarias aprobadas en CI. No desplegado ni auditado.

## Reglas aprobadas

- Cada avatar de combate es un NFT ERC-721 **soulbound**, acuñado directamente a la wallet compradora.
- Los avatares son permanentemente intransferibles: no se pueden transferir, vender, regalar, aprobar, delegar mediante operador, quemar ni reasignar, tampoco por administración.
- La propiedad permanece vinculada a la wallet que pagó y recibió la acuñación.
- Precio de compra: **2,50 WLD por avatar**.
- No existe límite de compra por jugador o wallet.
- Se puede comprar avatar sin comprar parcelas. Un atacante no necesita poseer parcelas para atacar.
- El número de avatares de una wallet debe poder consultarse de forma verificable on-chain. Este recuento es el divisor de la fuerza ofensiva.
- Todos los tokens del saldo total (`balanceOf`) cuentan para la fuerza de combate, sin importar su procedencia. La elegibilidad de ranking/premios permanece separada.
- Escala: 1 token asignado equivale a 1 punto porcentual de fuerza. La fuerza total del atacante se distribuye equitativamente entre sus avatares, con precisión de 18 decimales.
- El avatar habilita participación ofensiva y contribuye a la competición; no es un objeto cosmético ni una entrada de sorteo.

## Venta y distribución del pago

La venta debe seguir el mismo reparto atómico aprobado para las parcelas: 70% al PrizeVault de la temporada correspondiente, 20% al fondo de desarrollo/operación y 10% al fondo del creador. El contrato recibe el WLD oficial configurado, transfiere las tres partes y acuña el NFT directamente a `msg.sender` en la misma transacción. Si cualquier transferencia o acuñación falla, toda la compra se revierte. No permite elegir otro token de pago ni redirigir destinos después de iniciar la venta.

## Diseño técnico requerido

1. **CombatAvatarNFT**: ERC-721 soulbound, acuñación exclusiva por la venta, contador `avatarCountOf(address)` y contador global.
2. **CombatAvatarSale**: cobra 2,50 WLD por unidad, admite compras de varias unidades sin límite por wallet, aplica reparto 70/20/10 y llama a la acuñación directa a `msg.sender`.
3. **CombatEngine**: consulta `avatarCountOf(attacker)` on-chain. Rechaza ataque solo si no posee avatar; nunca exige que el atacante posea parcelas.

## Invariantes de seguridad

- Una acuñación exitosa incrementa exactamente en uno el contador de la wallet receptora y el contador global.
- No existe ruta posterior que cambie el propietario o reduzca el contador.
- `transferFrom`, `safeTransferFrom`, `approve`, `setApprovalForAll` y cualquier vía equivalente revierten después de la acuñación.
- No existe `burn`, recuperación administrativa, confiscación ni reasignación.
- Solo la venta autorizada puede acuñar y el cobro/distribución/acuñación es atómico.
- No se puede duplicar un avatar ni incrementar el contador sin acuñar el NFT.
- El combate usa la cantidad de avatares realmente poseídos por la wallet atacante, no parcelas, datos de frontend/backend ni valores arbitrarios del administrador.
- La venta ilimitada significa que no hay tope por wallet; el máximo de 18.000 corresponde exclusivamente a parcelas.

## Estado de implementación

- [x] `CombatAvatarNFT.sol` creado con OpenZeppelin 5.2.0, ERC-721 soulbound y acuñación exclusiva de la venta.
- [x] Transferencias y quemado bloqueados mediante `_update`; `approve` y `setApprovalForAll` también revierten. No existe función de burn ni reasignación administrativa.
- [x] `avatarCountOf(address)` y `totalMinted` reflejan la acuñación permanente; los IDs son secuenciales.
- [x] `CombatAvatarSale.sol` creado con precio fijo de 2,50 WLD (18 decimales), compras por cantidad sin tope por wallet, reparto 70/20/10 y contabilidad del 70% en PrizeVault.
- [x] Pruebas de venta, múltiples avatares, contador, transferencias, aprobaciones, autorización de acuñación y pausa añadidas.
- [x] CI de Contracts y World Colonies contracts aprobadas para el commit `237803c3` (compilación y suite de pruebas correctas).

## Estado de implementación y pendientes

- [x] `CombatEngine` consulta `avatarCountOf`, permite atacar sin parcelas y aplica fuerza por avatar/parcelas con el saldo total.
- [x] La fórmula de botín determinista está integrada; no se usa RNG.
- [x] Pruebas de integración de combate y avatares aprobadas en CI.
- [ ] Revisar gas para compras de cantidades grandes; no introducir un límite por wallet, pero cada transacción está sujeta al límite de gas de la red.
- [ ] Añadir fuzzing, invariantes, pruebas de estrés/concurrencia y auditoría independiente.
- No desplegar en mainnet ni aceptar WLD real hasta completar las revisiones y el despliegue de prueba.
