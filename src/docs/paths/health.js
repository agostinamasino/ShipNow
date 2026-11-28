export default {
  '/health': {
    get: {
      tags: ['Health'],
      operationId: 'getHealth',
      summary: 'Comprobar que el servidor responde',
      description: 'En development y test comprueba el proceso HTTP sin exigir MongoDB. En production consulta el readyState local de Mongoose: 1 devuelve 200 y cualquier otro estado devuelve 503 DATABASE_UNAVAILABLE. No ejecuta consultas ni comprueba todas las capacidades de la base. Una desconexión posterior no termina el proceso: responde 503 cuando el driver la detecta y vuelve a 200 al reconectar. El HEALTHCHECK Docker interpreta el 503 como fallo con sus reintentos configurados. El arranque productivo sigue exigiendo conexión inicial. Los errores del parser aplican si se envía un cuerpo JSON.',
      responses: {
        200: {
          description: 'El servidor HTTP responde.',
          content: { 'application/json': {
            schema: { $ref: '#/components/schemas/HealthResponse' }, example: { status: 'ok', environment: 'production', uptime: 123, timestamp: '2026-11-23T15:00:00.000Z' },
          } },
        },
        400: { $ref: '#/components/responses/InvalidJson' },
        413: { $ref: '#/components/responses/PayloadTooLarge' },
        503: { $ref: '#/components/responses/DatabaseUnavailable' },
      },
    },
  },
};
