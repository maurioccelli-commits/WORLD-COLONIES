# Estado del proyecto — WORLD COLONIES

**Actualizado: 27-12-2026.** Este documento es la referencia de estado actual y prevalece sobre los registros históricos más abajo en el historial del repositorio.

## Despliegue de demostración en World Chain Sepolia

- Workflow de recuperación #14: run `52033773356`, resultado `success`, commit de recuperación `d6c92fdae8130eef5e637db491ab92e7698cd66a`.
- Red: World Chain Sepolia, chain ID 4801. Bloque de despliegue de SeasonalLandNFT: `38892660`; CombatEngine: `38892680`.
- Se reutilizaron sin volver a desplegar ni acuñar el MockWLD `0x40EAbFb5f1a04A810AaBe995C3F70a153AD6aAA7`, SeasonManager `0x7D0D5bDe2A073b4A77407563c9702092d4E56255` y Season 1 token `0x8DeAE7270200e6DF9DfECfAeD7C3407f4b2eBD38`.
- Contratos nuevos: RankingEngine `0xdfb2D521d8806D9D04f8f02aE739AEAFf17ca328`; PrizeVault `0xF9738De0B1D2DbcEa61Be0d440544F10f28871a9`; PlayerRegistry `0x0cc99d09F5a4a1d44A8B5CAFc776b5273AB90872`; SeasonalLandNFT `0x33F52525C6F42a9de3892289593b3cEf335A3525`; SeasonalLandSale `0x25065122724b148DE2D1C5fD9CdE552DF9ea9199`; CombatAvatarNFT `0x0A6D01d540A51FDc2193487E629902fCee43273C`; CombatAvatarSale `0x9f0740A6001A1473f9A92a2F9ec14E51aA275852`; ProductionEngine `0xBb8AD1106C32B3cBb9F29fFF329daea1F5c7CB1E`; SeasonEventEngine `0x941af339A24C2f02764B38Cd5B13683f6CEDf02f`; LandProgression `0x81482bF3aD18688Cb6Efb8f693aeA78d5fbDC7C6`; AdminAssetController `0x17883eDD5eCa01dD25Db3c98995d04c68c7F3eb2`; CombatEngine `0xc7Fa6e1c6dB3c29E5af479Ac87d30Dd0f9fc3a19`.
- El reporte registra 175 transacciones de despliegue/configuración en Sepolia, 26.580.333 unidades de gas y estimación total de 0,0000229719949 ETH. La estimación corresponde a la simulación de fork y no es una auditoría de costos futuros.
- Admin y ambas tesorerías de prueba usan la wallet aprobada `0xB893c1812872C9fAae545c58212b26b5929B96f8` (modo single-owner de testnet).
- Las ventas de parcelas y avatares siguen sin iniciar. No se usó WLD real. Mainnet sigue bloqueada.
- La configuración de la demo para estos contratos está preparada en la rama de recuperación. Todavía no está publicada: Render despliega desde `main`, que debe incorporar primero el código fuente completo del stack. Las compras seguirán deshabilitadas mientras las ventas permanezcan detenidas.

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
- PrizeVault: tabla exacta de 30 posiciones, validación contra los BPS aprobados, empates que agrupan los puestos ocupados y reclamos únicos. La finalización y la asignación de premios avanzan en lotes de hasta 100 operaciones por transacción; los reclamos se habilitan solo al terminar todo el reparto.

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
- Commit 5cdce1689538950e5ad480d511e2c0a2715a7123: World Colonies contracts run 51414371280 y Contracts CI run 51414371082, ambos success. Hardhat: 77 pruebas passing; benchmark ranking-stress success; validación JavaScript web y scripts de despliegue success.
- La publicación estática de Render se verificó en estado live; no despliega contratos ni habilita ventas.

## Pendientes que bloquean producción

1. **Gas de cierre:** la finalización y asignación paginadas ya están implementadas. RankingEngine procesa hasta 100 participantes por llamada e incluye el empate completo del corte; PrizeVault descubre y paga cada grupo en lotes de hasta 100 pasos. Hay una prueba con 105 wallets empatadas que verifica la distribución y que no se habiliten reclamos prematuros. Falta medir gas en World Chain y probar empates mucho mayores; no existe máximo artificial de wallets.
2. Pruebas fuzz, invariantes y estrés adicionales para ranking, transferencias, elegibilidad, ataques y PrizeVault.
3. Verificar gas y rendimiento en World Chain; el benchmark Hardhat local no garantiza el gas de producción.
4. Pruebas manuales de UI con varias wallets en la demo Sepolia; el verificador de integración de solo lectura se ejecuta en CI.
5. Auditoría/revisión de seguridad independiente.
6. Completar parámetros económicos aún no fijados: tasa/suministro por temporada, liquidez inicial y financiación de premios cuando se agote el inventario inicial; política de premios no reclamados.
7. Pruebas manuales de UI con billeteras y contratos desplegados.

## Despliegue y fondos

- El núcleo de WORLD COLONIES está desplegado en World Chain Sepolia para demostración y pruebas.
- No hay contratos de WORLD COLONIES desplegados en Mainnet.
- No se han activado ventas ni se ha utilizado WLD real; el único token de pago configurado es MockWLD de Sepolia.
- Mainnet permanece bloqueada hasta completar implementación económica, pruebas y auditoría independiente.
- El preview web de Render es un sitio estático; su publicación no despliega contratos ni activa ventas.
- La administración de tesorería prevista es 2-de-3 con tres claves bajo control exclusivo del usuario; rotación con espera de 24 horas y posibilidad de cancelación durante la espera.

## Notas históricas

Las secciones históricas de versiones anteriores pueden contener referencias a top 20, RNG, combate asíncrono, topes de wallets o reglas provisionales. Esas referencias están obsoletas y no prevalecen sobre las reglas y estado actuales descritos arriba.


### Interfaz de combate y visibilidad pública

- El feed LIVE de ataques vive en la pantalla general del mundo, fuera del panel de parcela seleccionada, y es visible para todos los visitantes. Muestra wallet atacante, wallet defensora y resultado on-chain (importe robado en CLY o fallo); se actualiza por polling público.
- El panel lateral de parcela seleccionada solo muestra los datos de esa parcela y el resultado de la acción propia. El botón de ataque aparece únicamente cuando la parcela tiene producción disponible, no pertenece al jugador, el combate está en fase activa y quedan intentos. No se muestra el feed global en ese panel.
- Al confirmar una transacción, la web lee el evento `AttackResolved` del recibo y muestra en ese panel si el ataque tuvo éxito y cuánto CLY se robó, o si falló. Un rechazo/revertimiento se informa como ataque no ejecutado, no como un resultado on-chain.
