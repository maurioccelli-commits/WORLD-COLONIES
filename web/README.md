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
- `contracts`: direcciones de SeasonManager, LandNFT, LandSale y PrizeVault.
- `seasonContracts[seasonId]`: direcciones de ProductionEngine, CombatEngine y RankingEngine.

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

La validación se ejecuta desde `contracts/` con `npm run test:web`. Comprueba que los módulos existan, estén cargados en orden, compilen por separado y juntos compartan un ámbito global válido. También ejecuta las pruebas del coordinador de refrescos.


Los módulos de avatares, combate, ranking y sincronización pública se mantienen separados para que un error de ranking no detenga el feed de combate ni la vista de parcelas.
