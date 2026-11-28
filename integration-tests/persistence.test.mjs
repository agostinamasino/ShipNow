import { expect } from 'chai';
import request from 'supertest';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { getRuntime, verifyTarget } from './support/runtime.mjs';
import { USER_ROLES, ORDER_STATUS, ORDER_PRIORITY, PRODUCT_STATUS, FILE_OWNERS, DOCUMENT_TYPES, DELIVERY_STATUS } from '../src/constants/index.js';

const api = () => request(getRuntime().app);
const product = { name: 'Caja ficticia', description: 'Integración', price: 1500, stock: 20 };
let sequence = 0;
async function user(role = USER_ROLES.USER) {
  return (await api().post('/api/users').send({ name: 'Persona ficticia', email: `fixture-${++sequence}@example.com`, role }).expect(201)).body;
}
async function order(owner) {
  return (await api().post('/api/orders').send({ userId: owner._id, destinationAddress: 'Dirección ficticia 123' }).expect(201)).body;
}
function checkError(response, code) {
  expect(response.body.success).to.equal(false);
  expect(response.body.error.code).to.equal(code);
  expect(response.body.error.message).to.be.a('string');
}
const pdf = Buffer.from('%PDF-1.4\nDocumento ficticio de integración\n%%EOF');
const binary = (res, done) => {
  const chunks = []; res.on('data', chunk => chunks.push(chunk));
  res.on('end', () => done(null, Buffer.concat(chunks))); res.on('error', done);
};

describe('Products con persistencia real', () => {
  it('crea por HTTP y conserva el documento y los defaults en MongoDB', async () => {
    const { body } = await api().post('/api/products').send(product).expect(201);
    const saved = await getRuntime().models.Product.findById(body._id).lean();
    expect(saved).to.include({ ...product, status: PRODUCT_STATUS.AVAILABLE });
    expect(body.status).to.equal(saved.status);
  });
  it('pagina y cuenta documentos reales sin perder orden', async () => {
    const ids = [];
    for (let n = 0; n < 3; n++) ids.push((await api().post('/api/products').send(product).expect(201)).body._id);
    const { body } = await api().get('/api/products?page=2&limit=2').expect(200);
    expect(body.data.map(item => item._id)).to.deep.equal(ids.slice(2));
    expect(body.pagination).to.deep.equal({ page: 2, limit: 2, total: 3, totalPages: 2 });
  });
  it('rechaza datos inválidos sin escribir documentos', async () => {
    checkError(await api().post('/api/products').send({ ...product, price: -1 }).expect(400), 'PRODUCT_VALIDATION_FAILED');
    expect(await getRuntime().models.Product.countDocuments()).to.equal(0);
  });
});

describe('Users e índice único real', () => {
  it('persiste un usuario y lo devuelve mediante el listado paginado', async () => {
    const created = await user();
    const saved = await getRuntime().models.User.findById(created._id).lean();
    expect(saved.role).to.equal(USER_ROLES.USER);
    expect(saved.email).to.equal(created.email);
    const { body } = await api().get('/api/users?page=1&limit=1').expect(200);
    expect(body.data[0]._id).to.equal(created._id);
    expect(body.pagination.total).to.equal(1);
  });
  it('rechaza duplicados por HTTP y mediante el índice único de MongoDB', async () => {
    const created = await user();
    checkError(await api().post('/api/users').send({ name: 'Otra fixture', email: created.email }).expect(409), 'USER_EMAIL_ALREADY_EXISTS');
    let failure;
    try { await getRuntime().models.User.create({ name: 'Duplicado ficticio', email: created.email }); } catch (error) { failure = error; }
    expect(failure?.code).to.equal(11000);
    expect(await getRuntime().models.User.countDocuments()).to.equal(1);
  });
  for (const role of [USER_ROLES.ADMIN, USER_ROLES.COURIER]) {
    it(`persiste el rol válido ${role}`, async () => {
      const created = await user(role);
      expect((await getRuntime().models.User.findById(created._id).lean()).role).to.equal(role);
    });
  }
});

