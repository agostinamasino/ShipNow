import { readFileSync } from 'node:fs';
import config from './index.js';
import schemas from '../docs/schemas.js';
import responses from '../docs/responses.js';
import productsPaths from '../docs/paths/products.js';
import usersPaths from '../docs/paths/users.js';
import ordersPaths from '../docs/paths/orders.js';
import healthPaths from '../docs/paths/health.js';
import mocksPaths from '../docs/paths/mocks.js';
import loggerPaths from '../docs/paths/logger.js';
import shipmentsPaths from '../docs/paths/shipments.js';
import filesPaths from '../docs/paths/files.js';

const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

const openapi = {
  openapi: '3.0.3',
  info: {
    title: 'ShipNow API',
    version,
    description: 'API académica de logística con usuarios y productos. Incluye modelos de pedidos y entregas, vistas previas de datos simulados y carga transaccional de lotes de prueba.',
  },
  servers: [{
    url: `http://localhost:${config.port}`,
    description: 'Servidor local. El puerto se configura mediante PORT (3000 en .env.example).',
  }],
  tags: [
    { name: 'Products', description: 'Productos.' },
    { name: 'Users', description: 'Usuarios y roles.' },
    { name: 'Orders', description: 'Creación, listado y consulta de pedidos; también participan en mocks y seed.' },
    { name: 'Deliveries', description: 'Modelo Delivery utilizado en mocks, seed y el recurso público shipments.' },
    { name: 'Shipments', description: 'CRUD transaccional y tracking de envíos: documentos Delivery.' },
    { name: 'Mocks', description: 'Generación en memoria y carga de datos de prueba.' },
    { name: 'Logger', description: 'Demostración de logging disponible solo en desarrollo.' },
    { name: 'Health', description: 'Respuesta del servidor.' },
  ],
  components: {
    schemas,
    responses,
  },
  paths: { ...shipmentsPaths, ...productsPaths, ...usersPaths, ...ordersPaths, ...healthPaths, ...mocksPaths, ...loggerPaths, ...filesPaths },
};

export default openapi;
