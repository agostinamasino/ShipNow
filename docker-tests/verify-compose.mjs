// Verifica un despliegue completo; nunca reutiliza el proyecto o .env del usuario.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, writeFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { dockerExecutable, command } from '../integration-tests/support/docker.mjs';
import { validateProject, validateConfiguration, assertOwned, COMPOSE_URI } from './support/compose-safety.mjs';

const docker = dockerExecutable(process.argv[2]);
assert.ok(process.argv.length <= 3, 'Uso: node docker-tests/verify-compose.mjs [ruta-docker]');
const root = fileURLToPath(new URL('../', import.meta.url));
const project = validateProject('shipnow-c6-' + randomBytes(8).toString('hex'));
const image = 'shipnow:final-stage6', results = [], abort = new AbortController();
const env = { SHIPNOW_HTTP_PORT: '0', SHIPNOW_CONTAINER_PORT: '3109', SHIPNOW_LOG_LEVEL: 'info', SHIPNOW_IMAGE: image,
  COMPOSE_FILE: undefined, COMPOSE_ENV_FILES: undefined, COMPOSE_PROFILES: undefined, COMPOSE_DISABLE_ENV_FILE: 'false',
  MONGODB_URI: 'mongodb://not-used.invalid/shipnow', PORT: '1', NODE_ENV: 'development', LOG_LEVEL: 'debug' };
