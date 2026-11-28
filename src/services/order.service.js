import { parsePagination, paginated } from '../utils/pagination.js';
import * as orderRepository from '../repositories/order.repository.js';
import { ORDER_STATUS, ORDER_PRIORITY, USER_ROLES } from '../constants/index.js';
import logger from '../config/logger.js';
import { AppError } from '../errors/app-error.js';

function isObjectId(value) {
  return typeof value === 'string' && /^[0-9a-fA-F]{24}$/.test(value);
}

export async function getOrders(query) {
  const options = parsePagination(query);
  const { data, total } = await orderRepository.findAll(options);
  const result = data.map(order => ({ ...order,
    status: order.status === undefined ? ORDER_STATUS.PENDING : order.status,
    priority: order.priority === undefined ? ORDER_PRIORITY.NORMAL : order.priority,
  }));
  return paginated(result, total, options);
}

export async function getOrderById(id) {
  if (!isObjectId(id)) throw new AppError('ORDER_INVALID_ID');
  const order = await orderRepository.findById(id);
  if (!order) throw new AppError('ORDER_NOT_FOUND');
  return order;
}

export async function createOrder(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new AppError('ORDER_VALIDATION_FAILED');
  }

  const { userId, destinationAddress } = data;
  const fields = [];
  if (!isObjectId(userId)) fields.push('userId');
  if (typeof destinationAddress !== 'string' || !destinationAddress.trim()) {
    fields.push('destinationAddress');
  }
  if (fields.length) throw new AppError('ORDER_VALIDATION_FAILED', { details: { fields } });

  const status = data.status === undefined ? ORDER_STATUS.PENDING : data.status;
  const priority = data.priority === undefined ? ORDER_PRIORITY.NORMAL : data.priority;
  if (!Object.values(ORDER_STATUS).includes(status)) throw new AppError('ORDER_INVALID_STATUS');
  if (!Object.values(ORDER_PRIORITY).includes(priority)) throw new AppError('ORDER_INVALID_PRIORITY');

  const user = await orderRepository.findUserById(userId);
  if (!user) throw new AppError('ORDER_USER_NOT_FOUND');
  if (user.role !== USER_ROLES.USER) throw new AppError('ORDER_INVALID_USER_ROLE');

  try {
    const order = await orderRepository.create({
      userId, destinationAddress: destinationAddress.trim(), status, priority,
    });
    logger.info('ORDER_CREATED');
    return order;
  } catch (error) {
    if (error.name === 'ValidationError') {
      throw new AppError('ORDER_VALIDATION_FAILED', {
        cause: error,
        details: { fields: Object.keys(error.errors ?? {}) },
      });
    }
    throw error;
  }
}
