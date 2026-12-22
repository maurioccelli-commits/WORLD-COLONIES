# Investigación de aleatoriedad verificable — World Chain

**Última revisión:** 22 de diciembre de 2026  
**Estado:** candidato directo encontrado: Witnet Randomness en World Chain. Pendiente de validación de contrato, fees y pruebas en Sepolia antes de habilitar combate.

## Resultado ejecutivo

La investigación anterior se actualiza: **Witnet sí incluye World Chain en su tabla oficial de redes compatibles con Verifiable Randomness**. La tabla oficial marca Worldchain con feeds PUSH, PULL, price feeds y aleatoriedad verificable. La documentación de Witnet describe el uso directo desde contratos EVM, sin puente a Ethereum.

- Redes soportadas: https://docs.witnet.io/smart-contracts/supported-chains
- Uso de aleatoriedad: https://docs.witnet.io/intro/tutorials/randomness
- Contrato WitnetRandomness: https://docs.witnet.io/smart-contracts/witnet-randomness-oracle/randomness-contract
- API: https://docs.witnet.io/smart-contracts/witnet-randomness-oracle/api-reference
- Ejemplos Solidity: https://docs.witnet.io/smart-contracts/witnet-randomness-oracle/code-examples

La aleatoriedad no la calcula el servidor del juego. Witnet selecciona aleatoriamente testigos de su red, estos realizan un esquema commit/reveal y agregan los resultados. La seguridad del resultado depende de que al menos un testigo aporte entropía impredecible que el resto no conozca al comprometerse.

## Evidencia específica en World Chain

WorldScan muestra un contrato verificado llamado `RngWitnet` desplegado en World Chain:

- Consumer wrapper: `0x4A411d67CD47BFc41395946be069DEb97A171437`
- El constructor verificado recibe como dirección `IWitnetRandomness` a `0xC0FFEE98AD1434aCbDB894BbB752e138c1006fAB`.
- WorldScan muestra llamadas repetidas a `Start Draw` desde julio/agosto de 2026, con pagos pequeños en ETH, lo que demuestra actividad de un consumidor de Witnet en World Chain.
- Página de evidencia: https://worldscan.org/address/0x4a411d67cd47bfc41395946be069deb97a171437

**Precaución:** el contrato `RngWitnet` es un consumidor de terceros, no el contrato que debemos integrar ni una auditoría de Witnet. La dirección `0xC0FFEE...` está obtenida del argumento de constructor verificado del consumidor; antes de fijarla en configuración de producción debemos leer su bytecode, ABI, implementación y `witnet()` en World Chain y pedir confirmación a Witnet. La página de direcciones multichain de randomness aún no lista explícitamente World Chain, aunque la matriz oficial de redes sí la marca como soportada.

## Flujo propuesto para WORLD COLONIES

Usar la instancia oficial `WitnetRandomness` en World Chain directamente mediante la interfaz `IWitnetRandomness`:

1. `CombatEngine` valida el ataque, bloquea producción y fuerza, y llama al adaptador `WitnetRandomnessProvider`.
2. El adaptador registra el bloque de la solicitud y ejecuta `randomize()` con la tarifa estimada dinámicamente mediante `estimateRandomizeFee(tx.gasprice)`.
3. El proveedor Witnet selecciona testigos y produce una semilla después del bloque de solicitud. La documentación indica un tiempo normal de resolución aproximado de 5–10 minutos.
4. Cualquier cuenta puede llamar al método permissionless `fulfillRandomness(requestId)` del adaptador. El adaptador verifica `isRandomized(requestBlock)`, deriva el resultado con `random(range, nonce, requestBlock)` y llama a `CombatEngine.fulfillRandomness`.
5. El callback solo acepta al adaptador inmutable configurado en CombatEngine. Un request se consume una sola vez; una respuesta tardía no puede reabrir un ataque expirado.

La función `randomize()` admite solo una solicitud efectiva por bloque EVM. Si varios ataques se solicitan en el mismo bloque, Witnet puede compartir la semilla de ese bloque; el adaptador debe usar un nonce único por ataque para derivar resultados distintos. Esto está expresamente contemplado por `random(uint32 range, uint256 nonce, uint256 block)`.

