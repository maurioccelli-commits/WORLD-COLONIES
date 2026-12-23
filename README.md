# WORLD COLONIES

Juego Web3 competitivo por temporadas para World Chain. El diseño vigente contempla un mundo limitado a 18.000 parcelas compradas con WLD real, producción de un token por temporada, ataques para robar producción acumulada, ranking por instantánea al cierre y premios para los mejores jugadores.

## Diseño vigente

- Cada temporada tiene 3 días de preventa y 15 días productivos, divididos en tres fases de 5 días: preparación (producción sin ataques, con reclamaciones), conflicto (producción, ataques y reclamaciones) y guerra total (producción y ataques, sin reclamaciones).
- La compra de parcelas abre con la preventa y cierra al comenzar la fase de conflicto. Las compras realizadas durante la fase de preparación producen desde su confirmación, sin producción retroactiva.

- Cada temporada tiene su propio token ERC-20.
- Cada parcela produce una cantidad fija del token de temporada.
- Los tokens de temporada pueden negociarse contra WLD en un pool de Uniswap.
- Comprar tokens en el DEX no concede puntos ni ventajas competitivas.
- El holding elegible se obtiene mediante producción y robos exitosos; vender o transferir tokens ganados reduce primero la elegibilidad del emisor.
- **Las transferencias ordinarias no transmiten elegibilidad:** el receptor recibe los tokens, pero estos no suman puntos para su ranking.
- **Excepción:** un robo exitoso ejecutado por la mecánica autorizada del juego transfiere al atacante la elegibilidad correspondiente y la descuenta al defensor.
- La fuerza ofensiva y la defensa se calculan automáticamente a partir del holding elegible.
- La defensa se reparte equitativamente entre las parcelas del jugador.
- Cada jugador dispone de cinco ataques cada seis horas; los fallidos consumen intento.
- El ranking se congela mediante una instantánea del saldo elegible en el segundo exacto de cierre.
- Cada venta de parcela en WLD se distribuye automáticamente: 70% al pozo de premios, 20% a desarrollo y operación y 10% a la participación del creador.
- Propuesta inicial: el pozo premia a los 20 primeros según una tabla porcentual por posición.
- Los fondos de premios, desarrollo y liquidez de Uniswap se mantienen separados.

## Documentación funcional

- docs/GAME_DESIGN.md: resumen del diseño vigente.
- docs/SEASONAL_GAMEPLAY_SPEC.md: reglas acordadas, parámetros pendientes y requisitos de integridad.
- docs/PLAYER_RULES.md: reglas públicas resumidas para jugadores, incluida la elegibilidad de tokens transferidos.
- docs/PRIZE_POOL_AND_RANKING.md: reparto de ventas, premios por posición, ranking y transparencia.
- docs/TECHNICAL_ARCHITECTURE.md: arquitectura general de módulos y requisitos técnicos.
- docs/ONCHAIN_CONTRACT_DESIGN.md: diseño detallado de contratos, flujos, seguridad e invariantes.
- docs/PROJECT_STATUS.md: estado real de la implementación.
- docs/DEPLOYMENT_RUNBOOK.md: despliegue controlado en World Chain Sepolia y bloqueo de Mainnet.
- docs/UNISWAP_LIQUIDITY.md: direcciones oficiales de Uniswap en World Chain y plan de pools por temporada.

## Estado de implementación

**Hay una primera implementación modular del núcleo estacional en Solidity:** venta 70/20/10, NFT soulbound, temporadas y token independiente, producción horaria, combate asíncrono con bloqueo de botín, heap de ranking top-N y custodia/reclamo de premios.

La implementación todavía no está lista para producción. No hay contratos estacionales desplegados ni auditados. El combate usa un proveedor mock solo en pruebas; no se ha confirmado un proveedor criptográfico real de aleatoriedad para World Chain. La suite inicial de CI está verde: 36 archivos Solidity compilados, 41 pruebas unitarias aprobadas y validación sintáctica del cliente web aprobada. Siguen pendientes parámetros económicos, regla de desempate, financiación de premios de temporadas futuras, fuzzing, pruebas de estrés/gas, revisión visual/funcional del cliente y despliegue en World Chain Sepolia. No utilizar WLD real ni desplegar en Mainnet hasta cerrar esos puntos y realizar revisión independiente.

El código recuperado de la rama histórica worldchain-colony-v1 implementaba otro modelo, con CLY común, edificios y recursos. Se conserva como material técnico reutilizable, pero no debe confundirse con el diseño vigente ni desplegarse como si implementara las reglas estacionales.

## Procedencia del código recuperado

El código histórico proviene del repositorio maurioccelli-commits/imperio-galactico., rama worldchain-colony-v1, commit 7d2cfb4b1559ae45bb53b87e084f290b1cc06593. Se migraron únicamente los archivos propios de WORLD COLONIES; no se mezclaron el backend ni los sistemas de Imperio Galáctico.
