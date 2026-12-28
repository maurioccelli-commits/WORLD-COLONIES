# Pozo de premios, elegibilidad y ranking — WORLD COLONIES

**Estado:** reglas económicas y de elegibilidad definidas; los contratos de venta y premios, el indexador y el worker Merkle están en la rama candidata. El indexador aún no está alojado ni configurado; el workflow del worker está desactivado por defecto. No hay despliegue Mainnet y no se contratará auditoría externa paga.

## 1. Financiación del pozo

Las ventas de parcelas, avatares, escudos y potenciadores en WLD distribuyen cada ingreso de esta forma:

- 72,5% al pozo de premios de la temporada.
- 12,5% a desarrollo y operación.
- 10% al creador.
- 5% a liquidez del token de temporada.

El pozo se conserva en WLD y permanece separado de los fondos de desarrollo, creador y liquidez. El 5% de liquidez puede acumularse en el contrato de venta o enviarse a la tesorería configurada; todavía no crea ni financia por sí solo el pool Uniswap. El precio confirmado de cada parcela es 1 WLD. Escudos y potenciadores también usan el mismo reparto 72,5/12,5/10/5.

Hay 16.500 parcelas destinadas a venta y 1.500 parcelas reservadas para premios especiales (18.000 en total). El precio de 1 WLD por parcela está confirmado; los scripts usan ese valor por defecto en testnet y exigen configuración explícita en Mainnet.

## 2. Tabla de premios

La distribución de 30 posiciones, expresada en BPS sobre 10.000, es:

| Puesto | Premio | BPS |
|---|---:|---:|
| 1.º | 20% | 2.000 |
| 2.º | 15% | 1.500 |
| 3.º | 10% | 1.000 |
| 4.º | 8% | 800 |
| 5.º | 7% | 700 |
| 6.º | 6% | 600 |
| 7.º | 5% | 500 |
| 8.º | 4% | 400 |
| 9.º | 3% | 300 |
| 10.º | 2% | 200 |
| 11.º–20.º | 1,5% cada uno | 150 cada uno |
| 21.º–30.º | 0,5% cada uno | 50 cada uno |
| **Total** | **100%** | **10.000** |

Si hay menos de 30 participantes efectivos, se pagan únicamente las posiciones ocupadas: los porcentajes de puestos vacantes **no se redistribuyen**. Esos fondos permanecen reservados en el vault durante 30 días desde el cierre; después pueden asignarse a administración mediante el barrido. Si hay empates, el grupo comparte por igual la suma de los porcentajes de las posiciones consecutivas que ocupa. La dirección de wallet solo ordena de forma determinista las hojas Merkle y nunca desempata ni altera la cuota igualitaria.

Los importes se redondean hacia abajo a la unidad mínima de WLD; los residuos indivisibles permanecen contabilizados en el vault.

## 3. Elegibilidad

El ranking se basa en el saldo elegible separado del saldo ERC-20:

**Generan elegibilidad**
- Producción reclamada y acreditada al jugador.
- Producción obtenida mediante robos válidos, descontada al propietario y acreditada al atacante en una operación atómica.

**No generan elegibilidad**
- CLY comprado en Uniswap.
- CLY recibido mediante una transferencia ERC-20 ordinaria.
- Tokens comprados o transferidos que se utilicen para atacar.

Los tokens comprados o recibidos sí pueden utilizarse para las mecánicas del juego. La elegibilidad es un ledger separado. El indexador usa `eligibleBalanceOf(wallet)` y `landCountOf(wallet)` en el bloque de snapshot.

## 4. Ranking final mediante indexador y Merkle

El ranking final se calcula fuera de la blockchain mediante un indexador. La fuente de verdad de los saldos elegibles sigue siendo el contrato; el indexador reconstruye el estado desde los eventos y consulta los saldos elegibles en el bloque de snapshot.

Orden determinista:
1. Saldo elegible descendente.
2. Dirección de wallet ascendente para ordenar wallets empatadas.

