# WORLD COLONIES — registro de continuidad

Última actualización: 2026-12-28 (UTC-03:00)
Repositorio: maurioccelli-commits/WORLD-COLONIES
PR de trabajo: [#26](https://github.com/maurioccelli-commits/WORLD-COLONIES/pull/26)
Rama: `optimization/atomic-sales-merkle-ranking`

## Estado de control

- PR #26: abierto, en borrador (`draft=true`), no fusionado.
- No desplegar esta candidata ni enviar transacciones reales desde ella sin autorización expresa.
- No activar, reanudar, crear ni ampliar recursos de Render/Railway sin autorización expresa.
- Render se mantiene para desarrollo. Railway queda como destino de producción cuando el usuario active/pague Hobby.
- No contratar auditoría externa paga; la revisión será interna mediante pruebas, análisis estático y revisión de permisos e invariantes.

## Último commit y CI

Último HEAD comprobado: `5d2fa5f4e77e09a57d13bdacb337408ba5fd432d`.

Para ese commit:
- `World Colonies contracts`: success.
- `Devnet CI`: success.
- `Contracts CI`: in_progress en la última consulta; el contenedor PostgreSQL temporal inició correctamente, instalación y verificaciones de dependencias pasaron, y compilación estaba ejecutándose.
- Job `ranking-stress`: success.
- La prueba PostgreSQL de integración todavía no había comenzado en esa consulta. No declarar validada la persistencia hasta que el step **Test external eligibility indexer and Merkle allocation** termine con éxito.

La ejecución de Contracts CI es run ID `52353197790`; job Hardhat ID `161925912354`; job ranking-stress ID `161925912967`.

## Trabajo PostgreSQL del indexador ya incorporado

Archivos principales:
- `contracts/scripts/ranking-indexer-store.js`
- `contracts/scripts/ranking-indexer-server.js`
- `contracts/scripts/ranking-indexer-postgres.integration.test.cjs`
- `contracts/scripts/ranking-indexer-postgres.md`
- `contracts/package.json` y lockfile
- `.github/workflows/contracts-ci.yml`

Comportamientos implementados:
1. Inserción de candidatos por lotes.
2. Escritura transaccional de candidatos y cursor por chunk.
3. Protección contra escrituras antiguas que sobrescriban el cursor/hash más reciente.
4. Serialización de escaneos concurrentes dentro del proceso por temporada.
5. En producción, el servidor exige `DATABASE_URL`; no permite iniciar silenciosamente con memoria volátil.
6. Verifica que el RPC entregue el hash del bloque antes de persistir el cursor.
7. Prueba opt-in de integración PostgreSQL: recuperación tras reinicio, orden de escrituras/cursor/hash, recuperación de candidatos, rewind y health check.
8. Contracts CI levanta PostgreSQL 16 efímero para ejecutar la prueba real sin depender de Render/Railway y sin generar gasto de hosting.

Limitación conocida: todavía se requiere una sola instancia del indexador por chain/SeasonManager/season. Falta implementar distributed scan leasing para concurrencia multi-instancia.

## Próximo paso exacto

1. Consultar run `52353197790` y job `161925912354`.
2. Esperar a que termine compilación, tests unitarios y step de integración PostgreSQL.
3. Si falla, obtener logs del job, corregir únicamente la causa y esperar CI nuevo.
4. Si pasa, registrar SHA y resultado exacto del step; después seguir con la siguiente tarea pendiente del proyecto.
5. Mantener PR #26 en draft, sin merge ni despliegue, hasta autorización explícita.

## Decisiones ya cerradas — no volver a plantearlas como pendientes

- Reparto de ventas: 72,5% premios / 12,5% desarrollo y operación / 10% creador / 5% tesorería de liquidez.
- Los precios iniciales de referencia son parcela 1 WLD, avatar 2,50 WLD, escudo 0,05 WLD y potenciador 0,05 WLD; precios configurables por temporada antes de iniciar y congelados al comenzar.
- CLY para emparejar liquidez AMM proviene de la tesorería del proyecto. El gestor AMM todavía debe implementarse; no volver a preguntar por la fuente de CLY.
- Las parcelas se venden durante toda la temporada.
- Los avatares se habilitan automáticamente al comenzar fase 2 según reloj on-chain.
- El robo afecta únicamente la producción pendiente no reclamada que sigue en la parcela; nunca el CLY ya reclamado/acreditado en la wallet.
- El ataque no bloquea ni quema el CLY asignado a los avatares.
- La fuerza de ataque se calcula con el saldo CLY actual de la wallet dividido entre los avatares; no se bloquea, reserva ni quema CLY al atacar. La defensa se calcula por nivel y especialización, sin reservas de CLY.
- Escudo: 0,05 WLD, 3 horas, máximo dos usos diarios por parcela.
- Potenciador: 0,05 WLD, +25 puntos porcentuales fijos por ataque, máximo 125%.
- Ranking: indexador externo de hasta 100 ganadores; puntuación histórica on-chain como fuente de verdad; snapshot/Merkle al cierre; claim exige parcela de la temporada y quema CLY equivalente a la puntuación exacta antes de pagar.
- Los pesos de las posiciones ocupadas se normalizan para distribuir el pozo completo; premios no reclamados siguen la regla de 30 días.
- No habrá auditoría externa paga.

## Infraestructura y gastos

- CI PostgreSQL usa un contenedor temporal de GitHub Actions; no usa Render ni Railway.
- No se ha creado una base de datos de producción ni se han activado servicios.
- No almacenar secretos, URLs privadas con credenciales, claves RPC privadas ni claves de wallet en este documento.
