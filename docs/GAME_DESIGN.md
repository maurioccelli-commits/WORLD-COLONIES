# Diseño del juego — WORLD COLONIES

## Visión

WORLD COLONIES es un juego Web3 de estrategia y desarrollo territorial. Los jugadores adquieren parcelas, construyen edificios, producen recursos, administran su inventario y expanden sus colonias.

La referencia de estilo compartida fue https://www.playcolony.xyz/play/ . Se utiliza como inspiración de género y experiencia, no como fuente para copiar código, marca o activos.

## Economía principal

### WLD
- Se utiliza para comprar tierras.
- El pago debe realizarse en World Chain.
- La compra debe comprobar el pago y emitir/transferir el NFT de parcela en una misma operación atómica cuando la arquitectura lo permita.
- La dirección del token WLD debe verificarse con documentación oficial antes de incorporarla a contratos o interfaz.

### CLY
- Moneda de utilidad propia del juego.
- Se utiliza para el resto de las operaciones económicas, según las reglas finales.
- Su emisión, suministro, distribución, decimales, mecanismos de obtención y sinks siguen pendientes de especificación.
- No asumir que CLY es una stablecoin ni que tiene paridad con WLD o moneda fiat.

## Tierras y propiedad

- Cada parcela se representa como NFT.
- El titular del NFT es el propietario reconocido por el protocolo.
- La propiedad y las reglas de compra no deben depender exclusivamente de una base de datos del servidor.
- Deben definirse límites de parcelas por jugador, dimensiones, categorías, escasez y transferencias antes del lanzamiento.

## Construcción y producción

- Los jugadores construyen edificios sobre parcelas válidas.
- Los edificios tienen costes, tiempos, niveles y capacidades que deberán definirse.
- Los edificios producen recursos de acuerdo con reglas deterministas.
- La producción acumulada debe poder calcularse y verificarse on-chain.
- Evitar exigir transacciones constantes para cada segundo de producción: se evaluará un modelo de acumulación por tiempo transcurrido y reclamación, con límites y reglas antiabuso.
- La producción no debe poder duplicarse mediante llamadas repetidas, cambios de propietario ni manipulación del reloj del cliente.

## Inventario

- El juego tendrá inventario de recursos.
- La primera versión evaluará mantener cantidades como registros en contratos para evitar desplegar un token por cada recurso sin necesidad.
- La decisión final dependerá de si los recursos necesitan transferibilidad, mercado o interoperabilidad.

## Ciclo principal

1. Conectar billetera compatible con World Chain.
2. Comprar parcela pagando WLD.
3. Recibir el NFT de propiedad.
4. Acceder a los recursos iniciales definidos por el diseño económico.
5. Construir edificios.
6. Esperar la producción según las reglas del edificio.
7. Reclamar y almacenar recursos.
8. Utilizar CLY y recursos para construir, mejorar y expandir.

## Alcance de la primera versión

Incluido:
- Conexión de billetera.
- Compra de parcela con WLD.
- NFT de parcela.
- CLY.
- Edificios básicos.
- Producción y reclamación.
- Inventario.
- Construcción y mejoras.
- Interfaz responsive.
- Panel de actividad y transacciones.

Fuera del primer alcance:
- Mercado P2P completo.
- Comercio avanzado entre jugadores.
- Temporadas competitivas.
- Gobernanza DAO.
- Puentes entre redes.

## Principios de juego justo y seguridad

- El cliente nunca decide saldos, propiedad, producción ni costes.
- Todas las operaciones económicas críticas validan estado y permisos en contratos.
- Las funciones administrativas deben ser mínimas, transparentes y sujetas a eventos.
- No incluir funciones ocultas para acuñar CLY o confiscar parcelas.
- Evitar que una actualización de contrato pueda alterar arbitrariamente los activos de los jugadores.
- La interfaz debe mostrar costes, cantidades y transacciones antes de solicitar firma.
