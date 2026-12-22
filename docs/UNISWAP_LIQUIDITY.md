# Mercado y liquidez de tokens de temporada — Uniswap

## Diseño

Cada temporada tiene un ERC-20 independiente. El mercado de ese token debe ser un pool separado contra WLD:

- `SeasonToken-S1 / WLD`
- `SeasonToken-S2 / WLD`
- etc.

Los pools y sus comisiones son independientes del reparto de ventas 70/20/10. El pozo de premios, la tesorería de desarrollo y la participación del creador no se mezclan automáticamente con la liquidez.

La elegibilidad competitiva sigue siendo independiente del mercado: comprar tokens en Uniswap no acredita elegibilidad; vender tokens ganados consume primero el saldo elegible del vendedor; una transferencia entrante no acredita elegibilidad.

## Despliegues oficiales verificados en World Chain Mainnet

Chain ID: `480`.

### Uniswap v3

Direcciones publicadas en la documentación oficial de Uniswap:

| Contrato | Dirección |
|---|---|
| UniswapV3Factory | `0x7a5028BDa40e7B173C278C5342087826455ea25a` |
| NonfungiblePositionManager | `0xec12a9F9a09f50550686363766Cc153D03c27b5e` |
| SwapRouter02 | `0x091AD9e2e6e5eD44c1c66dB50e49A601F9f36cF6` |
| UniversalRouter | `0x8ac7bee993bb44dab564ea4bc9ea67bf9eb5e743` |
| QuoterV2 | `0x10158D43e6cc414deE1Bd1eB0EfC6a5cBCfF244c` |
| Permit2 | `0x000000000022D473030F116dDEE9F6B43aC78BA3` |

La documentación oficial identifica Universal Router como el punto de entrada preferido para swaps ERC-20/NFT. Los pools v3 son instancias separadas y su dirección se consulta en Factory mediante `getPool(tokenA, tokenB, fee)`.

Fuente: https://developers.uniswap.org/docs/protocols/v3/deployments/v3-world-chain-deployments

### Uniswap v4

También hay despliegues oficiales de v4 en World Chain Mainnet, incluidos PoolManager, PositionManager, Quoter, StateView y Universal Router. No se necesita un hook personalizado para que SeasonToken, como ERC-20 estándar, pueda negociarse.

Fuente: https://github.com/Uniswap/docs/blob/main/content/protocols/v4/deployments.mdx

## Elección inicial recomendada

Para la primera versión comercial, usar Uniswap v3 como integración inicial:

- La factoría y el gestor de posiciones están publicados para World Chain.
- Permite crear un pool ERC-20/WLD y aportar liquidez concentrada.
- No requiere modificar SeasonToken ni añadir permisos especiales.
- La aplicación puede enlazar al pool y dejar que Uniswap gestione los swaps.

Uniswap v4 queda como alternativa futura si se necesita una lógica específica mediante hooks. La elección de fee tier, rango de precio, capital inicial y política de gestión de liquidez no está fijada; debe definirse antes de crear el pool.

**Bloqueo adicional de suministro inicial:** SeasonToken no tiene premint ni una función especial para crear tokens de liquidez no elegibles. Los tokens se acuñan por producción y se trasladan por robos autorizados. Por tanto, para inicializar un pool SeasonToken/WLD hace falta una fuente explícita de tokens ya producidos (por ejemplo, un proveedor de liquidez que posea parcelas y reclame producción) o una decisión distinta sobre una asignación inicial no elegible. No se añadirá un mint de liquidez oculto ni se usarán los fondos del pozo de premios, desarrollo o creador para resolverlo sin aprobación. Si se aportan tokens producidos al pool mediante transferencia normal, consumirán primero su elegibilidad y dejarán de puntuar.

## Limitación de testnet

Los listados oficiales consultados publican direcciones para World Chain Mainnet, pero no un despliegue oficial de Uniswap v3/v4 en World Chain Sepolia (chain ID 4801). La suite actual valida el ERC-20 y la elegibilidad sin depender de un pool real. No se debe inventar una dirección ni apuntar el cliente a contratos de Ethereum Sepolia o Unichain Sepolia.

## Secuencia de integración

1. Desplegar y verificar SeasonToken en World Chain Mainnet solo después de auditoría y autorización.
2. Confirmar la dirección oficial de WLD en World Chain y verificar ambos tokens por chain ID.
3. Crear el pool SeasonToken/WLD en la Factory oficial o mediante NonfungiblePositionManager.
4. Inicializar el precio y el fee tier aprobados.
5. Aportar liquidez desde una asignación separada y documentada; nunca usar automáticamente el pozo de premios ni las otras tesorerías.
6. Verificar el pool con Factory.getPool y consultar sus reservas/liquidez.
7. Publicar la URL del pool en `web/config.js`.
8. Probar compra/venta real y comprobar que las compras no acreditan elegibilidad y que las ventas consumen primero elegibilidad.

No se ha creado ningún pool ni se ha aportado liquidez. El despliegue de Mainnet sigue bloqueado.
