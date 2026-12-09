// Config será importado dinámicamente para evitar dependencia circular
const moment = require('moment-timezone');
const fs = require('fs');
const path = require('path');

/**
 * Sistema de Logging Profesional para VX200
 *
 * Niveles de logging:
 * - ERROR: Solo errores críticos
 * - WARN: Advertencias importantes
 * - INFO: Información del sistema (inicio, DTMF, módulos)
 * - DEBUG: Información detallada (solo en desarrollo)
 *
 * Sin emojis, formato limpio para consolas Linux
 * Soporta logging a archivo con rotación automática
 */

// Singleton para file writer compartido entre todas las instancias
let fileWriter = null;

class LogFileWriter {
    constructor() {
        this.enabled = process.env.LOG_TO_FILE === 'true';
        this.filePath = process.env.LOG_FILE_PATH || './logs/vx200.log';
        this.maxSize = parseInt(process.env.LOG_MAX_FILE_SIZE) || 10 * 1024 * 1024; // 10MB
        this.maxFiles = parseInt(process.env.LOG_MAX_FILES) || 5;
        this.stream = null;
        this.currentSize = 0;

        if (this.enabled) {
            this._initialize();
        }
    }

    _initialize() {
        try {
            const dir = path.dirname(this.filePath);
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }

            // Obtener tamaño actual del archivo
            if (fs.existsSync(this.filePath)) {
                this.currentSize = fs.statSync(this.filePath).size;
            }

            this.stream = fs.createWriteStream(this.filePath, { flags: 'a' });
            this.stream.on('error', (err) => {
                console.error('Error en log file writer:', err.message);
                this.enabled = false;
            });
        } catch (error) {
            console.error('Error inicializando log file writer:', error.message);
            this.enabled = false;
        }
    }

    write(message) {
        if (!this.enabled || !this.stream) {return;}

        const line = message + '\n';
        this.stream.write(line);
        this.currentSize += Buffer.byteLength(line);

        // Rotar si excede el tamaño máximo
        if (this.currentSize >= this.maxSize) {
            this._rotate();
        }
    }

    _rotate() {
        try {
            this.stream.end();

            // Rotar archivos: .log.4 -> .log.5, .log.3 -> .log.4, etc.
            for (let i = this.maxFiles - 1; i >= 1; i--) {
                const src = i === 1 ? this.filePath : `${this.filePath}.${i}`;
                const dst = `${this.filePath}.${i + 1}`;
                if (fs.existsSync(src)) {
                    // Eliminar el archivo más antiguo si excede maxFiles
                    if (i === this.maxFiles - 1) {
                        fs.unlinkSync(src);
                    } else {
                        fs.renameSync(src, dst);
                    }
                }
            }

            // Renombrar actual a .1 (si existe, ya que acabamos de cerrar el stream)
            if (fs.existsSync(this.filePath)) {
                fs.renameSync(this.filePath, `${this.filePath}.1`);
            }

            // Crear nuevo archivo
            this.stream = fs.createWriteStream(this.filePath, { flags: 'a' });
            this.stream.on('error', (err) => {
                console.error('Error en log file writer post-rotación:', err.message);
                this.enabled = false;
            });
            this.currentSize = 0;

        } catch (error) {
            console.error('Error rotando archivos de log:', error.message);
        }
    }

    close() {
        if (this.stream) {
            this.stream.end();
            this.stream = null;
        }
    }
}

function getFileWriter() {
    if (!fileWriter) {
        fileWriter = new LogFileWriter();
    }
    return fileWriter;
}

class Logger {
    constructor(module = '') {
        this.module = module;
        this.logLevel = this.getLogLevel();
        this.showTimestamp = true;
        this.colors = {
            reset: '\x1b[0m',
            red: '\x1b[31m',
            yellow: '\x1b[33m',
            green: '\x1b[32m',
            blue: '\x1b[34m',
            cyan: '\x1b[36m',
            gray: '\x1b[90m'
        };
    }

    getLogLevel() {
        // Evitar dependencia circular - usar variable de entorno como fallback
        const configLevel = process.env.LOG_LEVEL || 'info';
        const levels = { error: 0, warn: 1, info: 2, debug: 3 };
        return levels[configLevel.toLowerCase()] || 2;
    }

