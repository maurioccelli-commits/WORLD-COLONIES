# Cliente web — WORLD COLONIES

Interfaz ligera HTML/CSS/JavaScript para el juego estacional. Está optimizada para móvil/Android y usa ethers v6 desde CDN.

## Configuración

Editar `web/config.js` después de desplegar el núcleo en World Chain Sepolia:

- `chainId`: 4801 para Sepolia; 480 para Mainnet (no habilitar mientras el proyecto siga bloqueado).
- `seasonId`: ID de temporada desplegada; usa `0` para seleccionar automáticamente la temporada actual o próxima.
- `deploymentBlock`: bloque en que se desplegó SeasonalLandNFT; el cliente filtra eventos `LandMinted` por wallet y temporada. Cada temporada usa IDs locales 1–18.000 codificados en tokenIds globales.
- `seasonTokenPoolUrl` o `seasonTokenPoolUrls[seasonId]`: URL del pool Uniswap del token de la temporada; mientras estén vacíos, el enlace de mercado permanece oculto.
- `contracts`: direcciones globales de SeasonManager, LandNFT, LandSale y PrizeVault.
- `seasonContracts[seasonId]`: direcciones de ProductionEngine, ForceAllocationEngine, CombatEngine, AvatarShop, ShieldEngine y RankingEngine de cada temporada; el cliente cambia los módulos al cambiar la temporada.
- CombatEngine resuelve los ataques de forma determinista e inmediata; no requiere oráculos ni callbacks.

No se incluyen claves privadas ni secretos en esta configuración. El usuario firma las transacciones desde su propia billetera.

## Funciones disponibles en la interfaz

- Conectar wallet y cambiar a la red configurada.
- Consultar WLD, token de temporada y saldo elegible.
- Consultar preventa, producción protegida, fase de combate y tiempo restante de la temporada.
- Comprar parcelas durante la preventa de 72 horas y la fase Preparación; la venta cierra al comenzar Conflicto.
- Comprar la próxima parcela mediante WLD.
- Listar parcelas propias desde el evento on-chain de acuñación.
- Consultar nivel, producción, costo de mejora y defensa asignada de cada parcela.
- Mejorar parcelas con quema del costo y reclamar producción de hasta 50 parcelas por transacción.
- Asignar y retirar tokens comprados o elegibles de la reserva ofensiva y de la defensa individual por parcela; los bloqueos no cambian la elegibilidad.
- Comprar avatares con WLD; cada avatar permite un ataque inmediato. Asignar una reserva ofensiva reutilizable durante seis horas y elegir la fuerza de cada ataque.
- Consultar puntuación, ranking final y reclamar premios.
- Mostrar las reglas de elegibilidad, soulbound y reparto 70/20/10.

La interfaz no mantiene saldos ni resultados propios. Los contratos son la fuente de verdad. La indexación actual consulta eventos desde `deploymentBlock`; para producción de gran escala se recomienda añadir un indexador reconstruible desde eventos y una API de lectura, sin autoridad sobre las reglas del juego.

## Ejecutar localmente

Servir la carpeta `web` con cualquier servidor estático. No abrir el HTML directamente como archivo local, porque la billetera y los módulos externos pueden requerir un origen HTTP(S).

Ejemplo:

```bash
npx serve web
```

El cliente permanece en modo sin contratos mientras las direcciones sean cero.
