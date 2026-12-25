# Cliente web — WORLD COLONIES

Cliente HTML/CSS/JavaScript ligero, optimizado para móvil y Android. Utiliza ethers v6 desde CDN y contratos como fuente de verdad.

## Versión de vista previa

La vista web publicada es:

https://world-colonies-visual-preview.onrender.com/

La vista previa permite revisar la navegación, el globo de 18.000 parcelas, las pantallas de colonia, combate, ranking y reglas. Mientras las direcciones de contratos permanezcan en cero, no conecta operaciones de juego ni simula resultados reales.

## Funciones de la interfaz

- Conectar una billetera y cambiar a World Chain Sepolia (chainId 4801) o a la red configurada.
- Consultar WLD, token de temporada, saldo elegible y estado de temporada.
- Comprar parcelas cuando la venta on-chain esté configurada y activada.
- Explorar el globo de 18.000 parcelas y consultar territorios.
- Reclamar producción en lotes de hasta 50 parcelas.
- Ejecutar ataques deterministas mediante CombatEngine cuando esté configurado.
- Asignar CLY expresamente a ataque (bloqueo de seis horas y reparto entre avatares) y a la reserva general de defensa (reparto entre parcelas); los tokens reservados no se pueden transferir ni contar dos veces.
- Mejorar parcelas por temporada, eligiendo especialización al pasar de nivel 1 a 2; solo la especialización defensiva permite alcanzar hasta 110% de defensa, mientras las demás quedan limitadas a 100%.
- Ver el ranking LIVE durante la temporada sin conectar billetera: el cliente consulta el top 30 on-chain cada 15 segundos mediante un proveedor RPC de solo lectura. El objetivo operativo es mantener el retraso por debajo de un minuto; depende de la disponibilidad del RPC y de la inclusión/confirmación de los bloques.
- Ver el feed de ataques confirmados en la pantalla del mundo sin conectar billetera. Cada línea muestra la dirección completa de la billetera atacante y defensora, nunca el nombre de usuario. Un robo muestra la cantidad exacta de CLY; un ataque sin botín muestra “y falló”.
- Consultar el pozo WLD y reclamar premios cuando el contrato los haya finalizado.
- Mostrar una pestaña administrativa protegida para el propietario on-chain o los tres firmantes de una Safe compatible 2-de-3 (diagnóstico de solo lectura para firmantes individuales).
- Ejecutar comprobaciones independientes de RPC, temporadas, parcelas, avatares, producción, combate, ranking y premios, con estados OK, DEGRADADO, FALLO, SIN CONFIGURAR y SIN COMPROBAR.
- Verificar una asignación de premio y, conectando la propia Safe, usar el pago manual de emergencia del PrizeVault para un ganador ya asignado. No modifica el ranking ni permite pagos duplicados.

## Eventos de combate y privacidad

El feed lee el evento AttackResolved directamente del contrato CombatEngine. No presenta intentos pendientes ni resultados no confirmados. El formato visible es:

- `0x... atacante ... atacó a 0x... defensor ... y robó 0.25 CLY`
- `0x... atacante ... atacó a 0x... defensor ... y falló.`

Solo se muestran direcciones públicas de la cadena y datos del evento. No se consulta ni publica un nombre de usuario.

El ranking en vivo utiliza RankingEngine.topEntries(30), una lectura acotada sobre el heap on-chain. La consulta no altera ni finaliza el ranking.

## Configuración

Editar `web/config.js` con las direcciones entregadas por un despliegue verificado en Sepolia:

- `chainId`: 4801 para Sepolia; 480 para Mainnet. Mainnet continúa bloqueada.
- `seasonId`: ID de temporada desplegada; 0 selecciona automáticamente la temporada disponible.
- `deploymentBlock`: bloque de despliegue de SeasonalLandNFT, usado para indexar parcelas.
- `combatDeploymentBlock`: opcional; primer bloque del CombatEngine de esa temporada para iniciar la lectura del feed de ataques.
- `seasonTokenPoolUrl` o `seasonTokenPoolUrls[seasonId]`: URL del mercado, si existe un pool aprobado.
- `contracts`: direcciones de SeasonManager, LandNFT, LandSale, PrizeVault, CombatAvatarNFT y CombatAvatarSale.
- `seasonContracts[seasonId]`: direcciones de ProductionEngine, CombatEngine, RankingEngine y LandProgression.

No se incluyen claves privadas, frases semilla ni secretos. El jugador firma las transacciones desde su propia billetera. Las ventas deben permanecer desactivadas hasta contar con autorización expresa.

## Actualización de datos

- Ranking y feed de combate: sondeos cada 15 segundos.
- Datos de cuenta, parcelas y saldos: actualización general cada 45 segundos o después de una acción del jugador.
- El cliente muestra datos confirmados en la cadena; el retraso real depende del RPC. Si el proveedor está caído o limita las consultas, la etiqueta LIVE no implica disponibilidad garantizada.

