# Investigación de aleatoriedad verificable — World Chain

**Última revisión:** 22 de diciembre de 2026  
**Estado:** no hay proveedor VRF nativo confirmado para World Chain. No desplegar ni habilitar combate hasta validar una ruta completa de ida y vuelta.

## Resultado ejecutivo

Las opciones nativas examinadas no muestran soporte confirmado para World Chain:

| Proveedor | Estado observado | Conclusión |
|---|---|---|
| Chainlink VRF v2.5 | La lista pública de redes y el administrador de suscripciones muestran Ethereum, Arbitrum, Base, BNB Chain, Polygon, Avalanche, Optimism y otras, pero no World Chain. | No se puede llamar VRF directamente desde World Chain. |
| Pyth Entropy | La propuesta Q4 2026 de ajustes de fees describe 13 mainnets actualmente soportadas; World Chain no aparece en la lista. | No confirmado en World Chain. |
| Supra dVRF | La lista de redes documentadas no incluye World Chain. | No confirmado en World Chain. |
| API3 QRNG | La documentación histórica sigue disponible, pero reportes públicos de 2024 indicaron que API3 dejó de soportar el producto. No se debe tratar como servicio operativo. | Descartado hasta confirmación directa de API3. |

Fuentes oficiales:
- Chainlink VRF: https://docs.chain.link/vrf
- Chainlink VRF v2.5 / supported networks: https://docs.chain.link/vrf/v2-5/supported-networks
- Pyth Entropy: https://docs.pyth.network/entropy
- Pyth Entropy fees y redes EVM: https://forum.pyth.network/t/q4-2026-pyth-entropy-protocol-fee-adjustments/2734
- Supra dVRF: https://docs.supra.com/dvrf
- Chainlink CCIP Explorer: https://ccip.chain.link/status
- Anuncio de World Chain sobre CCIP: https://world.org/blog/announcements/world-chain-integrates-chainlink-enhanced-cross-chain-interoperability

## Candidato técnico: Chainlink VRF en Ethereum + retorno mediante CCIP

World anunció una integración con Chainlink CCIP para transferencias cross-chain de WLD entre World Chain y Ethereum. Esto no demuestra por sí solo que exista una lane de mensajería arbitraria para contratos de aplicaciones ni que estén habilitadas ambas direcciones. La evidencia anterior de desarrollo confirma una ruta saliente World Chain Sepolia → Ethereum Sepolia; no confirma el retorno. La vista pública actual del directorio/Explorer no basta para certificar una ruta mainnet bidireccional.

Esto abre una posible arquitectura:
1. `CombatEngine` en World Chain crea un request único y bloquea el ataque.
2. Un gateway envía por CCIP el identificador del request a un relay en Ethereum.
3. El relay de Ethereum solicita aleatoriedad a Chainlink VRF v2.5.
4. El callback de VRF entrega un número con prueba verificada por el coordinador de Chainlink.
5. El relay envía el resultado a World Chain por CCIP.
6. El receptor de World Chain valida el selector de cadena origen, el emisor autorizado, el requestId, que el request siga pendiente y que no haya sido atendido antes; luego llama al flujo de resolución del combate.

**Bloqueador:** no están demostradas las dos rutas de mensajería arbitraria World Chain ↔ Ethereum Mainnet. La integración anunciada para transferencias de WLD tampoco sustituye la comprobación de la ruta de mensajes arbitrarios y sus callbacks.

Antes de implementar este puente hay que confirmar en el CCIP Directory/Explorer:
- lanes de mensajería arbitraria activas y operacionales en ambas direcciones (World Chain → Ethereum y Ethereum → World Chain);
- direcciones oficiales de Router y chain selectors en ambas redes;
- capacidad de ejecutar un callback en el receptor World Chain;
- límites de gas y tamaño de mensaje;
- estimación real de fees en ambas direcciones;
- latencia observada, finality y comportamiento ante reintentos;
- seguridad de origen, protección contra replay y manejo de mensajes duplicados.

## Reglas de seguridad si se aprueba el puente

- Nunca aceptar números enviados por una wallet, servidor propio o EOA como resultado final.
- No usar `block.timestamp`, `blockhash` ni `prevrandao` como sustituto de VRF.
- Asociar cada request a un ID único e inmutable; una respuesta solo puede consumirse una vez.
- Verificar estrictamente el chain selector y el contrato emisor del mensaje CCIP.
- Mantener el ataque bloqueado hasta respuesta o expiración segura.
- La expiración no debe permitir que un resultado tardío vuelva a resolver un ataque ya cancelado.
- Diseñar una ruta de reintento/ejecución manual del mensaje CCIP sin permitir alterar el valor aleatorio.
- Probar ataques de replay, callback duplicado, respuesta fuera de orden, timeout, fallo de destino y mensajes entregados después del cierre de temporada.

## Decisión actual

No seleccionar todavía un proveedor ni cambiar el adaptador `IRandomnessProvider`. La interfaz actual permite mantener el motor de combate desacoplado mientras se confirma una solución. El `MockRandomnessProvider` solo es válido para pruebas locales.

**Estado de producción:** combate deshabilitado. No desplegar un proveedor casero ni habilitar combate con aleatoriedad del bloque.
