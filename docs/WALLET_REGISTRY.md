# WORLD COLONIES — Registro de billeteras

Última actualización: 2026-12-31  
Red operativa prevista: World Chain Mainnet (chain ID 480).

Este documento es el registro central de direcciones confirmadas por el propietario del proyecto. Las direcciones se copian literalmente; no se infieren ni se sustituyen por otras cuentas.

## Billeteras confirmadas

| Rol | Tipo | Dirección | Función / límites |
|---|---|---|---|
| Safe administrativa | Safe 1-de-1 | `0x9980305c44450fC469b307640F6861eCE6Ec2cA2` | Única Safe del proyecto. Propietaria/controladora de la administración de contratos. |
| EOA administradora / firmante | MetaMask EOA | `0xB893c1812872C9fAae545c58212b26b5929B96f8` | Único firmante/owner de la Safe administrativa. No confundir con la Safe. |
| Operadora de gas | MetaMask EOA | `0x289Eb5E14F2679c1824E2FcE51Ebee6f033f4e6f` | Recibe ETH nativo para pagar gas de la operativa automatizada. No es Safe. |
| Tesorería de Desarrollo y Operación | MetaMask EOA | `0x25c587dD6a9bF67711f8Aa79Fcd5B7690C39F73b` | Fuente autorizada de WLD para el presupuesto de gas, mediante allowance finito y límites del contrato. |
| Tesorería del Creador | MetaMask EOA | `0xf22CdB442E02d6131dEF099fa8f0DA59fEd62564` | Recibe exclusivamente la asignación del creador. No financiará la reserva de gas. |

## Asignación económica vigente documentada

- 72,5%: pozo de premios.
- 12,5%: desarrollo y operación.
- 10%: creador.
- 5%: liquidez.

La reserva automática de gas solo puede consumir el presupuesto aprobado de Desarrollo y Operación. No puede tomar fondos del pozo de premios, del creador ni de liquidez.

## Direcciones aún no confirmadas

No se asigna una dirección por suposición. Los siguientes roles no tienen una dirección de billetera confirmada en este registro:

- Keeper/relayer EOA: cuenta técnica separada que firma las llamadas de refill y paga el gas de esas transacciones. Debe ser distinta de la EOA operadora y de la EOA administradora. Dirección pendiente.
- Contrato de pozo de premios: dirección del contrato que custodie/distribuya premios, si corresponde en la arquitectura final. No confundir con la tesorería del creador.
- Tesorería o contrato de liquidez: destino operativo de la asignación del 5%; dirección pendiente de confirmación.
- Contratos principales del juego y GasReserve: no registrar como desplegados hasta verificar direcciones y bytecode en World Chain Mainnet.

## Historial de financiación de la operadora

Se registró una transferencia inicial de 0.00375 ETH nativo desde la EOA administradora a la EOA operadora:

- Tx: `0x261bf62d378b372726697f7f54dad6aa89c17ac2542e05f8e48319719db925ea`
- Origen: `0xB893c1812872C9fAae545c58212b26b5929B96f8`
- Destino: `0x289Eb5E14F2679c1824E2FcE51Ebee6f033f4e6f`
- Importe: 0.00375 ETH.

## Reglas de seguridad

1. La única Safe existente es la Safe administrativa indicada arriba. Las demás billeteras listadas son EOAs MetaMask.
2. No almacenar claves privadas, frases semilla ni secretos en este repositorio.
3. No otorgar allowances ilimitados. La tesorería de Desarrollo debe aprobar un allowance finito y presupuestado para GasReserve.
4. La tesorería del Creador no debe configurarse como fuente de fondos de GasReserve.
5. Antes de enviar fondos o firmar una operación, verificar red, dirección de destino, importe y propósito.
6. Toda dirección nueva debe ser confirmada explícitamente y agregada aquí con su rol; no inferirla de una transacción aislada.
7. Este registro documenta direcciones y decisiones; no autoriza transferencias, aprobaciones, despliegues ni firmas.

