# Estado del proyecto — WORLD COLONIES

**Rama de trabajo:** design/season-phases-and-land-levels. **PR #3:** abierto en borrador. Los cambios no están integrados en main. No hay contratos estacionales desplegados en Sepolia ni Mainnet; Mainnet permanece bloqueada. Ningún contrato está auditado.

## Diseño funcional vigente

- Temporada: preventa 72 horas; producción 15 días en fases de 5 días (Preparación, Conflicto y Guerra total).
- Intertemporada: cierre completo, pausa de preparación de 3 días y luego preventa de 72 horas de la temporada siguiente.
- Compras de parcelas abiertas en preventa y Preparación; cierran al comenzar Conflicto.
- 18.000 parcelas máximas iniciales: 16.500 venta y 1.500 reserva de recompensas.
- Parcelas NFT soulbound. Niveles 1–5 producen 1/2/4/8/16 tokens por hora; mejoras cuestan 10/20/40/80 y queman el pago.
- Especialización elegible al mejorar por primera vez: minera, defensiva o ninguna. Bonos por nivel y recargo especializado según especificación.
- Ataques inmediatos y deterministas. Cada avatar comprado con WLD permite un ataque; no hay límite de compra. La primera ofensiva inicia una ventana de seis horas y los avatares no usados expiran al vencer.
- Reserva ofensiva por wallet y defensa por parcela. Las cantidades bloqueadas no se queman ni reducen elegibilidad; ataque y defensa usan la misma escala de fuerza por nivel. Cada ataque compromete una parte distinta de la reserva; esa parte no se reutiliza y permanece bloqueada hasta el vencimiento de la ventana. Los tokens no se queman ni se consumen.
- Tokens comprados y elegibles tienen igual valor de fuerza. La elegibilidad proviene de producción y robos exitosos; compras/transferencias normales no la crean.
- Reclamos de producción: una vez por hora por parcela. El botín de combate no reinicia el reloj; una mejora que liquida y acredita producción pendiente sí reinicia el intervalo de esa parcela.
- Botín: R = P × 0.50 × (FA − FD) / FA, solo si FA > FD; empate para defensor. Cada ataque descuenta solo R del derecho pendiente; el remanente sigue siendo atacable y se liquida al propietario al reclamar o cerrar.
- Pausa de emergencia: congela calendario, producción, ventanas y cooldowns. El plazo de premios de 30 días sigue corriendo en tiempo real desde el cierre real de temporada.
- Distribución de ventas de parcelas: 70% premios, 20% operación/desarrollo, 10% creador. Premio top 30.

## Implementado en la rama de trabajo

- SeasonManager: temporadas, fases 5/5/5, preventa, pausa global, reloj virtual y registro del timestamp real de cierre.
- SeasonalLandNFT y SeasonalLandSale: parcelas soulbound y compra con WLD, ventana de venta y reparto 70/20/10.
- SeasonToken: ERC-20 por temporada, saldo elegible, checkpoints, transferencias sin elegibilidad, bloqueo simétrico y consumo no elegible primero en gastos. Al cierre congela el puntaje; las transferencias posteriores no lo alteran y la liquidación final sí sincroniza producción pendiente antes de cerrar ranking.
- ProductionEngine: producción por segundo, niveles, especializaciones, fracciones, reclamo horario independiente, botín parcial acumulado por parcela y liquidación final por lotes. El comando finalize:season procesa los lotes, finaliza premios y verifica el cierre.
- ForceAllocationEngine: reservas de ataque por wallet y defensa por parcela, locks de seis horas y compromiso acumulativo por ataque sin quemar tokens.
- AvatarShop: avatares comprados con WLD, un ataque por avatar y expiración de derechos no usados seis horas después del primer ataque.
- CombatEngine: ataque determinista e inmediato, fórmula de botín y liquidación parcial del derecho de producción; ataques sucesivos no pueden duplicar producción.
- ShieldEngine, AttackBoostEngine y ObjectiveEngine: escudos, potenciadores y recompensas de objetivos. SeasonEventRegistry: calendario, límites, metadatos, registro y toggle administrativo; deshabilitado por defecto y sin efectos sobre producción, combate, emisión, inventario o ranking.
- RankingEngine y PrizeVault: heap de puntuación, liquidación final, distribución de premios y plazo real de reclamación.
- Cliente web: conexión de wallet, consultas de temporada/parcelas, reclamos, mejoras, asignación de fuerza, compra de avatares, ataques inmediatos, escudos y objetivos. No muestra eventos.
- SeasonEventRegistry: desplegado por temporada, apagado por defecto, sin eventos ni efectos de juego al lanzamiento; fechas/cupos limitados a la temporada y registros congelados durante pausa.

## Validación y pendientes

- Última CI verde: commit `b5d4dec`, 95 pruebas aprobadas, 42 archivos Solidity compilados y validación del JavaScript inline del cliente. Después se añadieron pruebas integrales de objetivos y snapshot de ranking, y se corrigieron la reserva de recompensa y la sincronización final de elegibilidad. Esos cambios posteriores aún requieren una nueva ejecución CI; no se consideran validados por el resultado anterior.
- Pendiente: CI completo sobre el HEAD actual; después, pruebas amplias de invariantes, fuzzing, concurrencia, gas y estrés hasta 18.000 parcelas; auditoría independiente y despliegue de prueba en Sepolia.
- Precio comercial de avatar y destinatario de sus ingresos se configuran por variables de entorno; no se habilitan ventas de avatares si faltan. Los eventos guardan solo configuración/registro; la aplicación futura de bonus y recompensas no está conectada al juego y los eventos permanecen deshabilitados.
- `finalize-season.js` automatiza la liquidación por lotes; falta medir gas y validar el flujo completo con inventario de 18.000 parcelas en una red de prueba.
- La rotación de claves Safe con espera de 24 horas y cancelación 2-de-3 requiere un módulo externo compatible y auditado. El script de nuevas temporadas todavía opera directamente con owner EOA; bajo Safe, la creación/configuración administrativa se ejecuta mediante Safe UI según el runbook.
- No crear pool Uniswap ni activar ventas antes de validar contratos, WLD, direcciones y parámetros de temporada.
- No desplegar ni integrar PR #3 sin autorización expresa.

## Repositorio

- Repositorio: https://github.com/maurioccelli-commits/WORLD-COLONIES
- Rama: design/season-phases-and-land-levels
- PR: https://github.com/maurioccelli-commits/WORLD-COLONIES/pull/3
