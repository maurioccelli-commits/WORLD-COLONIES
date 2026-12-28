# Demo web abierta de WORLD COLONIES

## Objetivo

La demo en `web/open-demo.html` permite recorrer y probar las mecánicas principales de WORLD COLONIES desde un navegador, sin conectar una billetera y sin utilizar dinero real.

## Seguridad y aislamiento

- No importa ethers, viem, web3, MiniKit ni SDKs de billeteras.
- No solicita firmas ni permisos de wallet.
- No contiene direcciones de contratos ni ejecuta llamadas RPC.
- No crea transacciones, UserOperations, approvals ni transferencias.
- WLD y CLY son números ficticios, sin valor, no convertibles ni retirables.
- Las acciones se procesan únicamente en JavaScript local.
- El estado se guarda en localStorage del navegador; no hay backend ni sincronización entre dispositivos.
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