describe('Orders y referencias reales', () => {
  it('crea un pedido, persiste su referencia y defaults, y permite consultarlo', async () => {
    const owner = await user(), created = await order(owner);
    const saved = await getRuntime().models.Order.findById(created._id).lean();
    expect(saved.userId.toString()).to.equal(owner._id);
    expect(saved.status).to.equal(ORDER_STATUS.PENDING);
    expect(saved.priority).to.equal(ORDER_PRIORITY.NORMAL);
    expect((await api().get(`/api/orders/${created._id}`).expect(200)).body).to.deep.equal(created);
  });
  it('pagina pedidos persistidos', async () => {
    const owner = await user();
    for (let n = 0; n < 3; n++) await order(owner);
    const { body } = await api().get('/api/orders?page=2&limit=2').expect(200);
    expect(body.data).to.have.length(1); expect(body.pagination.total).to.equal(3);
  });
  it('rechaza un usuario inexistente sin persistir pedidos', async () => {
    checkError(await api().post('/api/orders').send({ userId: new (getRuntime().mongoose.Types.ObjectId)().toString(), destinationAddress: 'Fixture' }).expect(404), 'ORDER_USER_NOT_FOUND');
    expect(await getRuntime().models.Order.countDocuments()).to.equal(0);
  });
  for (const role of [USER_ROLES.ADMIN, USER_ROLES.COURIER]) {
    it(`rechaza pedidos asociados al rol ${role}`, async () => {
      const owner = await user(role);
      checkError(await api().post('/api/orders').send({ userId: owner._id, destinationAddress: 'Fixture' }).expect(400), 'ORDER_INVALID_USER_ROLE');
      expect(await getRuntime().models.Order.countDocuments()).to.equal(0);
    });
  }
  it('rechaza identificadores inválidos y distingue un pedido inexistente', async () => {
    checkError(await api().get('/api/orders/invalid').expect(400), 'ORDER_INVALID_ID');
    checkError(await api().get(`/api/orders/${new (getRuntime().mongoose.Types.ObjectId)()}`).expect(404), 'ORDER_NOT_FOUND');
  });
});

describe('Archivos y metadatos reales en almacenamiento aislado', () => {
  for (const ownerModel of [FILE_OWNERS.USER, FILE_OWNERS.ORDER]) {
    it(`carga, pagina y descarga bytes idénticos asociados a ${ownerModel}`, async () => {
      const owner = ownerModel === FILE_OWNERS.USER ? await user() : await order(await user());
      const route = ownerModel === FILE_OWNERS.USER ? `/api/users/${owner._id}/documents` : `/api/orders/${owner._id}/receipts`;
      const documentType = ownerModel === FILE_OWNERS.USER ? DOCUMENT_TYPES.IDENTITY : DOCUMENT_TYPES.DELIVERY_PROOF;
      const { body } = await api().post(route).attach('file', pdf, { filename: 'fixture.pdf', contentType: 'application/pdf' }).field('documentType', documentType).expect(201);
      const saved = await getRuntime().models.UploadedFile.findById(body._id).lean();
      expect(saved.ownerModel).to.equal(ownerModel); expect(saved.ownerId.toString()).to.equal(owner._id);
      expect(saved.uploadedAt).to.be.instanceOf(Date);
      expect(await readFile(path.join(getRuntime().context.uploadRoot, saved.path))).to.deep.equal(pdf);
      const second = (await api().post(route).field('documentType', documentType)
        .attach('file', pdf, { filename: 'otra-fixture.pdf', contentType: 'application/pdf' }).expect(201)).body;
      const list = (await api().get(`${route}?page=2&limit=1`).expect(200)).body;
      expect(list.data.map(item => item._id)).to.deep.equal([second._id]);
      expect(list.pagination).to.deep.equal({ page: 2, limit: 1, total: 2, totalPages: 2 });
      const downloaded = await api().get(`/api/files/${body._id}/download`).buffer(true).parse(binary).expect(200);
      expect(downloaded.body).to.deep.equal(pdf);
      expect(downloaded.headers['content-type']).to.include('application/pdf');
      expect(downloaded.headers['content-disposition']).to.match(/^attachment;/);
      expect(downloaded.headers['x-content-type-options']).to.equal('nosniff');
      const other = await user();
      expect((await api().get(`/api/users/${other._id}/documents`).expect(200)).body.data).to.deep.equal([]);
    });
  }
  it('rechaza contenido inválido y limpia el temporal sin persistir metadatos', async () => {
    const owner = await user();
    checkError(await api().post(`/api/users/${owner._id}/documents`).field('documentType', DOCUMENT_TYPES.IDENTITY)
      .attach('file', Buffer.from('contenido inválido'), { filename: 'fixture.pdf', contentType: 'application/pdf' }).expect(415), 'FILE_INVALID_TYPE');
    expect(await getRuntime().models.UploadedFile.countDocuments()).to.equal(0);
    expect(await readdir(path.join(getRuntime().context.uploadRoot, 'staging'))).to.deep.equal([]);
  });
});

