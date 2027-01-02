# Manual de administración — WORLD COLONIES

**Versión:** 0.3 · **Estado:** preparación previa al acceso administrativo  
**Red de producción prevista:** World Chain Mainnet · chain ID `480`

> Este manual describe el funcionamiento previsto y los controles que existen en el código. No significa que ya haya contratos desplegados, que la billetera ya sea owner on-chain ni que el panel esté habilitado. No firmes ni envíes una operación si la dirección del contrato, la red o el resumen de la transacción no coinciden con lo aprobado.

## 1. Estado real del acceso hoy

A la fecha de esta versión:

- No hay un despliegue de WORLD COLONIES en World Chain Mainnet.
- El archivo `web/config.js` todavía tiene las direcciones de los contratos en cero. Por eso el cliente no puede consultar un `SeasonManager` real ni validar permisos.
- El despliegue de fork de CI es una simulación local: que el informe muestre la billetera designada como owner **no le concede permisos en Mainnet**.
- La Safe independiente `0x9980305c44450fC469b307640F6861eCE6Ec2cA2` fue creada en World Chain con un propietario y umbral 1/1, controlada por la EOA MetaMask independiente. La cuenta personal World Money queda fuera de la administración del proyecto.
- El usuario confirmó en Safe la dirección, la EOA propietaria, umbral 1/1, ausencia de módulos y versión de contrato; también compartió la ficha de dirección en WorldScan. Esta confirmación valida la configuración operativa de la Safe, pero no la convierte todavía en owner de contratos WORLD COLONIES, porque esos contratos aún no están desplegados.
- Los contratos del juego pertenecen a la EOA controladora `0xB893...96f8`. La Safe `0x9980305c44450fC469b307640F6861eCE6Ec2cA2` se valida por separado como 1/1, con esa EOA como único owner y sin módulos. No se debe usar la dirección Safe como `ADMIN_OWNER_ADDRESS`.

**Conclusión:** todavía no es un problema de que estés conectando mal la billetera. Faltan el despliegue/configuración Mainnet y una ruta de firma compatible con la billetera administradora elegida. No importes ni compartas tu frase semilla o clave privada en World App, GitHub, Render ni conmigo para intentar resolverlo.

## 2. Qué debe quedar listo para habilitarte

Antes de anunciar que tienes acceso administrativo deben cumplirse todos estos puntos:

1. El PR aprobado y su CI completamente verde; flujo de conexión y firma de Safe probado con la EOA propietaria.
2. Despliegue Mainnet autorizado y completado, con direcciones verificadas de `SeasonManager`, tokens, NFTs, ventas, vault y módulos.
3. `SeasonManager.owner()` debe devolver exactamente `ADMIN_OWNER_ADDRESS`, la EOA controladora. La Safe se comprueba separadamente y no es owner de los contratos del juego.
4. Los módulos que requieren autoridad administrativa deben tener el mismo owner que `SeasonManager`; en particular, el controlador de concesiones comprueba que su owner coincida con el owner del SeasonManager.
5. `web/config.js` debe contener las direcciones Mainnet correctas; el cliente debe comprobar chain ID `480` y no mostrar controles si la red o las direcciones no coinciden.
6. La ruta administrativa debe comprobar que la cuenta conectada sea la EOA propietaria de los contratos. Las operaciones de SeasonManager y módulos se firman directamente con esa EOA; no se generan lotes Safe para contratos cuyo owner es la EOA. La Safe se valida como entidad separada.
7. En World Chain Mainnet, `ADMIN_OWNER_TYPE=eoa` es obligatorio. `ADMIN_OWNER_ADDRESS` debe ser la EOA controladora; `ADMIN_SAFE_ADDRESS` y `ADMIN_SAFE_SIGNER_ADDRESS` identifican y validan la Safe por separado.
8. Debe comprobarse on-chain que la Safe tenga exactamente esa EOA como único owner, threshold 1 y ningún módulo habilitado. Las llamadas administrativas de los contratos del juego las firma directamente la EOA.
9. Debe ejecutarse una prueba de acceso positiva con la billetera owner y pruebas negativas con otra billetera no autorizada.
10. El panel debe mostrar la dirección owner leída de la cadena y un diagnóstico claro de por qué deniega el acceso cuando no coincide.

No se debe transferir el ownership ni abrir ventas como parte de una prueba de interfaz. La comprobación de permisos se hace primero en testnet/fork y luego, cuando haya despliegue Mainnet autorizado, con lecturas on-chain.

## 3. Cómo entrar cuando esté habilitado

1. Abrir WORLD COLONIES en un navegador con MetaMask y pulsar **Conectar MetaMask · Administración**. La conexión debe ser la EOA que controla la Safe, no la cuenta personal World Money.
2. Conectar la billetera administrativa mediante el método de firma que se haya aprobado y publicado. No usar una dirección distinta para “probar”.
3. Confirmar que la red indicada es **World Chain Mainnet (480)**.
4. Comparar la dirección conectada, carácter por carácter, con la billetera administradora aprobada.
5. El cliente consulta `SeasonManager.owner()` y verifica que coincida con la EOA `0xB893...96f8`. También valida por separado la Safe `0x9980305c44450fC469b307640F6861eCE6Ec2cA2`: único owner igual a esa EOA, umbral 1/1 y ningún módulo habilitado. Si algo no coincide, la pestaña **Administración** permanece oculta.
6. Si el panel aparece, leer el mensaje de acceso y ejecutar primero el diagnóstico de solo lectura. Un panel visible no significa que todos los módulos estén correctamente configurados.

