import { expect } from 'chai';
import request from 'supertest';
import express from 'express';
import { createHealthRouter } from '../../src/routes/health.routes.js';
import { errorMiddleware } from '../../src/middlewares/error.middleware.js';
import logger from '../../src/config/logger.js';
import { stubs, expectError } from '../support/helpers.js';
import { assertHealth } from '../../test-support/health.js';

describe('Health por entorno y reconexión sin consultas MongoDB', () => {
  let doubles, state, events, app, reads;
  function application(nodeEnv) {
    const instance = express();
    instance.use('/health', createHealthRouter({ nodeEnv, connectionState: () => { reads++; return state; } }));
    instance.use(errorMiddleware);
    return instance;
  }
  beforeEach(() => {
    doubles = stubs(); state = 0; events = []; reads = 0;
    doubles.replace(logger, 'warning', (...args) => events.push(args));
    doubles.replace(logger, 'error', () => { throw new Error('Health conocido no genera error ni stack'); });
    app = application('production');
  });
  afterEach(() => doubles.restore());

  for (const environment of ['development', 'test']) it(`${environment}: 200 sin conexión ni lectura del adaptador`, async () => {
    const response = await request(application(environment)).get('/health').expect(200).expect('Content-Type', /json/);
    assertHealth(response.body, environment); expect(reads).to.equal(0);
  });
  it('production: 200 con readyState 1', async () => {
    state = 1; const response = await request(app).get('/health').expect(200).expect('Content-Type', /json/);
    assertHealth(response.body, 'production'); expect(reads).to.equal(1);
  });
  for (const value of [0, 2, 3, 99]) it(`production: 503 seguro con readyState ${value}`, async () => {
    state = value; expectError(await request(app).get('/health').expect('Content-Type', /json/), 'DATABASE_UNAVAILABLE');
    expect(reads).to.equal(1); expect(events).to.deep.equal([['HTTP_ERROR code=DATABASE_UNAVAILABLE status=503']]);
  });
  it('recupera 200 cuando cambia de desconectado a conectado sin reiniciar la app', async () => {
    expectError(await request(app).get('/health'), 'DATABASE_UNAVAILABLE');
    state = 1; assertHealth((await request(app).get('/health').expect(200)).body, 'production');
  });
  it('una clasificación por episodio: no repite diagnósticos en cada sondeo', async () => {
    for (let n = 0; n < 3; n++) expectError(await request(app).get('/health'), 'DATABASE_UNAVAILABLE');
    expect(events).to.have.lengthOf(1);
    state = 1; await request(app).get('/health').expect(200);
    state = 0; expectError(await request(app).get('/health'), 'DATABASE_UNAVAILABLE');
    expect(events).to.have.lengthOf(2);
  });
});
