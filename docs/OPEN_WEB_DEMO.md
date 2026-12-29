# Demo web abierta de WORLD COLONIES

## Objetivo

La demo en `web/open-demo.html` permite recorrer y probar las mecánicas principales de WORLD COLONIES desde un navegador, sin conectar una billetera y sin utilizar dinero real.

## Seguridad y aislamiento

- No importa ethers, viem, web3, MiniKit ni SDKs de billeteras.
- No solicita firmas ni permisos de wallet.
- No contiene direcciones de contratos ni ejecuta llamadas RPC.
- No crea transacciones, UserOperations, approvals ni transferencias.
- WLD y CLY son números ficticios, sin valor, no convertibles ni retirables.
- La simulación de juego se procesa en JavaScript local; no se sincroniza el estado jugable ni existe multijugador.
- Los eventos de diagnóstico se envían a `demo-api/` en un servicio independiente de Render. Se registran compras, mejoras, cobros, ataques, reclutamientos, reinicios, acciones rechazadas y errores JavaScript.
- Cada evento incluye un identificador anónimo de sesión, fecha, datos de la acción, estado antes/después cuando corresponde y validaciones de consistencia.
- Si el servicio no responde, los eventos quedan en una cola local y se reintentan automáticamente.
- El receptor valida el esquema, limita el tamaño de los eventos, restringe CORS al dominio de la demo y aplica un límite por sesión.
- El receptor no guarda direcciones IP ni datos de billeteras; no hay autenticación de usuarios ni datos personales intencionales.
- Los eventos se escriben en los logs de aplicación de Render. La consulta central está sujeta a la retención disponible en Render; no es almacenamiento permanente ni una base de datos.
- El botón de reinicio elimina el estado de la demo y restaura los valores iniciales.
- La página es independiente de la Mini App y de la demo Sepolia existente.

## Mecánicas disponibles

- Mapa de parcelas de muestra con terrenos disponibles, propios, rivales y reservados.
- Compra simulada de 1 a 100 parcelas, con saldo ficticio.
- Producción por nivel y especialización; botón para simular una hora y cobrar producción.
- Reclutamiento de avatares con saldo ficticio.
- Mejoras de nivel con CLY ficticio.
- Ataques de prueba con cálculo de botín basado en producción pendiente, ataque y defensa.
- Ranking local basado en puntos de producción cobrada y robos simulados.
- Reglas resumidas y reinicio de estado.

## Límites explícitos

La demo no implementa persistencia de servidor, cuentas, multijugador real, sincronización entre usuarios, ranking competitivo, NFTs ni premios. Los rivales y sus valores son datos ficticios locales. No debe utilizarse como entorno de producción ni como prueba de contratos o de World App.

## Acceso

Abrir `/web/open-demo.html` desde el mismo hosting estático que sirve el directorio `web`. No cambiar el punto de entrada principal ni desplegar automáticamente esta rama.


## Diagnóstico centralizado

- API: `POST /api/events`; salud: `GET /healthz`.
- Servicio: `world-colonies-demo-telemetry` (plan gratuito, Node.js, sin base de datos).
- El análisis de eventos se realiza consultando los logs de aplicación de ese servicio en Render y filtrando `world_colonies_demo_event`.
- La cola del navegador conserva eventos no enviados para reintentar cuando el servicio vuelva a estar disponible.
- El receptor no modifica saldos ni estado del juego; solo acepta eventos de diagnóstico.
- La demo aplica el bonus minero vigente como +2,5 puntos porcentuales por nivel.
- Los registros de Render no sustituyen una base de datos durable; para histórico indefinido hará falta una solución de almacenamiento persistente.


## Producción de objetivos rivales

- Los objetivos de combate ahora acumulan CLY según una tasa por hora y el tiempo transcurrido desde su último cálculo.
- Configuración de muestra: Colonia Norte 8 CLY/h, Los Guardianes 6 CLY/h e Imperio Verde 5 CLY/h.
- Los CLY pendientes se conservan en el estado local y siguen acumulándose entre sesiones; al volver a abrir la demo se calcula el tiempo transcurrido.
- Un ataque calcula el botín sobre la producción rival pendiente acumulada y descuenta el importe robado.
- Estos valores son parámetros de simulación para probar el flujo, no equivalen a la economía ni a defensas reales de contratos.