### Si no aparece Administración

Revisar en este orden:

- ¿La billetera conectada es la administradora aprobada?
- ¿La red es chain ID `480`?
- ¿Las direcciones de contratos están cargadas y no son `0x000…000`?
- ¿Existe código desplegado en la dirección de `SeasonManager`?
- ¿`SeasonManager.owner()` devuelve la dirección esperada?
- ¿La versión del cliente soporta el proveedor de billetera elegido?

Si cualquiera falla, detenerse y corregir configuración/despliegue. No intentes “arreglarlo” enviando transferencias ni cambiando el owner desde otra cuenta.

## 4. Qué muestra el panel

### Diagnóstico

El panel administrativo incluye verificaciones de conectividad RPC, billetera/sesión, economía, seguridad administrativa, registro de jugadores, temporadas, parcelas/ventas, avatares, producción, consumibles, ranking, cierre y premios.

Estados visibles:

- **OK:** comprobación realizada y satisfactoria.
- **DEGRADADO:** hay una condición parcial o una dependencia sin configurar.
- **FALLO:** la comprobación encontró un error.
- **SIN CONFIGURAR:** falta una dirección o dependencia.
- **SIN COMPROBAR:** todavía no se ejecutó la verificación.

Un estado “SIN CONFIGURAR” no se debe interpretar como un fallo de contrato; significa que falta conectar/configurar esa pieza. Ejecuta el diagnóstico general y luego revisa cada módulo marcado.

### Controles por módulo

Los módulos se administran de forma independiente. Antes de pausar o reanudar uno, confirmar temporada, ID del módulo, estado actual y efecto sobre los jugadores. La pausa global se reserva para emergencias.

La pausa de módulos de juego no debe bloquear transferencias ERC-20 ni swaps DEX externos.

## 5. Operaciones administrativas y cuándo usarlas

### Antes de una temporada

- Comprobar que la temporada anterior esté liquidada y finalizada.
- Revisar el token propio, NFT de parcelas/avatares, `seasonId`, calendario y las tres fases iguales.
- Verificar precios y destinos de tesorería en cadena.
- Confirmar las relaciones entre `LandProgression` y `ProductionEngine`, `CombatEngine` y `CombatConsumables`, además de las autorizaciones del `MerklePrizeVault`.
- Confirmar que ventas y módulos no se abran antes de completar las verificaciones.
- La creación de una temporada y la configuración de precios son operaciones de owner. La previsualización del panel es de solo lectura; crear la temporada sí requiere firma.

### Ventas

- **Parcelas:** una vez configurada y lanzada la preventa, el lifecycle Keeper abre automáticamente las ventas cuando se cumplen los prerrequisitos y el calendario on-chain. El owner configura la temporada; no abre manualmente cada venta.
- **Avatares:** se habilitan automáticamente al comenzar la fase 2 por el reloj on-chain. No requieren una transacción de apertura del administrador.
- **Consumibles:** dependen del módulo correspondiente y de sus precios/autorizaciones on-chain.

### Tesorería y liquidez

La distribución contractual única se aplica a todos los ingresos de la DApp: 72,5% pozo de premios, 12,5% desarrollo/operación (incluido el gas de la DApp), 10% creador y 5% liquidez. La tesorería de desarrollo recibe el 12,5% y financia el GasReserve mediante una autorización WLD limitada; el GasReserve convierte WLD en ETH nativo para la cuenta operadora, sujeto a límites por recarga, gasto diario y cooldown. El 5% de todas las categorías se acumula en `SeasonLiquidityManager` y se procesa con un contador global de unidades: cada 10 ventas generan un lote, sin detener el conteo al cerrar la preventa. El pool inicial se crea con 1 WLD + 20.000 tokens de temporada y un `SeasonLiquidityHook` que protege el mínimo de inventario. Los aportes secundarios consultan el precio vigente y no ejecutan swaps. El WLD inicial debe fondearse expresamente; no se toma del porcentaje de ventas ni de fondos personales sin autorización.

El gestor y el Hook regulador forman parte de la candidata actual. No inicializar un pool productivo ni operar posiciones hasta que el smoke test de Uniswap v4 en fork y todos los checks del commit candidato estén aprobados. El mínimo de inventario debe configurarse expresamente para cada temporada; no existe un umbral económico predeterminado.

### Cierre de temporada y premios