    formatMessage(level, message, ...args) {
        const timestamp = this.showTimestamp ?
            `${moment().tz('America/Argentina/Mendoza').format('YYYY-MM-DD HH:mm:ss')} ` : '';

        const moduleStr = this.module ? `${this.module} ` : '';
        const levelStr = `[${level.toUpperCase()}]`;

        // Formatear argumentos adicionales
        const fullMessage = args.length > 0 ?
            `${message} ${args.map(arg =>
                typeof arg === 'object' ? JSON.stringify(arg) : String(arg)
            ).join(' ')}` : message;

        return `${timestamp}${levelStr} ${moduleStr}${fullMessage}`;
    }

    formatMessageForPanel(level, message, ...args) {
        // Para el panel web, formato más simple sin timestamp detallado
        const moduleStr = this.module ? `${this.module} ` : '';
        const fullMessage = args.length > 0 ?
            `${message} ${args.map(arg =>
                typeof arg === 'object' ? JSON.stringify(arg) : String(arg)
            ).join(' ')}` : message;

        return `${moduleStr}${fullMessage}`;
    }

    shouldLog(level) {
        const levels = { error: 0, warn: 1, info: 2, debug: 3 };
        return levels[level] <= this.logLevel;
    }

    _writeToFile(formatted) {
        const writer = getFileWriter();
        if (writer.enabled) {
            // Escribir sin códigos de color ANSI
            writer.write(formatted);
        }
    }

    error(message, ...args) {
        if (!this.shouldLog('error')) {return;}

        const formatted = this.formatMessage('ERROR', message, ...args);
        console.error(`${this.colors.red}${formatted}${this.colors.reset}`);
        this._writeToFile(formatted);

        // Enviar al panel web si está disponible
        this.sendToPanel('error', this.formatMessageForPanel('ERROR', message, ...args));
    }

    warn(message, ...args) {
        if (!this.shouldLog('warn')) {return;}

        const formatted = this.formatMessage('WARN', message, ...args);
        console.warn(`${this.colors.yellow}${formatted}${this.colors.reset}`);
        this._writeToFile(formatted);

        this.sendToPanel('warning', this.formatMessageForPanel('WARN', message, ...args));
    }

    info(message, ...args) {
        if (!this.shouldLog('info')) {return;}

        const formatted = this.formatMessage('INFO', message, ...args);
        console.log(`${this.colors.green}${formatted}${this.colors.reset}`);
        this._writeToFile(formatted);

        this.sendToPanel('info', this.formatMessageForPanel('INFO', message, ...args));
    }

    debug(message, ...args) {
        if (!this.shouldLog('debug')) {return;}

        const formatted = this.formatMessage('DEBUG', message, ...args);
        console.log(`${this.colors.gray}${formatted}${this.colors.reset}`);
        this._writeToFile(formatted);

        // Debug no se envía al panel por defecto
    }

    // Métodos especiales para eventos importantes
    system(message, ...args) {
        if (!this.shouldLog('info')) {return;}

        const formatted = this.formatMessage('SYSTEM', message, ...args);
        console.log(`${this.colors.cyan}${formatted}${this.colors.reset}`);
        this._writeToFile(formatted);

        this.sendToPanel('system', this.formatMessageForPanel('SYSTEM', message, ...args));
    }

    dtmf(sequence, module) {
        if (!this.shouldLog('info')) {return;}

        const message = `DTMF detected: ${sequence} -> ${module}`;
        const formatted = this.formatMessage('DTMF', message);
        console.log(`${this.colors.blue}${formatted}${this.colors.reset}`);
        this._writeToFile(formatted);

        this.sendToPanel('dtmf', this.formatMessageForPanel('DTMF', message));
    }

    module(moduleName, status, details = '') {
        if (!this.shouldLog('info')) {return;}

        const message = `Module ${moduleName}: ${status}${details ? ' - ' + details : ''}`;
        const formatted = this.formatMessage('MODULE', message);
        console.log(`${this.colors.green}${formatted}${this.colors.reset}`);
        this._writeToFile(formatted);

        this.sendToPanel('module', this.formatMessageForPanel('MODULE', message));
    }

    // Enviar logs al panel web (si está disponible)
    sendToPanel(level, message) {
        if (global.webServer && global.webServer.broadcastLog) {
            global.webServer.broadcastLog(level, message);
        }
    }

    // Método para logs sin formato (para banners, etc.)
    raw(message) {
        console.log(message);
        this._writeToFile(message);
    }
}

/**
 * Factory para crear loggers consistentes
 */
function createLogger(module = '') {
    return new Logger(module);
}

/**
 * Logger principal del sistema
 */
const systemLogger = new Logger('[SYSTEM]');

module.exports = {
    Logger,
    createLogger,
    systemLogger,
    getFileWriter
};
