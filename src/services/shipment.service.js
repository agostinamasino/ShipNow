import * as repository from '../repositories/shipment.repository.js';
import { DELIVERY_STATUS as DS, ORDER_STATUS as OS, USER_ROLES, DELIVERY_TRANSITIONS } from '../constants/index.js';
import { AppError } from '../errors/app-error.js';
import { parsePagination, paginated } from '../utils/pagination.js';
import logger from '../config/logger.js';

const fail = code => { throw new AppError(code); };
function objectId(value, code = 'SHIPMENT_INVALID_ID') {
  if (typeof value !== 'string' || !/^[a-f\d]{24}$/i.test(value)) fail(code);
}
function body(data, fields, required = fields) {
  if (!data || typeof data !== 'object' || Array.isArray(data) || !Object.keys(data).length
    || Object.keys(data).some(key => !fields.includes(key))
    || required.some(key => !Object.hasOwn(data, key))) fail('SHIPMENT_INVALID_REQUEST');
}
function publicShipment(doc) {
  return { _id: doc._id, orderId: doc.orderId, courierId: doc.courierId, status: doc.status,
    history: (doc.history ?? []).map(event => ({ status: event.status, occurredAt: event.occurredAt })) };
}
async function shipment(id, session) {
  const doc = await repository.findById(id, session);
  if (!doc) fail('SHIPMENT_NOT_FOUND');
  return doc;
}
async function courier(id, session) {
  const user = await repository.findUser(id, session);
  if (!user) fail('SHIPMENT_COURIER_NOT_FOUND');
  if (user.role !== USER_ROLES.COURIER) fail('SHIPMENT_INVALID_COURIER_ROLE');
}
async function consistent(doc, session) {
  const order = await repository.findOrder(doc.orderId, session);
  if (!order || !Object.values(DS).includes(doc.status)) fail('SHIPMENT_INCONSISTENT_REFERENCES');
  const expected = doc.status === DS.DELIVERED ? OS.DELIVERED : OS.IN_PROGRESS;
  if (order.status !== expected) fail('SHIPMENT_INCONSISTENT_REFERENCES');
  const customer = await repository.findUser(order.userId, session);
  const assigned = await repository.findUser(doc.courierId, session);
  if (customer?.role !== USER_ROLES.USER || assigned?.role !== USER_ROLES.COURIER) fail('SHIPMENT_INCONSISTENT_REFERENCES');
  return order;
}
export async function getShipments(query) {
  const options = parsePagination(query), { data, total } = await repository.findAll(options);
  return paginated(data.map(publicShipment), total, options);
}
export async function getShipment(id) {
  objectId(id); return publicShipment(await shipment(id));
}
export async function getTracking(id) {
  const doc = await getShipment(id);
  return { shipmentId: doc._id, status: doc.status, history: doc.history };
}
export async function createShipment(data) {
  body(data, ['orderId', 'courierId']);
  objectId(data.orderId, 'SHIPMENT_INVALID_REQUEST'); objectId(data.courierId, 'SHIPMENT_INVALID_REQUEST');
  const result = await repository.transaction(async session => {
    const order = await repository.findOrder(data.orderId, session);
    if (!order) fail('ORDER_NOT_FOUND');
    if (await repository.findByOrder(data.orderId, session)) fail('SHIPMENT_ALREADY_EXISTS');
    if (order.status !== OS.PENDING) fail('SHIPMENT_ORDER_NOT_ELIGIBLE');
    const customer = await repository.findUser(order.userId, session);
    if (customer?.role !== USER_ROLES.USER) fail('SHIPMENT_INCONSISTENT_REFERENCES');
    await courier(data.courierId, session);
    const doc = await repository.create({ ...data, status: DS.ASSIGNED,
      history: [{ status: DS.ASSIGNED, occurredAt: new Date() }] }, session);
    if (!await repository.changeOrder(order, OS.IN_PROGRESS, session)) fail('SHIPMENT_CONFLICT');
    return publicShipment(doc);
  });
  logger.info('SHIPMENT_CREATED');
  return result;
}
export async function updateShipment(id, data) {
  objectId(id); body(data, ['status', 'courierId'], []);
  if (Object.hasOwn(data, 'courierId')) objectId(data.courierId, 'SHIPMENT_INVALID_REQUEST');
  if (Object.hasOwn(data, 'status') && !Object.values(DS).includes(data.status)) fail('SHIPMENT_INVALID_STATUS');
  const result = await repository.transaction(async session => {
    const doc = await shipment(id, session), order = await consistent(doc, session);
    const status = data.status ?? doc.status;
    const reassigned = data.courierId !== undefined && data.courierId.toLowerCase() !== String(doc.courierId);
    const transitioned = status !== doc.status;
    // Un estado repetido sin courierId es idempotente incluso tras finalizar.
    if (doc.status === DS.DELIVERED && !(Object.keys(data).length === 1 && data.status === doc.status)) fail('SHIPMENT_INVALID_TRANSITION');
    if (reassigned && doc.status !== DS.ASSIGNED) fail('SHIPMENT_REASSIGNMENT_NOT_ALLOWED');
    if (transitioned && !DELIVERY_TRANSITIONS[doc.status].includes(status)) fail('SHIPMENT_INVALID_TRANSITION');
    if (Object.hasOwn(data, 'courierId')) await courier(data.courierId, session);
    if (!transitioned && !reassigned) return { doc: publicShipment(doc), transitioned, reassigned };
    const updated = await repository.update(doc, { status, courierId: data.courierId ?? doc.courierId },
      transitioned ? { status, occurredAt: new Date() } : null, session);
    if (!updated) fail('SHIPMENT_CONFLICT');
    const expected = status === DS.DELIVERED ? OS.DELIVERED : OS.IN_PROGRESS;
    // Aun sin cambiar el estado del pedido, tomar su conflicto de escritura.
    if (!await repository.changeOrder(order, expected, session)) fail('SHIPMENT_CONFLICT');
    return { doc: publicShipment(updated), transitioned, reassigned };
  });
  if (result.reassigned) logger.info('SHIPMENT_REASSIGNED');
  if (result.transitioned) logger.info('SHIPMENT_STATUS_CHANGED');
  return result.doc;
}
export async function deleteShipment(id) {
  objectId(id);
  await repository.transaction(async session => {
    const doc = await shipment(id, session);
    if (doc.status !== DS.ASSIGNED) fail('SHIPMENT_DELETE_NOT_ALLOWED');
    const order = await consistent(doc, session);
    if (!await repository.remove(doc, session)) fail('SHIPMENT_CONFLICT');
    if (!await repository.changeOrder(order, OS.PENDING, session)) fail('SHIPMENT_CONFLICT');
  });
  logger.info('SHIPMENT_DELETED');
}
