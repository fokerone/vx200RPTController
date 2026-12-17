# VX200 RPT Controller

Sistema de control headless para repetidora simplex VX-200, desarrollado en Node.js (CommonJS). Corre 24/7 en Raspberry Pi 3 o servidores Linux, con procesamiento DTMF, monitoreo automatizado de clima y sismos, integración APRS, TTS en español y dashboard web.

**Versión actual:** v2.31.2 | **Autor:** LU5MCD | **Licencia:** MIT

---

## Funcionalidades

### Audio y DTMF
- Grabación y reproducción en tiempo real via ALSA (arecord/aplay)
- Decodificación DTMF con `dtmf-detection-stream` y anti-falsos positivos por detección de voz
- Lógica simplex: pausa recepción durante transmisión para evitar feedback
- Roger Beep MDC-1200 (audio real Motorola) con fallback sintético
- TTS híbrido: Google TTS primario con fallback a espeak, fragmentación automática para textos largos via ffmpeg

### Módulos DTMF

| Comando | Módulo | Función |
|---------|--------|---------|
| `*1` | datetime | Fecha, hora y tiempo hasta amanecer/atardecer |
| `*3` | inpres | Sismos del día (INPRES, >4.0 en Mendoza) |
| `*4` | weather-voice | Clima actual + pronóstico Contingencias Mendoza |
| `*5` | weatherWU | Clima desde Weather Underground (estación local) |
| `*7` | weatherAlerts | Alertas meteorológicas activas (SMN Argentina) |
| `*8` | parrot | Echo test: graba 5s y reproduce de vuelta |
| `*9` | baliza | Baliza manual con secuencia BBC pips |

### APRS
- TNC software via Direwolf (KISS port 8001, AGW port 8000)
- Beacon automático por KISS (configurable)
- Tracking de posiciones con cálculo de distancia (Haversine)
- Mapa APRS interactivo con Leaflet.js (Bootstrap 5, marcadores con datos enriquecidos)

### Monitoreo automático
- **Alertas meteorológicas SMN**: chequeo periódico, filtrado por polígonos CAP para Mendoza, anuncio automático por TTS, repetición de alertas vigentes
- **Sismos INPRES**: chequeo cada 20 min, filtrado por magnitud y región, zonificación automática de Mendoza
- **Auto-updater**: verifica releases en GitHub cada 6h, descarga tarball, valida SHA256, instala y reinicia

### Dashboard web
- Dashboard en `/dashboard` con auto-refresh cada 10s
- LEDs de estado: RX (verde), TX (rojo), Canal (amarillo), DTMF (azul)
- Cards de clima OWM y Weather Underground con pronóstico Contingencias Mendoza
- Sección de alertas meteorológicas con severidad y áreas afectadas
- Estado de todos los módulos, stats de sistema (CPU temp, RAM, heap, load)
- Log en vivo

### Display OLED
- SSD1306 128x64 via I2C (0x3C) en MMDVM HAT
- 8 pantallas rotativas: frecuencia, reloj, sistema, APRS, clima, sismos, audio, stats
- Pantalla TX automática durante transmisiones

---

## Instalación

### Requisitos
- Node.js 18+
- Linux con ALSA (arecord, aplay)
- espeak (TTS fallback)
- ffmpeg (fragmentación de audio)
- Direwolf (para APRS, opcional)

### Inicio rápido

```bash
git clone https://github.com/fokerone/vx200RPTController.git
cd vx200RPTController
npm install
cp .env.example .env
# Editar .env con tu configuración
npm start
```

### Raspberry Pi 3

```bash
# Instalar dependencias del sistema
sudo apt update && sudo apt install -y \
    git curl build-essential alsa-utils espeak-ng ffmpeg direwolf i2c-tools

# Instalar Node.js 18+
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt install -y nodejs

# Habilitar I2C para display OLED
sudo raspi-config  # Interfacing Options > I2C > Enable

# Clonar e instalar
git clone https://github.com/fokerone/vx200RPTController.git
cd vx200RPTController
npm install
cp .env.example .env
nano .env

# Instalar como servicio systemd
chmod +x scripts/install-service.sh
sudo scripts/install-service.sh
```

