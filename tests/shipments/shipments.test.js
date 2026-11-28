import { expect } from 'chai';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../../src/app.js';
import Delivery from '../../src/models/Delivery.js';
import Order from '../../src/models/Order.js';
import User from '../../src/models/User.js';
import logger, { createAppLogger } from '../../src/config/logger.js';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { finished } from 'node:stream/promises';
import { stubs, expectError, secret } from '../support/helpers.js';
import { DELIVERY_STATUS as DS, ORDER_STATUS as OS, USER_ROLES as ROLES } from '../../src/constants/index.js';

const oid = () => new mongoose.Types.ObjectId().toString();
const query = value => ({ session() { return this; }, select() { return this; }, sort() { return this; }, skip() { return this; }, limit() { return this; }, lean: async () => structuredClone(value) });
describe('Shipments por HTTP y capas reales con persistencia simulada', () => {
  let doubles, people, orders, shipments, owner, courier, order, fault, events, committed;
  const session = { fixture: true };
  const api = () => request(app);
  const create = () => api().post('/api/shipments').send({ orderId: order._id, courierId: courier._id });
  const patch = (id, body) => api().patch(`/api/shipments/${id}`).send(body);
  beforeEach(() => {
    doubles = stubs(); fault = {}; events = []; committed = false;
    owner = { _id: oid(), role: ROLES.USER }; courier = { _id: oid(), role: ROLES.COURIER };
    order = { _id: oid(), userId: owner._id, status: OS.PENDING, __v: 0 };
    people = new Map([[owner._id, owner], [courier._id, courier]]);
    orders = new Map([[order._id, order]]); shipments = new Map();
    for (const level of ['info', 'warning', 'error']) doubles.replace(logger, level, message => events.push({ level, message, committed }));
    doubles.replace(mongoose.connection, 'readyState', 1);
    doubles.replace(Delivery, 'init', async () => { if (fault.index) throw new Error(secret); });
    doubles.replace(mongoose.connection, 'transaction', async callback => {
      if (fault.transaction) throw fault.transaction;
      const snapshot = structuredClone([orders, shipments]);
      try { const result = await callback(session); committed = true; return result; }
      catch (error) { [orders, shipments] = snapshot; throw error; }
    });
    doubles.replace(User, 'findById', id => query(people.get(String(id)) ?? null));
    doubles.replace(Order, 'findById', id => query(orders.get(String(id)) ?? null));
    doubles.replace(Order, 'updateOne', async (filter, update, options) => {
      expect(options.session).to.equal(session);
      if (fault.order) throw new Error(secret);
      const doc = orders.get(String(filter._id));
      if (!doc || doc.status !== filter.status || fault.casOrder) return { modifiedCount: 0 };
      Object.assign(doc, update.$set); doc.__v++; return { modifiedCount: 1 };
    });
    doubles.replace(Delivery, 'findById', id => query(shipments.get(String(id)) ?? null));
    doubles.replace(Delivery, 'findOne', filter => query([...shipments.values()].find(doc => doc.orderId === filter.orderId) ?? null));
    doubles.replace(Delivery, 'find', () => {
      const q = query([]); let skip = 0, limit = 10;
      q.skip = value => { skip = value; return q; }; q.limit = value => { limit = value; return q; };
      q.sort = sort => { expect(sort).to.deep.equal({ _id: 1 }); return q; };
      q.lean = async () => [...shipments.values()].sort((a, b) => a._id.localeCompare(b._id)).slice(skip, skip + limit);
      return q;
    });
    doubles.replace(Delivery, 'countDocuments', async () => shipments.size);
    doubles.replace(Delivery, 'create', async ([data], options) => {
      expect(options.session).to.equal(session);
      if (fault.create) throw fault.create;
      const doc = { _id: oid(), ...structuredClone(data), __v: 0 };
      shipments.set(doc._id, doc); return [{ toObject: () => structuredClone(doc) }];
    });
    doubles.replace(Delivery, 'findOneAndUpdate', (filter, update, options) => {
      expect(options.session).to.equal(session); expect(options.runValidators).to.equal(true);
      const doc = shipments.get(String(filter._id));
      if (!doc || doc.__v !== filter.__v || doc.status !== filter.status || fault.casDelivery) return query(null);
      Object.assign(doc, update.$set); doc.__v++;
      if (update.$push) (doc.history ??= []).push(update.$push.history);
      return query(doc);
    });
    doubles.replace(Delivery, 'deleteOne', async (filter, options) => {
      expect(options.session).to.equal(session);
      if (fault.casDelivery) return { deletedCount: 0 };
      return { deletedCount: Number(shipments.delete(String(filter._id))) };
    });
  });
  afterEach(() => doubles.restore());

  it('crea assigned, sincroniza Order, registra evento y log solo tras confirmar', async () => {
    const response = await create(); expect(response.status).to.equal(201);
    expect(response.body.status).to.equal(DS.ASSIGNED); expect(response.body.history).to.have.length(1);
    expect(response.body).not.to.have.property('__v'); expect(orders.get(order._id).status).to.equal(OS.IN_PROGRESS);
    expect(events.filter(e => e.message === 'SHIPMENT_CREATED')).to.deep.equal([{ level: 'info', message: 'SHIPMENT_CREATED', committed: true }]);
  });
  for (const data of [{}, [], { orderId: 'invalid', courierId: 'invalid' }, { orderId: oid() }, { orderId: oid(), courierId: oid(), status: DS.ASSIGNED }]) {
    it(`rechaza una creación inválida ${JSON.stringify(data)}`, async () => {
      expectError(await api().post('/api/shipments').send(data), 'SHIPMENT_INVALID_REQUEST'); expect(shipments.size).to.equal(0);
    });
  }
  it('rechaza pedido inexistente', async () => { orders.clear(); expectError(await create(), 'ORDER_NOT_FOUND'); });
  for (const state of [OS.IN_PROGRESS, OS.DELIVERED]) it(`rechaza pedido ${state}`, async () => { order.status = state; expectError(await create(), 'SHIPMENT_ORDER_NOT_ELIGIBLE'); });
  it('rechaza repartidor inexistente', async () => { people.delete(courier._id); expectError(await create(), 'SHIPMENT_COURIER_NOT_FOUND'); });
  it('rechaza rol de repartidor incorrecto', async () => { courier.role = ROLES.USER; expectError(await create(), 'SHIPMENT_INVALID_COURIER_ROLE'); });
  it('rechaza referencias de cliente inconsistentes', async () => { people.delete(owner._id); expectError(await create(), 'SHIPMENT_INCONSISTENT_REFERENCES'); });
  it('rechaza envío duplicado', async () => { await create(); expectError(await create(), 'SHIPMENT_ALREADY_EXISTS'); });
  it('traduce colisión de índice único concurrente', async () => { fault.create = { code: 11000, keyPattern: { orderId: 1 } }; expectError(await create(), 'SHIPMENT_ALREADY_EXISTS'); });
  it('devuelve listado vacío', async () => { const r = await api().get('/api/shipments'); expect(r.body).to.deep.equal({ data: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 0 } }); });
  it('pagina con orden estable', async () => {
    for (let n = 0; n < 3; n++) { order = { ...order, _id: oid(), status: OS.PENDING }; orders.set(order._id, order); await create(); }
    const r = await api().get('/api/shipments?page=2&limit=2'); expect(r.body.data).to.have.length(1); expect(r.body.pagination.total).to.equal(3);
  });
  for (const q of ['page=0', 'limit=101', 'page=10002&limit=1', 'page=1&page=2']) it(`rechaza paginación ${q}`, async () => expectError(await api().get(`/api/shipments?${q}`), 'INVALID_PAGINATION'));
  for (const suffix of ['', '/tracking']) {
    it(`rechaza ID inválido al consultar ${suffix}`, async () => expectError(await api().get(`/api/shipments/bad${suffix}`), 'SHIPMENT_INVALID_ID'));
    it(`responde 404 para envío inexistente ${suffix}`, async () => expectError(await api().get(`/api/shipments/${oid()}${suffix}`), 'SHIPMENT_NOT_FOUND'));
  }
  it('permite consultar el envío sin propiedades privadas', async () => { const c = (await create()).body; expect((await api().get(`/api/shipments/${c._id}`)).body).to.deep.equal(c); });
  it('avanza hasta delivered, sincroniza y registra tres eventos cronológicos', async () => {
    const c = (await create()).body;
    expect((await patch(c._id, { status: DS.IN_TRANSIT })).status).to.equal(200);
    const r = await patch(c._id, { status: DS.DELIVERED }); expect(r.status).to.equal(200);
    expect(orders.get(order._id).status).to.equal(OS.DELIVERED);
    const tracking = (await api().get(`/api/shipments/${c._id}/tracking`)).body;
    expect(tracking.history.map(e => e.status)).to.deep.equal([DS.ASSIGNED, DS.IN_TRANSIT, DS.DELIVERED]);
    expect(tracking.history.map(e => e.occurredAt)).to.deep.equal(tracking.history.map(e => e.occurredAt).sort());
  });
  for (const state of [DS.ASSIGNED, DS.IN_TRANSIT, DS.DELIVERED]) it(`repetir solo ${state} es idempotente`, async () => {
    const c = (await create()).body;
    if (state !== DS.ASSIGNED) await patch(c._id, { status: DS.IN_TRANSIT });
    if (state === DS.DELIVERED) await patch(c._id, { status: DS.DELIVERED });
    const previous = (await api().get(`/api/shipments/${c._id}`)).body;
    expect((await patch(c._id, { status: state })).body).to.deep.equal(previous);
  });
  it('rechaza salto sin agregar tracking', async () => { const c = (await create()).body; expectError(await patch(c._id, { status: DS.DELIVERED }), 'SHIPMENT_INVALID_TRANSITION'); expect(shipments.get(c._id).history).to.have.length(1); });
  it('rechaza retroceso', async () => { const c = (await create()).body; await patch(c._id, { status: DS.IN_TRANSIT }); expectError(await patch(c._id, { status: DS.ASSIGNED }), 'SHIPMENT_INVALID_TRANSITION'); });
  it('rechaza estado desconocido', async () => { const c = (await create()).body; expectError(await patch(c._id, { status: 'wrong' }), 'SHIPMENT_INVALID_STATUS'); });
  for (const data of [{}, { orderId: oid() }, { history: [] }, { __v: 2 }, { _id: oid() }, { courierId: 'bad' }, { occurredAt: 'yesterday' }]) it(`rechaza PATCH ${JSON.stringify(data)}`, async () => { const c = (await create()).body; expectError(await patch(c._id, data), 'SHIPMENT_INVALID_REQUEST'); });
  it('reasigna sin duplicar eventos', async () => { const c = (await create()).body, next = { _id: oid(), role: ROLES.COURIER }; people.set(next._id, next); const r = await patch(c._id, { courierId: next._id }); expect(r.body.courierId).to.equal(next._id); expect(r.body.history).to.have.length(1); });
  it('acepta reasignación y transición atómicas desde assigned', async () => { const c = (await create()).body, next = { _id: oid(), role: ROLES.COURIER }; people.set(next._id, next); const r = await patch(c._id, { courierId: next._id, status: DS.IN_TRANSIT }); expect(r.status).to.equal(200); expect(r.body.courierId).to.equal(next._id); expect(r.body.history).to.have.length(2); });
  it('rechaza reasignación en tránsito', async () => { const c = (await create()).body; await patch(c._id, { status: DS.IN_TRANSIT }); expectError(await patch(c._id, { courierId: oid() }), 'SHIPMENT_REASSIGNMENT_NOT_ALLOWED'); });
  it('valida existencia del nuevo repartidor', async () => { const c = (await create()).body; expectError(await patch(c._id, { courierId: oid() }), 'SHIPMENT_COURIER_NOT_FOUND'); });
  it('valida rol del nuevo repartidor', async () => { const c = (await create()).body; expectError(await patch(c._id, { courierId: owner._id }), 'SHIPMENT_INVALID_COURIER_ROLE'); });
  it('rechaza modificación adicional de envío finalizado', async () => { const c = (await create()).body; await patch(c._id, { status: DS.IN_TRANSIT }); await patch(c._id, { status: DS.DELIVERED }); expectError(await patch(c._id, { status: DS.DELIVERED, courierId: courier._id }), 'SHIPMENT_INVALID_TRANSITION'); });
  it('rechaza referencias inconsistentes al actualizar', async () => { const c = (await create()).body; orders.get(order._id).status = OS.PENDING; expectError(await patch(c._id, { status: DS.IN_TRANSIT }), 'SHIPMENT_INCONSISTENT_REFERENCES'); });
  it('devuelve historial vacío para un registro anterior sin inventar eventos', async () => { const c = (await create()).body; delete shipments.get(c._id).history; expect((await api().get(`/api/shipments/${c._id}/tracking`)).body.history).to.deep.equal([]); });
  it('elimina solo envío y restaura pedido, permitiendo recreación', async () => { const c = (await create()).body; const r = await api().delete(`/api/shipments/${c._id}`); expect(r.status).to.equal(204); expect(r.text).to.equal(''); expect(orders.get(order._id).status).to.equal(OS.PENDING); expect(people.size).to.equal(2); expect((await create()).status).to.equal(201); });
  for (const state of [DS.IN_TRANSIT, DS.DELIVERED]) it(`no elimina ${state}`, async () => { const c = (await create()).body; await patch(c._id, { status: DS.IN_TRANSIT }); if (state === DS.DELIVERED) await patch(c._id, { status: DS.DELIVERED }); expectError(await api().delete(`/api/shipments/${c._id}`), 'SHIPMENT_DELETE_NOT_ALLOWED'); });
  it('DELETE inexistente devuelve 404', async () => expectError(await api().delete(`/api/shipments/${oid()}`), 'SHIPMENT_NOT_FOUND'));
  it('DELETE inválido devuelve 400', async () => expectError(await api().delete('/api/shipments/bad'), 'SHIPMENT_INVALID_ID'));
  it('rechaza CAS perdido sin publicar éxito', async () => { const c = (await create()).body; fault.casDelivery = true; expectError(await patch(c._id, { status: DS.IN_TRANSIT }), 'SHIPMENT_CONFLICT'); expect(shipments.get(c._id).history).to.have.length(1); });
  it('revierte inserción simulada si falla sincronización y no registra éxito', async () => { fault.order = true; expectError(await create(), 'INTERNAL_ERROR'); expect(shipments.size).to.equal(0); expect(orders.get(order._id).status).to.equal(OS.PENDING); expect(events.filter(e => e.message === 'SHIPMENT_CREATED')).to.have.length(0); expect(events.filter(e => e.level === 'error')).to.have.length(1); });
  it('traduce un CAS de Order sin cambios parciales', async () => { fault.casOrder = true; expectError(await create(), 'SHIPMENT_CONFLICT'); expect(shipments.size).to.equal(0); });
  it('traduce MongoDB sin transacciones a 503', async () => { fault.transaction = { code: 20 }; expectError(await create(), 'SHIPMENT_UNAVAILABLE'); });
  it('traduce índice histórico incompatible a 503', async () => { fault.index = true; expectError(await create(), 'SHIPMENT_UNAVAILABLE'); });
  it('traduce MongoDB desconectado a 503', async () => { doubles.replace(mongoose.connection, 'readyState', 0); expectError(await create(), 'SHIPMENT_UNAVAILABLE'); });
  it('traduce conflicto transaccional agotado a 409', async () => { fault.transaction = { code: 112 }; expectError(await create(), 'SHIPMENT_CONFLICT'); });
  it('persiste eventos de negocio después del commit y excluye éxitos del rollback en combined', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'shipnow-business-logs-'));
    const persisted = createAppLogger({ nodeEnv: 'production', logLevel: 'debug', logDirectory: directory });
    try {
      for (const level of ['info', 'warning', 'error']) doubles.replace(logger, level, (...args) => persisted[level](...args));
      const c = (await create()).body, next = { _id: oid(), role: ROLES.COURIER }; people.set(next._id, next);
      await patch(c._id, { courierId: next._id }); await patch(c._id, { status: DS.IN_TRANSIT });
      fault.order = true; expectError(await patch(c._id, { status: DS.DELIVERED }), 'INTERNAL_ERROR');
      fault.order = false; await patch(c._id, { status: DS.DELIVERED });
      order = { ...order, _id: oid(), status: OS.PENDING }; orders.set(order._id, order);
      const second = (await create()).body; await api().delete(`/api/shipments/${second._id}`).expect(204);
      const done = finished(persisted, { readable: false }); persisted.end(); await done; persisted.close();
      const rows = (await readFile(path.join(directory, 'combined.log'), 'utf8')).trim().split(/\r?\n/).map(JSON.parse);
      expect(rows.filter(r => r.message.startsWith('SHIPMENT_')).map(r => r.message)).to.deep.equal([
        'SHIPMENT_CREATED', 'SHIPMENT_REASSIGNED', 'SHIPMENT_STATUS_CHANGED', 'SHIPMENT_STATUS_CHANGED', 'SHIPMENT_CREATED', 'SHIPMENT_DELETED',
      ]);
      expect(rows.filter(r => r.level === 'error')).to.have.length(1);
      expect(JSON.stringify(rows)).not.to.include(secret);
      expect(JSON.stringify(rows)).not.to.include(owner._id);
    } finally {
      if (!persisted.writableFinished) { const done = finished(persisted, { readable: false }); persisted.end(); await done; }
      persisted.close(); expect(path.dirname(directory)).to.equal(path.resolve(tmpdir()));
      await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

});