describe('Transacciones reales de replica set', () => {
  it('confirma el seed completo y conserva sus relaciones en MongoDB', async () => {
    await verifyTarget();
    const { models } = getRuntime();
    const { body } = await api().post('/api/mocks/seed?qty=1').expect(201);
    expect(body.counts).to.deep.equal({ users: 1, couriers: 1, orders: 1, deliveries: 1 });
    const customer = await models.User.findById(body.ids.users[0]).lean();
    const courier = await models.User.findById(body.ids.couriers[0]).lean();
    const savedOrder = await models.Order.findById(body.ids.orders[0]).lean();
    const delivery = await models.Delivery.findById(body.ids.deliveries[0]).lean();
    expect(customer.role).to.equal(USER_ROLES.USER); expect(courier.role).to.equal(USER_ROLES.COURIER);
    expect(savedOrder.userId.toString()).to.equal(customer._id.toString());
    expect(delivery.orderId.toString()).to.equal(savedOrder._id.toString());
    expect(delivery.courierId.toString()).to.equal(courier._id.toString());
    expect(Object.values(DELIVERY_STATUS)).to.include(delivery.status);
    expect(await models.User.countDocuments()).to.equal(2);
    expect(await models.Order.countDocuments()).to.equal(1); expect(await models.Delivery.countDocuments()).to.equal(1);
  });
  it('revierte escrituras reales en varias colecciones ante un índice único duplicado', async () => {
    await verifyTarget();
    const { models, mongoose } = getRuntime(), owner = await user();
    let failure, writesObserved = false;
    try {
      await mongoose.connection.transaction(async session => {
        await models.Product.create([product], { session });
        await models.Order.create([{ userId: owner._id, destinationAddress: 'Fixture transaccional' }], { session });
        expect(await models.Product.countDocuments().session(session)).to.equal(1);
        expect(await models.Order.countDocuments().session(session)).to.equal(1);
        writesObserved = true;
        await models.User.create([{ name: 'Duplicado transaccional', email: owner.email }], { session });
      });
    } catch (error) { failure = error; }
    expect(writesObserved).to.equal(true); expect(failure?.code).to.equal(11000);
    expect(await models.Product.countDocuments()).to.equal(0);
    expect(await models.Order.countDocuments()).to.equal(0);
    expect(await models.User.countDocuments()).to.equal(1);
  });
});

describe('Contratos existentes sin arranque de servidor', () => {
  it('health informa el entorno de prueba', async () => {
    const { body } = await api().get('/health').expect(200).expect('Content-Type', /json/);
    expect(body).to.have.all.keys('status', 'environment', 'uptime', 'timestamp');
    expect(body.status).to.equal('ok'); expect(body.environment).to.equal('test');
  });
  it('Swagger y sus recursos siguen accesibles y Logger conserva su restricción', async () => {
    await api().get('/api/docs/').expect(200).expect('Content-Type', /html/);
    await api().get('/api/docs/swagger-ui.css').expect(200);
    checkError(await api().get('/api/logger-test').expect(404), 'ROUTE_NOT_FOUND');
  });
});