- La producción se liquida hasta el segundo exacto de cierre.
- El indexador debe reconstruir el ranking al bloque snapshot. El indexador y `rankingApiUrl` siguen pendientes de despliegue/configuración.
- El worker de publicación Merkle está implementado, pero permanece deshabilitado hasta configurar su clave operativa separada, RPC, permisos revocables y workflow.
- Nunca usar la clave owner para el worker. El permiso de finalizador se concede por temporada y debe poder revocarse.
- No hay espera de 24 horas. Tras publicar la raíz, el administrador ejecuta las verificaciones de ranking, billeteras elegibles y cálculos desde la pestaña administrativa. Solo con las tres en OK puede lanzar manualmente los claims.
- El ganador debe tener una parcela comprada esa temporada y quemar exactamente tantos token de temporada como puntos de ranking para cobrar el premio WLD. La quema y el pago son atómicos.
- El plazo de reclamo es de 30 días desde la activación manual de los claims por el owner, después de que las tres verificaciones administrativas estén aprobadas.

## 6. Cómo firmar sin equivocarse

### Smart Account y pago de gas

World App utiliza cuentas inteligentes ERC-4337. Normalmente intenta patrocinar las comisiones; si no puede hacerlo (por ejemplo, por límites diarios o congestión), puede ofrecer una operación autofinanciada mediante un paymaster de terceros, que adelanta el gas y cobra el equivalente en WLD. Por eso no debemos prometer que todas las operaciones serán gratuitas ni asumir que el WLD es el token nativo de gas: World Chain mantiene ETH como token nativo. Antes de aceptar una operación, revisa el importe en WLD que muestre World App. La disponibilidad del patrocinio y el coste final dependen de las políticas y cotización vigentes.

Antes de confirmar cualquier transacción:

1. Leer la red y la cuenta que la billetera muestra como firmante.
2. Revisar el contrato destino, la función y los parámetros.
3. Confirmar que la temporada y el módulo sean los correctos.
4. Verificar el importe y el destinatario si hay movimiento de fondos.
5. Revisar el gas estimado y conservar saldo suficiente para la operación.
6. Firmar solo si el resumen coincide con la acción que decidiste realizar.
7. Esperar confirmación on-chain y volver a consultar el estado desde el panel.

No firmar mensajes que pidan la frase semilla, exportar claves o conceder permisos ilimitados a sitios desconocidos. Una firma administrativa puede cambiar el estado real de los contratos.

## 7. Billetera owner, tesorería y Safe

- La configuración de la Safe fue confirmada por el usuario en la interfaz Safe: propietario EOA, umbral 1/1 y sin módulos habilitados. La EOA es owner de los contratos del juego; la Safe se valida por separado y se usa como owner del GasReserve. No se requiere importar ni exponer claves ajenas a la EOA aprobada.
- La EOA MetaMask independiente controla la Safe administrativa nueva; no se utiliza la Smart Account personal World Money.
- La Safe administrativa independiente de WORLD COLONIES fue creada en World Chain con un propietario y umbral 1/1. Dirección: `0x9980305c44450fC469b307640F6861eCE6Ec2cA2`. Su único owner es la EOA `0xB893c1812872C9fAae545c58212b26b5929B96f8`. Los contratos del juego se asignan a la EOA; la Safe se valida por separado.
- El validador del panel comprueba la Safe administrativa exacta con un único propietario, umbral 1/1 y ningún módulo habilitado, además de verificar que `SeasonManager.owner()` sea la EOA. No se preparan lotes Safe para las operaciones de juego cuyo owner contractual es la EOA.
- Nunca enviar la clave privada de la cuenta owner a un servicio, worker, GitHub Actions o proveedor de hosting.

## 8. Automatizaciones que no debes confundir con acciones manuales

| Proceso | ¿Requiere acción del owner? | Estado / condición |
|---|---|---|
| Apertura de avatares en fase 2 | No | Automática por reloj on-chain |
| Apertura de venta de parcelas | No | Automática por lifecycle Keeper al cumplirse los prerrequisitos y la ventana configurada |
| Pausa/reanudación de módulos | Sí | Owner |
| Cierre de producción | Keeper autorizado | Depende de configuración y gas |
| Indexación y snapshot del ranking | Servicio externo | Indexador pendiente |
| Publicación de raíz Merkle | Worker autorizado | Deshabilitado hasta configurar |
| Reclamo del premio | No, por parte del admin | Lo ejecuta cada ganador |

## 9. Regla de seguridad operativa

Si no puedes verificar la dirección del contrato, el owner, el chain ID, el estado del módulo o el contenido exacto de una transacción, **no firmes**. Ante una discrepancia, deja ventas cerradas y solicita una revisión antes de continuar.

---

## Apéndice — comprobaciones técnicas para habilitar el acceso

El equipo debe registrar y comprobar, sin publicar secretos:

- Chain ID `480`.
- Direcciones y bytecode de todos los contratos de producción.
- `SeasonManager.owner()` y `owner()` de los módulos que corresponda.
- Dirección conectada y resultado de autorización del panel.
- Proveedor de billetera y método de firma soportado.
- Prueba positiva con owner y prueba negativa con una cuenta ajena.
- Resultado de diagnóstico del panel.
- Transacción de despliegue/transferencia de ownership y enlaces de explorador, cuando existan.
