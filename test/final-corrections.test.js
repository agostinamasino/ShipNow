import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import mongoose from 'mongoose';
import User from '../src/models/User.js';
import Order from '../src/models/Order.js';
import UploadedFile from '../src/models/UploadedFile.js';
import { getUsers } from '../src/services/user.service.js';
import { getOrders } from '../src/services/order.service.js';
import { getFiles } from '../src/services/file.service.js';
import { getDatabaseState } from '../src/infrastructure/database-state.js';
import { mockList } from '../test-support/pagination.js';
import document from '../src/config/swagger.js';
import { ERROR_CATALOG } from '../src/errors/error.catalog.js';

const id = new mongoose.Types.ObjectId('507f1f77bcf86cd799439011');
const owner = { ownerModel: 'User', ownerId: id.toString() };
const date = new Date('2026-01-01T00:00:00.000Z');
const fixtures = [
  [User, getUsers, { _id: id, __v: 2, name: 'Ficticio', email: 'fixture@example.com', role: 'user' }, ['role']],
  [Order, getOrders, { _id: id, __v: 3, userId: id, destinationAddress: 'Prueba', status: 'pending', priority: 'normal' }, ['status', 'priority']],
  [UploadedFile, () => getFiles(owner), { _id: id, __v: 4, ...owner, ownerId: id, originalName: 'fixture.pdf', filename: '11111111-1111-4111-8111-111111111111.pdf', path: 'users/documents/11111111-1111-4111-8111-111111111111.pdf', mimeType: 'application/pdf', size: 10, documentType: 'identity', uploadedAt: date }, ['uploadedAt']],
];
const json = value => JSON.parse(JSON.stringify(value));

test('gitignore protege privados y generados sin excluir código, fixtures ni .env.example', () => {
  for (const name of ['.env', '.env.local', '.env.production', '.env.development', '.env.test', 'private/.env.secret', 'node_modules/probe', 'logs/probe.log', 'uploads/probe.pdf', 'coverage/probe', 'tmp/probe', 'temp/probe', 'probe.tmp', 'probe.pid']) {
    const result = spawnSync('git', ['check-ignore', '--no-index', name]);
    assert.equal(result.status, 0, name);
  }
  for (const name of ['.env.example', 'src/app.js', 'tests/uploads/new.test.js', 'tests/logs/new.test.js', 'test-support/health.js', 'tests/coverage/example.js', 'src/temp/example.js', 'README.md', 'Dockerfile', '.dockerignore', 'package.json', 'package-lock.json']) {
    assert.equal(spawnSync('git', ['check-ignore', '--no-index', name]).status, 1, name);
  }
});

for (const [Model, list, complete, defaults] of fixtures) {
  test(`${Model.modelName} lean conserva representación HTTP de documentos completos`, async t => {
    mockList(t.mock.method.bind(t.mock), Model, async () => [complete]);
    const result = await list();
    assert.deepEqual(json(result.data[0]), json(Model.hydrate(complete)));
    assert.equal(result.data[0]._id, id);
    assert.equal(result.data[0].__v, complete.__v);
    if (Model === Order) assert.equal(result.data[0].userId, id);
    if (Model === UploadedFile) assert.equal(result.data[0].uploadedAt, date);
  });
  test(`${Model.modelName} lean conserva defaults históricos sin hidratar ni mutar datos`, async t => {
    const raw = { ...complete }; for (const field of defaults) delete raw[field]; delete raw.__v;
    const original = json(raw);
    mockList(t.mock.method.bind(t.mock), Model, async () => [raw]);
    const before = Date.now(), result = (await list()).data[0], after = Date.now();
    const hydrated = json(Model.hydrate(raw)), actual = json(result);
    if (Model === UploadedFile) {
      assert.ok(result.uploadedAt instanceof Date);
      assert.ok(result.uploadedAt.getTime() >= before && result.uploadedAt.getTime() <= after);
      delete actual.uploadedAt; delete hydrated.uploadedAt;
    }
    assert.deepEqual(actual, hydrated);
    assert.equal(result.__v, undefined);
    assert.deepEqual(json(raw), original);
    for (const field of defaults) assert.equal(raw[field], undefined);
  });
  test(`${Model.modelName} lean no reemplaza null por defaults`, async t => {
    const raw = { ...complete }; for (const field of defaults) raw[field] = null;
    mockList(t.mock.method.bind(t.mock), Model, async () => [raw]);
    assert.deepEqual(json((await list()).data[0]), json(Model.hydrate(raw)));
  });
  test(`${Model.modelName} lean conserva listado vacío`, async t => {
    mockList(t.mock.method.bind(t.mock), Model, async () => []);
    assert.deepEqual(await list(), { data: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 0 } });
  });
}

test('adaptador consulta readyState local sin abrir conexiones ni ejecutar queries', t => {
  t.mock.method(mongoose, 'connect', () => assert.fail('No conectar'));
  t.mock.method(mongoose.Query.prototype, 'exec', () => assert.fail('No consultar'));
  assert.equal(getDatabaseState(), mongoose.connection.readyState);
});

test('OpenAPI incorpora DATABASE_UNAVAILABLE 503 sin cambiar operaciones ni schemas', () => {
  assert.equal(Object.values(document.paths).reduce((n, p) => n + Object.keys(p).length, 0), 25);
  assert.equal(Object.keys(document.components.schemas).length, 36);
  assert.equal(Object.keys(ERROR_CATALOG).length, 48);
  assert.equal(ERROR_CATALOG.DATABASE_UNAVAILABLE.status, 503);
  assert.equal(document.paths['/health'].get.responses[503].$ref, '#/components/responses/DatabaseUnavailable');
  const example = document.components.responses.DatabaseUnavailable.content['application/json'].examples.DATABASE_UNAVAILABLE.value;
  assert.deepEqual(example, { success: false, error: { code: 'DATABASE_UNAVAILABLE', message: ERROR_CATALOG.DATABASE_UNAVAILABLE.message } });
});
