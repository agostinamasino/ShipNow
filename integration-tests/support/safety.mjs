import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';

export function validateContext(value) {
  assert.ok(value && /^[a-f0-9]{32}$/.test(value.runId), 'Identificador de integración inválido.');
  const token = value.runId;
  assert.equal(value.database, `shipnow_it_${token}`, 'La base no pertenece a esta ejecución.');
  assert.equal(value.container, `shipnow-it-${token}`);
  assert.equal(value.network, `shipnow-it-net-${token}`);
  assert.equal(value.replicaSet, `rs_${token}`);
  assert.match(value.containerId, /^[a-f0-9]{64}$/);
  assert.match(value.networkId, /^[a-f0-9]{64}$/);
  assert.equal(typeof value.docker, 'string');
  assert.ok(value.docker.length > 0);
  assert.equal(value.host, '127.0.0.1', 'Solo se admite el destino local propio.');
  assert.ok(Number.isInteger(value.port) && value.port >= 1 && value.port <= 65535);
  assert.equal(path.dirname(path.resolve(value.directory)), path.resolve(tmpdir()));
  assert.ok(path.basename(value.directory).startsWith(`shipnow-integration-${token}-`));
  assert.equal(value.uploadRoot, path.join(value.directory, 'uploads'));
  const uri = `mongodb://127.0.0.1:${value.port}/${value.database}?replicaSet=${value.replicaSet}&directConnection=true`;
  if (value.uri !== undefined) assert.equal(value.uri, uri, 'No se admite una URI externa.');
  return Object.freeze({ ...value, uri });
}

export function validateDockerTarget(context, metadata) {
  const c = validateContext(context);
  assert.equal(metadata.Id, c.containerId);
  assert.equal(metadata.Name, '/' + c.container);
  assert.equal(metadata.Config.Labels?.['shipnow.integration.run'], c.runId);
  assert.equal(metadata.State.Running, true);
  assert.equal(metadata.NetworkSettings.Networks[c.network]?.NetworkID, c.networkId);
  const ports = metadata.NetworkSettings.Ports['27017/tcp'];
  assert.equal(ports.length, 1);
  assert.equal(ports[0].HostIp, c.host);
  assert.equal(Number(ports[0].HostPort), c.port);
  return c;
}
