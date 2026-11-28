import assert from 'node:assert/strict';
import { readFile, readdir, lstat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Mocha from 'mocha';
import { command } from './support/docker.mjs';
import { validateContext, validateDockerTarget } from './support/safety.mjs';
import { setRuntime, verifyTarget, resetData } from './support/runtime.mjs';

let mongoose, logger, mocha, cancelled = false;
async function snapshot(directory) {
  try {
    const result = [];
    for (const entry of (await readdir(directory)).sort()) {
      const target = path.join(directory, entry), stat = await lstat(target);
      result.push([entry, stat.size, stat.mtimeMs, stat.isDirectory() ? await snapshot(target) : null]);
    }
    return result;
  } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
function cancel() { cancelled = true; mocha?.abort(); }
process.on('SIGINT', cancel); process.on('SIGTERM', cancel);
try {
  const protectedRoots = ['logs', 'uploads'].map(name => fileURLToPath(new URL(`../${name}`, import.meta.url)));
  const before = await Promise.all(protectedRoots.map(snapshot));
  const context = validateContext(JSON.parse(await readFile(process.argv[2], 'utf8')));
  process.env.NODE_ENV = 'test'; process.env.PORT = '3000';
  process.env.LOG_LEVEL = 'debug'; process.env.MONGODB_URI = context.uri;
  const config = (await import('../src/config/index.js')).default;
  assert.equal(config.nodeEnv, 'test'); assert.equal(config.mongodbUri, context.uri);
  validateDockerTarget(context, JSON.parse((await command(context.docker, ['inspect', context.container])).stdout)[0]);
  mongoose = (await import('mongoose')).default;
  await mongoose.connect(context.uri, { serverSelectionTimeoutMS: 10000, monitorCommands: true });
  setRuntime({ context, config, mongoose });
  await verifyTarget(); // Antes de importar modelos que puedan crear colecciones o índices.
  const models = {};
  for (const name of ['Product', 'User', 'Order', 'Delivery', 'UploadedFile']) {
    models[name] = (await import(`../src/models/${name}.js`)).default;
    await models[name].init();
  }
  await verifyTarget();
  await models.User.collection.createIndex({ email: 1 }, { unique: true });
  const { createApp } = await import('../src/app.js');
  logger = (await import('../src/config/logger.js')).default;
  setRuntime({ context, config, mongoose, models, app: createApp({ uploadRoot: context.uploadRoot }) });
  mocha = new Mocha({ timeout: 20000, reporter: 'spec', parallel: false });
  mocha.rootHooks({ beforeEach: async () => { if (cancelled) throw new Error('Integración cancelada.'); await resetData(); }, afterAll: async () => resetData() });
  for (const file of ['safety.test.mjs', 'persistence.test.mjs', 'shipments.test.mjs']) mocha.addFile(fileURLToPath(new URL(file, import.meta.url)));
  await mocha.loadFilesAsync();
  const failures = await new Promise(resolve => mocha.run(resolve));
  assert.deepEqual(await Promise.all(protectedRoots.map(snapshot)), before, 'La suite alteró logs/ o uploads/ reales.');
  process.exitCode = failures || cancelled ? 1 : 0;
} catch (error) {
  process.exitCode = 1;
  console.error(`[integration] No se completó la suite aislada (${error.name}). Revisá la salida de pruebas y Docker.`);
} finally {
  process.off('SIGINT', cancel); process.off('SIGTERM', cancel);
  await mongoose?.disconnect();
  logger?.close();
}