## Costos y latencia

- Cada nueva solicitud requiere una tarifa pagada en la moneda nativa de World Chain.
- `estimateRandomizeFee(tx.gasprice)` permite estimar el costo en el momento de la solicitud; no fijar una cifra estática.
- Witnet documenta 5–10 minutos como tiempo típico de resolución. No es un SLA garantizado; debe probarse latencia real y diseñarse timeout/reintentos. El timeout de CombatEngine debe superar el percentil 99 medido más el tiempo para que un keeper entregue el resultado; 30 minutos es un punto inicial de prueba, no un parámetro aprobado.
- El adaptador puede financiarse previamente con fondos operativos de la temporada. El pagador final (tesorería o atacante) y un límite máximo por request son decisiones económicas pendientes.
- No prometer aleatoriedad gratuita. La reutilización de una semilla ya solicitada por otro contrato solo es posible si cumple la condición temporal y de bloque del ataque, y no debe asumirse como mecanismo de financiación.

## Reglas de seguridad obligatorias

- Guardar el bloque EVM de cada request antes de llamar a `randomize()`.
- Nunca usar un valor generado por el backend, una wallet o un EOA como resultado.
- Consultar la aleatoriedad únicamente después de `isRandomized(requestBlock)`.
- Derivar cada ataque con nonce único, por ejemplo `keccak256(abi.encode(address(this), requestId, attackId, consumer))`.
- Considerar el detalle de una solicitud efectiva por bloque: requests del mismo bloque comparten la semilla base, aunque el nonce produzca secuencias distintas.
- Permitir que cualquiera ejecute la entrega del resultado; el caller no debe poder elegirlo.
- El adaptador debe validar consumer autorizado, request existente, request pendiente y callback único. Si Witnet marca una solicitud como resuelta pero el seed falló, el adaptador permite limpiar ese request sin inventar un resultado; CombatEngine expira el ataque y libera sus bloqueos.
- No permitir cambios en el estado del combate que alteren el resultado después de pedir aleatoriedad.
- Mantener timeout, liberación de bloqueos y rechazo de callbacks tardíos.
- Verificar en cadena la dirección oficial del contrato, bytecode, ABI, implementación y configuración de testigos.
- Probar callbacks duplicados, requests simultáneos en el mismo bloque, fallos Witnet, timeout, gas insuficiente y cierre de temporada.

## Alternativas evaluadas

| Alternativa | Estado |
|---|---|
| Witnet Randomness | **Primera opción**: World Chain figura en la tabla oficial de redes con aleatoriedad verificable. |
| Chainlink VRF v2.5 + CCIP | Reserva de investigación. Requiere demostrar mensajería arbitraria bidireccional World Chain ↔ Ethereum. |
| drand/Gelato VRF | drand es criptográficamente verificable, pero no se confirmó un servicio Gelato VRF desplegado para World Chain. Un relayer propio sin verificación on-chain no es suficiente. |
| Pyth Entropy / Supra dVRF | No se confirmó soporte directo de aleatoriedad para World Chain en las listas consultadas. |
| block.timestamp / blockhash / prevrandao | Rechazados como fuente de combate de valor económico. |

## Próximos pasos técnicos

1. Verificar en World Chain Mainnet y Sepolia la instancia WitnetRandomness: código, dirección, `witnet()`, SLA de testigos y tarifa.
2. Confirmar con Witnet que World Chain Mainnet y World Chain Sepolia tienen randomness activo y soporte operativo.
3. Implementar un adaptador `WitnetRandomnessProvider` con pago desde saldo prefondado y entrega permissionless.
4. Probar primero en Sepolia con requests reales; medir costo y latencia.
5. Integrar el adaptador con CombatEngine, configurar timeout superior al percentil de latencia medido y probar callbacks tardíos.
6. Solo entonces reconsiderar el bloqueo de despliegue de CombatEngine.

**Estado de producción:** combate continúa deshabilitado hasta completar la verificación de contrato, pruebas reales en Sepolia y revisión de seguridad.