También hay un script de instalación automatizada desde Arch Linux: `setup-raspberry-pi.sh`.

### Docker

```bash
docker compose up -d
```

---

## Configuración

### config/config.json

Configuración principal del sistema: audio, TTS, roger beep, baliza, DTMF, weather, APRS, logging.

### .env

Variables de entorno que sobreescriben config.json. Ver `.env.example` para todas las opciones. Las más importantes:

```env
CALLSIGN=TU_INDICATIVO
OPENWEATHER_API_KEY=tu_key
WEATHER_WU_API_KEY=tu_key
WEATHER_WU_STATION_ID=TU_STATION
APRS_ENABLED=true
AUTO_UPDATE_ENABLED=true
AUTO_UPDATE_AUTO_INSTALL=true
DUCKDNS_DOMAIN=tu-dominio
DUCKDNS_TOKEN=tu-token
```

### Sistema de configuración

Híbrido con dos backends:
- **ConfigurationService** (primario): Map plano con valores por defecto
- **ConfigManager** (fallback): Lee config.json con acceso por dot-notation

`getValue(path, default)` consulta ConfigurationService primero, luego ConfigManager, luego el default.

---

## Estructura del proyecto

```
vx200RPTController/
├── src/
│   ├── index.js                    # Controlador principal (7 fases de inicio)
│   ├── constants.js                # Constantes centralizadas
│   ├── utils.js                    # Utilidades compartidas
│   ├── audio/
│   │   ├── audioManager.js         # Core I/O de audio, lógica simplex
│   │   ├── dtmfDecoder.js          # Decodificador DTMF con anti-falsos positivos
│   │   ├── HybridVoiceManager.js   # Google TTS + espeak fallback
│   │   ├── rogerBeep.js            # Roger Beep MDC-1200 (WAV real + sintético)
│   │   ├── mdc1200.wav             # Audio Motorola MDC-1200
│   │   └── audioDeviceDetector.js  # Detección de dispositivos ALSA
│   ├── modules/
│   │   ├── datetime.js             # Fecha/hora con info solar
│   │   ├── weather.js              # Clima OWM + pronóstico Contingencias
│   │   ├── weather-voice.js        # Clima con voz natural (usado por *4)
│   │   ├── weatherWU.js            # Weather Underground
│   │   ├── weatherAlerts.js        # Alertas SMN Argentina
│   │   ├── inpres.js               # Monitoreo sísmico INPRES
│   │   ├── parrot.js               # Echo test (graba y reproduce)
│   │   ├── baliza.js               # Baliza con BBC pips
│   │   ├── aprs.js                 # APRS via Direwolf KISS
│   │   ├── ddns.js                 # DuckDNS dinámico
│   │   └── autoUpdater.js          # Auto-actualización desde GitHub
│   ├── config/
│   │   ├── index.js                # Wrapper híbrido
│   │   ├── ConfigurationService.js # Sistema nuevo (Map plano)
│   │   └── ConfigManager.js        # Sistema legacy (config.json)
│   ├── logging/
│   │   ├── Logger.js               # Logger con niveles y archivo
│   │   └── SystemOutput.js         # Output formateado a consola
│   ├── display/
│   │   └── OLEDDisplay.js          # Driver SSD1306 128x64 I2C
│   ├── utils/
│   │   ├── direwolfManager.js      # Gestión del proceso Direwolf
│   │   └── mendozaCityMatcher.js   # Zonificación geográfica
│   └── aprs-map/
│       ├── server.js               # Servidor HTTP nativo (mapa + dashboard + API)
│       ├── map.html                # Mapa APRS interactivo (Leaflet.js)
│       └── dashboard.html          # Dashboard de monitoreo
├── config/
│   └── config.json                 # Configuración principal
├── scripts/
│   ├── install-service.sh          # Instalador systemd
│   └── health-check.sh             # Health check
├── systemd/
│   └── vx200.service               # Unit file systemd
├── Dockerfile
├── docker-compose.yml
├── .env.example
├── eslint.config.js
└── .prettierrc.js
```

