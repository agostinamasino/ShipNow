// Bootstrap: si la configuración impide construir Winston, stderr es la emergencia.
export const lifecycle = await (async () => {
  try {
    const [{ default: app }, { default: config }, { default: mongoose }, { default: logger }, { startServer }] = await Promise.all([
      import('./app.js'), import('./config/index.js'), import('mongoose'),
      import('./config/logger.js'), import('./utils/server-lifecycle.js'),
    ]);
    return startServer({ app, database: mongoose, logger, config });
  } catch (error) {
    const variable = typeof error?.message === 'string' ? error.message.match(/\b(PORT|MONGODB_URI|NODE_ENV|LOG_LEVEL)\b/)?.[1] : undefined;
    process.stderr.write(`ShipNow: no se pudo inicializar la aplicación. Revisá ${variable ?? 'la configuración y los permisos de logging'}.\n`);
    process.exitCode = 1;
    return undefined;
  }
})();
