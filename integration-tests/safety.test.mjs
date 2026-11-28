import { expect } from 'chai';
import { getRuntime, resetData, verifyTarget } from './support/runtime.mjs';
import { validateContext, validateDockerTarget } from './support/safety.mjs';

describe('Barreras de la integración independiente', () => {
  for (const [field, value] of Object.entries({ database: 'shipnow', host: 'example.invalid', uri: 'mongodb://localhost/shipnow', replicaSet: 'other', container: 'other', uploadRoot: '/' })) {
    it(`rechaza ${field} externo sin conectarse a ese destino`, () => {
      expect(() => validateContext({ ...getRuntime().context, [field]: value })).to.throw();
    });
  }
  it('rechaza una identidad Docker ajena', () => {
    expect(() => validateDockerTarget(getRuntime().context, { Id: 'otro' })).to.throw();
  });
  it('comprueba PRIMARY, configuración efectiva y destino antes de limpiar', async () => {
    const { models, context } = getRuntime();
    await models.Product.create({ name: 'Fixture protegida', price: 1 });
    let rejected = false;
    try { await resetData({ ...context, database: 'shipnow' }); } catch { rejected = true; }
    expect(rejected).to.equal(true);
    expect(await models.Product.countDocuments()).to.equal(1);
    await verifyTarget();
  });
});
