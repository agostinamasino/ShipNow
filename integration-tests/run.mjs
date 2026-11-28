import { randomBytes } from 'node:crypto';
import { mkdtemp, writeFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { dockerExecutable, command, MONGO_IMAGE } from './support/docker.mjs';
import { validateContext, validateDockerTarget } from './support/safety.mjs';

let explicit, failAfterReady = false;
for (let n = 2; n < process.argv.length; n++) {
  if (process.argv[n] === '--docker' && process.argv[n + 1]) explicit = process.argv[++n];
  else if (process.argv[n] === '--fail-after-ready') failAfterReady = true;
  else throw new Error('Uso: npm run test:integration -- [--docker ruta] [--fail-after-ready]');
}
const docker = dockerExecutable(explicit), token = randomBytes(16).toString('hex');
const container = `shipnow-it-${token}`, network = `shipnow-it-net-${token}`;
const label = `shipnow.integration.run=${token}`, abort = new AbortController();
let directory, networkAttempted = false, containerAttempted = false, child, interrupted = false;
let forceChild;
function cancel() {
  if (interrupted) return;
  interrupted = true; abort.abort(); child?.kill('SIGTERM');
  forceChild = setTimeout(() => child?.kill('SIGKILL'), 5000); forceChild.unref();
}
process.on('SIGINT', cancel); process.on('SIGTERM', cancel);
const deadline = setTimeout(cancel, 300000);
const run = (args, options = {}) => command(docker, args, { signal: abort.signal, ...options });
async function poll(action, timeout = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (interrupted) throw new Error('Integración cancelada.');
    if (await action()) return;
    await delay(300);
  }
  throw new Error('MongoDB de prueba no alcanzó el estado requerido dentro del plazo.');
}

try {
  const info = await run(['info', '--format', '{{.OSType}}']);
  assert.equal(info.stdout, 'linux', 'Se requiere Docker con contenedores Linux.');
  if ((await run(['image', 'inspect', MONGO_IMAGE], { allowFailure: true })).code !== 0) {
    console.log('[integration] Descargando la imagen oficial MongoDB fijada por digest.');
    await run(['pull', MONGO_IMAGE], { timeout: 180000 });
  }
  assert.notEqual((await run(['container', 'inspect', container], { allowFailure: true })).code, 0);
  assert.notEqual((await run(['network', 'inspect', network], { allowFailure: true })).code, 0);
  networkAttempted = true;
  await run(['network', 'create', '--label', label, network]);
  containerAttempted = true;
  const created = await run(['create', '--name', container, '--label', label, '--network', network,
    '--publish', '127.0.0.1::27017', MONGO_IMAGE, 'mongod', '--replSet', `rs_${token}`, '--bind_ip_all']);
  await run(['start', container]);
  await poll(async () => (await run(['exec', container, 'mongosh', '--quiet', '--eval', 'quit(db.adminCommand({ping:1}).ok ? 0 : 1)'], { allowFailure: true })).code === 0);
  await run(['exec', container, 'mongosh', '--quiet', '--eval', `rs.initiate({_id:'rs_${token}',members:[{_id:0,host:'${container}:27017'}]})`]);
  await poll(async () => (await run(['exec', container, 'mongosh', '--quiet', '--eval', 'quit(db.hello().isWritablePrimary ? 0 : 1)'], { allowFailure: true })).code === 0);
  const metadata = JSON.parse((await run(['inspect', container])).stdout)[0];
  const binding = metadata.NetworkSettings.Ports['27017/tcp'][0];
  directory = await mkdtemp(path.join(tmpdir(), `shipnow-integration-${token}-`));
  const context = validateContext({ runId: token, database: `shipnow_it_${token}`, replicaSet: `rs_${token}`,
    container, network, containerId: created.stdout, networkId: metadata.NetworkSettings.Networks[network].NetworkID,
    host: '127.0.0.1', port: Number(binding.HostPort), directory, uploadRoot: path.join(directory, 'uploads'), docker });
  validateDockerTarget(context, metadata);
  const version = (await run(['exec', container, 'mongosh', '--quiet', '--eval', 'db.version()'])).stdout;
  console.log(`[integration] MongoDB ${version}, PRIMARY; base exclusiva ${context.database}, puerto local ${context.port}.`);
  const manifest = path.join(directory, 'context.json');
  await writeFile(manifest, JSON.stringify(context), { mode: 0o600 });
  if (failAfterReady) throw new Error('Fallo controlado solicitado después de iniciar PRIMARY; se comprobará la limpieza.');
  const env = { ...process.env, NODE_ENV: 'test', PORT: '3000', LOG_LEVEL: 'debug', MONGODB_URI: context.uri };
  for (const key of ['NODE_OPTIONS', 'NODE_PATH', 'MOCHA_OPTIONS']) delete env[key];
  process.exitCode = await new Promise((resolve, reject) => {
    child = spawn(process.execPath, [fileURLToPath(new URL('./worker.mjs', import.meta.url)), manifest], { shell: false, stdio: 'inherit', env });
    child.once('error', reject); child.once('exit', code => { child = undefined; resolve(code ?? 1); });
  });
  if (interrupted) process.exitCode = 1;
} catch (error) {
  process.exitCode = 1;
  console.error(`[integration] ${interrupted ? 'Ejecución cancelada o plazo de 300 segundos agotado.' : error.message}`);
} finally {
  clearTimeout(forceChild);
  for (const signal of ['SIGINT', 'SIGTERM']) process.off(signal, cancel);
  async function cleanup(action, description) {
    try { await action(); }
    catch { process.exitCode = 1; console.error(`[integration] No se pudo limpiar ${description}. Revisar los recursos etiquetados ${label}.`); }
  }
  if (containerAttempted) await cleanup(async () => {
    const result = await command(docker, ['inspect', container], { allowFailure: true });
    if (result.code !== 0) {
      assert.match(result.stderr, /No such (?:object|container)/i);
      return;
    }
    const metadata = JSON.parse(result.stdout)[0];
    assert.equal(metadata.Config.Labels?.['shipnow.integration.run'], token);
    await command(docker, ['rm', '-f', '-v', container]);
  }, container);
  if (networkAttempted) await cleanup(async () => {
    const result = await command(docker, ['network', 'inspect', network], { allowFailure: true });
    if (result.code !== 0) {
      assert.match(result.stderr, /(?:No such network|network .+ not found)/i);
      return;
    }
    assert.equal(JSON.parse(result.stdout)[0].Labels?.['shipnow.integration.run'], token);
    await command(docker, ['network', 'rm', network]);
  }, network);
  if (directory) await cleanup(async () => {
    const target = await realpath(directory);
    assert.equal(path.dirname(target), await realpath(tmpdir()));
    assert.ok(path.basename(target).startsWith(`shipnow-integration-${token}-`));
    await rm(target, { recursive: true, force: true, maxRetries: 3 });
  }, 'directorio temporal');
  clearTimeout(deadline);
  console.log(`[integration] Limpieza finalizada para ${token}; código ${process.exitCode ?? 0}.`);
}
