# Estado del proyecto — WORLD COLONIES

**Estado de trabajo:** rama `design/season-phases-and-land-levels`, PR #3 abierto en borrador. No hay contratos desplegados en World Chain Sepolia ni Mainnet. Mainnet continúa bloqueada y no se debe activar la venta.

## Reglas funcionales vigentes

- Cada temporada es independiente: token, parcelas, niveles, ranking y pozo propios.
- Preventa de 72 horas; después, 14 días productivos. Los primeros 7 días son protegidos y los últimos 7 permiten combate.
- Cada parcela tiene cinco niveles: producción de 1, 2, 4, 8 y 16 tokens por hora.
- Mejoras: 10, 20, 40 y 80 tokens, equivalentes a diez horas de producción al nivel actual. El pago se quema.
- La mejora liquida la producción pendiente al nivel anterior antes de cambiar la tasa.
- El jugador asigna tokens elegibles a ataque y defensa: 1 token = 1 punto porcentual de fuerza. La propuesta documentada utiliza reserva ofensiva por wallet y defensa por parcela; la granularidad defensiva aún debe confirmarse.
- Se mantienen cinco intentos de ataque por wallet cada seis horas.
- La compra de parcelas se distribuye 70% premios de temporada, 20% desarrollo/operación y 10% creador.

## Implementado en la rama de trabajo

- `SeasonManager`: preventa de 72 horas, temporada productiva de 14 días, 7 días protegidos y 7 días de combate.
- `SeasonalLandSale`: solo enruta ventas durante la ventana de preventa válida.
- `CombatEngine`: bloquea ataques fuera de la fase de combate, exige producción pendiente positiva y consume la reserva ofensiva elegida junto con la instantánea defensiva de la parcela; la asignación impide ataques simultáneos a la misma parcela. La curva de probabilidad y el porcentaje de botín siguen siendo provisionales.
- `SeasonToken`: quema autorizada de tokens para mejoras; descuenta elegibilidad desbloqueada primero y respeta tokens bloqueados.
- `ProductionEngine`: niveles efectivos 1–5, tasas 1/2/4/8/16 tokens por hora, costos 10/20/40/80, liquidación por tramos, conservación de fracciones y cambio de nivel atómico con quema.
- `ForceAllocationEngine`: asignación de tokens elegibles a reserva ofensiva por wallet y defensa por parcela; mantiene reservas bloqueadas, evita comprometer la misma reserva dos veces y congela la defensa de una parcela durante un ataque pendiente.
- Script de despliegue de Sepolia: fija nivel 1 en 1 token/hora, autoriza al motor de producción como burner y despliega/configura el módulo de asignación.

## Validación

- GitHub Actions completó con éxito la compilación de 39 archivos Solidity, 60 pruebas unitarias, la validación JavaScript del cliente web y la validación de scripts de despliegue en la revisión `2e8fb02b`.
- La revisión `93711034` compiló 39 archivos Solidity y aprobó 60 pruebas, incluyendo el adaptador Witnet, requests simultáneos en un mismo bloque y limpieza de solicitudes fallidas; también validó cliente web y scripts de despliegue.
- Los tests actuales incluyen niveles/mejoras, quema, asignación manual, reservas, locks, snapshots, expiración de ataques y producción fraccionada. Aún faltan fuzzing, invariantes amplias y pruebas de estrés.

## Pendientes principales

1. Aprobar la curva definitiva de probabilidad, límites operativos de fuerza y porcentaje de botín.
2. Validar Witnet Randomness como proveedor directo en World Chain: la matriz oficial incluye Worldchain en Verifiable Randomness. Se añadió `WitnetRandomnessProvider` y mocks/tests; falta confirmar direcciones/SLA/fees con Witnet, validar soporte de Sepolia y completar CI y pruebas reales antes de habilitar combate. Ver `docs/RANDOMNESS_RESEARCH.md`.
3. Resolver el NFT/registro de parcelas por temporada: el NFT actual es global y su límite de 18.000 es histórico, lo que no permite reiniciar parcelas por temporada.
4. Completar invariantes, fuzzing, pruebas de estrés con 18.000 parcelas/wallets, medición de gas y auditoría.
5. Completar el ciclo de despliegue de combate una vez validado el proveedor de aleatoriedad y confirmar parámetros económicos antes de activar venta.

## Arquitectura y seguridad

- Solidity/EVM es la fuente de verdad para propiedad, temporadas, producción, saldos elegibles, combate, ranking y premios.
- Rust puede utilizarse para indexación, analítica y simulaciones, nunca para adjudicar unilateralmente resultados económicos.
- Las parcelas NFT son soulbound; no se pueden transferir, vender ni reasignar. Cada temporada tiene IDs locales independientes 1–18.000 codificados en tokenIds globales compuestos.
- El token de cada temporada es independiente. Compras y transferencias normales no crean elegibilidad.
- No se han creado pools Uniswap ni aportado liquidez.
- El script bloquea Mainnet. No desplegar, activar venta ni combate antes de completar validación y seguridad.

## Repositorio y revisión

- Repositorio: https://github.com/maurioccelli-commits/WORLD-COLONIES
- Rama de trabajo: `design/season-phases-and-land-levels`
- PR #3: https://github.com/maurioccelli-commits/WORLD-COLONIES/pull/3
- Rama principal: `main` (sin integrar los cambios del PR).
