const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { createLogger } = require('../logging/Logger');

/**
 * Manager para Direwolf TNC
 * Maneja el proceso de Direwolf de forma independiente
 */
class DirewolfManager {
    constructor() {
        this.logger = createLogger('[DirewolfManager]');
        this.process = null;
        this.isRunning = false;
        this.configPath = path.join(__dirname, '../../config/direwolf.conf');
        this.logPath = path.join(__dirname, '../../logs/direwolf.log');

        // Referencias a handlers para poder limpiarlos (evitar memory leaks)
        this.processHandlers = {
            stdout: null,
            stderr: null,
            close: null,
            error: null
        };

        // Timer para forzar kill (guardar referencia)
        this.forceKillTimer = null;

        // Configuración desde ConfigManager
        const { Config, getValue } = require('../config');
        this.config = {
            callsign: Config.aprs.callsign,
            location: Config.aprs.location,
            beacon: {
                interval: Config.aprs.beacon.interval,
                comment: Config.aprs.beacon.comment,
                symbol: Config.aprs.beacon.symbol
            },
            ports: {
                kiss: Config.aprs.direwolf.kissPort,
                agw: Config.aprs.direwolf.agwPort
            },
            protocol: {
                txdelay: getValue('aprs.direwolf.protocol.txdelay', 60),
                txtail: getValue('aprs.direwolf.protocol.txtail', 1),
                dwait: getValue('aprs.direwolf.protocol.dwait', 10),
                slottime: getValue('aprs.direwolf.protocol.slottime', 10),
                persist: getValue('aprs.direwolf.protocol.persist', 63)
            }
        };
    }

    /**
     * Generar archivo de configuración de Direwolf
     */
    generateConfig() {
        // Validar callsign antes de escribir al archivo de configuración
        const callsignRegex = /^[A-Z0-9]{3,6}(-\d{1,2})?$/;
        if (!callsignRegex.test(this.config.callsign)) {
            this.logger.error(`Callsign inválido: "${this.config.callsign}" - debe ser 3-6 caracteres alfanuméricos con SSID opcional`);
            return false;
        }

        const proto = this.config.protocol;
        const config = `# Configuracion Direwolf para VX200 RPT Controller
# Generado automaticamente

# Callsign del repetidor
MYCALL ${this.config.callsign}

# Audio device - RX y TX completo para APRS con dispositivos compartidos
# Entrada: default (dsnoop - permite captura compartida con AudioManager)
# Salida: default (dmix - permite transmisión compartida)
# Usa ALSA dsnoop/dmix para permitir múltiples procesos simultáneos
ADEVICE default default
ARATE 48000

# Configuracion de modem para canal 0 (formato moderno)
CHANNEL 0
MODEM 1200

# Puertos de servicio
KISSPORT ${this.config.ports.kiss}
AGWPORT ${this.config.ports.agw}

# Beacon del repetidor - DESHABILITADO (se maneja por código KISS)
#PBEACON delay=450 every=${this.config.beacon.interval} symbol="${this.config.beacon.symbol}" lat=${this.config.location.lat} long=${this.config.location.lon} comment="${this.config.beacon.comment}"

# Directorio de logs
LOGDIR ${path.dirname(this.logPath)}

# Configuraciones del protocolo
DWAIT ${proto.dwait}
SLOTTIME ${proto.slottime}
PERSIST ${proto.persist}
TXDELAY ${proto.txdelay}
TXTAIL ${proto.txtail}

# Sin filtros especificos

# Configuracion de red (comentado por defecto)
# IGSERVER noam.aprs2.net
# IGLOGIN ${this.config.callsign} -1
`;

        try {
            // Crear directorio de configuración si no existe
            const configDir = path.dirname(this.configPath);
            if (!fs.existsSync(configDir)) {
                fs.mkdirSync(configDir, { recursive: true });
            }
            
            // Crear directorio de logs si no existe
            const logDir = path.dirname(this.logPath);
            if (!fs.existsSync(logDir)) {
                fs.mkdirSync(logDir, { recursive: true });
            }
            
            fs.writeFileSync(this.configPath, config);
            // Configuración Direwolf generada
            return true;
            
        } catch (error) {
            this.logger.error('Error generando configuración:', error.message);
            return false;
        }
    }

    /**
     * Iniciar Direwolf
     */
    async start() {
        if (this.isRunning) {
            this.logger.warn('Direwolf ya está ejecutándose');
            return true;
        }

        try {
            // Generar configuración
            if (!this.generateConfig()) {
                throw new Error('No se pudo generar configuración');
            }

            // Verificar que direwolf esté instalado
            if (!fs.existsSync('/usr/local/bin/direwolf')) {
                throw new Error('Direwolf no está instalado');
            }

            this.logger.info('Iniciando Direwolf TNC...');
            
            // Iniciar proceso
            this.process = spawn('/usr/local/bin/direwolf', [
                '-c', this.configPath,
                '-t', '0'   // Sin color en terminal
            ], {
                stdio: ['ignore', 'pipe', 'pipe'],
                detached: false
            });

            // Crear handlers con referencias para poder limpiarlos después
            this.processHandlers.stdout = (data) => {
                const output = data.toString().trim();
                if (output && !output.includes('Broken pipe')) {
                    this.logger.info('Direwolf stdout:', output);
                }
            };

            this.processHandlers.stderr = (data) => {
                const output = data.toString().trim();
                if (output && !output.includes('DNS-SD: Avahi')) {
                    this.logger.warn('Direwolf stderr:', output);
                }
            };

            this.processHandlers.close = (code) => {
                this.logger.info(`Direwolf terminado con código: ${code}`);
                this.isRunning = false;
                // No null-ear process aquí, se hace en cleanupProcess()
            };

            this.processHandlers.error = (error) => {
                this.logger.error('Error en proceso Direwolf:', error.message);
                this.isRunning = false;
            };

            // Registrar handlers
            this.process.stdout.on('data', this.processHandlers.stdout);
            this.process.stderr.on('data', this.processHandlers.stderr);
            this.process.on('close', this.processHandlers.close);
            this.process.on('error', this.processHandlers.error);

            // Esperar un momento para que se inicie
            await new Promise(resolve => setTimeout(resolve, 3000));

            if (this.process && !this.process.killed) {
                this.isRunning = true;
                this.logger.info(`TNC Direwolf: AFSK 1200 baud, Audio TX:plughw:0,0, KISS:${this.config.ports.kiss}, AGW:${this.config.ports.agw}`);
                return true;
            } else {
                throw new Error('Proceso Direwolf terminó inesperadamente');
            }

        } catch (error) {
            this.logger.error('Error iniciando Direwolf:', error.message);
            return false;
        }
    }

