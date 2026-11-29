import assert from 'node:assert/strict';

export const COMPOSE_URI = 'mongodb://mongo:27017/shipnow_compose?replicaSet=shipnow_rs';
export function validateProject(project) {
  assert.match(project, /^shipnow-c6-[a-f0-9]{16}$/, 'Proyecto de pruebas inválido.');
  return project;
}
export function assertOwned(project, metadata, type = 'container') {
  validateProject(project);
  const labels = type === 'container' ? metadata.Config?.Labels : metadata.Labels;
  assert.equal(labels?.['com.docker.compose.project'], project, 'Recurso ajeno: no operar.');
}
export function validateConfiguration(config) {
  const { api, mongo } = config.services;
  assert.equal(api.environment.MONGODB_URI, COMPOSE_URI);
  assert.equal(api.environment.NODE_ENV, 'production');
  assert.equal(api.depends_on.mongo.condition, 'service_healthy');
  assert.equal(api.build.target, 'runtime');
  assert.equal(api.ports.length, 1);
  assert.equal(api.ports[0].host_ip, '127.0.0.1');
  assert.equal(mongo.ports, undefined);
  assert.deepEqual(mongo.command, ['mongod', '--replSet', 'shipnow_rs', '--bind_ip_all']);
  assert.ok(mongo.image.startsWith('mongo:8.0@sha256:'));
  assert.equal(config.networks.backend.internal, true);
  assert.ok(Object.hasOwn(api.networks, 'frontend'));
  assert.deepEqual(Object.keys(mongo.networks), ['backend']);
  assert.equal(Object.keys(config.volumes).length, 3);
}
