# Cliente de desarrollo — WORLD COLONIES

Este directorio contiene la interfaz heredada usada para prototipado visual y pruebas de módulos. **No es el cliente de producción aprobado.** El producto final será una Mini App exclusiva de World App, sobre World Chain Mainnet (chainId 480).

La vista previa visual publicada (https://world-colonies-visual-preview.onrender.com/) solo sirve para revisar pantallas y navegación. No representa una versión web jugable, no admite billeteras externas y no debe habilitar operaciones reales. Fuera de World App, la Mini App debe mostrar un aviso de disponibilidad exclusiva, sin fallback a MetaMask, WalletConnect ni `window.ethereum`.

World ID es opcional. La verificación humana no concede ventajas ni modifica ninguna regla, saldo, producción, combate, ranking, elegibilidad o premio. MiniKit gestionará las funciones de World App; IDKit y la verificación backend gestionarán la prueba humana opcional.

## Entorno Sepolia de verificación

Los contratos de temporada 1 fueron desplegados y verificados en World Chain Sepolia (chain ID 4801), pero la interfaz Mini App de este branch exige World Chain Mainnet (480) y rechaza otras redes. Por seguridad, `web/config.js` conserva la configuración Mainnet con direcciones en cero. No copiar direcciones Sepolia a esa configuración ni tratar la vista Render como un cliente Sepolia jugable. Las ventas siguen detenidas.

## Funciones de la interfaz

- Conexión del jugador solo mediante MiniKit dentro de World App, con chainId 480. No hay soporte de billeteras externas ni cambio automático de red.
- Consultar WLD, token de temporada, saldo elegible y estado de temporada.
- La compra de parcelas permanece deshabilitada hasta implementar y probar la aprobación + compra en un único lote atómico de MiniKit.
- Explorar el globo de 18.000 parcelas y consultar territorios.
- Reclamar producción en lotes de hasta 50 parcelas mediante MiniKit; el cliente espera UserOperation y receipt on-chain, pendiente todavía la prueba real dentro de World App.
- Ejecutar ataques deterministas, asignar reservas de ataque y defensa mediante MiniKit; la ejecución requiere contratos configurados y prueba real dentro de World App.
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

La configuración de `web/config.js` ya apunta a World Chain Mainnet (480), pero todas las direcciones de contratos siguen en cero. No es una configuración lista para producción: primero deben registrarse direcciones desplegadas, verificadas y autorizadas.

- `chainId`: 480 para la Mini App de producción. El cliente rechaza otras redes; la configuración heredada de Sepolia (4801) no se admite como ruta de jugador.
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

Servir la carpeta `web` solo permite revisar el estado de disponibilidad fuera de World App; la experiencia jugable debe abrirse dentro de World App. No se ofrece fallback de billetera en navegadores.

```bash
npx serve web
```

El cliente permanece en modo de vista previa sin contratos mientras las direcciones sean cero.
## Escrituras World App y bloqueo de compras

Todas las instancias de contratos del cliente se conectan al proveedor de solo lectura, nunca a un signer de ethers. Las escrituras de jugador y administración se codifican y envían mediante `MiniKit.sendTransaction` a través de `world-transactions.js`; el adaptador exige ejecución nativa de World App, consulta la UserOperation en Developer Portal y espera un receipt on-chain exitoso.

Migradas al adaptador: registro de jugadores, compras de parcelas y avatares, revocación de allowances, reclamos de producción, reservas y ataques, mejoras de parcelas, reclamos/finalización de premios, concesiones y configuración administrativa, pausa de módulos y apertura de ventas. Las operaciones administrativas de una Safe 2-de-3 siguen exportándose como lote JSON para Safe Transaction Builder; no se intenta firmar una Safe desde la EOA de un propietario.

Las compras de parcelas y avatares permanecen deshabilitadas por `WC_WORLD_APP_BATCH_READY=false`. No se habilitarán hasta completar permisos de Developer Portal y probar el flujo real en World App, incluida la atomicidad, recuperación y comportamiento de gas. La migración del adaptador no constituye una prueba en dispositivo ni garantiza patrocinio de gas.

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
- Para migrar la administración a otra dirección, transferir primero los Ownable dependientes (controller, vault, ventas, progresiones, NFTs y registro), verificar cada `owner()` y transferir `SeasonManager` al final. Las acciones administrativas fallan cerradas mientras un módulo y el manager tengan propietarios distintos; `SeasonEventEngine` sigue al manager automáticamente.
- La progresión de cada temporada futura debe desplegarse y vincularse antes de su `startTime`. El contrato bloquea el enlace desde el inicio y valida que la progresión pertenezca al mismo manager, temporada, NFT, propietario y controlador.
- El panel permite continuar el cierre de temporada en lotes de hasta 100 pasos mediante `PrizeVault.processSeasonFinalization`. No modifica el ranking: solo completa el procesamiento ya definido por contrato.\n
## Demo independiente con MetaMask — World Chain Sepolia

- Página separada: `/sepolia.html`; no se importa desde `index.html` ni desde la Mini App.
- Usa MetaMask exclusivamente en World Chain Sepolia (chain ID 4801), con opción explícita para agregar/cambiar de red.
- Consulta balances MockWLD/CLY, cantidad de parcelas y avatares de la wallet, estado de temporada y estado de ventas directamente desde los contratos ya desplegados.
- Es deliberadamente de solo lectura mientras las ventas de parcelas y avatares estén detenidas. No contiene llamadas de firma, compras, acuñación, reclamaciones ni acciones administrativas.
- No altera `web/config.js`, no usa MiniKit y no habilita MetaMask en el cliente World App/Mainnet.
- Los datos y contratos apuntan al despliegue existente de Season 1. No se despliega ni modifica ningún contrato.
- La página requiere navegador con MetaMask; la aplicación principal sigue siendo exclusiva de World App y chain ID 480.


## Demo visual completa en World Chain Sepolia

La ruta `/sepolia-game.html` reutiliza la interfaz completa del juego y sus módulos existentes (colonia, parcelas, avatares, producción, combate, globo, ranking y reglas), conectada a MetaMask en World Chain Sepolia (4801). Usa una configuración y un adaptador de billetera separados; no modifica `index.html`, `config.js`, MiniKit ni el cliente World App.

**La demo permanece estrictamente en solo lectura:** todas las llamadas de escritura se bloquean en el adaptador, incluidas compras, registro, reclamos, reservas, ataques, mejoras, administración y pagos. Las ventas continúan detenidas. Los contratos y bloques de despliegue corresponden a la verificación existente de Season 1; no se despliegan ni se acuñan contratos nuevos.