    /**
     * Limpiar proceso y handlers
     */
    cleanupProcess() {
        // Limpiar timer de force kill si existe
        if (this.forceKillTimer) {
            clearTimeout(this.forceKillTimer);
            this.forceKillTimer = null;
        }

        // Remover listeners del proceso para evitar memory leaks
        if (this.process) {
            if (this.processHandlers.stdout) {
                this.process.stdout.removeListener('data', this.processHandlers.stdout);
            }
            if (this.processHandlers.stderr) {
                this.process.stderr.removeListener('data', this.processHandlers.stderr);
            }
            if (this.processHandlers.close) {
                this.process.removeListener('close', this.processHandlers.close);
            }
            if (this.processHandlers.error) {
                this.process.removeListener('error', this.processHandlers.error);
            }
        }

        // Resetear referencias
        this.processHandlers = {
            stdout: null,
            stderr: null,
            close: null,
            error: null
        };

        this.process = null;
    }

    /**
     * Detener Direwolf
     */
    stop() {
        if (!this.isRunning || !this.process) {
            this.logger.info('Direwolf no está ejecutándose');
            return true;
        }

        try {
            this.logger.info('Deteniendo Direwolf TNC...');

            // Guardar referencia al proceso antes de limpiar
            const proc = this.process;

            // Remover listeners ANTES de matar el proceso
            this.cleanupProcess();

            // Enviar SIGTERM al proceso
            if (proc && !proc.killed) {
                proc.kill('SIGTERM');

                // Timeout para forzar kill si no termina
                this.forceKillTimer = setTimeout(() => {
                    this.forceKillTimer = null;
                    if (proc && !proc.killed) {
                        this.logger.warn('Forzando terminación de Direwolf...');
                        try {
                            proc.kill('SIGKILL');
                        } catch (e) {
                            // Ignorar errores al forzar kill
                        }
                    }
                }, 5000);
            }

            this.isRunning = false;

            this.logger.info('Direwolf TNC detenido');
            return true;

        } catch (error) {
            this.logger.error('Error deteniendo Direwolf:', error.message);
            return false;
        }
    }

    /**
     * Reiniciar Direwolf
     */
    async restart() {
        this.logger.info('Reiniciando Direwolf TNC...');
        
        this.stop();
        await new Promise(resolve => setTimeout(resolve, 2000));
        
        return await this.start();
    }

    /**
     * Verificar si Direwolf está ejecutándose
     */
    isAlive() {
        return this.isRunning && this.process && !this.process.killed;
    }

    /**
     * Obtener estado
     */
    getStatus() {
        return {
            running: this.isRunning,
            pid: this.process ? this.process.pid : null,
            config: {
                callsign: this.config.callsign,
                location: this.config.location,
                ports: this.config.ports
            },
            files: {
                config: this.configPath,
                log: this.logPath
            }
        };
    }

    /**
     * Actualizar configuración
     */
    updateConfig(newConfig) {
        this.config = { ...this.config, ...newConfig };
        this.logger.info('Configuración actualizada');
        
        // Si está ejecutándose, reiniciar para aplicar cambios
        if (this.isRunning) {
            this.logger.info('Reiniciando para aplicar nueva configuración...');
            return this.restart();
        }
        
        return true;
    }

    /**
     * Verificar conectividad de puertos
     */
    async testPorts() {
        const net = require('net');
        
        const testPort = (port) => {
            return new Promise((resolve) => {
                const socket = new net.Socket();
                socket.setTimeout(1000);
                
                socket.on('connect', () => {
                    socket.destroy();
                    resolve(true);
                });
                
                socket.on('timeout', () => {
                    socket.destroy();
                    resolve(false);
                });
                
                socket.on('error', () => {
                    resolve(false);
                });
                
                socket.connect(port, process.env.DIREWOLF_HOST || 'localhost');
            });
        };

        const kissPortOpen = await testPort(this.config.ports.kiss);
        const agwPortOpen = await testPort(this.config.ports.agw);

        return {
            kiss: kissPortOpen,
            agw: agwPortOpen,
            allOpen: kissPortOpen && agwPortOpen
        };
    }

    /**
     * Destruir manager
     */
    destroy() {
        this.stop();
        this.logger.info('DirewolfManager destruido');
    }
}

module.exports = DirewolfManager;