let temporary, attempted = false, origin, apiId, mongoId;
const cancel = () => abort.abort();
process.on('SIGINT', cancel); process.on('SIGTERM', cancel);
const deadline = setTimeout(cancel, 420000);
const run = (args, options = {}) => command(docker, args, { signal: abort.signal, env, timeout: 30000, ...options });
const composeArgs = () => ['compose', '-p', project, '--project-directory', root, '--env-file', path.join(temporary, '.env'), '-f', path.join(root, 'docker-compose.yml')];
const compose = (args, options) => run([...composeArgs(), ...args], options);
const inspect = async id => JSON.parse((await run(['inspect', id])).stdout)[0];
const exec = async (id, binary, args) => {
  assertOwned(project, await inspect(id));
  return (await run(['exec', id, binary, ...args])).stdout;
};
const mongo = async source => JSON.parse(await exec(mongoId, 'mongosh', ['--quiet', '--eval', source]));
const apiNode = async source => JSON.parse(await exec(apiId, 'node', ['--input-type=module', '-e', source]));
async function check(name, action) { await action(); results.push(name); console.log(`OK ${name}`); }
async function poll(action, timeout = 90000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    abort.signal.throwIfAborted();
    if (await action()) return;
    await delay(300, undefined, { signal: abort.signal });
  }
  throw new Error('Se agotó el plazo esperando disponibilidad del despliegue.');
}
async function capture() {
  apiId = (await compose(['ps', '-q', 'api'])).stdout;
  mongoId = (await compose(['ps', '-q', 'mongo'])).stdout;
  assert.match(apiId, /^[a-f0-9]{64}$/); assert.match(mongoId, /^[a-f0-9]{64}$/);
  const api = await inspect(apiId), database = await inspect(mongoId);
  assertOwned(project, api); assertOwned(project, database);
  const values = Object.fromEntries(api.Config.Env.map(entry => { const i = entry.indexOf('='); return [entry.slice(0, i), entry.slice(i + 1)]; }));
  assert.equal(values.MONGODB_URI, COMPOSE_URI); assert.equal(values.NODE_ENV, 'production');
  assert.deepEqual(database.HostConfig.PortBindings, {});
  const ports = api.NetworkSettings.Ports['3109/tcp'];
  assert.equal(ports.length, 1); assert.equal(ports[0].HostIp, '127.0.0.1');
  origin = `http://127.0.0.1:${ports[0].HostPort}`;
}
async function healthy() {
  await capture();
  await poll(async () => (await inspect(apiId)).State.Health.Status === 'healthy' && (await inspect(mongoId)).State.Health.Status === 'healthy');
}
async function request(url, status, options = {}) {
  const response = await fetch(origin + url, { ...options, signal: AbortSignal.any([abort.signal, AbortSignal.timeout(10000)]) });
  assert.equal(response.status, status, `${options.method ?? 'GET'} ${url}`);
  return response;
}
const json = async (url, status = 200, options) => (await request(url, status, options)).json();
const send = (url, data, status = 201, method = 'POST') => json(url, status, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
const logs = (name = 'combined') => apiNode(`import fs from 'node:fs'; console.log(JSON.stringify(fs.readFileSync('/app/logs/${name}.log','utf8').split(/\\r?\\n/).filter(Boolean).map(JSON.parse)));`);
let fixture, receipt, document, replicaVersion;
const bytes = Buffer.from('%PDF-1.4\nComprobante ficticio Compose\n%%EOF');

try {
  temporary = await mkdtemp(path.join(tmpdir(), 'shipnow-compose-'));
  await writeFile(path.join(temporary, '.env'), 'MONGODB_URI=mongodb://env-not-used.invalid/shipnow\nNODE_ENV=development\nPORT=1\nLOG_LEVEL=debug\n');
  await check('Compose config ignora URI y entorno privados, incluso con .env ficticio', async () => {
    assert.equal((await run(['info', '--format', '{{.OSType}}'])).stdout, 'linux');
    // Tanto cwd como project-directory temporales: no leer el .env real.
    const automatic = await run(['compose', '-p', project, '--project-directory', temporary, '-f', path.join(root, 'docker-compose.yml'), 'config', '--format', 'json'], {
      cwd: temporary, env: { ...env, SHIPNOW_HTTP_PORT: undefined, SHIPNOW_CONTAINER_PORT: undefined, SHIPNOW_LOG_LEVEL: undefined, SHIPNOW_IMAGE: undefined },
    });
    const defaults = JSON.parse(automatic.stdout);
    validateConfiguration(defaults);
    assert.equal(defaults.services.api.ports[0].target, 3000);
    assert.equal(defaults.services.api.ports[0].published, '3000');
    assert.equal(defaults.services.api.environment.LOG_LEVEL, 'info');
    assert.equal(defaults.services.api.image, image);
    validateConfiguration(JSON.parse((await compose(['config', '--format', 'json'])).stdout));
    for (const type of ['container', 'network', 'volume']) assert.equal((await run([type === 'container' ? 'ps' : type, ...(type === 'container' ? ['-a'] : ['ls']), '--filter', `label=com.docker.compose.project=${project}`, '--format', type === 'container' ? '{{.Names}}' : '{{.Name}}'])).stdout, '');
  });
  await check('Compose up --build inicializa PRIMARY antes de arrancar API', async () => {
    attempted = true;
    await compose(['up', '-d', '--build'], { timeout: 180000 });
    await capture();
    const database = await inspect(mongoId), api = await inspect(apiId);
    const ready = database.State.Health.Log.find(entry => entry.ExitCode === 0);
    assert.ok(ready); assert.ok(Date.parse(api.State.StartedAt) >= Date.parse(ready.End));
    const info = await mongo('JSON.stringify({version:db.version(),set:rs.conf()._id,host:rs.conf().members[0].host,configVersion:rs.conf().version,primary:db.hello().isWritablePrimary})');
    assert.equal(info.primary, true); assert.equal(info.set, 'shipnow_rs'); assert.equal(info.host, 'mongo:27017'); replicaVersion = info.configVersion;
    console.log(JSON.stringify({ mongo: info.version, replicaSet: info.set, member: info.host, primaryAt: ready.End, apiStartedAt: api.State.StartedAt }));
  });
  await check('API y MongoDB healthy; health, Swagger y endpoints internos', async () => {
    await healthy(); const health = await json('/health'); assert.equal(health.environment, 'production');
    assert.match(await (await request('/api/docs/', 200)).text(), /swagger-ui/);
    for (const resource of ['users', 'couriers', 'orders', 'deliveries']) await request(`/api/mocks/${resource}`, 404);
    await request('/api/mocks/seed', 404, { method: 'POST' }); await request('/api/logger-test', 404);
  });
  await check('listados principales paginados, vacíos y sin datos ajenos', async () => {
    for (const name of ['products', 'users', 'orders', 'shipments']) assert.deepEqual(await json(`/api/${name}`), { data: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 0 } });
  });
  await check('flujo transaccional completo: cliente, repartidor, pedido, envío y tracking', async () => {
    const user = await send('/api/users', { name: 'Cliente ficticio', email: 'compose-user@example.com', role: 'user' });
    const courier = await send('/api/users', { name: 'Repartidor ficticio', email: 'compose-courier@example.com', role: 'courier' });
    const order = await send('/api/orders', { userId: user._id, destinationAddress: 'Destino ficticio Compose' });
    const product = await send('/api/products', { name: 'Caja Compose ficticia', price: 10, stock: 1 });
    const shipment = await send('/api/shipments', { orderId: order._id, courierId: courier._id });
    assert.equal(shipment.status, 'assigned'); assert.equal((await json(`/api/orders/${order._id}`)).status, 'in_progress');
    await send(`/api/shipments/${shipment._id}`, { status: 'in_transit' }, 200, 'PATCH');
    assert.equal((await json(`/api/shipments/${shipment._id}/tracking`)).history.length, 2);
    await send(`/api/shipments/${shipment._id}`, { status: 'delivered' }, 200, 'PATCH');
    assert.equal((await json(`/api/orders/${order._id}`)).status, 'delivered');
    assert.equal((await json(`/api/shipments/${shipment._id}`)).status, 'delivered');
    assert.deepEqual((await json(`/api/shipments/${shipment._id}/tracking`)).history.map(row => row.status), ['assigned', 'in_transit', 'delivered']);
    fixture = { user, courier, order, shipment, product };
  });
  await check('duplicado y transición inválida rechazados sin cambios parciales', async () => {
    assert.equal((await send('/api/shipments', { orderId: fixture.order._id, courierId: fixture.courier._id }, 409)).error.code, 'SHIPMENT_ALREADY_EXISTS');
    assert.equal((await send(`/api/shipments/${fixture.shipment._id}`, { status: 'assigned' }, 409, 'PATCH')).error.code, 'SHIPMENT_INVALID_TRANSITION');
    assert.equal((await json(`/api/shipments/${fixture.shipment._id}/tracking`)).history.length, 3);
  });
  await check('eliminación assigned restaura pedido y conserva referencias', async () => {
    const order = await send('/api/orders', { userId: fixture.user._id, destinationAddress: 'Segundo destino ficticio' });
    const shipment = await send('/api/shipments', { orderId: order._id, courierId: fixture.courier._id });
    await request(`/api/shipments/${shipment._id}`, 204, { method: 'DELETE' });
    assert.equal((await json(`/api/orders/${order._id}`)).status, 'pending'); assert.equal((await json('/api/users')).pagination.total, 2);
  });
  await check('documento y comprobante reales: metadatos y descargas idénticas', async () => {
    for (const [url, type] of [[`/api/users/${fixture.user._id}/documents`, 'identity'], [`/api/orders/${fixture.order._id}/receipts`, 'delivery_proof']]) {
      const form = new FormData(); form.append('documentType', type); form.append('file', new Blob([bytes], { type: 'application/pdf' }), 'fixture.pdf');
      const file = await json(url, 201, { method: 'POST', body: form });
      assert.deepEqual(Buffer.from(await (await request(`/api/files/${file._id}/download`, 200)).arrayBuffer()), bytes);
      assert.equal((await json(url)).pagination.total, 1);
      if (type === 'identity') document = file; else receipt = file;
    }
  });
  await check('usuario node, archivos activos, eventos persistidos y consola productiva vacía', async () => {
    const state = await apiNode("import fs from 'node:fs';console.log(JSON.stringify({uid:process.getuid(),node:process.version,files:['error','combined'].map(n=>{const p='/app/logs/'+n+'.log';fs.accessSync(p,fs.constants.W_OK);const s=fs.lstatSync(p);return {file:s.isFile(),link:s.isSymbolicLink(),count:s.nlink}})}));");
    assert.equal(state.uid, 1000); assert.ok(state.files.every(file => file.file && !file.link && file.count >= 2));
    const combined = await logs(); assert.ok(combined.some(row => row.message === 'SHIPMENT_CREATED')); assert.ok(combined.some(row => row.message === 'FILE_UPLOAD_COMPLETED entity=Order documentType=delivery_proof size=' + bytes.length));
    assert.ok((await logs('error')).every(row => ['error','fatal'].includes(row.level)));
    const output = await run(['logs', apiId]); assert.equal(output.stdout + output.stderr, '');
    console.log(JSON.stringify({ uid: state.uid, node: state.node, logFiles: ['error.log','combined.log'] }));
  });
  await check('error real de lectura: HTTP seguro y diagnóstico saneado en ambos logs', async () => {
    assert.match(receipt.path, /^orders\/receipts\/[a-f\d-]+\.pdf$/);
    const filename = JSON.stringify('/app/uploads/' + receipt.path);
    await apiNode(`import fs from 'node:fs'; fs.chmodSync(${filename},0); console.log('true');`);
    try {
      const response = await json(`/api/files/${receipt._id}/download`, 500);
      assert.equal(response.error.code, 'FILE_STORAGE_FAILED'); assert.equal(response.error.diagnostic, undefined);
      for (const name of ['error','combined']) {
        const rows = await logs(name), entry = rows.find(row => row.message === 'HTTP_ERROR code=FILE_STORAGE_FAILED status=500');
        assert.ok(entry?.diagnostic?.stack); assert.ok(!JSON.stringify(rows).includes(receipt.path)); assert.ok(!JSON.stringify(rows).includes('mongodb://'));
      }
    } finally { await apiNode(`import fs from 'node:fs';fs.chmodSync(${filename},0o600);console.log('true');`); }
  });
  async function persisted() {
    assert.equal((await json('/api/users')).pagination.total, 2);
    assert.equal((await json(`/api/orders/${fixture.order._id}`)).status, 'delivered');
    assert.equal((await json(`/api/shipments/${fixture.shipment._id}/tracking`)).history.length, 3);
    for (const file of [document, receipt]) assert.deepEqual(Buffer.from(await (await request(`/api/files/${file._id}/download`, 200)).arrayBuffer()), bytes);
    assert.ok((await logs()).some(row => row.message === 'SHIPMENT_CREATED'));
    assert.ok((await logs('error')).some(row => row.message === 'HTTP_ERROR code=FILE_STORAGE_FAILED status=500'));
  }
  await check('reemplazar solo API conserva datos, tracking, uploads y logs', async () => {
    const previous = apiId; await compose(['up', '-d', '--no-build', '--no-deps', '--force-recreate', 'api']); await healthy();
    assert.notEqual(apiId, previous); await persisted();
  });
  await check('MongoDB detenido: API activa 503/unhealthy; reconexión sin reiniciar API', async () => {
    const before = await inspect(apiId); await compose(['stop', 'mongo']);
    await poll(async () => (await fetch(origin + '/health', { signal: AbortSignal.timeout(3000) })).status === 503, 45000);
    await poll(async () => (await inspect(apiId)).State.Health.Status === 'unhealthy', 75000);
    assert.equal((await inspect(apiId)).State.Running, true);
    await compose(['start', 'mongo']); await healthy();
    const after = await inspect(apiId); assert.equal(after.Id, before.Id); assert.equal(after.State.StartedAt, before.State.StartedAt); await persisted();
  });
  await check('Compose ps/logs y stop/start: cierre ordenado y recuperación', async () => {
    await compose(['ps']); await compose(['logs', '--tail', '3']);
    await compose(['stop'], { timeout: 60000 });
    assert.equal((await inspect(apiId)).State.ExitCode, 0);
    await compose(['start']); await healthy(); await persisted();
  });
  await check('down sin -v y nuevo up conservan volúmenes y replica set', async () => {
    await compose(['down'], { timeout: 60000 });
    await compose(['up', '-d', '--no-build'], { timeout: 120000 }); await healthy(); await persisted();
    assert.equal(await mongo('JSON.stringify(rs.conf().version)'), replicaVersion);
    assert.equal(await mongo('JSON.stringify(db.hello().isWritablePrimary)'), true);
  });
  await check('el flujo transaccional sigue operativo después del reinicio completo', async () => {
    const order = await send('/api/orders', { userId: fixture.user._id, destinationAddress: 'Destino ficticio tras reinicio' });
    const shipment = await send('/api/shipments', { orderId: order._id, courierId: fixture.courier._id });
    await send(`/api/shipments/${shipment._id}`, { status: 'in_transit' }, 200, 'PATCH');
    assert.equal((await json(`/api/orders/${order._id}`)).status, 'in_progress');
  });
  console.log(JSON.stringify({ project, image, checksPassed: results.length, database: 'shipnow_compose', origin }));
} catch (error) {
  process.exitCode = 1;
  const line = error.stack?.match(/verify-compose\.mjs:(\d+):/)?.[1];
  console.error(`Compose${line ? ' (verificador, línea ' + line + ')' : ''}: ${error instanceof assert.AssertionError ? error.message : 'No se completó la verificación. Revisá Docker y los estados de los servicios.'}`);
} finally {
  clearTimeout(deadline); process.off('SIGINT', cancel); process.off('SIGTERM', cancel);
  try {
    if (attempted) {
      // Inspeccionar TODAS las etiquetas antes de autorizar down -v en este proyecto.
      for (const [type, args] of [['container', ['ps','-aq']], ['network', ['network','ls','-q']], ['volume', ['volume','ls','-q']]]) {
        const ids = (await command(docker, [...args, '--filter', `label=com.docker.compose.project=${project}`])).stdout.split(/\s+/).filter(Boolean);
        for (const id of ids) {
          const metadata = JSON.parse((await command(docker, [type === 'container' ? 'inspect' : type, ...(type === 'container' ? [] : ['inspect']), id])).stdout)[0];
          assertOwned(project, metadata, type);
        }
      }
      await command(docker, [...composeArgs(), 'down', '-v', '--remove-orphans'], { env, timeout: 90000 });
    }
  } catch {
    process.exitCode = 1; console.error(`No se pudo limpiar el proyecto exclusivo ${project}. Revisar solo sus recursos; no ejecutar prune.`);
  }
  if (temporary) {
    const target = await realpath(temporary); assert.equal(path.dirname(target), await realpath(tmpdir())); assert.ok(path.basename(target).startsWith('shipnow-compose-'));
    await rm(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
  console.log(`Limpieza de ${project} finalizada; código ${process.exitCode ?? 0}. Imagen conservada.`);
}
