# Manual de administración — WORLD COLONIES

**Versión:** 0.3 · **Estado:** preparación previa al acceso administrativo  
**Red de producción prevista:** World Chain Mainnet · chain ID `480`

> Este manual describe el funcionamiento previsto y los controles que existen en el código. No significa que ya haya contratos desplegados, que la billetera ya sea owner on-chain ni que el panel esté habilitado. No firmes ni envíes una operación si la dirección del contrato, la red o el resumen de la transacción no coinciden con lo aprobado.

## 1. Estado real del acceso hoy

A la fecha de esta versión:

- No hay un despliegue de WORLD COLONIES en World Chain Mainnet.
- El archivo `web/config.js` todavía tiene las direcciones de los contratos en cero. Por eso el cliente no puede consultar un `SeasonManager` real ni validar permisos.
- El despliegue de fork de CI es una simulación local: que el informe muestre la billetera designada como owner **no le concede permisos en Mainnet**.
- Se propuso como candidata a administradora la Smart Account de World App `0x308794581982374cf34d91494cb9f7fdd1e2c856`. La dirección todavía debe verificarse on-chain (bytecode, mecanismo de autorización y capacidad de ejecutar llamadas administrativas). Aún no es owner de contratos desplegados.
- La simulación local de World Chain Mainnet en CI ya usa como candidata la Smart Account `0x308794581982374cf34d91494cb9f7fdd1e2c856` para owner y tesorerías. Es solo un fork local: no modifica Mainnet ni demuestra todavía que la cuenta sea válida en la red.
- El workflow histórico de Sepolia continúa fijado a una revisión anterior y a la dirección MetaMask `0xB893c1812872C9fAae545c58212b26b5929B96f8`; no se debe confundir con el nuevo objetivo de la simulación Mainnet.
- No hay una Safe 2-de-3 configurada. La administración prevista inicialmente es una cuenta individual.
- El cliente actual está declarado como Mini App exclusivo de World App. Las operaciones administrativas ya usan el adaptador nativo de MiniKit (`sendTransaction`) y reciben `userOpHash`, que luego se reconcilia con la transacción on-chain. Por lo tanto, **la Smart Account podría ser compatible sin agregar un flujo MetaMask**, siempre que sea la dirección que el proveedor conecta y que pueda ejercer el ownership contractual.

**Conclusión:** todavía no es un problema de que estés conectando mal la billetera. Faltan el despliegue/configuración Mainnet y una ruta de firma compatible con la billetera administradora elegida. No importes ni compartas tu frase semilla o clave privada en World App, GitHub, Render ni conmigo para intentar resolverlo.

## 2. Qué debe quedar listo para habilitarte

Antes de anunciar que tienes acceso administrativo deben cumplirse todos estos puntos:

1. El PR aprobado y su CI completamente verde; MiniKit y el flujo de firma probados en un dispositivo real.
2. Despliegue Mainnet autorizado y completado, con direcciones verificadas de `SeasonManager`, tokens, NFTs, ventas, vault y módulos.
3. `SeasonManager.owner()` debe devolver exactamente la billetera administradora designada o la Safe aprobada.
4. Los módulos que requieren autoridad administrativa deben tener el mismo owner que `SeasonManager`; en particular, el controlador de concesiones comprueba que su owner coincida con el owner del SeasonManager.
5. `web/config.js` debe contener las direcciones Mainnet correctas; el cliente debe comprobar chain ID `480` y no mostrar controles si la red o las direcciones no coinciden.
6. La ruta administrativa de World App debe comprobar el `sender` de la UserOperation. El adaptador ahora exige que coincida con la dirección conectada antes de aceptar una operación administrativa. También reconoce una Smart Account propietaria como contrato owner, sin confundirla con una Safe de proyecto 2-de-3.
7. El script de despliegue distingue explícitamente `ADMIN_OWNER_TYPE=smart-account`, `safe`, `eoa` o `auto`. Para Smart Account exige bytecode en la red objetivo; no basta con que la dirección tenga formato válido.
8. Debe probarse en World App que la dirección conectada sea la Smart Account candidata y que pueda ejecutar llamadas de owner. No hace falta introducir MetaMask si esta ruta pasa las pruebas.
9. Debe ejecutarse una prueba de acceso positiva con la billetera owner y pruebas negativas con otra billetera no autorizada.
10. El panel debe mostrar la dirección owner leída de la cadena y un diagnóstico claro de por qué deniega el acceso cuando no coincide.

No se debe transferir el ownership ni abrir ventas como parte de una prueba de interfaz. La comprobación de permisos se hace primero en testnet/fork y luego, cuando haya despliegue Mainnet autorizado, con lecturas on-chain.

## 3. Cómo entrar cuando esté habilitado

