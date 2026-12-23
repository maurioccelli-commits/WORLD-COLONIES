# Estado del proyecto — WORLD COLONIES

**Actualizado: 23-12-2026.** Este documento es la referencia de estado actual y prevalece sobre los registros históricos más abajo en el historial del repositorio.

## Producto y reglas aprobadas

- Temporada de 18 días de calendario total: preventa de 3 días y ventana on-chain de 15 días (5 preparación, 5 conflicto, 5 guerra total).
- Mundo de 18.000 parcelas: 1.500 reservadas para recompensas especiales; 16.500 destinadas a venta. No existe un límite artificial de wallets.
- Parcelas básicas; al mejorar de nivel 1 a 2 se elige especialidad minera, defensiva o ninguna.
- Parcela 1 WLD; avatar de combate 2,50 WLD, soulbound, no transferible y compras ilimitadas por wallet. Se puede comprar avatar y combatir sin tener parcela.
- Tokens de temporada: todos los tokens en balance cuentan para fuerza; solo tokens elegibles obtenidos jugando cuentan para ranking y premios.
- Fuerza por unidad: 1 token asignado = 1 punto porcentual, dividido por cantidad de avatares del atacante o parcelas del defensor.
- Cinco ataques por wallet en cada ventana UTC de seis horas; intentos fallidos consumen cupo; no se acumulan; un objetivo por atacante por ventana.
- Fórmula determinista de robo: R = P × 0.50 × ((F_A − F_D) / F_A) cuando F_A > F_D; P es la producción acumulada disponible en el instante del ataque. Máximo 50%, sin RNG, redondeo final hacia abajo.
- Reparto de cada venta: 70% premios, 20% desarrollo/operación, 10% creador.
- Ranking de 30 posiciones con tabla exacta aprobada y reparto de empates por grupo. La tabla BPS es [2000,1500,1000,800,700,600,500,400,300,200,150×10,50×10], total 10.000.

## Contratos implementados

- SeasonalLandNFT y SeasonalLandSale: parcelas soulbound y reparto de ventas 70/20/10.
- SeasonManager y SeasonToken: temporadas/token por temporada y saldo elegible separado.
- ProductionEngine: producción acumulada por parcela, reclamo por lotes de hasta 50 y liquidación hasta el cierre.
- CombatAvatarNFT y CombatAvatarSale: avatares soulbound, precio fijo 2,50 WLD y compra ilimitada.
- CombatEngine: ataques síncronos y deterministas, fuerza basada en saldo total, divisor por avatar/parcela, cinco ataques por ventana y liquidación atómica del botín.
- RankingEngine: heap máximo indexado O(log N), sin máximo artificial de wallets, actualización por cambios de elegibilidad y vista topEntries(30) para consultar el ranking LIVE sin finalizarlo.
- PrizeVault: tabla exacta de 30 posiciones, validación contra los BPS aprobados, empates que agrupan los puestos ocupados y reclamos únicos.

## Web LIVE

- URL de vista previa: https://world-colonies-visual-preview.onrender.com/
- Cliente web estático en Render, independiente de los contratos.
- Ranking: consulta RankingEngine.topEntries(30) cada 15 segundos; objetivo de retraso aproximado máximo de un minuto, sujeto al RPC y a la confirmación de bloques.
- Feed del mundo: lee el evento on-chain AttackResolved; muestra la dirección completa de atacante y defensor, no usernames. Cantidad robada exacta en CLY o mensaje de fallo.
- El cliente no inventa resultados: solo presenta ataques confirmados. Si los contratos están sin configurar, la web permanece en vista previa visual.

## Validación automatizada reciente

- Commit 3f6c53491d431167f86dd757b14b8cfc6639a549: Contracts CI run 51411649337 y World Colonies contracts run 51411649330, ambos success.
- Commit e5eb93f8628169e92bb17215306ef94ebf123404: Contracts CI run 51412624673 y World Colonies contracts run 51412624722, ambos success.
- Commit 7557b583fcaeff931b8c76d0a96a6d3faa5ba9b8: Contracts CI run 51412650818 y World Colonies contracts run 51412650913, ambos success. Incluye prueba de ranking LIVE.
- Los commits posteriores de interfaz web deben pasar su propio CI y publicar el preview estático. No se debe inferir éxito antes de comprobar los runs.

## Pendientes que bloquean producción

1. **Escalabilidad crítica:** RankingEngine.finalize() todavía materializa en una sola transacción todos los jugadores empatados en el puesto de corte. PrizeVault.finalizeSeason() también procesa los grupos en una sola transacción. Un empate masivo puede superar el gas disponible. Debe implementarse finalización y asignación paginadas o reclamables por grupo, sin introducir un máximo de wallets.
2. Pruebas fuzz, invariantes y estrés adicionales para ranking, transferencias, elegibilidad, ataques y PrizeVault.
3. Verificar gas y rendimiento en World Chain; el benchmark Hardhat local no garantiza el gas de producción.
4. Integración real en World Chain Sepolia, verificación de direcciones, conexiones, permisos, ventas detenidas y pruebas con varias wallets.
5. Auditoría/revisión de seguridad independiente.
6. Completar parámetros económicos aún no fijados: tasa/suministro por temporada, liquidez inicial y financiación de premios cuando se agote el inventario inicial; política de premios no reclamados.
7. Pruebas manuales de UI con billeteras y contratos desplegados.

## Despliegue y fondos

- No hay contratos de WORLD COLONIES desplegados en Sepolia ni Mainnet.
- No se han activado ventas ni se ha utilizado WLD real.
- Mainnet permanece bloqueada hasta completar implementación económica, pruebas y auditoría independiente.
- El preview web de Render es un sitio estático; su publicación no despliega contratos ni activa ventas.
- La administración de tesorería prevista es 2-de-3 con tres claves bajo control exclusivo del usuario; rotación con espera de 24 horas y posibilidad de cancelación durante la espera.

## Notas históricas

Las secciones históricas de versiones anteriores pueden contener referencias a top 20, RNG, combate asíncrono, topes de wallets o reglas provisionales. Esas referencias están obsoletas y no prevalecen sobre las reglas y estado actuales descritos arriba.
