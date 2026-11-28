import { paginationParameters, paginationMedia } from '../pagination.js';
import { DELIVERY_STATUS } from '../../constants/index.js';

const example = { _id: '507f1f77bcf86cd799439051', orderId: '507f1f77bcf86cd799439031',
  courierId: '507f1f77bcf86cd799439021', status: DELIVERY_STATUS.ASSIGNED,
  history: [{ status: DELIVERY_STATUS.ASSIGNED, occurredAt: '2026-01-01T12:00:00.000Z' }] };
const response = schema => ({ description: 'Operación exitosa.', content: { 'application/json': {
  schema: { $ref: `#/components/schemas/${schema}` },
  example: schema === 'ShipmentTracking' ? { shipmentId: example._id, status: example.status, history: example.history } : example,
} } });
const errors = {
  400: { $ref: '#/components/responses/ShipmentBadRequest' },
  404: { $ref: '#/components/responses/ShipmentNotFound' },
  409: { $ref: '#/components/responses/ShipmentConflict' },
  413: { $ref: '#/components/responses/PayloadTooLarge' },
  500: { $ref: '#/components/responses/InternalError' },
  503: { $ref: '#/components/responses/ShipmentUnavailable' },
};
const parameter = { name: 'id', in: 'path', required: true, schema: { $ref: '#/components/schemas/ObjectId' }, example: example._id };
const request = (schema, value) => ({ required: true, content: { 'application/json': {
  schema: { $ref: `#/components/schemas/${schema}` }, example: value,
} } });
const transaction = 'Requiere replica set o MongoDB transaccional e índice único Delivery.orderId. Sin fallback standalone. Los conflictos se devuelven con 409 y la falta de infraestructura con 503. JSON malformado: 400 INVALID_JSON; más de 100 KB: 413 PAYLOAD_TOO_LARGE. ';

export default {
  '/api/shipments': {
    post: {
      tags: ['Shipments'], operationId: 'createShipment', summary: 'Crear un envío (Delivery)',
      description: transaction + 'Solo acepta orderId y courierId. Pedido pending con cliente USER y repartidor COURIER existentes. Un envío máximo por pedido. Atómicamente crea assigned, registra evento y cambia Order a in_progress. No acepta estado ni fechas del cliente.',
      requestBody: request('ShipmentCreate', { orderId: example.orderId, courierId: example.courierId }),
      responses: { 201: response('Shipment'), ...errors },
    },
    get: {
      tags: ['Shipments'], operationId: 'getShipments', summary: 'Listar envíos paginados',
      description: 'Documentos Delivery por _id ascendente, sin populate. Defaults page=1, limit=10; máximo limit=100 y skip=10000. Historial histórico ausente se representa como [].',
      parameters: paginationParameters,
      responses: { 200: { description: 'Página, posiblemente vacía.', content: { 'application/json': paginationMedia('ShipmentsPage', example) } },
        400: errors[400], 413: errors[413], 500: errors[500] },
    },
  },
  '/api/shipments/{id}': {
    get: {
      tags: ['Shipments'], operationId: 'getShipment', summary: 'Consultar un envío', parameters: [parameter],
      responses: { 200: response('Shipment'), 400: errors[400], 404: errors[404], 413: errors[413], 500: errors[500] },
    },
    patch: {
      tags: ['Shipments'], operationId: 'updateShipment', summary: 'Actualizar estado o repartidor', parameters: [parameter],
      description: transaction + 'assigned → in_transit → delivered. Sin retrocesos ni saltos. Repetir solo el estado actual es idempotente, incluso delivered; delivered rechaza cualquier otra modificación. Reasignación solo desde assigned; combinarla con transición a in_transit se acepta atómicamente. Reasignar no agrega eventos de estado. Order permanece in_progress hasta delivered. Referencias o estados inconsistentes se rechazan, sin reparación histórica.',
      requestBody: request('ShipmentUpdate', { status: DELIVERY_STATUS.IN_TRANSIT }),
      responses: { 200: { ...response('Shipment'), content: { 'application/json': {
        schema: { $ref: '#/components/schemas/Shipment' }, example: { ...example, status: DELIVERY_STATUS.IN_TRANSIT,
          history: [...example.history, { status: DELIVERY_STATUS.IN_TRANSIT, occurredAt: '2026-01-01T13:00:00.000Z' }] },
      } } }, ...errors },
    },
    delete: {
      tags: ['Shipments'], operationId: 'deleteShipment', summary: 'Eliminar un envío assigned', parameters: [parameter],
      description: transaction + 'Eliminación física solo assigned con Order in_progress y referencias coherentes. Restaura Order a pending; elimina el historial embebido. Conserva cliente, repartidor, pedido y comprobantes. Permite un nuevo envío posterior.',
      responses: { 204: { description: 'Envío eliminado. Sin cuerpo.' }, ...errors },
    },
  },
  '/api/shipments/{id}/tracking': {
    get: {
      tags: ['Shipments'], operationId: 'getShipmentTracking', summary: 'Consultar tracking', parameters: [parameter],
      description: 'Identificador del envío, estado real e historial cronológico disponible. Fechas generadas por servidor. Un registro anterior o generado sin eventos conserva []: no se fabrican eventos históricos. No agrega códigos de tracking ni datos personales.',
      responses: { 200: response('ShipmentTracking'), 400: errors[400], 404: errors[404], 413: errors[413], 500: errors[500] },
    },
  },
};