1. Abrir la Mini App oficial desde World App, en la versión que se haya validado para administración.
2. Conectar la billetera administrativa mediante el método de firma que se haya aprobado y publicado. No usar una dirección distinta para “probar”.
3. Confirmar que la red indicada es **World Chain Mainnet (480)**.
4. Comparar la dirección conectada, carácter por carácter, con la billetera administradora aprobada.
5. El cliente consulta `SeasonManager.owner()`. Si la billetera no es el owner ni un firmante admitido de la Safe aprobada, la pestaña **Administración** permanece oculta.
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

- **Parcelas:** la apertura es una acción explícita del owner. No abrirlas hasta confirmar tesorerías, vault, contrato de venta, precio y temporada.
- **Avatares:** se habilitan automáticamente al comenzar la fase 2 por el reloj on-chain. No requieren una transacción de apertura del administrador.
- **Consumibles:** dependen del módulo correspondiente y de sus precios/autorizaciones on-chain.

### Tesorería y liquidez

El reparto contractual de ventas es 72,5% pozo de premios, 12,5% desarrollo/operación, 10% creador y 5% liquidez. La primera posición de liquidez debe usar exclusivamente el WLD acumulado del 5% de ventas de parcelas y su contraparte CLY proveniente de la tesorería del proyecto. No aportar fondos personales ni enviar fondos directamente a un router.

El gestor AMM de producción y su operación completa aún no están listos. Hasta que estén implementados y probados, no ejecutar inicializaciones, aumentos ni retiros de liquidez desde el panel.

### Cierre de temporada y premios

- La producción se liquida hasta el segundo exacto de cierre.
- El indexador debe reconstruir el ranking al bloque snapshot. El indexador y `rankingApiUrl` siguen pendientes de despliegue/configuración.
- El worker de publicación Merkle está implementado, pero permanece deshabilitado hasta configurar su clave operativa separada, RPC, permisos revocables y workflow.
- Nunca usar la clave owner para el worker. El permiso de finalizador se concede por temporada y debe poder revocarse.
- No hay espera de 24 horas. Tras publicar la raíz, el administrador ejecuta las verificaciones de ranking, billeteras elegibles y cálculos desde la pestaña administrativa. Solo con las tres en OK puede lanzar manualmente los claims.
- El ganador debe tener una parcela comprada esa temporada y quemar exactamente tantos CLY como puntos de ranking para cobrar el premio WLD. La quema y el pago son atómicos.
- El plazo de reclamo es de 30 días desde la finalización.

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

- La Smart Account `0x308794581982374cf34d91494cb9f7fdd1e2c856` es la candidata propuesta por el administrador para owner y, sujeto a una decisión de separación de roles, tesorería. Todavía no está validada ni configurada en los workflows de despliegue.
- Antes de adoptarla hay que comprobar su bytecode y mecanismo de autorización, conectar World App y verificar que `eth_requestAccounts` devuelva exactamente esa dirección, confirmar que `MiniKit.sendTransaction` produce una UserOperation cuyo `sender` sea esa dirección y ejecutar una llamada administrativa inocua en testnet. También se debe probar qué operaciones son patrocinadas y cuáles exigen autofinanciación en WLD.
- La Smart Account `0x308794581982374cf34d91494cb9f7fdd1e2c856` es la candidata actual para owner y tesorerías. La simulación de fork ya la utiliza explícitamente y valida que tenga bytecode. La adopción definitiva depende de que la verificación de CI pase y de confirmar en World App que la UserOperation tiene esa misma dirección como `sender`.
- La dirección MetaMask `0xB893c1812872C9fAae545c58212b26b5929B96f8` permanece en el workflow histórico de Sepolia fijado a una revisión anterior; no representa el nuevo objetivo de Mainnet.
- La Safe administrativa independiente de WORLD COLONIES ya fue creada en World Chain con un propietario y umbral 1/1. Dirección: `0x9980305c44450fC469b307640F6861eCE6Ec2cA2`. Su despliegue y sus propietarios deben verificarse on-chain antes de asignarla como owner de contratos.
- El validador admite Safes con propietarios únicos y umbral válido (incluida 1/1), y exige que no tengan módulos habilitados. Preparar/exportar un lote Safe no ejecuta nada: la cuenta debe revisar y confirmar las llamadas según su umbral configurado.
- Nunca enviar la clave privada de la cuenta owner a un servicio, worker, GitHub Actions o proveedor de hosting.

## 8. Automatizaciones que no debes confundir con acciones manuales

| Proceso | ¿Requiere acción del owner? | Estado / condición |
|---|---|---|
| Apertura de avatares en fase 2 | No | Automática por reloj on-chain |
| Apertura de venta de parcelas | Sí | Owner, después del preflight |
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
