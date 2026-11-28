import assert from 'node:assert/strict';
import { lstat, realpath, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { command } from './docker.mjs';
import { validateContext, validateDockerTarget } from './safety.mjs';

let runtime;
export function setRuntime(value) { runtime = value; }
export function getRuntime() { assert.ok(runtime); return runtime; }

export async function verifyTarget(candidate = getRuntime().context) {
  const c = validateContext(candidate), { mongoose, config, context } = getRuntime();
  assert.deepEqual(c, context, 'El destino no coincide con el recurso creado por el ejecutor.');
  assert.equal(config.nodeEnv, 'test');
  assert.equal(config.mongodbUri, c.uri);
  assert.equal(await realpath(c.directory), c.directory);
  assert.equal(path.dirname(c.directory), await realpath(tmpdir()));
  const metadata = JSON.parse((await command(c.docker, ['inspect', c.container])).stdout)[0];
  validateDockerTarget(c, metadata);
  const connection = mongoose.connection;
  assert.equal(connection.readyState, 1);
  assert.equal(connection.name, c.database);
  assert.equal(connection.host, c.host);
  assert.equal(connection.port, c.port);
  const hello = await connection.db.admin().command({ hello: 1 });
  assert.equal(hello.setName, c.replicaSet);
  assert.equal(hello.me, `${c.container}:27017`);
  assert.equal(hello.isWritablePrimary, true);
}

export async function resetData(candidate) {
  await verifyTarget(candidate);
  const { models, context } = getRuntime();
  for (const model of Object.values(models)) await model.deleteMany({});
  try {
    const entry = await lstat(context.uploadRoot);
    assert.equal(entry.isSymbolicLink(), false, 'La raíz temporal no puede ser un enlace.');
    await rm(context.uploadRoot, { recursive: true, force: true });
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
}
