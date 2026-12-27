# Estado del proyecto — WORLD COLONIES

**Actualizado: 27-12-2026.** Esta sección inicial es la referencia vigente. Las notas históricas posteriores pueden describir versiones anteriores y no prevalecen sobre estas reglas.

## Despliegue de demostración en World Chain Sepolia — 27/12/2026

- Workflow de recuperación #14: run 52033773356, resultado success. Se reutilizaron el MockWLD existente, SeasonManager y Season 1; no se desplegó ni acuñó otro token.
- World Chain Sepolia (chain ID 4801). Los contratos de temporada y sus direcciones verificadas están registrados en el PR #17 y en el informe del workflow.
- Las ventas de parcelas y avatares permanecen detenidas. No se utilizó WLD real, no se desplegó Mainnet y no se habilitaron ventas.
- La configuración de producción de la Mini App permanece en chain ID 480 con direcciones Mainnet sin configurar. El cliente actual rechaza chain ID 4801 y solo conecta dentro de World App; por tanto, las direcciones Sepolia no se deben copiar a web/config.js ni presentar como una demo jugable desde el navegador. La vista Render sigue siendo una vista previa visual hasta implementar y validar un modo de demostración separado.

## Producto y reglas aprobadas

- Mundo de 18.000 parcelas: IDs 1–16.500 para venta e IDs 16.501–18.000 reservados para recompensas especiales. No existe un límite artificial de wallets.
- Duración de temporada configurable al crearla (15 días por defecto); tres fases de igual duración: Producción, Producción y ataques, y Guerra total.
- Ataques habilitados en fases 2 y 3. Cada avatar permite un intento por ronda fija de seis horas; las rondas argentinas comienzan a las 22:00, 04:00, 10:00 y 16:00 (UTC−3). Cada atacante puede atacar un objetivo una sola vez por ronda.
- La reserva ofensiva queda bloqueada seis horas desde su asignación, independientemente del límite fijo de rondas, y se distribuye por igual entre los avatares del atacante.
- La reserva defensiva se divide por igual entre todas las parcelas del defensor. Cada cuota se normaliza por nivel: 100/200/400/800/1.600 CLY para alcanzar 100%; las parcelas defensivas desde nivel 2 pueden alcanzar 110%.
- Todos los tokens asignados cuentan para fuerza sin importar su origen. Compras y transferencias ordinarias no generan elegibilidad para ranking ni premios.
- Mejoras base: 10/20/40/80 CLY. Las especializaciones minera y defensiva aplican un recargo del 25% en cada mejora, sin acumulación.
- Botín determinista: R = P × 0.50 × ((F_A − F_D) / F_A), solo si F_A > F_D; P es la producción disponible al atacar.
- X2 afecta exclusivamente la producción generada dentro de su intervalo. Los eventos se configuran antes del inicio y el calendario queda congelado al comenzar la temporada.
- Venta de parcelas: 70% premios, 20% desarrollo/operación, 10% creador. Ranking de 30 posiciones, con distribución de empates y puestos vacantes conforme a los contratos.

## Contratos implementados

- SeasonalLandNFT y SeasonalLandSale: parcelas soulbound; IDs de venta 1–16.500 y reserva administrativa 16.501–18.000.
- SeasonManager y SeasonToken: token independiente por temporada y saldo elegible separado.
- ProductionEngine: producción por parcela, reclamación por lotes y liquidación exacta hasta `endTime`, incluida fracción proporcional.
- SeasonEventEngine: calendario de multiplicadores por temporada; autoridad administrativa derivada de `SeasonManager.owner()`; calendario inmutable desde el inicio.
- CombatAvatarNFT y CombatAvatarSale: avatares soulbound, precio de 2,50 WLD y compra ilimitada por wallet.
- CombatEngine: combate determinista en fases 2 y 3, capacidad de intentos igual a avatares, rondas argentinas fijas, reservas separadas y defensa normalizada por nivel.
- LandProgression: niveles 1–5, costos base y recargo especializado del 25%; escala de protección 100/200/400/800/1.600 CLY y tope defensivo de 110%.
- RankingEngine y PrizeVault: ranking de 30 posiciones, empates, puestos vacantes, procesamiento por lotes y reclamos únicos.

## Web LIVE

- URL de vista previa: https://world-colonies-visual-preview.onrender.com/
- Cliente web estático en Render, independiente de los contratos.
- El ranking y el feed muestran información derivada de eventos y lecturas on-chain.
- La interfaz de parcelas muestra la protección efectiva por parcela a partir de la reserva defensiva activa, el nivel y el tope contractual; no usa el saldo total de la wallet como porcentaje de defensa.