---

## Arquitectura

### Inicialización (7 fases)

0. Cleanup de archivos temporales
1. AudioManager (base del sistema)
2. Direwolf TNC (dependencia APRS)
3. Módulos básicos (DateTime, Weather, Baliza, Parrot)
4. Módulos APRS
5. Monitoreo (WeatherAlerts, INPRES)
6. Auxiliares (APRS Map, DDNS, OLED, AutoUpdater)

### Audio simplex

El AudioManager pausa la grabación durante cualquier transmisión (TTS, tonos, alertas). Esto previene:
- Feedback de audio
- Falsos positivos DTMF por la propia transmisión
- Colisiones entre TX y RX

### Flujo DTMF

1. `dtmfDecoder` detecta tonos en el stream de audio
2. Validación temporal (ventana de 500ms, mínimo 1 detección)
3. Buffer acumula secuencia (timeout 2s entre tonos)
4. `handleDTMF()` en el controlador mapea secuencia a módulo
5. `safeExecute()` espera canal libre antes de transmitir

### Auto-update

El módulo `autoUpdater` verifica releases en GitHub cada 6 horas. Si encuentra una versión mayor:
1. Descarga el tarball (.tar.gz)
2. Verifica integridad SHA256 (archivo .sha256 o hash en release notes)
3. Crea backup del sistema actual
4. Extrae, ejecuta `npm install --production`, valida
5. Reinicia el servicio via systemd

---

## Scripts

```bash
npm start              # Ejecutar (node src/index.js)
npm test               # Tests (node src/test-complete.js)
npm run lint           # ESLint check
npm run lint:fix       # ESLint auto-fix
npm run format         # Prettier format
npm run format:check   # Check formatting
npm run code-quality   # lint + format check
npm run health         # Health check
```

---

## APIs

El servidor HTTP nativo corre en el puerto del APRS Map (default 8080, configurable con `APRS_MAP_PORT`).

| Endpoint | Descripción |
|----------|-------------|
| `/` | Mapa APRS interactivo |
| `/dashboard` | Dashboard de monitoreo |
| `/api/status` | Estado completo del sistema (JSON) |
| `/api/positions` | Posiciones APRS (JSON) |
| `/api/repeater` | Estado del repetidor (JSON) |
| `/api/logs` | Últimas líneas del log (JSON) |

---

## Dependencias externas

| Software | Uso |
|----------|-----|
| Direwolf | TNC software para APRS |
| espeak | TTS fallback |
| ffmpeg | Fragmentación de audio largo |
| arecord/aplay | Captura y reproducción ALSA |

---

## Releases

Las releases se crean manualmente. Proceso:

```bash
# 1. Bump version en package.json y config/config.json
# 2. Commit y push
git add -A && git commit -m "feat: descripción - vX.Y.Z" && git push

# 3. Build tarball
tar -czf vx200RPTController-vX.Y.Z.tar.gz \
    -C .. --exclude=node_modules --exclude=logs --exclude=temp --exclude=.git \
    vx200RPTController

# 4. SHA256
sha256sum vx200RPTController-vX.Y.Z.tar.gz > vx200RPTController-vX.Y.Z.tar.gz.sha256

# 5. Publicar release
gh release create vX.Y.Z \
    vx200RPTController-vX.Y.Z.tar.gz \
    vx200RPTController-vX.Y.Z.tar.gz.sha256 \
    --title "vX.Y.Z - Descripción" \
    --notes "sha256: $(cat vx200RPTController-vX.Y.Z.tar.gz.sha256 | cut -d' ' -f1)"
```

Las instancias con auto-update descargan e instalan automáticamente.

---

## Contacto

**LU5MCD** - fokerone@gmail.com

- GitHub: https://github.com/fokerone/vx200RPTController
- QRZ: https://www.qrz.com/db/LU5MCD
