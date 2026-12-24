# Avance de reconstrucción — WORLD COLONIES

**Rama:** `architecture/modular-foundation`
**Pull request:** [#6 — Modular architecture foundation and resilient refresh recovery](https://github.com/maurioccelli-commits/WORLD-COLONIES/pull/6)
**Estado:** Draft; no fusionado ni desplegado.

## Hecho en esta rama

### Interfaz del jugador
- El antiguo bloque JavaScript incrustado en `web/index.html` se separó en archivos por responsabilidad:
  - `core.js`: configuración, contratos ABI, estado compartido y utilidades.
  - `seasons.js`: temporadas y selección de temporada.
  - `tokens.js`: carga y lectura del token de temporada.
  - `wallet.js`: conexión, cambio de red/cuenta y faucet de pruebas.
  - `parcels.js`: propiedad, compras y paneles de parcelas.
  - `production.js`: reclamación y acciones de producción.
  - `avatars.js`: paneles, disponibilidad y autorizaciones de avatares.
  - `combat.js`: estado de combate y feed de ataques.
  - `ranking.js`: clasificación personal y pública.
  - `rewards.js`: cierre de temporada y reclamo de premios.
  - `live-data.js`: coordinación de datos públicos.
  - `globe.js`: globo, selección de parcelas y ciclo de vida de la interfaz.
  - `refresh-coordinator.js`: coordinación de lecturas y recuperación.
- `web/index.html` conserva la estructura visual y carga los módulos en un orden explícito.
- Se añadió validación automática del orden, existencia, sintaxis y ámbito global compartido de los scripts. También se comprueba que cada botón visible tenga una función asociada, que no haya IDs HTML duplicados y que exista el indicador de actualización.

### Actualizaciones y reconexión
- Consultas equivalentes simultáneas se agrupan para no duplicar llamadas.
- Los fallos de ranking/feed se informan como actualización parcial, sin detener el resto.
- Se incorporaron reintentos, tiempos máximos y señales de cancelación cooperativa.
- Al invalidar el contexto se cancelan las lecturas activas y se rechazan respuestas antiguas.
- La interfaz intenta recuperarse al volver online, al volver a primer plano y al cambiar cuenta/red.
- Las consultas de parcelas, saldo, autorizaciones, combate y ranking personal comprueban que siguen perteneciendo a la sesión vigente antes de actualizar la pantalla.

### Servidor de pruebas Devnet
- `devnet/server.js` se redujo a un punto de entrada pequeño.
- El servidor HTTP, rutas, configuración, logging y proceso Hardhat/bots se separaron en módulos.
- Se mantuvieron el chainId ficticio 31338, faucet de pruebas, proxy RPC, límites y rutas existentes.
- Se añadieron pruebas para configuración aislada, redacción de claves de prueba, estado de salud, configuración pública, rechazo de direcciones inválidas del faucet, bloqueo/reenvío correcto del proxy RPC y arranque/uso/apagado real del servidor Devnet.

### Integración continua
- Los cambios de frontend y Devnet ahora activan las verificaciones correspondientes.
- Se añadieron pruebas de comportamiento para el coordinador de refrescos.
- Se añadieron validaciones de sintaxis y pruebas de los módulos Devnet.

## Evidencia de pruebas

- La ejecución CI del commit `756b12daff5e53acf09e4dec9cf53ad429bb4bf4` completó correctamente:
  - 83 pruebas de contratos.
  - Validación de los scripts del frontend modular.
  - Validación de scripts de despliegue.
  - Validación de los módulos y pruebas Devnet.
- La prueba de estrés del ranking también completó correctamente en esa ejecución.
- El commit posterior `8694092755f01550ea3e2abf27fe02fb43be3b03` añade protección adicional para que una respuesta de una billetera anterior no vuelva a pintar la lista de parcelas; su CI está pendiente de completar.

## Pendiente; no se debe declarar listo para producción

1. Pruebas de navegador reales con billeteras/proveedores simulados: cambio de cuenta/red, pestaña suspendida, RPC lento, respuesta tardía, compra en curso y recuperación.
2. Pruebas visuales de la Mini App en móvil y escritorio.
3. Pruebas de integración del servidor Devnet: health/readiness, faucet, proxy RPC, arranque, apagado y caída de procesos.
4. Pruebas de carga con perfiles realistas de jugadores y frecuencia de consultas.
5. Revisión de seguridad de contratos y permisos.
6. Decidir con métricas si hace falta un indexador/API y trabajadores persistentes compartidos. Hoy no se crea un backend de producción ficticio: el repositorio no contiene uno.
7. Revisar y resolver contradicciones de documentos históricos contra las últimas reglas aprobadas.

## Seguridad de despliegue

- No se modificó `main` ni `devnet-online`.
- Se incorporó en `PrizeVault` una función de pago manual restringida a ganadores e importes ya asignados. No se cambiaron direcciones, claves ni parámetros económicos.
- No se desplegó Render, Sepolia ni Mainnet.
- PR #5 sigue separado y en Draft.
- PR #6 sigue en Draft. No fusionar hasta completar las pruebas pendientes y revisión humana.

## Panel administrativo y salud operativa (en progreso)

- Se añadió una pestaña administrativa visible para el propietario directo o los firmantes de una Safe compatible 2-de-3 sin módulos habilitados; el acceso de los firmantes individuales es de solo lectura.
- El panel incorpora comprobaciones independientes de RPC, seguridad administrativa/multisig, temporadas, parcelas/ventas, avatares, producción, combate, ranking y PrizeVault. Los resultados distinguen OK, DEGRADADO, FALLO, SIN CONFIGURAR y SIN COMPROBAR, con detalle y hora de la última comprobación.
- Las comprobaciones son de lectura y consultan funciones reales de los contratos configurados. Se agregaron diagnósticos separados para registro de jugadores y concesiones administrativas; una progresión de temporada sin vincular se informa como DEGRADADO.
- Se añadieron pruebas unitarias para la clasificación y el resumen de estados.
- **Registro y concesiones administrativas implementados en la rama de trabajo:** `PlayerRegistry` permite el registro permanente de cada wallet. `AdminAssetController`, propiedad de la Safe, solo concede a destinatarios registrados. La concesión de parcelas emite el NFT y asigna tipo/nivel en una sola transacción; los avatares se conceden en lotes de 1–100.
- La corrección manual de ganadores o puntuaciones sigue bloqueada: no se permite alterar el ranking final. La entrega manual de un premio ya asignado sí está implementada en `PrizeVault` y en la interfaz; requiere temporada finalizada, importe on-chain pendiente y conectar la propia Safe verificada. Los firmantes individuales solo pueden consultar.
- La vista administrativa admite al propietario directo de `SeasonManager` o a la Safe verificada/firmantes que figuran en ella con umbral 2-de-3 y sin módulos habilitados. Las acciones de pago solo se habilitan cuando la propia Safe está conectada; las cuentas de los firmantes individuales no pueden ejecutarlas.


- **Salvaguarda contractual de premios:** `PrizeVault.claimPrizeFor(seasonId, winner)` permite al propietario autorizado pagar manualmente solo el importe ya asignado a un ganador tras finalizar la temporada. Comparte el mismo indicador `prizeClaimed`, reduce `totalAccounted`, usa protección anti-reentrada y emite `AdminPrizeClaimed`; no permite modificar ranking ni importe. La ejecución administrativa debe realizarse mediante el propietario/multisig configurado.

- **Propiedad administrativa de despliegue:** el script de Sepolia exige ahora `ADMIN_MULTISIG_ADDRESS` antes de desplegar. Verifica una Safe compatible con tres propietarios distintos, umbral 2 y sin módulos habilitados; completa primero la configuración y luego transfiere la propiedad de SeasonManager, PrizeVault, NFTs y contratos de venta a esa Safe, verificando cada transferencia. La red principal continúa bloqueada.

## Registro y concesiones administrativas (implementación en curso)

- Se agregó `PlayerRegistry`: cada wallet se registra por sí misma una sola vez. No existe una función de baja ni de transferencia del registro.
- Se agregó `AdminAssetController`, cuya propiedad se transfiere a la Safe 2-de-3 al finalizar el despliegue verificado (el deployer la conserva temporalmente durante el cableado inicial). Los contratos NFT solo aceptan acuñación administrativa desde este controlador, no desde el owner ni desde el navegador.
- La concesión de parcela verifica registro, ID único y rango de 18.000; luego acuña el NFT y guarda nivel 1–5 y especialización común/minera/defensiva en la progresión de la temporada dentro de la misma transacción. Si una parte falla, toda la operación revierte.
- Las concesiones de avatares requieren registro y limitan cada operación a 100 unidades. Los NFT mantienen su carácter soulbound.
- Las progresiones futuras deben desplegarse bajo propiedad de la Safe y asociarse una sola vez mediante `setSeasonProgression`; el panel verifica la asociación antes de permitir una concesión.
- La interfaz incluye registro de jugador, previsualización de destinatario y operación, confirmación explícita y ejecución solo cuando la propia Safe está conectada. Los firmantes individuales mantienen acceso de diagnóstico de solo lectura.
- **Pendiente:** integrar el flujo completo de creación/configuración de temporadas futuras a través de la Safe; el script heredado `create-season.js` aún requiere una revisión de su flujo de autorización para funcionar con la nueva propiedad multifirma. No usarlo como si ya estuviera adaptado.
- **Verificación CI actual:** el commit `6af44e2324435e6975305135f9b61408a29ebcc0` completó correctamente 96 pruebas de contratos, `npm run test:web`, las pruebas del coordinador de refrescos y del panel de salud, y la prueba de estrés del ranking. También compiló los 45 archivos Solidity.
- **Pendiente:** pruebas de navegador/Safe App reales, flujo completo de creación/configuración de temporadas futuras desde la Safe, revisión visual en móvil/escritorio, pruebas de carga realistas y auditoría independiente de los nuevos contratos. No desplegar en Sepolia ni Mainnet hasta terminar esas verificaciones.

- **Recuperación del cierre:** el panel administrativo muestra estado del ranking y cursores del reparto. Después del fin de temporada permite llamar a `PrizeVault.processSeasonFinalization(seasonId, 100)` en lotes. La función es permissionless: cualquier wallet puede ayudar a completar el cálculo, no cambia resultados ni requiere privilegios Safe. Se añadió una tabla de revisión de los primeros 30 puestos con puntaje, importe asignado y estado de cobro; si un empate amplía el grupo, el panel informa que hay más ganadores. La entrega manual de premio sigue siendo una operación separada, exclusiva de la Safe, y solo para importes ya asignados.

- **Panel de salud ampliado:** el diagnóstico separa 17 áreas: RPC, billetera/sesión, economía/token, seguridad administrativa, registro, concesiones, temporadas, parcelas/ventas, avatares, producción, coordinador de refrescos, globo/mapa, ataques/defensa, ranking, cierre, consulta de recompensas y premios. Cada módulo muestra `OK`, `DEGRADADO`, `FALLO`, `SIN CONFIGURAR` o `SIN COMPROBAR`, con detalle y hora de la última revisión. Las pruebas verifican que el registro de diagnóstico no omita secciones esenciales.
- Los chequeos son consultas de lectura salvo la comprobación interna del coordinador de refrescos, que solo consulta el número de bloque. El panel no ejecuta compras, ataques, pagos ni concesiones al diagnosticar.


## Reglas de combate recuperadas y documentadas (24-12-2026)

- Se creó `docs/COMBAT_RULES.md` como referencia de las reglas deterministas acordadas: tabla de reserva ofensiva 100/200/300/400/500 tokens → 20/40/60/80/100% por ataque; fórmula de botín; tabla de defensa 0/25/50/75/100% → 50/37,5/25/12,5/0% de la producción disponible; empate a favor del defensor; cinco intentos por wallet y ventana fija de seis horas; un intento por atacante y parcela por ventana; liquidación inmediata on-chain sin oráculo ni aleatoriedad.
- Se corrigió la sección CombatEngine de `docs/ONCHAIN_CONTRACT_DESIGN.md` y se dejó explícita la fórmula `R = P × 0.50 × ((F_A − F_D) / F_A)`, aplicada solo si `F_A > F_D`, con redondeo final hacia abajo.
- **Brecha de implementación detectada y no ocultada:** el contrato actual divide la reserva ofensiva activa por cantidad de avatares; la regla aprobada requiere dividir la reserva total entre cinco. Por eso no se declara el combate conforme. Falta corregir el contrato y probar las cinco filas de la tabla, además de verificar el anclaje de las ventanas fijas de seis horas.
- No se desplegó ni ejecutó ninguna transacción. PR #6 permanece Draft.
