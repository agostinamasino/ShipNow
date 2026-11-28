import { expect } from 'chai';
import request from 'supertest';
import { getRuntime, verifyTarget } from './support/runtime.mjs';
import { DELIVERY_STATUS as DS, ORDER_STATUS as OS, USER_ROLES as ROLES, DOCUMENT_TYPES } from '../src/constants/index.js';

const api = () => request(getRuntime().app);
let sequence = 0;
async function person(role) {
  return (await api().post('/api/users').send({ name: 'Fixture envíos', email: `shipment-${++sequence}@example.com`, role }).expect(201)).body;
}
async function fixtures() {
  const user = await person(ROLES.USER), courier = await person(ROLES.COURIER);
  const order = (await api().post('/api/orders').send({ userId: user._id, destinationAddress: 'Destino ficticio' }).expect(201)).body;
  return { user, courier, order, body: { orderId: order._id, courierId: courier._id } };
}
async function created() {
  const fixture = await fixtures();
  return { ...fixture, shipment: (await api().post('/api/shipments').send(fixture.body).expect(201)).body };
}
const patch = (id, status) => api().patch(`/api/shipments/${id}`).send({ status });

describe('Envíos: transacciones, tracking y concurrencia reales', () => {
  it('completa creación, tránsito y entrega con referencias e historial persistidos', async () => {
    const { order, courier, shipment } = await created(), { models } = getRuntime();
    const persisted = await models.Delivery.findById(shipment._id).lean();
    expect(persisted.courierId.toString()).to.equal(courier._id);
    expect(persisted.orderId.toString()).to.equal(order._id);
    expect(persisted.history[0].occurredAt).to.be.instanceOf(Date);
    expect((await models.Order.findById(order._id).lean()).status).to.equal(OS.IN_PROGRESS);
    await patch(shipment._id, DS.IN_TRANSIT).expect(200);
    await patch(shipment._id, DS.DELIVERED).expect(200);
    const tracking = (await api().get(`/api/shipments/${shipment._id}/tracking`).expect(200)).body;
    expect(tracking.shipmentId).to.equal(shipment._id);
    expect(tracking.history.map(e => e.status)).to.deep.equal([DS.ASSIGNED, DS.IN_TRANSIT, DS.DELIVERED]);
    expect(tracking.history.map(e => e.occurredAt)).to.deep.equal(tracking.history.map(e => e.occurredAt).sort());
    expect((await models.Delivery.findById(shipment._id).lean()).history).to.have.length(3);
    expect((await models.Order.findById(order._id).lean()).status).to.equal(OS.DELIVERED);
    expect((await api().get(`/api/shipments/${shipment._id}`).expect(200)).body.status).to.equal(DS.DELIVERED);
  });
  it('crea realmente el índice único sobre orderId', async () => {
    const indexes = await getRuntime().models.Delivery.collection.indexes();
    expect(indexes.find(index => index.name === 'delivery_order_unique')).to.include({ unique: true });
    const f = await created();
    let failure;
    try { await getRuntime().models.Delivery.create({ orderId: f.order._id, courierId: f.courier._id }); } catch (error) { failure = error; }
    expect(failure?.code).to.equal(11000);
  });
  it('pagina documentos Delivery reales en orden estable', async () => {
    const ids = [];
    for (let n = 0; n < 3; n++) ids.push((await created()).shipment._id);
    const { body } = await api().get('/api/shipments?page=2&limit=2').expect(200);
    expect(body.data.map(doc => doc._id)).to.deep.equal(ids.sort().slice(2));
    expect(body.pagination).to.deep.equal({ page: 2, limit: 2, total: 3, totalPages: 2 });
  });
  it('rechaza saltos y conserva ambos estados e historial real', async () => {
    const f = await created(), { models } = getRuntime();
    await patch(f.shipment._id, DS.DELIVERED).expect(409);
    expect((await models.Delivery.findById(f.shipment._id).lean()).history).to.have.length(1);
    expect((await models.Order.findById(f.order._id).lean()).status).to.equal(OS.IN_PROGRESS);
  });
  it('resuelve dos creaciones concurrentes sin envíos duplicados', async () => {
    const f = await fixtures();
    const responses = await Promise.all([api().post('/api/shipments').send(f.body), api().post('/api/shipments').send(f.body)]);
    expect(responses.map(r => r.status).sort()).to.deep.equal([201, 409]);
    expect(await getRuntime().models.Delivery.countDocuments({ orderId: f.order._id })).to.equal(1);
    const doc = await getRuntime().models.Delivery.findOne({ orderId: f.order._id }).lean();
    expect(doc.history).to.have.length(1);
    expect((await getRuntime().models.Order.findById(f.order._id).lean()).status).to.equal(OS.IN_PROGRESS);
  });
  it('resuelve transiciones concurrentes idénticas sin duplicar eventos', async () => {
    const f = await created();
    const responses = await Promise.all([patch(f.shipment._id, DS.IN_TRANSIT), patch(f.shipment._id, DS.IN_TRANSIT)]);
    expect(responses.map(r => r.status)).to.deep.equal([200, 200]);
    expect((await getRuntime().models.Delivery.findById(f.shipment._id).lean()).history.map(e => e.status)).to.deep.equal([DS.ASSIGNED, DS.IN_TRANSIT]);
  });
  it('resuelve una carrera entre eliminación y transición sin estados parciales', async () => {
    const f = await created(), { models } = getRuntime();
    const [removed, changed] = await Promise.all([api().delete(`/api/shipments/${f.shipment._id}`), patch(f.shipment._id, DS.IN_TRANSIT)]);
    const doc = await models.Delivery.findById(f.shipment._id).lean();
    const order = await models.Order.findById(f.order._id).lean();
    if (!doc) { expect(removed.status).to.equal(204); expect([404, 409]).to.include(changed.status); expect(order.status).to.equal(OS.PENDING); }
    else { expect(changed.status).to.equal(200); expect(removed.status).to.equal(409); expect(doc.status).to.equal(DS.IN_TRANSIT); expect(doc.history).to.have.length(2); expect(order.status).to.equal(OS.IN_PROGRESS); }
  });
  it('revierte una inserción Delivery efectiva si falla luego la escritura Order', async () => {
    await verifyTarget();
    const f = await fixtures(), { models, mongoose } = getRuntime();
    // Índice temporal de prueba: una única orden in_progress. No altera reglas productivas.
    const existing = await models.Order.create({ userId: f.user._id, destinationAddress: 'Fixture previa', status: OS.IN_PROGRESS });
    const index = 'integration_order_failure_after_delivery';
    await models.Order.collection.createIndex({ status: 1 }, { unique: true, partialFilterExpression: { status: OS.IN_PROGRESS }, name: index });
    const client = mongoose.connection.getClient(), pending = new Set();
    let inserted = false;
    const started = event => { if (event.commandName === 'insert' && event.command.insert === 'deliveries' && String(event.command.documents[0].orderId) === f.order._id) pending.add(event.requestId); };
    const succeeded = event => { if (pending.has(event.requestId) && event.reply.n === 1) inserted = true; };
    client.on('commandStarted', started); client.on('commandSucceeded', succeeded);
    try {
      const response = await api().post('/api/shipments').send(f.body).expect(500);
      expect(response.body.error.code).to.equal('INTERNAL_ERROR');
      expect(inserted).to.equal(true, 'La inserción real debía confirmarse dentro de la transacción antes del fallo');
      expect(await models.Delivery.countDocuments()).to.equal(0);
      expect((await models.Order.findById(f.order._id).lean()).status).to.equal(OS.PENDING);
      expect((await models.Order.findById(existing._id).lean()).status).to.equal(OS.IN_PROGRESS);
    } finally {
      client.off('commandStarted', started); client.off('commandSucceeded', succeeded);
      await verifyTarget(); await models.Order.collection.dropIndex(index);
    }
  });
  it('elimina assigned, conserva comprobantes y permite crear otro envío', async () => {
    const f = await created(), { models } = getRuntime();
    const file = (await api().post(`/api/orders/${f.order._id}/receipts`).field('documentType', DOCUMENT_TYPES.DELIVERY_PROOF)
      .attach('file', Buffer.from('%PDF-1.4\nFixture\n%%EOF'), { filename: 'fixture.pdf', contentType: 'application/pdf' }).expect(201)).body;
    await api().delete(`/api/shipments/${f.shipment._id}`).expect(204);
    expect(await models.Delivery.findById(f.shipment._id)).to.equal(null);
    expect((await models.Order.findById(f.order._id).lean()).status).to.equal(OS.PENDING);
    expect(await models.User.countDocuments()).to.equal(2);
    expect(await models.UploadedFile.findById(file._id)).not.to.equal(null);
    await api().get(`/api/files/${file._id}/download`).expect(200);
    const next = (await api().post('/api/shipments').send(f.body).expect(201)).body;
    expect(next._id).not.to.equal(f.shipment._id); expect(next.history).to.have.length(1);
  });
  for (const operation of ['actualización', 'eliminación']) it(`revierte ${operation} efectiva si falla la sincronización posterior`, async () => {
    await verifyTarget();
    const f = await created(), { models, mongoose } = getRuntime();
    if (operation === 'actualización') await patch(f.shipment._id, DS.IN_TRANSIT).expect(200);
    const before = await models.Delivery.findById(f.shipment._id).lean();
    const conflictState = operation === 'actualización' ? OS.DELIVERED : OS.PENDING;
    await models.Order.create({ userId: f.user._id, destinationAddress: 'Fixture conflictiva', status: conflictState });
    const index = 'integration_order_late_failure';
    await models.Order.collection.createIndex({ status: 1 }, { unique: true, partialFilterExpression: { status: conflictState }, name: index });
    const client = mongoose.connection.getClient(), pending = new Set(); let written = false;
    const commandName = operation === 'actualización' ? 'findAndModify' : 'delete';
    const started = event => { if (event.commandName === commandName && event.command[commandName] === 'deliveries') pending.add(event.requestId); };
    const succeeded = event => { if (pending.has(event.requestId) && (event.reply.n === 1 || event.reply.lastErrorObject?.n === 1)) written = true; };
    client.on('commandStarted', started); client.on('commandSucceeded', succeeded);
    try {
      const response = operation === 'actualización'
        ? await patch(f.shipment._id, DS.DELIVERED).expect(500)
        : await api().delete(`/api/shipments/${f.shipment._id}`).expect(500);
      expect(response.body.error.code).to.equal('INTERNAL_ERROR'); expect(written).to.equal(true);
      expect(await models.Delivery.findById(f.shipment._id).lean()).to.deep.equal(before);
      expect((await models.Order.findById(f.order._id).lean()).status).to.equal(OS.IN_PROGRESS);
    } finally {
      client.off('commandStarted', started); client.off('commandSucceeded', succeeded);
      await verifyTarget(); await models.Order.collection.dropIndex(index);
    }
  });
  it('reasigna y avanza atómicamente, sin eventos de estado adicionales', async () => {
    const f = await created(), next = await person(ROLES.COURIER);
    const { body } = await api().patch(`/api/shipments/${f.shipment._id}`).send({ courierId: next._id, status: DS.IN_TRANSIT }).expect(200);
    expect(body.courierId).to.equal(next._id); expect(body.history).to.have.length(2);
    expect((await getRuntime().models.Delivery.findById(f.shipment._id).lean()).courierId.toString()).to.equal(next._id);
  });
  it('rechaza modificar datos históricos inconsistentes sin repararlos', async () => {
    const f = await fixtures(), { models } = getRuntime();
    const legacy = await models.Delivery.create({ orderId: f.order._id, courierId: f.courier._id, status: DS.ASSIGNED });
    expect((await api().get(`/api/shipments/${legacy._id}/tracking`).expect(200)).body.history).to.deep.equal([]);
    const r = await patch(legacy._id, DS.IN_TRANSIT).expect(409);
    expect(r.body.error.code).to.equal('SHIPMENT_INCONSISTENT_REFERENCES');
    expect((await models.Delivery.findById(legacy._id).lean()).history).to.equal(undefined);
    expect((await models.Order.findById(f.order._id).lean()).status).to.equal(OS.PENDING);
  });
  it('los registros coherentes anteriores conservan solo los eventos nuevos', async () => {
    const f = await fixtures(), { models } = getRuntime();
    await models.Order.updateOne({ _id: f.order._id }, { $set: { status: OS.IN_PROGRESS } });
    const legacy = await models.Delivery.create({ orderId: f.order._id, courierId: f.courier._id });
    const r = await patch(legacy._id, DS.IN_TRANSIT).expect(200);
    expect(r.body.history.map(e => e.status)).to.deep.equal([DS.IN_TRANSIT]);
  });
  it('mantiene el seed compatible con unicidad y tracking disponible', async () => {
    await verifyTarget();
    const { body } = await api().post('/api/mocks/seed?qty=3').expect(201);
    const { models } = getRuntime();
    const deliveries = await models.Delivery.find({}).lean();
    expect(new Set(deliveries.map(d => d.orderId.toString())).size).to.equal(3);
    for (const id of body.ids.deliveries) {
      const tracking = (await api().get(`/api/shipments/${id}/tracking`).expect(200)).body;
      expect(tracking.history).to.deep.equal([]);
    }
  });
  for (const state of [DS.IN_TRANSIT, DS.DELIVERED]) it(`rechaza eliminar ${state} sin cambios`, async () => {
    const f = await created(); await patch(f.shipment._id, DS.IN_TRANSIT).expect(200);
    if (state === DS.DELIVERED) await patch(f.shipment._id, DS.DELIVERED).expect(200);
    await api().delete(`/api/shipments/${f.shipment._id}`).expect(409);
    expect((await getRuntime().models.Delivery.findById(f.shipment._id).lean()).status).to.equal(state);
  });
  it('repeticiones delivered no escriben ni duplican tracking', async () => {
    const f = await created(); await patch(f.shipment._id, DS.IN_TRANSIT).expect(200); await patch(f.shipment._id, DS.DELIVERED).expect(200);
    await patch(f.shipment._id, DS.DELIVERED).expect(200);
    const doc = await getRuntime().models.Delivery.findById(f.shipment._id).lean(); expect(doc.history).to.have.length(3); expect(doc.__v).to.equal(2);
  });
});
