import mongoose from 'mongoose';
import { DELIVERY_STATUS } from '../constants/index.js';

const deliverySchema = new mongoose.Schema({
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true },
  courierId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  // Sin default histórico fabricado: documentos anteriores conservan [] al leer.
  history: { type: [new mongoose.Schema({
    status: { type: String, enum: Object.values(DELIVERY_STATUS), required: true },
    occurredAt: { type: Date, required: true },
  }, { _id: false })], default: undefined },
  status: {
    type: String,
    enum: Object.values(DELIVERY_STATUS),
    default: DELIVERY_STATUS.ASSIGNED,
    required: true,
  },
});

// Puede fallar sobre bases históricas con duplicados; requiere revisión previa.
deliverySchema.index({ orderId: 1 }, { unique: true, name: 'delivery_order_unique' });

export default mongoose.model('Delivery', deliverySchema);
