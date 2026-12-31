# WORLD COLONIES — Registro de billeteras

Última actualización: 2026-12-31  
Red operativa prevista: World Chain Mainnet (chain ID 480).

Este documento registra direcciones confirmadas explícitamente. No contiene claves privadas ni frases semilla.

## Billeteras confirmadas

| Rol | Tipo | Dirección | Función / límites |
|---|---|---|---|
| Safe administrativa | Safe 1-de-1 | `0x9980305c44450fC469b307640F6861eCE6Ec2cA2` | Única Safe del proyecto; administra los contratos. |
| EOA administradora / firmante | MetaMask EOA | `0xB893c1812872C9fAae545c58212b26b5929B96f8` | Único firmante/owner de la Safe. |
| Operadora de gas | MetaMask EOA | `0x289Eb5E14F2679c1824E2FcE51Ebee6f033f4e6f` | Recibe ETH nativo para pagar el gas de la aplicación. |
| Keeper / relayer | MetaMask EOA | `0x05db2339B2c885CDfB3D8D3b3119653F1E9C4102` | Solo activa las recargas autorizadas; paga el gas de sus propias transacciones. No custodia WLD de tesorería ni controla destinatarios. |
| Tesorería de Desarrollo y Operación | MetaMask EOA | `0x25c587dD6a9bF67711f8Aa79Fcd5B7690C39F73b` | Única fuente autorizada de WLD para GasReserve, mediante allowance finito y límites on-chain. |
| Tesorería del Creador | MetaMask EOA | `0xf22CdB442E02d6131dEF099fa8f0DA59fEd62564` | Recibe exclusivamente la asignación del creador; nunca financia GasReserve. |

## Financiación confirmada

**Operadora**
- 0.00375 ETH desde la EOA administradora.
- Tx: `0x261bf62d378b372726697f7f54dad6aa89c17ac2542e05f8e48319719db925ea`.

**Keeper**
- 0.0005 ETH nativo desde la EOA operadora.
- Tx: `0x4fe262b72d187c40821e943c935cdfc91730ea09cf33d4bb9ef92e723c12c3f6`.
- Saldo mostrado por WorldScan al 2026-12-31: 0.0005 ETH (aprox. USD 0.79 al precio indicado por el explorador).

## Asignación económica vigente

- 72,5%: pozo de premios.
- 12,5%: desarrollo y operación.
- 10%: creador.
- 5%: liquidez.

GasReserve solo puede consumir el presupuesto aprobado de Desarrollo y Operación. No puede tomar fondos del pozo, del creador ni de liquidez.

## Direcciones pendientes

- Contrato del pozo de premios, si corresponde a la arquitectura final.
- Destino operativo/contrato de liquidez.
- Contratos principales del juego, GasReserve y adapter. No registrar direcciones como desplegadas hasta verificar bytecode en World Chain Mainnet.

## Reglas de seguridad

1. La única Safe es la Safe administrativa indicada arriba; las demás cuentas son EOAs.
2. No almacenar claves privadas, frases semilla ni secretos en el repositorio.
3. No otorgar allowances ilimitados. La tesorería de Desarrollo debe aprobar un allowance WLD finito y presupuestado para GasReserve.
4. La Keeper solo puede activar la función de refill; no puede cambiar keeper, operador, tesorería, adapter, límites ni configuración.
5. La tesorería del Creador nunca debe ser fuente de fondos de GasReserve.
6. Antes de firmar una operación, verificar red, dirección, importe y propósito.
7. Este registro no autoriza transferencias, aprobaciones, despliegues ni firmas.
