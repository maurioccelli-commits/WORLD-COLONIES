# GasReserve — despliegue y operación

## Direcciones fijadas para World Chain Mainnet

| Función | Dirección |
|---|---|
| Safe propietaria de los contratos | `0x9980305c44450fC469b307640F6861eCE6Ec2cA2` |
| Único firmante/owner de la Safe | `0xB893c1812872C9fAae545c58212b26b5929B96f8` |
| Tesorería de Desarrollo (EOA) | `0x25c587dD6a9bF67711f8Aa79Fcd5B7690C39F73b` |
| Tesorería del Creador | `0xf22CdB442E02d6131dEF099fa8f0DA59fEd62564` |
| Operadora EOA | `0x289Eb5E14F2679c1824E2FcE51Ebee6f033f4e6f` |
| Keeper EOA dedicada | `0x05db2339B2c885CDfB3D8D3b3119653F1E9C4102` |

La Safe es la propietaria de GasReserve y del adaptador. La EOA firmante controla la Safe. La Operadora recibe ETH nativo para pagar transacciones. La Keeper es la única EOA autorizada para ejecutar recargas automáticas; no recibe permisos de administración. La tesorería de Desarrollo aporta WLD únicamente dentro de una allowance finita.

La Operadora se mantiene separada de la Keeper. La Keeper ya fue financiada con 0,0005 ETH. La Operadora se financia desde GasReserve cuando su saldo cae por debajo del mínimo configurado.

## Contratos y direcciones de protocolo

- WLD: `0x2cFc85d8E48F8EAB294be644d9E25C3030863003`
- WETH: `0x4200000000000000000000000000000000000006`
- Uniswap V3 SwapRouter02: `0x091AD9e2e6e5eD44c1c66dB50e49A601F9f36cF6`
- Uniswap V3 Quoter: `0x10158D43e6cc414deE1Bd1eB0EfC6a5cBCfF244c`
- Pool fee WLD/WETH: `3000` (0,3%).

## Política aprobada y configuración previa a Mainnet

La política económica aprobada para GasReserve es:

- Umbral mínimo de saldo de la Operadora: **USD 2** en ETH nativo.
- Saldo objetivo: **USD 5** en ETH nativo.
- Máximo por recarga: **5 WLD**.
- Límite acumulado diario: **10 WLD**.
- Cooldown mínimo entre recargas: **6 horas**.
- Allowance finita de referencia para la tesorería de Desarrollo: **30 WLD**.

Antes del despliegue deben configurarse explícitamente `ETH_USD_PRICE_USD` y los parámetros de conversión/ejecución que requiera la versión del contrato. El objetivo de USD 5 se convierte a wei usando la cotización configurada; no se debe sustituir por una cantidad fija de ETH que quede obsoleta. Los límites on-chain y la allowance deben verificarse después de desplegar y antes de habilitar el Keeper.

Estos valores expresan la política aprobada, no una afirmación de que GasReserve ya esté desplegado, fondeado o habilitado en Mainnet. La automatización permanece desactivada hasta completar las firmas, la allowance, los secretos y la verificación on-chain.

## Secuencia posterior al despliegue

1. El despliegue crea `WorldChainWldToNativeEthAdapter` y `GasReserve`, con la Safe como owner desde el constructor. El informe registra ambas direcciones y los parámetros verificados.
2. Ejecutar `npm run prepare:gas-reserve-safe-batches` con `ADMIN_SAFE_ADDRESS`, `ADMIN_SAFE_OWNER_ADDRESS`, `GAS_RESERVE_ADDRESS`, `GAS_RESERVE_ADAPTER_ADDRESS`, `DEVELOPMENT_TREASURY_ADDRESS`, `WLD_TOKEN_ADDRESS` y `GAS_RESERVE_WLD_ALLOWANCE`. El resultado prepara:
   - una transacción Safe para llamar una sola vez a `configureGasReserve(GAS_RESERVE_ADDRESS)` en el adaptador;
   - una aprobación WLD finita desde la tesorería de Desarrollo hacia GasReserve.
3. Importar y revisar el batch en la Safe, y firmarlo con la EOA owner `0xB893...96f8`. No sustituir la Safe por la EOA en `ADMIN_OWNER_ADDRESS`.
4. Enviar la aprobación WLD desde la propia EOA de Tesorería de Desarrollo `0x25c5...F73b`. La aprobación no puede ser firmada por la Safe administrativa porque la tesorería es una EOA independiente.
5. Configurar en GitHub Actions los secretos cifrados `GAS_RESERVE_ADDRESS`, `GAS_RESERVE_KEEPER_PRIVATE_KEY` y `WORLDCHAIN_RPC_URL`. La clave debe corresponder a la Keeper `0x05db...4102`; nunca se guarda en el repositorio ni se comparte por chat.
6. Configurar la variable de repositorio `GAS_RESERVE_KEEPER_ENABLED=YES` solo después de comprobar las transacciones anteriores. La automatización corre cada cinco minutos únicamente en `main`. Si la variable no es YES, no inicia ningún runner.
7. Verificar la primera ejecución: debe comprobar chain ID 480, bytecode de GasReserve, que la clave corresponde a la Keeper configurada, Safe/adapter/WLD/Uniswap, saldo de la Operadora, allowance y límites on-chain. Solo envía una recarga cuando la Operadora está por debajo del umbral.

## Separación de claves

- `DEPLOYER_PRIVATE_KEY`: secreto cifrado de la EOA que despliega. `DEPLOYER_EXPECTED_ADDRESS` debe coincidir con la dirección pública derivada de esa clave. No usar la Safe, la Operadora o la Keeper como deployer por conveniencia.
- `GAS_RESERVE_KEEPER_PRIVATE_KEY`: secreto cifrado exclusivo de la Keeper.
- La EOA firmante de la Safe y la EOA de Tesorería de Desarrollo firman sus propias transacciones desde sus billeteras. Ninguna clave privada se incorpora al código.
- La guardia Mainnet de `deploy.js` permanece activa; las pruebas de fork no envían transacciones públicas ni abren ventas.

## Estado pendiente de firma

El despliegue del código no puede sustituir estas firmas del usuario: la llamada Safe `configureGasReserve` y la aprobación WLD de la tesorería. La automatización Keeper permanece desactivada hasta que ambas estén confirmadas y los secretos cifrados estén configurados.
