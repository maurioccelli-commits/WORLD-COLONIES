# Cliente web — WORLD COLONIES

Interfaz ligera HTML/CSS/JavaScript para el juego estacional. Está optimizada para móvil/Android y usa ethers v6 desde CDN.

## Configuración

Editar `web/config.js` después de desplegar el núcleo en World Chain Sepolia:

- `chainId`: 4801 para Sepolia; 480 para Mainnet (no habilitar mientras el proyecto siga bloqueado).
- `seasonId`: ID de temporada desplegada.
- `deploymentBlock`: bloque en que se desplegó SeasonalLandNFT; el cliente usa eventos `LandMinted` desde ese bloque para listar las parcelas propias.
- `seasonTokenPoolUrl`: URL del pool Uniswap del token de la temporada; mientras esté vacío, el enlace de mercado permanece oculto.
- Direcciones de SeasonManager, LandNFT, LandSale, ProductionEngine, RankingEngine y PrizeVault.
- CombatEngine debe quedar en cero mientras no exista un proveedor de aleatoriedad verificable.

No se incluyen claves privadas ni secretos en esta configuración. El usuario firma las transacciones desde su propia billetera.

## Funciones disponibles en la interfaz

- Conectar wallet y cambiar a la red configurada.
- Consultar WLD, token de temporada y saldo elegible.
- Consultar estado y tiempo restante de la temporada.
- Comprar la próxima parcela mediante WLD.
- Listar parcelas propias desde el evento on-chain de acuñación.
- Consultar producción pendiente y reclamar hasta 50 parcelas por transacción.
- Solicitar ataques cuando CombatEngine esté configurado.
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