La hoja Merkle liga `seasonId`, `snapshotBlock`, `account`, `eligibleScore`, `rank` y `amount`. La raíz se publica en `MerklePrizeVault` por el administrador o por una wallet autorizada para esa temporada. El administrador puede revocar esa autorización y cancelar una raíz no finalizada durante el período de revisión.

**Límite importante:** el contrato valida la prueba individual y las condiciones de cobro, pero no puede demostrar por sí solo que el indexador incluyó correctamente a todos los participantes ni que el ranking completo está libre de omisiones. El período de revisión de 24 horas es una ventana de revisión operativa, no un mecanismo on-chain de fraude/desafío. La publicación puede ejecutarla el administrador o el finalizador autorizado de esa temporada; el administrador conserva la facultad de revocar el permiso y cancelar una raíz antes de finalizarla.

## 5. Condición obligatoria para cobrar

Cada ganador debe conservar íntegramente, desde el snapshot de cierre hasta reclamar, el saldo elegible exacto registrado en la hoja Merkle.

Para cobrar:
1. La prueba Merkle debe corresponder a la temporada, bloque, wallet, saldo elegible, puesto e importe.
2. El contrato comprueba que el saldo elegible actual coincide exactamente con el saldo del snapshot.
3. En la misma transacción, el contrato quema ese saldo elegible y entrega el premio WLD.

Si el ganador vende, transfiere o gasta cualquier parte de sus tokens elegibles antes de reclamar, pierde la condición de cobro. No se impide la transferencia después de la finalización; el usuario decide libremente, pero la transferencia consume elegibilidad y hace que el claim deje de ser válido. Las compras entrantes no restauran la elegibilidad.

El plazo para reclamar es de 30 días desde el timestamp de cierre de la temporada. Después, el barrido asigna a administración todo el saldo restante del pozo: premios no reclamados, porcentajes de puestos vacantes y residuos indivisibles.

## 6. Cierre y operación

- La producción se liquida hasta el segundo exacto de cierre, incluida la fracción final.
- El ranking usa el bloque snapshot de cierre y la raíz Merkle se prepara fuera de cadena.
- La raíz se publica por el administrador o un finalizador autorizado por temporada; se revisa durante 24 horas. El cierre final posterior es permissionless.
- Los reclamos son individuales y atómicos: validar prueba, comprobar saldo elegible exacto, quemar saldo y pagar WLD.
- `finalize-merkle-season.js` admite la wallet administradora o una wallet autorizada para esa temporada; el workflow autónomo está incorporado pero desactivado por defecto.
- El indexador todavía no está alojado y `rankingApiUrl` permanece vacío. El worker se ejecutará mediante GitHub Actions cuando se configure y autorice su wallet operativa.

## 7. Ranking LIVE y feed de ataques

El ranking LIVE debe consumir el API de solo lectura del indexador. El resultado LIVE es informativo durante la temporada; el ranking final se fija con el snapshot y la raíz Merkle.

El feed de ataques muestra únicamente eventos `AttackResolved` confirmados por el contrato, con direcciones de atacante/defensor, parcela y CLY robado. Un ataque sin botín se muestra como fallo; no se muestran solicitudes pendientes ni resultados simulados.

## 8. Pendiente antes de producción

- Alojar y monitorear el indexador; configurar `rankingApiUrl`.
- Configurar y autorizar la clave operativa del worker Merkle, cuyo permiso de publicación está limitado por temporada y puede revocarse. El workflow de GitHub Actions ya está incorporado, pero permanece desactivado por defecto.
- Validar los lotes de finalización y el gas en World Chain.
- Completar revisión interna de permisos, invariantes, pruebas automatizadas y análisis estático; no se contratará auditoría externa paga.
- Implementar el gestor de liquidez AMM. La contraparte CLY saldrá de la tesorería del proyecto; fee tier, rango, capital y política de gestión siguen pendientes.

No se debe desplegar Mainnet ni fusionar esta candidata hasta completar esas verificaciones y recibir autorización explícita.