## Validación automatizada reciente

- **CI final aprobada** sobre el head de código `544c5f52fc9a23e37bc9ca96cc2d46a643a8ab68`: 50 archivos Solidity compilados; 132 pruebas Hardhat aprobadas; 16 scripts web validados; 12 pruebas web/admin-health, 2 pruebas Safe Transaction Builder y 6 pruebas de cableado Sepolia/keeper aprobadas; 10 pruebas Devnet aprobadas, incluido el smoke test real; auditoría npm del runtime Devnet con 0 vulnerabilidades; ranking stress con 18.050 participantes en Hardhat local. Ambos jobs completados correctamente: https://github.com/maurioccelli-commits/WORLD-COLONIES/actions/runs/51715400653.
- La herramienta de contratos conserva un aviso low de `elliptic` GHSA-848j-6mx2-7j84, sin versión corregida upstream; está documentado junto con sus mitigaciones en `docs/SECURITY_AUDIT_NOTES.md`.
- El test de liquidación cubre 100 parcelas, 32 ventanas X2 y un grupo de empate grande, ejecutando cuatro tandas de 25 parcelas para evitar agotamiento de gas. El keeper usa 25 por defecto; el contrato acepta hasta 100 si el operador comprueba el gas disponible.
- Después del commit validado solo se modificó documentación; no hubo cambios de código posteriores a la CI.

## Pendientes que bloquean producción

1. **Gas de cierre:** la finalización y asignación paginadas ya están implementadas. RankingEngine procesa hasta 100 participantes por llamada e incluye el empate completo del corte; PrizeVault descubre y paga cada grupo en lotes de hasta 100 pasos. Hay una prueba con 105 wallets empatadas que verifica la distribución y que no se habiliten reclamos prematuros. Falta medir gas en World Chain y probar empates mucho mayores; no existe máximo artificial de wallets.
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
- El alcance, correcciones y limitaciones de la revisión de seguridad están en [SECURITY_AUDIT_NOTES.md](SECURITY_AUDIT_NOTES.md).
- La etapa actual usa una billetera administradora individual controlada por el propietario del proyecto. La arquitectura permite migrar a una Safe 2-de-3 en una etapa futura; las EOA firmantes de esa Safe tendrán consulta, pero las operaciones onlyOwner deberán ejecutarse desde la propia Safe.

## Notas históricas

Las secciones históricas de versiones anteriores pueden contener referencias a top 20, RNG, combate asíncrono, topes de wallets o reglas provisionales. Esas referencias están obsoletas y no prevalecen sobre las reglas y estado actuales descritos arriba.


### Interfaz de combate y visibilidad pública

- El feed LIVE de ataques vive en la pantalla general del mundo, fuera del panel de parcela seleccionada, y es visible para todos los visitantes. Muestra wallet atacante, wallet defensora y resultado on-chain (importe robado en CLY o fallo); se actualiza por polling público.
- El panel lateral de parcela seleccionada solo muestra los datos de esa parcela y el resultado de la acción propia. El botón de ataque aparece únicamente cuando la parcela tiene producción disponible, no pertenece al jugador, el combate está en fase activa y quedan intentos. No se muestra el feed global en ese panel.
- Al confirmar una transacción, la web lee el evento `AttackResolved` del recibo y muestra en ese panel si el ataque tuvo éxito y cuánto CLY se robó, o si falló. Un rechazo/revertimiento se informa como ataque no ejecutado, no como un resultado on-chain.


## Devnet online de pruebas

- Servicio Render: https://world-colonies-devnet.onrender.com/ (plan free, región Ohio, servicio Docker independiente).
- Red EVM aislada chainId 31338, Mock WLD, token de temporada CLY y ETH ficticio para gas.
- Ocho bots con billeteras independientes; el primer bot controla tres parcelas y los otros siete una cada uno.
- Simulación automatizada: una hora de juego cada 30 segundos; los bots reclaman producción, atacan y ejecutan auditorías de conservación de suministro y elegibilidad.
- RPC público limitado a transacciones firmadas; se bloquean eth_sendTransaction, eth_sign, typed-data signing, personal signing y métodos de control/debug. Faucet de prueba entrega 100 ETH ficticios y 1.000 mWLD con cooldown de 30 minutos por wallet y 60 segundos por IP.
- CI de Devnet y smoke test de despliegue aislado aprobados.
- Limitación: plan gratuito efímero, sin disco persistente; cada reinicio/redeploy reinicia la cadena. No equivale a disponibilidad 24/7 ni a una red de producción.
