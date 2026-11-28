import mongoose from 'mongoose';

// Introspección local del driver: no ejecuta consultas ni inicia conexiones.
export function getDatabaseState() {
  return mongoose.connection.readyState;
}
