# Administración modular de WORLD COLONIES

La administración opera mediante el propietario configurado en los contratos. Cada módulo se pausa o reanuda independientemente. La pausa global es una salvaguarda de emergencia y no reemplaza los estados individuales. Ninguna acción administrativa puede alterar retroactivamente balances, producción, botines, elegibilidad, puntuaciones o premios ya determinados por las reglas.

| Índice | Módulo | Alcance |
|---:|---|---|
| 0 | LandSales | Compra de parcelas |
| 1 | AvatarSales | Compra de avatares |
| 2 | Production | Reclamos, liquidación para combate y cierre |
| 3 | Combat | Reservas, defensa y ataques |
| 4 | Upgrades | Mejoras y especializaciones |
| 5 | Ranking | Inicio y continuación de la instantánea final |
| 6 | PrizeProcessing | Procesamiento y asignación de premios |
| 7 | PrizeClaims | Cobro normal o administrativo de premios asignados |
| 8 | AdminGrants | Concesiones administrativas |

Estados: ACTIVE, PAUSED, DISABLED y COMPLETED. Las ventas comienzan deshabilitadas y solo se activan mediante funciones de apertura específicas.

## Ventas
- Parcelas: apertura administrativa independiente; una vez abierta, la compra permanece habilitada desde startTime hasta el instante anterior a endTime. En el bloque de endTime queda cerrada automáticamente.
- Avatares: apertura administrativa explícita desde startTime + 7 días y hasta endTime. El día ocho es elegibilidad, no apertura automática.
- El día ocho es elegibilidad para avatares, no apertura automática.
- Para entrar al ranking de una temporada, la billetera debe tener al menos una parcela comprada en el NFT de esa misma temporada. Las parcelas otorgadas por administración no cumplen esta condición.
- Cada SeasonToken y su NFT son independientes: comprar una parcela en una temporada anterior no habilita el ranking de la nueva.
- El saldo elegible obtenido por combate antes de comprar la parcela se conserva; la primera compra sincroniza inmediatamente ese saldo con RankingEngine. Comprar avatares por sí solo no concede puntos ni elegibilidad de ranking.
- La temporada siguiente no abre ventas hasta que la anterior haya terminado producción y asignación de premios. No se inventa una espera fija.

## Pausas y dependencias
- Los cambios registran actor, temporada, módulo, estado anterior/nuevo, timestamp y hash de motivo.
- Pausar un módulo no borra cursores ni trabajo pendiente.
- La pausa global bloquea operaciones protegidas; al quitarla, módulos individualmente pausados siguen pausados.
- La pausa global no congela el ERC-20 de temporada: las transferencias ordinarias y las ventas/swaps en DEX pueden continuar. Bloquear el mercado durante una emergencia se considera una sanción innecesaria a los jugadores.
- En una transferencia ordinaria, el token consume primero la elegibilidad libre del vendedor; los tokens recibidos por una transferencia normal no adquieren elegibilidad. El cambio del ledger elegible y la actualización del puntaje del ranking ocurren en la misma transacción.
- Al reanudar, las funciones que dependan de elegibilidad deben consultar el ledger vigente (`eligibleBalanceOf`) y no una copia previa a la pausa. El puntaje indexado debe coincidir con ese ledger; no se restaura elegibilidad por el mero hecho de quitar la pausa. La prueba de RankingEngine cubre ventas y compras simuladas durante la pausa y verifica la igualdad tras reanudar.
- La comprobación administrativa de Ranking contrasta el token y la temporada vinculados, consulta el estado real del módulo y compara los puntajes con `eligibleBalanceOf` para las 30 entradas principales. Es una comprobación acotada, no un escaneo completo de todas las billeteras.
- Combate requiere producción operativa para liquidar la producción del objetivo.
- Ranking requiere producción finalizada; reparto requiere ranking finalizado; cobro requiere asignación finalizada.
- Las puntuaciones siguen sincronizándose mientras el procesamiento final del ranking está pausado.
- Producción, ranking y asignación de premios son etapas separadas para que un fallo parcial no revierta otra etapa.

La interfaz debe mostrar estados on-chain y comprobaciones reales por módulo; un panel visual no equivale a una comprobación satisfactoria.
