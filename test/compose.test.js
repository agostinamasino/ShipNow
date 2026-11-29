import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { spawnSync } from 'node:child_process';
import { validateProject, assertOwned, validateConfiguration, COMPOSE_URI } from '../docker-tests/support/compose-safety.mjs';
import { command } from '../integration-tests/support/docker.mjs';

const script = await readFile(new URL('../docker/mongo/init-replica.js', import.meta.url), 'utf8');
const project = 'shipnow-c6-0123456789abcdef';
function readiness({ missing = false, primary = true, name = 'shipnow_rs', host = 'mongo:27017', fail = false } = {}) {
  const calls = [], output = []; let exit;
  runInNewContext(script, {
    rs: { conf() { calls.push('conf'); if (fail) throw new Error('PRIVATE_CONFIGURATION'); if (missing) throw { code: 94 }; return { _id: name, members: [{ host }] }; }, initiate(value) { calls.push(JSON.parse(JSON.stringify(value))); } },
    db: { adminCommand(command) { assert.deepEqual(JSON.parse(JSON.stringify(command)), { hello: 1 }); return { isWritablePrimary: primary, setName: name }; } },
    print: text => output.push(text), quit: code => { exit = code; },
  }, { timeout: 1000 });
  return { calls, output, exit };
}
test('replica set se inicia solo si falta, con hostname de Compose y sin marcar PRIMARY prematuramente', () => {
  const result = readiness({ missing: true });
  assert.deepEqual(result.calls, ['conf', { _id: 'shipnow_rs', members: [{ _id: 0, host: 'mongo:27017' }] }]);
  assert.equal(result.exit, 1);
});
test('un replica set existente y PRIMARY se reutiliza sin reinicializar', () => {
  const result = readiness(); assert.deepEqual(result.calls, ['conf']); assert.equal(result.exit, 0);
});
test('MongoDB disponible sin PRIMARY no se considera healthy', () => assert.equal(readiness({ primary: false }).exit, 1));
for (const options of [{ name: 'otro' }, { host: 'localhost:27017' }]) test(`configuración persistida incompatible se rechaza sin reconfigurar ${JSON.stringify(options)}`, () => {
  const result = readiness(options); assert.equal(result.exit, 1); assert.deepEqual(result.calls, ['conf']);
});
test('fallos de inicialización son seguros y no autorizan borrar ni reconfigurar', () => {
  const result = readiness({ fail: true }); assert.equal(result.exit, 1); assert.deepEqual(result.calls, ['conf']); assert.ok(!JSON.stringify(result).includes('PRIVATE_CONFIGURATION'));
});
test('barrera de proyecto rechaza nombres ajenos y recursos de otros proyectos', () => {
  assert.equal(validateProject(project), project);
  for (const name of ['shipnow', 'production', 'shipnow-c6-../', '']) assert.throws(() => validateProject(name));
  assertOwned(project, { Config: { Labels: { 'com.docker.compose.project': project } } });
  assert.throws(() => assertOwned(project, { Config: { Labels: { 'com.docker.compose.project': 'otro' } } }));
  assert.throws(() => assertOwned(project, { Labels: {} }, 'volume'));
});
test('barrera Compose exige URI interna, aislamiento y condición de PRIMARY antes de escribir fixtures', () => {
  const config = { services: { api: { environment: { MONGODB_URI: COMPOSE_URI, NODE_ENV: 'production' }, depends_on: { mongo: { condition: 'service_healthy' } }, build: { target: 'runtime' }, networks: { backend: {}, frontend: {} }, ports: [{ host_ip: '127.0.0.1' }] }, mongo: { networks: { backend: {} }, image: 'mongo:8.0@sha256:fixture', command: ['mongod','--replSet','shipnow_rs','--bind_ip_all'] } }, networks: { backend: { internal: true } }, volumes: { mongo_data: {}, uploads: {}, logs: {} } };
  validateConfiguration(config);
  const external = structuredClone(config); external.services.api.environment.MONGODB_URI = 'mongodb://not-used.invalid/shipnow'; assert.throws(() => validateConfiguration(external));
  const exposed = structuredClone(config); exposed.services.mongo.ports = [{ published: '27017' }]; assert.throws(() => validateConfiguration(exposed));
});
test('helper Docker limita overrides de entorno y cwd al proceso hijo', async () => {
  const before = process.env.SHIPNOW_HELPER_FIXTURE;
  const result = await command(process.execPath, ['-e', "console.log(process.env.SHIPNOW_HELPER_FIXTURE)"], { env: { SHIPNOW_HELPER_FIXTURE: 'fixture' }, cwd: process.cwd() });
  assert.equal(result.stdout, 'fixture'); assert.equal(process.env.SHIPNOW_HELPER_FIXTURE, before);
});
test('Dockerfile usa dos etapas reales y el runtime copia solo dependencias y fuentes necesarias', async () => {
  const dockerfile = await readFile(new URL('../Dockerfile', import.meta.url), 'utf8');
  assert.equal((dockerfile.match(/^FROM /gm) ?? []).length, 2);
  assert.match(dockerfile, /AS dependencies/); assert.match(dockerfile, /AS runtime/);
  assert.match(dockerfile, /npm ci --omit=dev/); assert.match(dockerfile, /COPY --from=dependencies \/app\/node_modules/);
  assert.match(dockerfile, /USER node/); assert.match(dockerfile, /HEALTHCHECK/);
  assert.ok(!dockerfile.includes('COPY . '));
});
test('Compose y helpers son rastreables, sin relajar gitignore ni el allowlist Docker', async () => {
  for (const file of ['Dockerfile', 'docker-compose.yml', 'docker/mongo/init-replica.js', 'docker-tests/verify-compose.mjs', 'test/compose.test.js', '.env.example']) {
    assert.equal(spawnSync('git', ['check-ignore','--no-index',file]).status, 1, file);
  }
  const ignored = await readFile(new URL('../.dockerignore', import.meta.url), 'utf8');
  assert.match(ignored, /^\*\*/m); assert.ok(!ignored.includes('!docker/')); assert.ok(!ignored.includes('!docker-tests/'));
});
