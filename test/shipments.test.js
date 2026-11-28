import test from 'node:test';
import assert from 'node:assert/strict';
import Delivery from '../src/models/Delivery.js';
import router from '../src/routes/shipments.routes.js';
import document from '../src/config/swagger.js';
import { DELIVERY_STATUS as DS, DELIVERY_TRANSITIONS } from '../src/constants/index.js';
import { ERROR_CATALOG } from '../src/errors/error.catalog.js';

test('transiciones de envíos están centralizadas y profundamente congeladas', () => {
  assert.ok(Object.isFrozen(DELIVERY_TRANSITIONS));
  assert.deepEqual(DELIVERY_TRANSITIONS, { [DS.ASSIGNED]: [DS.IN_TRANSIT], [DS.IN_TRANSIT]: [DS.DELIVERED], [DS.DELIVERED]: [] });
  for (const next of Object.values(DELIVERY_TRANSITIONS)) assert.ok(Object.isFrozen(next));
});
test('Delivery conserva referencias y añade historial sin fabricar eventos históricos', () => {
  const doc = new Delivery({ orderId: '507f1f77bcf86cd799439031', courierId: '507f1f77bcf86cd799439021' });
  assert.equal(doc.validateSync(), undefined);
  assert.equal(doc.history, undefined);
  assert.equal(Delivery.schema.path('orderId').options.ref, 'Order');
  assert.equal(Delivery.schema.path('courierId').options.ref, 'User');
  assert.ok(Delivery.schema.indexes().some(([fields, options]) => fields.orderId === 1 && options.unique === true));
  doc.history = [{ status: 'incorrecto', occurredAt: 'not-a-date' }];
  assert.ok(doc.validateSync());
});
test('las seis operaciones OpenAPI de Shipments coinciden exactamente con su router', () => {
  const actual = router.stack.filter(layer => layer.route).flatMap(({ route }) => Object.keys(route.methods)
    .map(method => ['/api/shipments' + (route.path === '/' ? '' : route.path.replace(':id', '{id}')), method]));
  const documented = Object.entries(document.paths).filter(([path]) => path.startsWith('/api/shipments'))
    .flatMap(([path, methods]) => Object.keys(methods).map(method => [path, method]));
  assert.deepEqual(documented.sort(), actual.sort()); assert.equal(actual.length, 6);
  assert.equal(document.paths['/api/shipments/{id}'].delete.responses[204].content, undefined);
});
test('schemas Shipments reflejan enums, propiedades públicas y requests estrictos', () => {
  const schemas = document.components.schemas;
  assert.deepEqual(schemas.Shipment.properties.status.enum, Object.values(DS));
  assert.deepEqual(schemas.ShipmentCreate.required, ['orderId', 'courierId']);
  assert.deepEqual(Object.keys(schemas.ShipmentUpdate.properties), ['status', 'courierId']);
  assert.equal(schemas.ShipmentCreate.additionalProperties, false);
  assert.equal(schemas.ShipmentUpdate.additionalProperties, false);
  assert.equal(schemas.ShipmentUpdate.minProperties, 1);
  assert.equal(schemas.Shipment.properties.__v, undefined);
  assert.equal(schemas.ShipmentEvent.properties.occurredAt.format, 'date-time');
});
test('todo error de envíos está documentado con el código y mensaje públicos reales', () => {
  const examples = Object.values(document.components.responses).flatMap(response => Object.values(response.content?.['application/json']?.examples ?? {}));
  for (const entry of Object.values(ERROR_CATALOG).filter(e => e.code.startsWith('SHIPMENT_'))) {
    assert.ok(examples.some(example => example.value.error.code === entry.code && example.value.error.message === entry.message));
    assert.ok(Object.values(document.paths).some(path => Object.values(path).some(op => op.tags.includes('Shipments') && op.responses[entry.status])));
  }
});
