import { fileURLToPath } from 'node:url';
import winston from 'winston';
import path from 'node:path';
import { ActiveLogTransport } from './active-log-transport.js';
import config from './index.js';
import { privateDiagnostic } from './error-diagnostic.js';
import { LOG_LEVELS, DEFAULT_LOG_LEVELS } from './log-levels.js';

export { LOG_LEVELS } from './log-levels.js';

const colors = {
  fatal: 'bold red', error: 'red', warning: 'yellow',
  info: 'green', http: 'cyan', debug: 'blue',
};
const defaultLogDirectory = fileURLToPath(new URL('../../logs/', import.meta.url));

function safeMessage(message) {
  if (typeof message !== 'string') return 'Evento sin mensaje público.';
  // Los documentos serializados, trazas y mensajes de errores se omiten completos.
  if (/^\s*[\[{]|\bat\s+.+\(.+:\d+:\d+\)|(?:Error|Exception):/.test(message)) {
    return 'Detalle interno omitido.';
  }
  return message
    .replace(/\b[a-z][a-z\d+.-]*:\/\/[^\s]+/gi, '[URI omitida]')
    .replace(/\b[A-Z\d._%+-]+@[A-Z\d.-]+\.[A-Z]{2,}\b/gi, '[correo omitido]')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [omitido]')
    .replace(/\b(password|passwd|pwd|contraseña|secret|token|authorization|api[_-]?key)\b\s*[:=]\s*.*$/gi, '$1=[omitido]')
    .replace(/[\r\n\x00-\x1f\x7f\x1b]/g, ' ')
    .slice(0, 1000);
}

// Solo admite diagnóstico previamente saneado; nunca metadata o Error arbitrarios.
const publicRecord = winston.format(info => {
  const record = {
    level: info.level,
    message: safeMessage(info instanceof Error || typeof info.stack === 'string' ? undefined : info.message),
    [Symbol.for('level')]: info[Symbol.for('level')],
  };
  const diagnostic = privateDiagnostic(info.diagnostic);
  if (['error', 'fatal'].includes(info[Symbol.for('level')]) && diagnostic) record.diagnostic = diagnostic;
  return record;
});

const importantOnly = winston.format(info =>
  ['error', 'fatal'].includes(info[Symbol.for('level')]) ? info : false);

export function createAppLogger({ nodeEnv = config.nodeEnv, logLevel = nodeEnv === config.nodeEnv ? config.logLevel : DEFAULT_LOG_LEVELS[nodeEnv], logDirectory, consoleTransport } = {}) {
  if (!['development', 'test', 'production'].includes(nodeEnv)) {
    throw new TypeError('Entorno del logger inválido.');
  }
  if (!Object.hasOwn(LOG_LEVELS, logLevel)) throw new TypeError('Nivel del logger inválido.');

  let failureReported = false;
  function transportFailure() {
    if (failureReported) return;
    failureReported = true;
    // Salida independiente del logger para evitar recursión y mensajes del sistema.
    process.stderr.write('ShipNow: no se pudo escribir en un transporte de logging.\n');
  }

  const transports = [];
  // Una inyección de prueba nunca habilita consola en production.
  if (nodeEnv === 'development' || (nodeEnv === 'test' && consoleTransport)) {
    const output = consoleTransport ?? new winston.transports.Console();
    output.level = logLevel;
    output.format = nodeEnv === 'development'
      ? winston.format.combine(
        winston.format.colorize({ colors }),
        winston.format.printf(info => `${info.timestamp} ${info.level} ${info.message}${info.diagnostic ? '\n' + JSON.stringify(info.diagnostic, null, 2) : ''}`),
      ) : winston.format.json();
    transports.push(output);
  }

  // En test solo se habilitan archivos en una carpeta explícitamente aislada.
  if (nodeEnv !== 'test' || logDirectory !== undefined) {
    const directory = logDirectory ?? defaultLogDirectory;
    for (const [name, level] of [['error', 'error'], ['combined', logLevel]]) {
      try {
        transports.push(new ActiveLogTransport({
          dirname: directory,
          filename: name === 'error' ? 'errors-%DATE%.log' : 'combined-%DATE%.log',
          activeName: `${name}.log`,
          auditFile: path.join(directory, `${name}-audit.json`),
          datePattern: 'YYYY-MM-DD', maxSize: '10m', maxFiles: '14d', level,
          options: { flags: 'a', mode: 0o600 },
          format: name === 'error'
            ? winston.format.combine(importantOnly(), winston.format.json()) : winston.format.json(),
        }));
      } catch { transportFailure(); }
    }
  }
  if (!transports.length && nodeEnv !== 'test') {
    // Si ni siquiera se pueden abrir archivos, no dejar a Winston sin destino:
    // su fallback predeterminado podría imprimir objetos arbitrarios.
    transports.push(new winston.Transport({ level: 'error', log(info, done) { transportFailure(); done(); } }));
  }

  const logger = winston.createLogger({
    levels: LOG_LEVELS,
    level: logLevel,
    silent: nodeEnv === 'test' && !consoleTransport && logDirectory === undefined,
    format: winston.format.combine(publicRecord(), winston.format.timestamp()),
    transports,
    exitOnError: false,
  });
  logger.on('error', transportFailure);
  for (const transport of transports) transport.on('error', transportFailure);
  return logger;
}

export default createAppLogger();
