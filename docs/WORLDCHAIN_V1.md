> **ARCHIVADO — primera versión no vigente.** Describe el juego anterior de edificios/recursos y no corresponde a WORLD COLONIES por temporadas. Los nombres de moneda que aparecen en el prototipo histórico no representan un token global permanente en el juego actual. La especificación vigente está en [SEASONAL_GAMEPLAY_SPEC.md](SEASONAL_GAMEPLAY_SPEC.md).

# World Colonies — Primera versión

## Estado
Primera versión de contratos para World Chain. El código se entrega para revisión y despliegue de prueba; no hay contratos desplegados ni tokens reales habilitados por este commit.

## Bucle jugable
1. El jugador conecta una billetera compatible con World Chain.
2. Consulta el catálogo de tierras disponibles.
3. Aprueba WLD y compra una parcela NFT. El pago WLD se envía directamente a la tesorería configurada.
4. Reclama una única dotación inicial de token de temporada y recursos.
5. Construye una instalación en su parcela pagando token de temporada y consumiendo recursos.
6. Reclama producción acumulada. La producción se calcula en contrato, con un máximo de 24 horas por liquidación.
7. Amplía su colonia y repite el ciclo.

## Monedas
- WLD: solo compra primaria de tierras en la primera versión.
- token de temporada: moneda de uso interno para construir y progresar. Tiene un límite de suministro configurable al desplegar ColonyCredit; no se promete precio, liquidez, rentabilidad ni canje.

## Recursos y edificios
Energía, mineral, alimentos y componentes. Los inventarios se guardan en el contrato de juego. En esta primera versión no son tokens transferibles.
- Solar: 10 energía por nivel y hora.
- Mina: 5 mineral por nivel y hora.
- Granja: 8 alimentos por nivel y hora.
- Fábrica: 2 componentes por nivel y hora.

La emisión de token de temporada es 1 token de temporada por nivel total de edificios por hora. La liquidación está limitada a 24 horas por operación.

## Seguridad y límites
- Las tierras son ERC-721 transferibles. Antes de transferir una parcela, el contrato liquida la producción pendiente a favor del propietario vendedor; el nuevo propietario empieza a acumular desde la transferencia.
- Las mejoras liquidan primero la producción con los niveles anteriores, evitando cobrar retroactivamente por un edificio recién construido.
- La emisión de token de temporada durante la producción se limita al remanente disponible del cap; al agotarse el cap, los recursos siguen liquidándose, pero no se emite token de temporada adicional.
- El catálogo y los precios de tierras son administrados por el propietario del contrato.
- La compra requiere aprobación ERC-20 WLD.
- token de temporada limita el suministro total al cap fijado en su constructor.
- El pago WLD va directamente a la tesorería indicada.
- Los recursos no se pueden transferir ni vender todavía.
- No hay mercado P2P, facciones, temporadas, combate, staking ni recompensas por referidos en esta versión.
- Antes de Mainnet: compilar, ejecutar la suite de pruebas y simulaciones en fork local, verificar la dirección oficial de WLD en World Chain, y completar el preflight de contratos, roles, tesorerías y gas.

## Parámetros iniciales
- Dotación inicial: 100 token de temporada, 100 energía, 50 mineral, 50 alimentos y 20 componentes.
- Construcción de nivel 1: 25 token de temporada + 10 mineral + 5 componentes.
- Costes de niveles siguientes aumentan progresivamente.
- Máximo 20 niveles por edificio.
- Producción offline liquidable: 24 horas.

Son parámetros de prototipo, no valores económicos finales.
