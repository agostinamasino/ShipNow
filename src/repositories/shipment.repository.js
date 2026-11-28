import mongoose from 'mongoose';
import Delivery from '../models/Delivery.js';
import Order from '../models/Order.js';
import User from '../models/User.js';
import { AppError } from '../errors/app-error.js';

export async function transaction(operation) {
  if (mongoose.connection.readyState !== 1) throw new AppError('SHIPMENT_UNAVAILABLE');
  // Un índice histórico incompatible impide operar; nunca se eliminan duplicados.
  try { await Delivery.init(); }
  catch (cause) { throw new AppError('SHIPMENT_UNAVAILABLE', { cause }); }
  try {
    return await mongoose.connection.transaction(operation);
  } catch (cause) {
    if (cause instanceof AppError) throw cause;
    if (cause.code === 11000) {
      // Un fallo al construir el índice no equivale a duplicar el envío actual.
      if (cause.keyPattern?.orderId) throw new AppError('SHIPMENT_ALREADY_EXISTS', { cause });
      throw cause;
    }
    if ([20, 303].includes(cause.code) || ['MongoServerSelectionError', 'MongoNetworkError', 'MongoNetworkTimeoutError'].includes(cause.name)) {
      throw new AppError('SHIPMENT_UNAVAILABLE', { cause });
    }
    if ([112, 251].includes(cause.code) || cause.hasErrorLabel?.('TransientTransactionError')) {
      throw new AppError('SHIPMENT_CONFLICT', { cause });
    }
    throw cause;
  }
}

export async function findAll({ skip, limit }) {
  const data = await Delivery.find({}).sort({ _id: 1 }).skip(skip).limit(limit).lean();
  const total = await Delivery.countDocuments({});
  return { data, total };
}
export const findById = (id, session = null) => Delivery.findById(id).session(session).lean();
export const findByOrder = (id, session) => Delivery.findOne({ orderId: id }).session(session).lean();
export const findOrder = (id, session) => Order.findById(id).session(session).lean();
export const findUser = (id, session) => User.findById(id).session(session).select('_id role').lean();
export async function create(data, session) {
  return (await Delivery.create([data], { session }))[0].toObject();
}
function revision(doc) {
  return { _id: doc._id, status: doc.status, courierId: doc.courierId,
    __v: doc.__v === undefined ? { $exists: false } : doc.__v };
}
export async function update(doc, changes, event, session) {
  const update = { $set: changes, $inc: { __v: 1 } };
  if (event) update.$push = { history: event };
  return Delivery.findOneAndUpdate(revision(doc), update, { session, returnDocument: 'after', runValidators: true }).lean();
}
export async function remove(doc, session) {
  return (await Delivery.deleteOne(revision(doc), { session })).deletedCount === 1;
}
export async function changeOrder(order, status, session) {
  return (await Order.updateOne({ _id: order._id, status: order.status },
    { $set: { status }, $inc: { __v: 1 } }, { session, runValidators: true })).modifiedCount === 1;
}
