const fs = require('fs');
const { delay } = require('../utils');
const { createLogger } = require('../logging/Logger');
const { MODULE_STATES } = require('../constants');

/**
 * Módulo Parrot (Echo Test)
 * Graba la señal del operador y la reproduce de vuelta
 * para que pueda verificar cómo llega su señal a la repetidora
 */
class Parrot {
    constructor(audioManager) {
        this.audioManager = audioManager;
        this.logger = createLogger('[Parrot]');
        this.state = MODULE_STATES.IDLE;

        this.config = {
            enabled: true,
            recordDuration: 5,    // segundos de grabación
            maxDuration: 10,      // máximo permitido
            sampleRate: 48000
        };

        this.lastUse = null;
        this.useCount = 0;
    }

    /**
     * Ejecutar cuando se recibe comando DTMF *8
     */
    async execute(command) {
        this.logger.info(`Ejecutado por comando: ${command}`);

        if (!this.config.enabled) {
            this.logger.warn('Módulo deshabilitado');
            return;
        }

        if (this.state !== MODULE_STATES.IDLE) {
            this.logger.warn('Módulo ocupado');
            return;
        }

        let tempFile = null;

        try {
            this.state = MODULE_STATES.ACTIVE;

            // Tono de confirmación
            await this.audioManager.playTone(1200, 200, 0.6);
            await delay(300);

            // Avisar que va a grabar
            await this.audioManager.speakNoRoger('Grabando');
            await delay(500);

            // Grabar audio del operador
            this.logger.info(`Grabando ${this.config.recordDuration} segundos...`);
            tempFile = await this.audioManager.recordTemporary(
                this.config.recordDuration,
                this.config.sampleRate
            );

            if (!tempFile || !fs.existsSync(tempFile)) {
                this.logger.error('Grabación falló - sin archivo');
                await this.audioManager.speakNoRoger('Error en grabación');
                return;
            }

            this.logger.info(`Grabación completada: ${tempFile}`);

            // Avisar que va a reproducir
            await this.audioManager.speakNoRoger('Reproduciendo');
            await delay(300);

            // Reproducir el audio grabado
            const expectedDuration = (this.config.recordDuration + 1) * 1000;
            await this.audioManager.playWithAplay(tempFile, expectedDuration);

            // Roger beep al final
            if (this.audioManager.rogerBeep && this.audioManager.rogerBeep.enabled) {
                await this.audioManager.rogerBeep.executeAfterTransmission();
            }

            this.lastUse = Date.now();
            this.useCount++;
            this.logger.info('Parrot completado exitosamente');

        } catch (error) {
            this.logger.error('Error ejecutando Parrot:', error.message);
            this.state = MODULE_STATES.ERROR;
        } finally {
            // Limpiar archivo temporal
            if (tempFile) {
                setTimeout(() => {
                    try {
                        if (fs.existsSync(tempFile)) {
                            fs.unlinkSync(tempFile);
                            this.logger.debug(`Archivo temporal eliminado: ${tempFile}`);
                        }
                    } catch (err) {
                        this.logger.warn('Error eliminando archivo temporal:', err.message);
                    }
                }, 5000);
            }
            this.state = MODULE_STATES.IDLE;
        }
    }

    /**
     * Obtener estado del módulo
     */
    getStatus() {
        return {
            enabled: this.config.enabled,
            state: this.state,
            recordDuration: this.config.recordDuration,
            lastUse: this.lastUse,
            useCount: this.useCount
        };
    }

    /**
     * Destructor
     */
    destroy() {
        this.state = MODULE_STATES.DISABLED;
        this.logger.info('Módulo Parrot destruido');
    }
}

module.exports = Parrot;
