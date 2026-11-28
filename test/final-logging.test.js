import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, lstat, stat, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { finished } from 'node:stream/promises';
import { EventEmitter } from 'node:events';
import winston from 'winston';
import express from 'express';
import request from 'supertest';
import logger, { createAppLogger, LOG_LEVELS } from '../src/config/logger.js';
import { diagnosticMetadata } from '../src/config/error-diagnostic.js';
import { httpLogger } from '../src/middlewares/http-logger.middleware.js';
import { errorMiddleware } from '../src/middlewares/error.middleware.js';
import { createHealthService } from '../src/services/health.service.js';
import { loggerTest } from '../src/controllers/logger.controller.js';
import mocksRouter from '../src/routes/mocks.routes.js';
import { startServer } from '../src/utils/server-lifecycle.js';

async function fixture(t, nodeEnv = 'test', logLevel = 'debug') {
  const directory = await mkdtemp(path.join(tmpdir(), 'shipnow-final-logging-'));
  const stream = new PassThrough(); let output = '';
  stream.on('data', data => { output += data.toString(); });
  const instance = createAppLogger({ nodeEnv, logLevel, logDirectory: directory, consoleTransport: new winston.transports.Stream({ stream }) });
  let closing;
  const flush = () => closing ??= (async () => { const done = finished(instance, { readable: false }); instance.end(); await done; instance.close(); })();
  t.after(async () => { await flush(); stream.destroy(); assert.equal(path.dirname(directory), path.resolve(tmpdir())); await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  return { instance, directory, flush, output: () => output };
}
const records = async (directory, name) => (await readFile(path.join(directory, `${name}.log`), 'utf8')).split(/\r?\n/).filter(Boolean).map(JSON.parse);
const emit = instance => { for (const level of Object.keys(LOG_LEVELS)) instance[level](`LEVEL_${level.toUpperCase()}`); };
function redirect(t, instance) {
  for (const level of Object.keys(LOG_LEVELS)) t.mock.method(logger, level, (...args) => instance[level](...args));
}

for (const nodeEnv of ['development', 'production', 'test']) {
  for (const logLevel of Object.keys(LOG_LEVELS)) test(`${nodeEnv}/${logLevel}: ambos destinos respetan su filtro independiente`, async t => {
    const f = await fixture(t, nodeEnv, logLevel); emit(f.instance); await f.flush();
    assert.deepEqual((await records(f.directory, 'error')).map(r => r.level), ['fatal', 'error']);
    assert.deepEqual((await records(f.directory, 'combined')).map(r => r.level), Object.keys(LOG_LEVELS).filter(level => LOG_LEVELS[level] <= LOG_LEVELS[logLevel]));
    if (nodeEnv === 'production') { assert.equal(f.output(), ''); assert.ok(!f.instance.transports.some(item => item instanceof winston.transports.Console)); }
    else assert.ok(f.output().includes('LEVEL_FATAL'));
  });
}
test('los nombres activos son archivos regulares accesibles, sin symlinks y sin copias duplicadas', async t => {
  const f = await fixture(t); emit(f.instance); await f.flush();
  for (const [name, prefix] of [['error', 'errors-'], ['combined', 'combined-']]) {
    const active = await lstat(path.join(f.directory, `${name}.log`));
    assert.ok(active.isFile()); assert.equal(active.isSymbolicLink(), false); assert.ok(active.nlink >= 2);
    const historical = (await readdir(f.directory)).find(file => file.startsWith(prefix) && file.endsWith('.log'));
    const target = await stat(path.join(f.directory, historical));
    assert.equal(active.ino, target.ino);
    assert.equal(await readFile(path.join(f.directory, `${name}.log`), 'utf8'), await readFile(path.join(f.directory, historical), 'utf8'));
  }
});
test('ambos archivos contienen JSON, timestamp y exactamente una copia de cada evento esperado', async t => {
  const f = await fixture(t); emit(f.instance); await f.flush();
  for (const name of ['error', 'combined']) {
    const stored = await records(f.directory, name);
    assert.equal(new Set(stored.map(r => r.message)).size, stored.length);
    for (const row of stored) { assert.deepEqual(Object.keys(row).sort(), ['level', 'message', 'timestamp']); assert.ok(Number.isFinite(Date.parse(row.timestamp))); }
  }
});
test('rotación y auditorías son independientes en ambos destinos', async t => {
  const f = await fixture(t); const transports = f.instance.transports.slice(); emit(f.instance); await f.flush();
  const audits = [];
  for (const name of ['error', 'combined']) {
    const transport = transports.find(item => item.options?.activeName === `${name}.log`);
    assert.equal(transport.options.datePattern, 'YYYY-MM-DD'); assert.equal(transport.options.maxSize, '10m'); assert.equal(transport.options.maxFiles, '14d');
    const audit = JSON.parse(await readFile(path.join(f.directory, `${name}-audit.json`), 'utf8'));
    assert.deepEqual(audit.keep, { days: true, amount: 14 }); audits.push(audit.files[0].name);
  }
  assert.notEqual(audits[0], audits[1]);
});
test('combined rota realmente por tamaño y su nombre activo apunta al último archivo', async t => {
  const f = await fixture(t); const transport = f.instance.transports.find(item => item.options?.activeName === 'combined.log');
  let latest; transport.on('rotate', (_, current) => { latest = current; });
  for (let n = 0; n < 12000; n++) f.instance.info(`SIZE_${n} ` + 'x'.repeat(900));
  await f.flush(); assert.ok(latest);
  const files = (await readdir(f.directory)).filter(name => /^combined-.*\.log/.test(name));
  assert.ok(files.length >= 2); let total = 0;
  for (const file of files) { assert.ok((await stat(path.join(f.directory, file))).size <= 10 * 1024 * 1024 + 2048); total += (await readFile(path.join(f.directory, file), 'utf8')).trim().split(/\r?\n/).length; }
  assert.equal(total, 12000); assert.equal((await stat(path.join(f.directory, 'combined.log'))).ino, (await stat(latest)).ino);
  assert.deepEqual(await records(f.directory, 'error'), []);
});
test('ambos destinos rotan diariamente y eliminan históricos mayores a 14 días', async t => {
  let now = Date.UTC(2036, 0, 1, 12); t.mock.method(Date, 'now', () => now);
  const f = await fixture(t); f.instance.error('DAY_ONE');
  // Esperar escritura y alias inicial antes de avanzar el reloj.
  await new Promise(resolve => setTimeout(resolve, 40));
  now += 86400000; f.instance.fatal('DAY_TWO'); await new Promise(resolve => setTimeout(resolve, 40));
  now += 15 * 86400000; f.instance.error('DAY_SEVENTEEN'); await f.flush();
  for (const name of ['error', 'combined']) {
    assert.deepEqual((await records(f.directory, name)).map(r => r.message), ['DAY_SEVENTEEN']);
    const audit = JSON.parse(await readFile(path.join(f.directory, `${name}-audit.json`), 'utf8'));
    assert.equal(audit.files.length, 1);
  }
  assert.equal((await readdir(f.directory)).filter(name => /^(errors|combined)-.*\.log/.test(name)).length, 2);
});
test('reiniciar el logger conserva registros y vuelve a enlazar ambos archivos activos', async t => {
  const f = await fixture(t, 'production'); f.instance.error('BEFORE_RESTART'); await f.flush();
  const second = createAppLogger({ nodeEnv: 'production', logDirectory: f.directory });
  second.error('AFTER_RESTART'); const done = finished(second, { readable: false }); second.end(); await done; second.close();
  for (const name of ['error', 'combined']) assert.deepEqual((await records(f.directory, name)).map(r => r.message), ['BEFORE_RESTART', 'AFTER_RESTART']);
});
test('ambos archivos conservan stacks y causas saneados sin datos sensibles', async t => {
  const f = await fixture(t, 'production');
  const error = new Error('Fallo controlado mongodb://fake:PRIVATE_CREDENTIAL@private.invalid/db', { cause: new Error('Fallo password=PRIVATE_CREDENTIAL') });
  error.stack += '\n    at external (C:/private/PRIVATE_PATH/file.js:1:1)';
  f.instance.error('SAFE_EVENT', diagnosticMetadata(error));
  f.instance.error('Bearer PRIVATE_TOKEN'); f.instance.error('Correo PRIVATE_EMAIL@example.com');
  f.instance.error(JSON.stringify({ destinationAddress: 'PRIVATE_ADDRESS', name: 'PRIVATE_PERSON' }));
  f.instance.error('metadata descartada', { body: { password: 'PRIVATE_BODY' }, file: Buffer.from('PRIVATE_CONTENT') });
  await f.flush();
  for (const name of ['error', 'combined']) {
    const rows = await records(f.directory, name), text = JSON.stringify(rows);
    for (const value of ['PRIVATE_', 'mongodb://', '@example.com', 'C:/private']) assert.ok(!text.includes(value));
    assert.ok(rows[0].diagnostic.stack.includes('final-logging.test.js')); assert.ok(rows[0].diagnostic.cause.stack);
  }
});
test('un fallo real al crear destinos emite una emergencia segura sin consola normal ni recursión', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'shipnow-logging-failure-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const blocked = path.join(directory, 'blocked'); await writeFile(blocked, 'fixture');
  const messages = []; t.mock.method(process.stderr, 'write', text => { messages.push(text); return true; });
  const instance = createAppLogger({ nodeEnv: 'production', logDirectory: path.join(blocked, 'logs') });
  instance.fatal('No filtrar PRIVATE_FAILURE'); const done = finished(instance, { readable: false }); instance.end(); await done; instance.close();
  assert.equal(messages.length, 1); assert.match(messages[0], /^ShipNow:/); assert.ok(!messages[0].includes('PRIVATE_')); assert.ok(!messages[0].includes(directory));
});
test('el logger-test distribuye seis eventos reales sin alterar su respuesta', async t => {
  const f = await fixture(t, 'development'); redirect(t, f.instance);
  const app = express(); app.get('/api/logger-test', loggerTest);
  const response = await request(app).get('/api/logger-test').expect(200); assert.deepEqual(response.body, { status: 'ok' });
  await f.flush(); assert.equal((await records(f.directory, 'combined')).length, 6);
  assert.deepEqual((await records(f.directory, 'error')).map(row => row.level), ['error', 'fatal']);
});
test('mocks y resumen HTTP llegan al archivo general sin cuerpos ni query strings', async t => {
  const f = await fixture(t); redirect(t, f.instance);
  const app = express(); app.use(httpLogger); app.use('/api/mocks', mocksRouter);
  for (const type of ['users', 'couriers', 'orders', 'deliveries']) await request(app).get(`/api/mocks/${type}?qty=2&email=PRIVATE_EMAIL@example.com`).expect(200);
  await f.flush(); const rows = await records(f.directory, 'combined');
  assert.equal(rows.filter(row => row.message.startsWith('MOCK_PREVIEW')).length, 4);
  assert.equal(rows.filter(row => row.message.startsWith('HTTP_REQUEST')).length, 4);
  assert.ok(!JSON.stringify(rows).includes('PRIVATE_'));
});
test('health repetitivo no agrega resúmenes HTTP ni stacks ilimitados a combined', async t => {
  const f = await fixture(t); redirect(t, f.instance); let state = 0;
  const health = createHealthService({ nodeEnv: 'production', connectionState: () => state });
  const app = express(), router = express.Router(); router.get('/', (req, res) => res.json(health()));
  app.use(httpLogger); app.use('/health', router); app.use(errorMiddleware);
  for (let n = 0; n < 20; n++) await request(app).get('/health').expect(503);
  state = 1; await request(app).get('/health').expect(200); state = 0; await request(app).get('/health').expect(503);
  await f.flush(); const rows = await records(f.directory, 'combined');
  assert.equal(rows.length, 2); assert.ok(rows.every(row => row.level === 'warning' && !row.diagnostic));
});
test('el error HTTP inesperado guarda diagnóstico privado en ambos archivos, nunca en la respuesta', async t => {
  const f = await fixture(t); redirect(t, f.instance);
  const app = express(); app.get('/fault', () => { throw new Error('Fallo controlado password=PRIVATE_PASSWORD'); }); app.use(errorMiddleware);
  const response = await request(app).get('/fault').expect(500);
  assert.equal(response.body.error.code, 'INTERNAL_ERROR'); assert.equal(response.body.error.diagnostic, undefined);
  await f.flush();
  for (const name of ['error', 'combined']) { const rows = await records(f.directory, name); assert.equal(rows.length, 1); assert.ok(rows[0].diagnostic.stack); assert.ok(!JSON.stringify(rows).includes('PRIVATE_')); }
});
test('cierre real de ambos destinos conserva inicio, desconexión y parada', async t => {
  const f = await fixture(t, 'production'); const connection = new EventEmitter();
  const runtime = new EventEmitter(); runtime.exit = () => assert.fail('No debe agotar el plazo');
  const server = new EventEmitter(); server.listening = true; server.close = callback => { server.listening = false; callback(); };
  const lifecycle = startServer({ app: { listen(port, cb) { queueMicrotask(cb); return server; } }, database: { connection, async connect() {}, async disconnect() {} }, logger: f.instance, runtime, config: { nodeEnv: 'production', port: 3000, mongodbUri: 'mongodb://unused.invalid/test' } });
  await lifecycle.ready; connection.emit('disconnected'); connection.emit('disconnected'); connection.emit('reconnected');
  await lifecycle.shutdown(); await f.flush();
  const events = (await records(f.directory, 'combined')).map(row => row.message);
  assert.deepEqual(events, ['MONGODB_CONNECTED', 'SERVER_LISTENING', 'MONGODB_DISCONNECTED', 'MONGODB_RECONNECTED', 'SERVER_SHUTDOWN_STARTED', 'MONGODB_DISCONNECTED', 'SERVER_STOPPED']);
  assert.equal(connection.listenerCount('disconnected'), 0); assert.equal(connection.listenerCount('reconnected'), 0);
});