## Ejecutar localmente

Servir la carpeta `web` con cualquier servidor estático; no abrir el HTML directamente como archivo local.

```bash
npx serve web
```

El cliente permanece en modo de vista previa sin contratos mientras las direcciones sean cero.
## Organización del código

La página carga scripts clásicos separados en este orden: `config.js`, coordinador de refrescos, núcleo, temporadas, tokens, billetera, parcelas, producción, avatares, combate, ranking, premios, sincronización pública y globo. Se mantienen scripts clásicos para conservar los manejadores visuales existentes; las declaraciones compartidas deben ser únicas y respetar el orden validado por `validate.js`.

La validación se ejecuta desde `contracts/` con `npm run test:web`. Comprueba que los módulos existan, estén cargados en orden, compilen por separado y juntos compartan un ámbito global válido. También ejecuta las pruebas del coordinador de refrescos y de clasificación del estado de salud.


Los módulos de avatares, combate, ranking y sincronización pública se mantienen separados para que un error de ranking no detenga el feed de combate ni la vista de parcelas.

## Administración y salvaguarda de premios

- La pestaña de administración solo se muestra a la cuenta propietaria de `SeasonManager` o a un firmante de una Safe compatible con tres propietarios distintos, umbral 2 y ningún módulo habilitado.
- **Etapa actual:** la administración usa una billetera individual propietaria. Esa cuenta puede ejecutar las operaciones contractuales autorizadas. Si el propietario es una Safe futura, los firmantes individuales pueden consultar, pero las operaciones deben ejecutarse desde la propia Safe; no se intenta enviar una llamada `onlyOwner` desde la EOA de un firmante.
- El panel de salud consulta los contratos y módulos reales. Una dirección en cero se informa como SIN CONFIGURAR, nunca como OK; cada resultado muestra detalle y hora de comprobación.
- La entrega manual de premios exige que el ranking y la asignación on-chain estén finalizados, que exista un importe asignado y que no haya sido cobrado. `claimPrizeFor` paga exactamente ese importe y comparte el bloqueo contra doble cobro con el reclamo normal.
- El despliegue usa `ADMIN_OWNER_ADDRESS`; si se omite, la cuenta operadora queda como propietaria. El mismo campo admite una Safe compatible para una etapa futura. No se requiere `ADMIN_MULTISIG_ADDRESS` en la etapa individual.
- Las concesiones manuales de parcelas y avatares sí están implementadas mediante `AdminAssetController`, con verificación de `PlayerRegistry`, límites y comprobaciones contractuales.

## Registro y administración de activos

- La pestaña Mi colonia permite registrar la wallet en `PlayerRegistry`. El registro es permanente y se consulta on-chain.
- La pestaña Administración permite verificar destinatario, ID libre de parcela, tipo y nivel antes de ejecutar. `AdminAssetController.grantLand` realiza el mint y la asignación de progresión atómicamente.
- Tipos de parcela: común (0), minera (1) y defensiva (2). Niveles admitidos: 1 a 5. Los avatares se conceden en lotes de 1 a 100 por operación.
- Con propietario individual, las concesiones se ejecutan desde esa wallet. Si el propietario es una Safe, la interfaz de firmantes es de consulta y las llamadas administrativas deben prepararse/ejecutarse desde la Safe.
- La progresión de cada temporada futura debe desplegarse y vincularse antes de su `startTime`. El contrato bloquea el enlace desde el inicio y valida que la progresión pertenezca al mismo manager, temporada, NFT, propietario y controlador.
- El panel permite continuar el cierre de temporada en lotes de hasta 100 pasos mediante `PrizeVault.processSeasonFinalization`. No modifica el ranking: solo completa el procesamiento ya definido por contrato.



- La pestaña Mi colonia permite registrar la wallet en `PlayerRegistry`. El registro es permanente y se consulta on-chain.
- La pestaña Administración permite verificar destinatario, ID libre de parcela, tipo y nivel antes de ejecutar. La operación de parcela usa `AdminAssetController.grantLand`, que realiza el mint y la asignación de progresión atómicamente.
- Tipos de parcela: común (0), minera (1) y defensiva (2). Niveles admitidos: 1 a 5. Los avatares se conceden en lotes de 1 a 100 por operación.
- Para ejecutar concesiones debe abrirse el panel como Safe 2-de-3; los firmantes individuales pueden consultar, pero no ejecutar.
- En temporadas futuras, primero se despliega la progresión bajo propiedad de la Safe y se vincula con `setSeasonProgression` desde la propia Safe. El panel marca como DEGRADADO el módulo si esa asociación falta.

- El panel de administración incluye una salvaguarda para continuar el cierre de temporada en lotes de hasta 100 pasos mediante la función permissionless `PrizeVault.processSeasonFinalization`. No modifica el ranking: solo permite terminar el procesamiento ya definido por contrato. La entrega manual de un premio ya asignado requiere la Safe.
