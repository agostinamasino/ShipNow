// Healthcheck mongosh: nunca reconfigura ni elimina un replica set persistido.
function readiness() {
  try {
    let configuration;
    try { configuration = rs.conf(); }
    catch (error) {
      if (error.code !== 94) throw error;
      rs.initiate({ _id: 'shipnow_rs', members: [{ _id: 0, host: 'mongo:27017' }] });
      print('SHIPNOW_REPLICA_INITIALIZED; esperando PRIMARY.');
      return 1;
    }
    if (configuration._id !== 'shipnow_rs' || configuration.members.length !== 1
      || configuration.members[0].host !== 'mongo:27017') {
      print('SHIPNOW_REPLICA_CONFIG_MISMATCH; revisar el volumen sin eliminar datos.');
      return 1;
    }
    const hello = db.adminCommand({ hello: 1 });
    if (hello.isWritablePrimary !== true || hello.setName !== 'shipnow_rs') return 1;
    print('SHIPNOW_REPLICA_PRIMARY');
    return 0;
  } catch {
    print('SHIPNOW_REPLICA_NOT_READY; revisar MongoDB y su configuración persistida.');
    return 1;
  }
}
quit(readiness());
