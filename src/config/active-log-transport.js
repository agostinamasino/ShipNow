import DailyRotateFile from 'winston-daily-rotate-file';
import { open, link, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

// El archivo activo es otro nombre del mismo archivo regular, no un symlink.
// Se actualiza solo al abrir/rotar, nunca con escrituras síncronas por evento.
export class ActiveLogTransport extends DailyRotateFile {
  constructor(options) {
    super(options);
    this.activePath = path.join(this.dirname, options.activeName);
    this.aliasQueue = Promise.resolve();
    this.broken = false;
    this.expectedStreams = 1;
    this.completedStreams = 0;
    this.on('rotate', () => { this.expectedStreams++; });
    this.logStream.on('finish', () => { this.completedStreams++; this.completeDrain?.(); });
    this.logStream.on('error', error => { this.broken = true; this.completeDrain?.(); this.emit('error', error); });
    this.on('new', filename => {
      this.latestFile = filename;
      this.aliasQueue = this.aliasQueue.then(async () => {
        if (filename !== this.latestFile) return;
        const temporary = this.activePath + '.' + randomUUID() + '.tmp';
        try {
          // El evento new puede preceder a la apertura asíncrona del rotador.
          let handle;
          for (let attempt = 0; !handle; attempt++) {
            if (filename !== this.latestFile) return;
            try { handle = await open(filename, 'r'); }
            catch (error) {
              if (error.code !== 'ENOENT' || attempt >= 20) throw error;
              await delay(5);
            }
          }
          await handle.close();
          if (filename !== this.latestFile) return;
          await link(filename, temporary);
          await rename(temporary, this.activePath);
        } finally {
          await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
        }
      }).catch(error => this.emit('error', error));
    });
  }

  log(info, callback) {
    if (this.broken) { callback(); return; }
    super.log(info, callback);
  }

  drain() {
    if (!this.closing) {
      this.closing = (async () => {
        if (!this.broken) await new Promise(resolve => {
          const done = () => { this.logStream.off('error', done); resolve(); };
          this.logStream.once('error', done);
          this.logStream.end(done);
        });
        // El rotador termina streams anteriores en segundo plano. También deben
        // completar antes de anunciar finish y cerrar el proceso.
        if (!this.broken && this.completedStreams < this.expectedStreams) await new Promise(resolve => {
          this.completeDrain = () => {
            if (this.broken || this.completedStreams >= this.expectedStreams) resolve();
          };
          this.completeDrain();
        });
        await this.aliasQueue;
      })();
    }
    return this.closing;
  }

  // Winston espera finish de cada transporte antes de finalizar el logger.
  _final(callback) { this.drain().then(() => callback(), callback); }
  close() { void this.drain().catch(error => this.emit('error', error)); }
}
