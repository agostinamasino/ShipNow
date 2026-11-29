# ShipNow

API académica de logística para Backend 3, con Node.js >=22.21.0, Express 5,
MongoDB/Mongoose y ES Modules. Utiliza Multer, Winston, Swagger/OpenAPI y testing
con node:test, Mocha, Chai y Supertest.

Estado actual, Entrega Final · Etapa 6: **781 pruebas automatizadas**: 274 de regresión,
461 funcionales simuladas y 46 de integración con MongoDB real. Se conservan las
**20 verificaciones Docker individuales y 15 de Compose**, **25 operaciones HTTP**, **36 schemas OpenAPI**
y **48 códigos de error**. Incluye CRUD de envíos y tracking transaccional.
## Índice

- [Descripción del proyecto](#shipnow)
- [Inicio rápido para el evaluador](#inicio-rápido-para-el-evaluador)
- [Arquitectura por capas](#arquitectura-por-capas)
- [Estructura actual](#estructura-actual)
- [Instalación desde un clon limpio](#instalación-desde-un-clon-limpio-powershell)
- [Ejecución local](#ejecutar)
- [Configuración y política de endpoints por entorno](#configuración-productiva-health-y-endpoints-internos--módulo-8)
- [Endpoints principales](#probar-con-postman-o-thunder-client) y [Orders](#pedidos-orders)
- [Envíos y tracking](#envíos-y-tracking--entrega-final)
- [Paginación y límites](#paginación-de-listados--módulo-8)
- [Mocks](#vistas-previas-de-mocks) y [seed](#cargar-un-lote-de-prueba)
- [Manejo de errores](#respuestas-de-error)
- [Logging y diagnósticos privados](#logging-y-monitoreo-básico)
- [Carga de archivos](#módulo-7--documentos-y-comprobantes) y [descarga controlada](#descarga-controlada)
- [Swagger/OpenAPI](#módulo-5--documentación-interactiva-con-swaggeropenapi)
- [Pruebas automatizadas](#módulo-6--testing-funcional) y [MongoDB independiente](#integración-real-con-mongodb-independiente)
- [Archivos que no deben subirse a Git](#archivos-privados-y-generados-que-no-deben-subirse-a-git)
- [Docker](#docker--construcción-ejecución-y-verificación) y [verificador independiente](#integración-docker-separada-de-npm-test)
- [Docker Compose con replica set](#docker-compose--api-y-mongodb-transaccional)
- [Auditoría y limitaciones](#auditoría-final-y-limitaciones-del-alcance)

## Inicio rápido para el evaluador

Para levantar la API completa basta con Git, Docker con contenedores Linux y
Docker Compose actual (verificado con Docker 29.9.3 y Compose 5.7.1). **No requiere
Node/npm en el host, Atlas ni .env real**:

```sh
git clone https://github.com/agostinamasino/ShipNow.git
cd ShipNow
docker compose up --build
```

Esperar ambos servicios healthy: health en `http://localhost:3000/health` y Swagger
en `http://localhost:3000/api/docs/`. La API está en production, con mocks, seed y
logger-test deshabilitados. MongoDB no publica puertos; solo la API se expone en
127.0.0.1. Consultar [Compose](#docker-compose--api-y-mongodb-transaccional) para
persistencia, puertos, logs y limitaciones.

Para **ejecutar las pruebas nativas**:

Requiere **Node >=22.21.0**, npm (verificado con **11.6.2**) y **Docker activo con
contenedores Linux** para `npm test` completo. No requiere Atlas, un `.env` ni una
base externa configurada manualmente: el ejecutor crea su propio MongoDB temporal.

```sh
git clone https://github.com/agostinamasino/ShipNow.git
cd ShipNow
node --version
npm --version
npm ci --include=dev
npm test
```

Resultado verificado: **781 pruebas automatizadas** (274 + 461 + 46), sin fallos.
Sin Docker, ejecutar `npm run test:regression` y `npm run test:functional` para las
735 pruebas sin MongoDB real; eso no constituye una ejecución completa con persistencia real.
Mocha, Chai y Supertest se instalan como devDependencies; no usar
una instalación exclusivamente productiva para ejecutar estas suites.

Para ejecutar la API **con persistencia real**, copiar `.env.example` a `.env`
solo si no existe, configurar un MongoDB propio y ejecutar `npm run dev` o
`npm start`; consultar [Ejecutar](#ejecutar) e
[instalación detallada](#instalación-desde-un-clon-limpio-powershell).
La configuración productiva exige conexión inicial exitosa; development permite
disponibilidad parcial. Abrir `http://localhost:3000/health` y
`http://localhost:3000/api/docs/` (ajustar PORT).

Para Docker: `docker build -t shipnow:final-stage6 .` y seguir el
[ejemplo completo con MongoDB aislado](#ejemplo-docker-completo-con-mongodb-local-aislado).
Incluye red, variables externas, volúmenes y espera de health antes de consultar
Swagger. Después, `node docker-tests/verify.mjs --image shipnow:final-stage6` ejecuta **20 verificaciones reales**
independientes de `npm test`. El catálogo contiene **25 operaciones y 36 schemas**.
Las instrucciones detalladas conservan alternativas PowerShell y Linux/macOS.

## Arquitectura por capas

Products, Users, Orders, Shipments y mocks siguen la arquitectura por capas.

| Capa | Responsabilidad |
| --- | --- |
| Router | Define los endpoints y delega en el controller. |
| Controller | Lee la solicitud y construye la respuesta exitosa. Express 5 propaga las excepciones y los rechazos al middleware global. |
| Service | Aplica las reglas de negocio y detecta errores conocidos mediante `AppError`. |
| Repository | Concentra las operaciones de persistencia con Mongoose. Las vistas previas de mocks se generan en memoria. |
| Model | Define el esquema, las validaciones de persistencia y las referencias. |
| Middleware global | Construye las respuestas de error usando el catálogo centralizado. |

Separar Service y Repository permite probar las reglas de negocio con la
persistencia simulada y mantiene las consultas a MongoDB aisladas de esas reglas.

En Products, el router define los endpoints; el controller maneja HTTP; el service
valida la entrada, selecciona los campos de creación y traduce los errores de
validación; el repository ejecuta las operaciones de Mongoose. El modelo Product
conserva las validaciones de campos; sus estados se definen mediante constantes.

Users sigue las mismas convenciones en `users.routes.js`, `user.controller.js`,
`user.service.js` y `user.repository.js`: el router delega, el controller maneja
HTTP, el service valida el cuerpo, selecciona los campos y normaliza el email,
y el repository concentra las operaciones de Mongoose. El modelo User valida los roles.
El service traduce los errores de Mongoose sin devolver valores recibidos ni
detalles internos. Respuestas: 200 al listar, 201 al crear, 400 ante datos inválidos,
409 ante correo duplicado y 500 ante un fallo interno.

Antes de guardar un usuario válido, el repository garantiza un índice único de
email en MongoDB (se inicializa en el primer POST y se reutiliza). Esto requiere
permiso para crear índices y también protege ante solicitudes simultáneas.
Si existen duplicados previos o un índice incompatible, no se modifica ni elimina
ningún documento: el POST devuelve 500 y se debe revisar el índice/datos existentes.

Orders mantiene la misma separación en `orders.routes.js`, `order.controller.js`,
`order.service.js` y `order.repository.js`. El service valida los datos y exige un
usuario existente con rol USER; el repository consulta únicamente `_id` y `role`
del usuario. Los errores se propagan al middleware global.

`src/app.js` configura y exporta Express con sus routers, Swagger y middlewares,
sin abrir puertos ni conectar MongoDB. `src/server.js` importa esa aplicación,
coordina la conexión y el servidor HTTP según el entorno, y registra el arranque.
El ciclo de vida compartido está en `src/utils/server-lifecycle.js`.
Importar la aplicación para pruebas requiere la configuración de entorno válida;
la preparación de testing la establece antes de importar los módulos.

## Estructura actual

```text
src/
  app.js                 # Express sin conexión ni listen al importar
  server.js              # Entrada productiva
  config/                # Entorno, logger, diagnósticos, Multer y Swagger
  constants/             # Roles, estados, prioridades y políticas de archivos
  routes/                # Rutas y delegación
  controllers/           # Solicitud y respuesta HTTP exitosa
  services/              # Reglas de negocio y generación de mocks
  repositories/          # Operaciones Mongoose, seed y transacciones de envíos
  models/                # Product, User, Order, Delivery y UploadedFile
  errors/                # Catálogo, AppError y traducción de errores de archivos
  middlewares/           # Errores, 404, HTTP logging y recepción multipart
  docs/                  # Schemas, respuestas, paginación y paths OpenAPI
  infrastructure/        # Adaptador local del estado de conexión MongoDB
  utils/                 # Paginación, almacenamiento y ciclo de vida del servidor
test/                    # Regresión con node:test
tests/                   # Funcionales con Mocha, Chai y Supertest
test-support/            # Entorno aislado y helpers compartidos
docker-tests/verify.mjs   # Integración Docker explícita e independiente
Dockerfile
.dockerignore
.env.example             # Referencia sin credenciales; .env real ignorado
```

Las fábricas `createApp({ uploadRoot })`, `createUploadStorage({ root })`,
`createAppLogger(...)` y `startServer({ app, database, logger, config, ... })`
permiten sustituir recursos de infraestructura en pruebas. No se añade un
contenedor de inyección ni se cambia la arquitectura para esa recomendación.

## Ejecutar

1. Usar Node.js 22.21.0 o superior y ejecutar `npm ci --include=dev`.
2. Configurar `.env` en la raíz. Si falta, copiar `.env.example` a `.env`.
3. Iniciar MongoDB local o configurar una conexión de MongoDB Atlas.
4. Ejecutar `npm run dev` (reinicio automático) o `npm start`.

Si todavía no existe `.env`, desde la raíz del proyecto usá
`Copy-Item .env.example .env` en PowerShell o `cp .env.example .env` en
Linux/macOS. Después configurá los valores para tu entorno.

```dotenv
MONGODB_URI=mongodb://127.0.0.1:27017/shipnow
PORT=3000
NODE_ENV=development
```

Las tres variables son obligatorias y no pueden estar vacías. `PORT` debe ser un
entero entre 1 y 65535; `NODE_ENV` admite `development`, `test` o `production`.
`MONGODB_URI` debe usar `mongodb://` o `mongodb+srv://`, con contenido no vacío
y sin espacios sin codificar. `LOG_LEVEL` es opcional, pero si se define no puede
estar vacío: admite `fatal`, `error`, `warning`, `info`, `http` o `debug`.
Su valor predeterminado es `debug` en development/test e `info` en production.
Si tu `.env` ya existía, agregá `NODE_ENV=development` si falta, conservando la URI.

`src/config/index.js` es el único módulo que carga dotenv y lee `process.env`.
Carga el `.env` de la raíz del proyecto y respeta las variables ya definidas en
el entorno del proceso. Exporta `config`, congelado con `Object.freeze`, con las
propiedades `port` (número), `mongodbUri`, `nodeEnv` y `logLevel`. Una configuración inválida
detiene el arranque antes de conectar a MongoDB, indicando la variable afectada
sin imprimir su valor.

Para verificar la validación, ejecutá `npm test`. Las pruebas usan procesos aislados
y desactivan la lectura de dotenv únicamente en esos procesos: no leen ni modifican
tu `.env`, ni conectan a MongoDB. Comprueban variables ausentes, vacías y con espacios,
puertos inválidos, ambientes permitidos y la inmutabilidad del objeto exportado.

Para MongoDB local, instalar MongoDB Community y mantener su servicio en ejecución.
La base `shipnow` y sus colecciones se crean al guardar los primeros documentos.
Para Atlas, crear un cluster, un usuario de base de datos y permitir la IP del equipo
en Network Access. Copiar la URI de Connect → Drivers a `MONGODB_URI`, incluyendo
el nombre de base `shipnow`, y reemplazar las credenciales. Codificar los caracteres
especiales de la contraseña para una URL. No compartir `.env`: Git lo ignora.

En development (y al ejecutar explícitamente server.js en test), el servidor
escucha mientras intenta conectar a MongoDB. Si falla, los GET de mocks, Swagger
y `/health` siguen disponibles; la persistencia requiere MongoDB. En production
se exige conexión inicial exitosa antes de escuchar. Si falla, se registra un
fatal con diagnóstico privado saneado, se cierran los recursos y el proceso sale
con código 1. Una configuración inválida impide tanto escuchar como conectar.

## Configuración productiva, health y endpoints internos — Módulo 8

| Variable | Obligatoria | Validación / valor predeterminado |
| --- | --- | --- |
| `PORT` | Sí | Entero de 1 a 65535. |
| `MONGODB_URI` | Sí | No vacía; protocolo mongodb:// o mongodb+srv://, sin espacios sin codificar. La conexión comprueba su aceptación por MongoDB. |
| `NODE_ENV` | Sí | development, test o production. |
| `LOG_LEVEL` | No | fatal, error, warning, info, http o debug. Por defecto debug en development/test e info en production. Un valor vacío es inválido. |

Las variables externas tienen prioridad sobre dotenv. Toda lectura de variables
se mantiene en `src/config/index.js`; el objeto exportado está congelado.
`LOG_LEVEL` controla combined.log y la consola de development. error.log conserva
siempre y exclusivamente error/fatal, incluso con LOG_LEVEL=fatal. En test el logger
predeterminado sigue silencioso y sin archivos, incluso con LOG_LEVEL definido.
Los diagnósticos privados no se envían al cliente.

| Operación | development | test | production |
| --- | --- | --- | --- |
| Endpoints principales, archivos y paginación | Sí | Sí | Sí |
| `/health` y Swagger con sus recursos | Sí | Sí | Sí; health puede responder 503 |
| Cuatro GET `/api/mocks/*` | Sí | Sí | No: 404 |
| POST `/api/mocks/seed` | Sí | Sí | No: 404 |
| GET `/api/logger-test` | Sí | No: 404 | No: 404 |

Las rutas deshabilitadas no se montan y responden ROUTE_NOT_FOUND mediante el
middleware global, sin ejecutar controllers, services ni repositories del
módulo. Parámetros, headers o cuerpos no pueden habilitarlas. Se evita exponer
generación de datos o escrituras de seed en producción. Swagger permanece
habilitado para consultar los contratos, con advertencias de disponibilidad;
esto no incorpora autenticación ni cambia los contratos de persistencia.

`GET /health` no ejecuta consultas MongoDB. En development y test devuelve HTTP
200 sin exigir conexión; en production lo hace solo con readyState igual a 1:

```json
{
  "status": "ok",
  "environment": "production",
  "uptime": 123,
  "timestamp": "2026-11-23T15:00:00.000Z"
}
```

`uptime` proviene de `process.uptime()` (segundos, puede incluir decimales);
`timestamp` es la fecha actual ISO 8601 UTC. Comprueba que el proceso HTTP está
operativo, sin hostname, rutas, URI, credenciales ni stacks. En production lee
`mongoose.connection.readyState` mediante un adaptador de infraestructura. Los
estados 0, 2, 3 o cualquier otro distinto de 1 devuelven HTTP 503 mediante AppError:

```json
{"success":false,"error":{"code":"DATABASE_UNAVAILABLE","message":"La base de datos no está disponible temporalmente."}}
```

No se termina el proceso por una caída posterior al arranque. Cuando Mongoose
detecta la reconexión y vuelve al estado 1, health recupera 200 automáticamente.
La detección del driver puede retrasarse respecto de la caída física. readyState
no es una consulta activa ni garantiza permisos, capacidad de escritura o todas
las operaciones de la base. El arranque productivo sigue exigiendo conexión inicial.
El middleware registra warning una vez por episodio observado de indisponibilidad;
los sondeos siguientes no repiten diagnóstico ni stack. Una respuesta conectada
restablece ese control. El resumen HTTP mantiene su comportamiento habitual.
La implementación sigue Router → Controller → Service → adaptador de infraestructura,
sin repository ficticio, conexiones automáticas ni puertos al importar app.js.

SIGINT (Ctrl+C) y SIGTERM inician un cierre único: se deja de aceptar tráfico,
se esperan las solicitudes activas, se cierra MongoDB y se finalizan/cierran los
transportes Winston. También se manejan conexiones y listeners todavía en
arranque. El plazo total es de 10 segundos; al agotarse, se fuerzan las conexiones
HTTP y la salida con código 1. Los fallos de cierre se registran saneados y
marcan salida no cero; tras intentar liberar todos los recursos se fuerza la
salida con código 1 para no dejar conexiones vivas. Si el logger ya está finalizado se usa un mensaje fijo a
stderr. Un cierre forzado puede interrumpir solicitudes y perder logs pendientes.
Importar `src/app.js` en tests no escucha, conecta ni registra señales.

Ejemplo de ejecución local con configuración propia válida, sin modificar `.env`:

```powershell
# Terminal del servidor; estas variables externas tienen prioridad sobre dotenv.
$env:NODE_ENV = 'production'
$env:LOG_LEVEL = 'info'
npm start
# Ctrl+C solicita cierre ordenado. Para volver a desarrollo en esta terminal:
# $env:NODE_ENV = 'development'
# Remove-Item Env:LOG_LEVEL
```

En otra terminal, con la API iniciada (ajustar PORT):

```powershell
Invoke-RestMethod http://localhost:3000/health
curl.exe -i http://localhost:3000/health
curl.exe -L http://localhost:3000/api/docs
curl.exe -i 'http://localhost:3000/api/mocks/users?qty=1'
# En production, el último devuelve 404 ROUTE_NOT_FOUND.
```

En Linux/macOS: `NODE_ENV=production LOG_LEVEL=info npm start`; usar `curl` en
lugar de `curl.exe` y Ctrl+C para SIGINT o `kill -TERM <pid>` para SIGTERM.
Verificación histórica de Entrega Final · Etapa 2: 628 pruebas (227 de regresión y 401 funcionales):
604 anteriores conservadas y 24 nuevas (15 de regresión y 9 funcionales). Se comprueban arranque/cierre con recursos simulados y
procesos aislados; no se accede a Atlas ni se ejecuta seed real.

La sección siguiente reúne la configuración Docker verificada en la Etapa 5
y revisada para la entrega del Módulo 8.

## Docker — construcción, ejecución y verificación

### Archivos privados y generados que no deben subirse a Git

- `node_modules/`.
- `.env` real y variantes privadas: `.env.local`, `.env.production`,
  `.env.development`, `.env.test` y equivalentes en subdirectorios.
- `/logs/` y archivos de logging generados.
- `/uploads/` locales, incluidos temporales y documentos personales.
- `/coverage/`, `/.nyc_output/`.
- `/tmp/`, `/temp/`, archivos .tmp, .temp, .pid y diagnósticos generados.

`.env.example` sigue permitido y rastreado, sin credenciales. Las reglas de
uploads, logs, coverage y temporales de directorio están ancladas a la raíz para
no ocultar código como `tests/uploads/`. `.dockerignore` protege el contexto de
construcción además de estas reglas de Git; no son mecanismos intercambiables.

Requiere Docker con motor de contenedores Linux; en Windows se verificó Docker
Desktop con WSL 2, Docker 29.9.3 y arquitectura amd64. Para ejecutar la API en
producción se necesita un MongoDB accesible desde la red del contenedor. La ejecución individual no requiere herramientas de testing dentro de la imagen
ni Compose; el despliegue local recomendado usa el Compose con replica set documentado más abajo.

```powershell
docker --version
docker info --format '{{.OSType}} {{.Architecture}}'
docker build -t shipnow:m8 .
```

El Dockerfile usa `node:22-bookworm-slim`, fijada al digest
`sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee`.
La construcción de referencia del Módulo 8 utiliza Node **22.23.5** (compatible con >=22.21.0),
npm 10.9.9 y produce una imagen de **377435530 bytes**, aproximadamente 360 MiB.
El digest fija la base utilizada; una actualización futura requiere revisión y
reconstrucción. Estos datos describen esta construcción y no son benchmarks.

El Dockerfile actual tiene dos etapas: dependencies instala con npm ci --omit=dev
a partir de los manifiestos; runtime parte de la misma base y copia únicamente
node_modules productivos, package.json y src/, que incluye OpenAPI. No hay compilación artificial.
`package.json` permanece disponible porque Swagger consulta su versión. El usuario
es `node` (UID 1000), con escritura en `/app/uploads` y `/app/logs`. Los archivos
del código y dependencias no necesitan ser escribibles por ese usuario.

`CMD ["node", "src/server.js"]` equivale al script `npm start` y evita un proceso
npm intermedio al entregar señales. Usar `--init` agrega el init liviano de Docker.
La imagen declara production y PORT=3000 por defecto, sin MONGODB_URI ni secretos.
EXPOSE documenta el puerto; la publicación se configura al ejecutar el contenedor.

`.dockerignore` permite únicamente los manifiestos y `src/`, con exclusiones
adicionales recursivas para `.env*`, `.git`, dependencias locales, logs, uploads,
coverage, pruebas, archivos temporales y configuraciones privadas. El README,
`.env.example` y recursos de desarrollo quedan fuera de la imagen. No se copia
el `.env` real, pero se conserva `.env.example` en Git como referencia.

### Configuración externa y ejecución en PowerShell

Preparar fuera del repositorio un archivo privado con `PORT`, `MONGODB_URI`,
`NODE_ENV` y, opcionalmente, `LOG_LEVEL`. No subirlo a Git ni compartir sus valores.
La URI debe apuntar a un MongoDB accesible: `localhost` dentro del contenedor
identifica al propio contenedor, no al equipo Windows. No se necesita `.env`
dentro de la imagen. Un archivo pasado con `--env-file` inyecta variables; no
se incorpora a las capas de la imagen.

Ejemplo para una instalación propia; reemplazar la ruta del archivo privado:

```powershell
$configFile = 'C:\ruta\privada\shipnow.env'
docker volume create shipnow-uploads
docker volume create shipnow-logs
docker run -d --init --name shipnow-api `
  --env-file "$configFile" `
  --env NODE_ENV=production --env PORT=3000 --env LOG_LEVEL=info `
  --publish 127.0.0.1:3000:3000 `
  --mount type=volume,source=shipnow-uploads,target=/app/uploads `
  --mount type=volume,source=shipnow-logs,target=/app/logs `
  shipnow:m8
$healthStatus = curl.exe --silent --show-error --retry 10 --retry-all-errors --retry-delay 1 --connect-timeout 2 --max-time 5 --retry-max-time 30 --fail --output NUL --write-out '%{http_code}' http://localhost:3000/health
if ($LASTEXITCODE -ne 0 -or $healthStatus -ne '200') { throw 'La API no alcanzó HTTP 200 en /health dentro de la espera acotada' }
Write-Output "Health HTTP $healthStatus"
curl.exe --fail -L http://localhost:3000/api/docs/
docker inspect shipnow-api --format '{{.State.Health.Status}}'
docker stop --timeout 15 shipnow-api
```

También se puede proporcionar todo mediante `--env`, omitiendo `--env-file` y
añadiendo `--env 'MONGODB_URI=mongodb://nombre-del-mongo:27017/base_de_prueba'`;
ese nombre debe resolverse en una red Docker compartida usando `--network`.
Es una URI ficticia de ejemplo. No colocar credenciales en comandos compartidos.
Las variables pueden verse mediante herramientas de administración de Docker:
inyectarlas externamente evita hornearlas en la imagen, no las convierte en un
almacén de secretos. La validación centralizada continúa vigente.

Para cambiar el puerto, por ejemplo a 3107 dentro del contenedor, usar
`--env PORT=3107 --publish 127.0.0.1:3000:3107`. Se verificó esta combinación real.
El HEALTHCHECK usa Node nativo y el PORT efectivo, cada 15 segundos, con timeout
de 5 segundos, período inicial de 10 segundos y 3 reintentos. Consulta `/health`;
reconoce el 503 y marca unhealthy tras sus fallos consecutivos; vuelve a healthy
al recuperar 200. No instala curl ni hace una consulta de base por sondeo.

El arranque productivo espera MongoDB; una configuración crítica ausente o la
conexión inicial fallida impiden escuchar y producen salida no cero. Health,
Swagger y endpoints principales están habilitados en producción; mocks, seed y
logger-test responden 404 ROUTE_NOT_FOUND. El catálogo OpenAPI sigue completo.

### Ejemplo Docker completo con MongoDB local aislado

Este ejemplo académico crea una instancia propia accesible por nombre en una red
Docker, sin Atlas ni la base real. No ejecuta seed. Usar nombres libres; si ya
existen recursos `shipnow-demo-*`, revisarlos o elegir otros nombres, sin borrar
recursos ajenos. MongoDB no publica puertos ni usa credenciales en este ejemplo;
no es una configuración de base de datos para exposición pública. La API publica
únicamente localhost y los datos ficticios quedan en volúmenes persistentes.

PowerShell, desde la raíz y con la imagen construida:

```powershell
docker network create shipnow-demo-net
docker volume create shipnow-demo-db
docker volume create shipnow-demo-uploads
docker volume create shipnow-demo-logs
docker run -d --name shipnow-demo-mongo --network shipnow-demo-net --mount type=volume,source=shipnow-demo-db,target=/data/db mongo:8.0
$mongoReady = $false
for ($attempt = 0; $attempt -lt 30; $attempt++) {
  docker exec shipnow-demo-mongo mongosh --quiet --eval 'quit(db.adminCommand({ping:1}).ok ? 0 : 1)' *> $null
  if ($LASTEXITCODE -eq 0) { $mongoReady = $true; break }
  Start-Sleep -Seconds 1
}
if (-not $mongoReady) { throw 'MongoDB de demostración no está disponible; revisar docker logs shipnow-demo-mongo' }
docker run -d --init --name shipnow-demo-api --network shipnow-demo-net `
  --env NODE_ENV=production --env PORT=3000 --env LOG_LEVEL=info `
  --env 'MONGODB_URI=mongodb://shipnow-demo-mongo:27017/shipnow_demo_test' `
  --publish 127.0.0.1:3000:3000 `
  --mount type=volume,source=shipnow-demo-uploads,target=/app/uploads `
  --mount type=volume,source=shipnow-demo-logs,target=/app/logs shipnow:m8
# Esperar el arranque; estos comandos no insertan documentos.
docker logs shipnow-demo-api
$healthStatus = curl.exe --silent --show-error --retry 10 --retry-all-errors --retry-delay 1 --connect-timeout 2 --max-time 5 --retry-max-time 30 --fail --output NUL --write-out '%{http_code}' http://localhost:3000/health
if ($LASTEXITCODE -ne 0 -or $healthStatus -ne '200') { throw 'La API no alcanzó HTTP 200 en /health dentro de la espera acotada' }
Write-Output "Health HTTP $healthStatus"
curl.exe --fail -L http://localhost:3000/api/docs/
```

La espera usa curl >=7.71.0 y `--retry-all-errors` para cubrir conexiones rechazadas
y respuestas vacías como `curl: (52)` durante el inicio. Hay hasta 10 reintentos,
2 segundos para conectar y 5 segundos por intento; el presupuesto de reintentos
es de 30 segundos (el último intento puede consumir hasta 5 segundos adicionales).
`--fail` rechaza errores HTTP y el bloque exige exactamente HTTP 200 en `/health`
antes de consultar Swagger. No es una espera indefinida ni sustituye la conexión
inicial de MongoDB. `NUL` descarta el body en Windows; `/dev/null` en Linux/macOS.
Estos reintentos se aplican a GET de health, no a POST con efectos persistentes.

Los comandos Docker de creación anteriores funcionan también en Linux/macOS.
Reemplazar el bucle de espera y el comando de API por:

```sh
attempt=0
until docker exec shipnow-demo-mongo mongosh --quiet --eval 'quit(db.adminCommand({ping:1}).ok ? 0 : 1)' >/dev/null 2>&1; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 30 ]; then echo 'MongoDB no disponible'; exit 1; fi
  sleep 1
done
docker run -d --init --name shipnow-demo-api --network shipnow-demo-net --env NODE_ENV=production --env PORT=3000 --env LOG_LEVEL=info --env 'MONGODB_URI=mongodb://shipnow-demo-mongo:27017/shipnow_demo_test' --publish 127.0.0.1:3000:3000 --mount type=volume,source=shipnow-demo-uploads,target=/app/uploads --mount type=volume,source=shipnow-demo-logs,target=/app/logs shipnow:m8
health_status=$(curl --silent --show-error --retry 10 --retry-all-errors --retry-delay 1 --connect-timeout 2 --max-time 5 --retry-max-time 30 --fail --output /dev/null --write-out '%{http_code}' http://localhost:3000/health)
if [ "$?" -ne 0 ] || [ "$health_status" != '200' ]; then echo 'La API no alcanzó HTTP 200 en /health'; exit 1; fi
printf 'Health HTTP %s\n' "$health_status"
curl --fail -L http://localhost:3000/api/docs/
```

Si 3000 está ocupado, cambiar solo el puerto del host, por ejemplo a
`127.0.0.1:3001:3000`, y consultar localhost:3001. El MongoDB standalone de este
ejemplo sirve para Products, Users, Orders y archivos; el seed requiere un replica
set o Atlas y, además, solo está habilitado en development/test.

Al terminar la demostración, estos comandos detienen y eliminan únicamente sus
contenedores y red, **conservando los tres volúmenes nombrados y sus datos**:

```sh
docker stop --timeout 15 shipnow-demo-api
docker rm shipnow-demo-api
docker stop --timeout 15 shipnow-demo-mongo
docker rm -v shipnow-demo-mongo
docker network rm shipnow-demo-net
```

No eliminar volúmenes con datos importantes sin respaldo. Para repetir el ejemplo
con los mismos volúmenes, recrear la red y contenedores y reutilizar los volúmenes
existentes; no ejecutar una limpieza global de Docker.

### Volúmenes, permisos y cierre

Usar volúmenes independientes para `/app/uploads` y `/app/logs`. Los volúmenes
nombrados nuevos reciben los permisos preparados en la imagen. Un volumen previo
o bind mount puede requerir permisos para UID 1000; no se soluciona ejecutando la
API como root. Los volúmenes requieren administración, respaldos y una política
de retención: los logs rotan según la configuración existente y los documentos
no se eliminan automáticamente.

Staging y archivos definitivos deben quedar dentro del **mismo volumen de
uploads**, porque el almacenamiento utiliza `fs.link`. No montar staging por
separado. Reemplazar el contenedor conservando esos volúmenes y la misma base
mantiene las asociaciones, archivos y logs. MongoDB conserva solo metadatos.
La descarga continúa siendo controlada por API; uploads no se expone como static.

`docker stop --timeout 15` permite superar el límite interno de cierre de 10
segundos. Docker entrega SIGTERM mediante init al proceso Node, que drena HTTP,
desconecta MongoDB y finaliza Winston. No interrumpir descargas activas si se
quiere un cierre normal; al exceder el plazo se fuerza salida no cero.

### Integración Docker separada de npm test

Con la imagen construida y Docker disponible, ejecutar explícitamente:

```powershell
node docker-tests/verify.mjs
```

Para seleccionar otra etiqueta ya construida:

```powershell
docker build -t shipnow:evaluacion .
node docker-tests/verify.mjs --image shipnow:evaluacion
# Compatible con el argumento anterior de ruta al ejecutable:
node docker-tests/verify.mjs 'C:\ruta\Docker\docker.exe' --image shipnow:evaluacion
node docker-tests/verify.mjs --help
# Entrega Final Etapa 2, sin reemplazar la imagen histórica shipnow:m8:
docker build -t shipnow:final-stage2 .
node docker-tests/verify.mjs --image shipnow:final-stage2
```

La opción `--image` se admite una sola vez. Por defecto se conserva `shipnow:m8`.
Se valida un nombre/tag Docker de hasta 255 caracteres (con registry/puerto
opcionales), sin espacios, credenciales, opciones adicionales ni digest. Los
comandos usan argumentos separados y no se ejecutan mediante un shell.
El verificador informa la imagen seleccionada y **no elimina ninguna imagen**;
solo limpia sus contenedores, red, volúmenes y archivos temporales. Ejecutar las
modalidades secuencialmente porque comparten nombres de recursos temporales.
Los comandos de build y del verificador son iguales en Linux/macOS.

Si Docker no está en el PATH de la terminal, el script admite su ruta como
segundo argumento, por ejemplo el ejecutable de la instalación Docker Desktop.
La integración tiene un plazo global de 300 segundos y esperas acotadas para la
detección del driver y los tres sondeos Docker (intervalo de 15 segundos).
El verificador no lee `.env`, no usa Atlas ni la base `shipnow`, y rechaza nombres
de recursos ocupados. Crea la red `shipnow-m8-test`, MongoDB oficial `mongo:8.0`,
base `shipnow_m8_test`, API productiva, dos contenedores de arranque inválido y
volúmenes `shipnow-m8-test-uploads`/`shipnow-m8-test-logs` y dos volúmenes
exclusivos de logging para fallos de arranque: shipnow-m8-missing-logs y
shipnow-m8-unavailable-logs. MongoDB no publica
puertos; la API publica solo localhost (3000 si está libre). Todos los recursos
se etiquetan y la limpieza comprueba su pertenencia antes de eliminarlos.

El verificador conserva las 17 comprobaciones previas y agrega tres de logging: **20 verificaciones reales**: imagen sin archivos privados
ni herramientas de desarrollo, health/HEALTHCHECK, Swagger completo, paginación,
seis restricciones internas, persistencia de Products/Users/Orders, carga y
descarga PDF con bytes exactos, rechazo 415 y staging limpio, logs persistidos,
reemplazo de API conservando archivos/metadatos/logs y fallos de arranque. Se
comprueba conexión inicial antes de escuchar, cierre con código 0, health 503 y
Docker unhealthy durante la caída; tras reiniciar solo MongoDB se recuperan
health 200 y Docker healthy, sin reiniciar la API. La salida normal productiva se comprueba en archivos; docker logs permanece vacío
cuando el logger funciona. El fallo de configuración usa solo stderr seguro; el
fallo inicial de MongoDB guarda fatal y diagnóstico saneado en sus volúmenes exclusivos.
El evento
`DOCKER_PERSISTENCE_PROBE` se genera con Winston dentro del contenedor para
verificar el volumen, sin habilitar logger-test en producción.

La limpieza elimina solo los contenedores, red, volúmenes y archivo temporal
creados por el verificador; conserva la imagen seleccionada y las imágenes base descargadas.
No utiliza comandos prune. Esta prueba es destructiva únicamente para su propia
base y volúmenes ficticios: no reutilizar esos nombres para datos importantes.
Se necesita Docker activo y acceso para descargar imágenes si no están en caché.

La imagen instala 126 paquetes productivos; esa instalación informó **0
vulnerabilidades**. No se realizó un escaneo de vulnerabilidades del sistema
operativo de la imagen ni se actualizaron dependencias. Mocha, Chai y Supertest
son intencionalmente ausentes: la suite local sigue ejecutándose con
`npm ci --include=dev`. Las 628 pruebas anteriores se conservan; `npm test` ahora
incluye 46 con MongoDB Docker real, además de 274 de regresión y 461 funcionales. Este verificador de la imagen productiva
sigue siendo adicional e independiente de la suite completa.

## Instalación desde un clon limpio (PowerShell)

El rango `engines.node` es `>=22.21.0`: fija como mínimo la versión comprobada
con las dependencias actuales. La verificación de esta etapa usa Node 22.21.0 y
npm 11.6.2. No es necesario instalar Mocha globalmente.

```powershell
git clone https://github.com/agostinamasino/ShipNow.git
Set-Location ShipNow
node --version
npm --version
npm ci --include=dev
npm ls mocha chai supertest --depth=0

# Crear solamente si no existe; nunca sobrescribir la configuración local.
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Editar localmente `.env` con `PORT`, `MONGODB_URI` y `NODE_ENV=development`,
siguiendo el ejemplo anterior. No compartir credenciales ni subir ese archivo.
Para ejecutar la API con persistencia se necesita una instancia MongoDB propia;
regresión y funcionales utilizan persistencia simulada; integración crea MongoDB
Docker propio y directorios temporales. Ninguna suite utiliza Atlas ni la base
principal. Cada preparación establece `NODE_ENV=test` antes de importar la API.

```powershell
npm run test:regression
npm run test:functional
npm test
npm run dev
# Alternativa sin reinicio automático: npm start
```

Con el servidor iniciado, desde otra terminal (ajustar el puerto si cambia):

```powershell
Invoke-RestMethod http://localhost:3000/health
Start-Process http://localhost:3000/api/docs
# Comprobar también la interfaz desde la terminal:
curl.exe -L http://localhost:3000/api/docs
```

Alternativa para Linux/macOS desde un clon limpio:

```sh
git clone https://github.com/agostinamasino/ShipNow.git
cd ShipNow
node --version
npm --version
npm ci --include=dev
if [ ! -f .env ]; then cp .env.example .env; fi
# Editar .env localmente y configurar MongoDB propio antes de iniciar la API.
npm run test:regression
npm run test:functional
npm test
npm run dev
```

En otra terminal: `curl -i http://localhost:3000/health` y abrir
`http://localhost:3000/api/docs/` en el navegador. Para ejecutar sin watch usar
`npm start`. No repetir git clone si ya se está trabajando dentro del proyecto.

Mocha, Chai y Supertest son `devDependencies` porque sirven para verificar el
proyecto, no para atender solicitudes en producción. Una instalación con
`--omit=dev` o con `NODE_ENV=production` sin inclusión explícita puede omitirlas.
Si aparece «mocha no se reconoce» o «mocha: not found», comprobar que se está en
la raíz con `package.json`, revisar `node --version`, `npm config get omit` y
`npm ls mocha chai supertest --depth=0`, y ejecutar `npm ci --include=dev`.
Este comando incluye las herramientas aun cuando el entorno de instalación sea
`production`; después ejecutar las pruebas con sus scripts, que preparan el
entorno `test`. Los scripts resuelven Mocha desde `node_modules/.bin`.
`npm ci` reinstala conforme al lockfile; `npm install` también está admitido,
pero para reproducir la revisión se recomienda `npm ci --include=dev`.

## Probar con Postman o Thunder Client

URL base: `http://localhost:3000` (ajustar si cambia PORT).
Para POST, elegir Body → raw → JSON y `Content-Type: application/json`.

| Método | Ruta | Resultado |
| --- | --- | --- |
| GET | `/health` | 200, status, environment, uptime y timestamp; ver Health del Módulo 8. |
| GET | `/api/products` | 200, página de productos |
| POST | `/api/products` | 201, producto guardado |
| GET | `/api/users` | 200, página de usuarios |
| POST | `/api/users` | 201, usuario guardado |
| GET | `/api/orders` | 200, página de pedidos, posiblemente vacía |
| POST | `/api/orders` | 201, pedido guardado |
| GET | `/api/orders/:id` | 200, pedido encontrado |

Producto de ejemplo:

```json
{
  "name": "Caja mediana",
  "description": "Caja para envíos",
  "price": 1500,
  "stock": 20,
  "status": "available"
}
```

Usuario de ejemplo:

```json
{
  "name": "Ana Pérez",
  "email": "ana@example.com",
  "role": "user"
}
```

Después de cada POST, ejecutar el GET correspondiente para comprobar la persistencia.
Los documentos incluyen `_id` y `__v` generados por Mongoose.

Product requiere `name` y `price`; `price` no puede ser negativo, `stock` debe ser
un entero no negativo. Valores por defecto: `description: ""`, `stock: 0`, `status: "available"`.
User requiere `name` y un `email` con formato básico válido; `role` vale `user` por
defecto y admite `admin`, `user` o `courier`. No hay autenticación ni permisos asociados.
El email se guarda sin espacios en los extremos y en minúsculas; debe ser único.
Repetir el POST del mismo email, incluso variando mayúsculas o espacios externos,
devuelve 409.

Enviar un producto sin `name` o con precio negativo, o un usuario sin `email`,
devuelve 400. Un fallo de base de datos devuelve 500 con un mensaje genérico.

## Pedidos (Orders)

`POST /api/orders` requiere un body objeto con `userId` y `destinationAddress`.
`userId` debe ser String hexadecimal de 24 caracteres y referenciar un usuario
existente con `USER_ROLES.USER` (`user`). ADMIN y COURIER no pueden ser el usuario
referenciado por este endpoint. La dirección debe ser String y conservar contenido
después de `trim`. Los campos adicionales se ignoran.

`status` es opcional y admite `pending`, `in_progress` o `delivered`;
`priority` admite `low`, `normal` o `high`. Sus defaults son `pending` y `normal`
solo cuando se omiten; `null`, strings vacíos y valores ajenos a las constantes
se rechazan. El endpoint permite cualquiera de los valores válidos al crear.

Body mínimo (el ID es ilustrativo; reemplazalo por un usuario USER existente):

```json
{
  "userId": "507f1f77bcf86cd799439012",
  "destinationAddress": "Calle de prueba 123"
}
```

Respuesta HTTP 201 ilustrativa:

```json
{
  "_id": "507f1f77bcf86cd799439031",
  "userId": "507f1f77bcf86cd799439012",
  "destinationAddress": "Calle de prueba 123",
  "status": "pending",
  "priority": "normal",
  "__v": 0
}
```

`GET /api/orders` devuelve una página ordenada por `_id` ascendente; si no hay
registros, devuelve `data: []` y `pagination.totalPages: 0`. `GET /api/orders/:id` devuelve un documento. Las referencias se
representan como IDs, sin expandir los datos personales del usuario.

Los datos inválidos devuelven 400; un usuario referenciado inexistente o un pedido
inexistente devuelven 404 con códigos diferentes. Un ID mal formado en la ruta
devuelve 400 antes de consultar la base. Los fallos inesperados devuelven 500.
El parser también aplica `INVALID_JSON` (incluido JSON `null`) y el límite de 100 KB.

Orders conserva GET/POST y consulta individual, sin PATCH propio. La actualización
operativa se realiza mediante `/api/shipments` sobre Delivery, con transiciones y
sincronización transaccional de Order. Crear un pedido no crea un envío. Se conserva
el contrato de creación con estados avanzados, pero únicamente un pedido pending
puede iniciar el flujo nuevo; no se reparan pedidos históricos automáticamente.

Para probar manualmente en una base de prueba con MongoDB conectado, los siguientes
comandos insertan un pedido. Usá el ID de un usuario USER existente.

```powershell
$base = 'http://localhost:3000'
$userId = '507f1f77bcf86cd799439012' # Reemplazar por un ID existente
$pedido = Invoke-RestMethod -Method Post -Uri "$base/api/orders" -ContentType 'application/json' -Body (@{ userId = $userId; destinationAddress = 'Calle de prueba 123' } | ConvertTo-Json)
Invoke-RestMethod -Uri "$base/api/orders"
Invoke-RestMethod -Uri "$base/api/orders/$($pedido._id)"
```

```sh
base='http://localhost:3000'
userId='507f1f77bcf86cd799439012' # Reemplazar por un ID existente
curl -i "$base/api/orders" -H 'Content-Type: application/json' --data "{\"userId\":\"$userId\",\"destinationAddress\":\"Calle de prueba 123\"}"
curl -i "$base/api/orders"
# Reemplazar por el _id devuelto en el POST
orderId='507f1f77bcf86cd799439031'
curl -i "$base/api/orders/$orderId"
```

## Paginación de listados — Módulo 8

Los cinco GET `/api/products`, `/api/users`, `/api/orders`,
`/api/users/:id/documents` y `/api/orders/:id/receipts` ahora devuelven
`{ data, pagination }`. Es un cambio autorizado respecto de los arrays directos
usados en módulos anteriores: los consumidores deben leer `respuesta.data`.
Los POST, la consulta individual de Orders, la descarga y los mocks conservan
sus contratos. Los GET de mocks siguen usando `qty`, sin paginación de MongoDB.

| Parámetro | Predeterminado | Restricción |
| --- | --- | --- |
| `page` | 1 | Entero positivo y seguro. Máximo absoluto 10001, sujeto al desplazamiento. |
| `limit` | 10 | Entero positivo entre 1 y 100. |
| Desplazamiento calculado | 0 | `(page - 1) * limit` no mayor a 10000. |

Se rechazan valores vacíos, negativos, cero, decimales, texto, notación
exponencial, espacios, parámetros repetidos, arrays, objetos y números inseguros.
Las reglas están centralizadas en `src/utils/pagination.js`. El error público
es HTTP 400 `INVALID_PAGINATION`, sin copiar los parámetros recibidos.

Ejemplo para `GET /api/products?page=1&limit=2` con un único producto:

```json
{
  "data": [
    { "_id": "507f1f77bcf86cd799439011", "name": "Caja", "description": "", "price": 1500, "stock": 20, "status": "available", "__v": 0 }
  ],
  "pagination": { "page": 1, "limit": 2, "total": 1, "totalPages": 1 }
}
```

Una colección vacía devuelve HTTP 200 con
`{"data":[],"pagination":{"page":1,"limit":10,"total":0,"totalPages":0}}`.
Una página válida más allá del último registro también devuelve `data: []`,
conservando el total y la página solicitada. Para documentos/comprobantes se
comprueba primero la entidad: si no existe continúa devolviendo HTTP 404
`FILE_ENTITY_NOT_FOUND`.

```powershell
$base = 'http://localhost:3000'
Invoke-RestMethod "$base/api/products?page=2&limit=5"
curl.exe -i "$base/api/users?page=1&limit=10"
curl.exe -i "$base/api/orders?page=2&limit=10"
# Sustituir por IDs de entidades existentes:
curl.exe -i "$base/api/users/$userId/documents?page=1&limit=5"
curl.exe -i "$base/api/orders/$orderId/receipts?page=1&limit=5"
# HTTP 400 INVALID_PAGINATION:
curl.exe -i "$base/api/products?limit=101"
```

En Linux/macOS los mismos ejemplos funcionan con `curl` en lugar de `curl.exe`.
Los repositories ejecutan `find(filter).sort({ _id: 1 }).skip(skip).limit(limit)`
y `countDocuments(filter)`, sin traer toda la colección para recortarla en
JavaScript. En archivos ambas consultas usan `ownerModel` y `ownerId`; el índice
declarado se amplía a `{ ownerModel: 1, ownerId: 1, _id: 1 }`, que también cubre
las búsquedas por su prefijo. Esta etapa no ejecuta migraciones ni elimina
índices en Atlas. Un índice anterior ya instalado puede seguir existiendo hasta
una revisión administrativa; no se usa `syncIndexes()` automáticamente.

Products mantiene `lean()` y normaliza solo los estados de la página. Los
listados de Users, Orders y UploadedFiles ahora también usan `lean()`. No se cambia
indiscriminadamente la lectura individual ni las escrituras que usan documentos.
Los services preservan explícitamente los defaults de lectura anteriores cuando
un campo está ausente (`undefined`): role=user, status=pending, priority=normal y
uploadedAt con fecha de lectura. Se conserva null, ObjectId, _id, __v y fechas
existentes. No se hidratan de nuevo las páginas ni se modifican documentos.
Un uploadedAt histórico ausente recibía ya una fecha al hidratar: se conserva esa
compatibilidad, pero **no representa la fecha real de carga** ni repara el dato.
Los datos históricos inválidos y cualquier migración requieren revisión aparte. El orden por `_id` es estable con datos sin
cambios, pero las inserciones/eliminaciones entre solicitudes pueden desplazar
resultados. `skip` sigue teniendo costo creciente: el tope de 10000 es una
medida preventiva, no un benchmark. El conteo exacto también tiene costo; las
dos consultas no constituyen un snapshot transaccional. Para volúmenes mayores
convendría evaluar paginación por cursor en otra etapa.

Se conservan JSON de 100 KB, archivos de 5 MiB, un archivo/un campo/dos partes
multipart, validación MIME/extensión/firma y descarga por bloques. No se agregan
lecturas completas de archivos, consultas por cada registro ni logs por documento.

La cobertura de paginación está en `test/pagination.test.js` y
`tests/pagination/pagination.test.js`; verifica contenido, metadata, validación,
consultas acotadas y aislamiento. Forma parte de las 628 pruebas anteriores, conservadas en la suite actual.

## Constantes y compatibilidad de estados

`src/constants/index.js` exporta cinco objetos de dominio y cuatro objetos de
archivos inmutables mediante `Object.freeze`. Los de dominio son:

| Constante | Valor |
| --- | --- |
| `PRODUCT_STATUS.AVAILABLE` | `available` |
| `PRODUCT_STATUS.OUT_OF_STOCK` | `out_of_stock` |
| `USER_ROLES.ADMIN` | `admin` |
| `USER_ROLES.USER` | `user` |
| `USER_ROLES.COURIER` | `courier` |
| `ORDER_STATUS.PENDING` | `pending` |
| `ORDER_STATUS.IN_PROGRESS` | `in_progress` |
| `ORDER_STATUS.DELIVERED` | `delivered` |
| `DELIVERY_STATUS.ASSIGNED` | `assigned` |
| `DELIVERY_STATUS.IN_TRANSIT` | `in_transit` |
| `DELIVERY_STATUS.DELIVERED` | `delivered` |
| `ORDER_PRIORITY.LOW` | `low` |
| `ORDER_PRIORITY.NORMAL` | `normal` |
| `ORDER_PRIORITY.HIGH` | `high` |

Los modelos y services usan estas constantes para valores predeterminados y validaciones.
Los estados o roles no permitidos, incluidos `null` y strings vacíos, devuelven 400.

El GET de Products devuelve siempre estados String: `true` se representa como
`available` y `false` como `out_of_stock`. El repository usa `lean()` para conservar
los tipos almacenados y el service convierte copias en memoria, sin guardar cambios.
Temporalmente el POST también admite booleanos, pero los convierte antes de guardar:
todos los productos nuevos tienen `status` String. Si se omite, vale `available`.
No se deduce automáticamente el estado a partir de `stock`.

No se ejecuta una migración ni se modifican documentos previos. Un estado histórico
fuera de los booleanos y strings admitidos requiere revisión manual; no se corrige
silenciosamente (GET responde 500). Los roles históricos tampoco se migran.

`npm test` incluye, dentro de regresión, pruebas de configuración y sin base de datos para
la inmutabilidad de constantes, estados heredados, enums de modelos y validación
del service. Las pruebas automatizadas no modifican Atlas ni el `.env` real.

## Vistas previas de mocks

Disponibles solo en development y test. En production devuelven 404
ROUTE_NOT_FOUND sin ejecutar la generación.

Cada GET genera datos en memoria sin guardarlos en MongoDB. Devuelve HTTP 200 y
admite `qty` como entero entre 0 y 100 (10 por defecto). Cero devuelve listas
vacías. Un valor inválido o repetido devuelve HTTP 400.

| Ejemplo | Listas en la respuesta |
| --- | --- |
| GET `/api/mocks/users?qty=2` | `users` |
| GET `/api/mocks/couriers?qty=2` | `couriers` |
| GET `/api/mocks/orders?qty=2` | `orders`, `users` |
| GET `/api/mocks/deliveries?qty=2` | `deliveries`, `orders`, `users`, `couriers` |

Cada llamada genera un lote independiente. En la misma respuesta, el `userId`
del pedido apunta al `_id` de un usuario con rol `user`. El `orderId` de la
entrega apunta al `_id` del pedido y su `courierId` al `_id` de un usuario con
rol `courier`. Una entrega asignada o en tránsito se vincula a un pedido en
curso. Una entrega completada se vincula a un pedido entregado.

Ejemplo completo de HTTP 200 para `GET /api/mocks/deliveries?qty=1`. Los IDs y
correos cambian entre llamadas.

```json
{
  "deliveries": [
    {
      "_id": "187e54ad6dd2127246e6b78b",
      "orderId": "f92e7bf10f417ecd74041ed6",
      "courierId": "d72f4a81677b6a70a5f6333a",
      "status": "assigned"
    }
  ],
  "orders": [
    {
      "_id": "f92e7bf10f417ecd74041ed6",
      "userId": "1695bde34b1044f1aab65cd3",
      "status": "in_progress",
      "priority": "normal",
      "destinationAddress": "Calle de prueba 1"
    }
  ],
  "users": [
    {
      "_id": "1695bde34b1044f1aab65cd3",
      "name": "Usuario de prueba 1",
      "email": "user.81ad7166-4578-4b74-82b5-8988347dc9db.1@example.com",
      "role": "user"
    }
  ],
  "couriers": [
    {
      "_id": "d72f4a81677b6a70a5f6333a",
      "name": "Repartidor de prueba 1",
      "email": "courier.91b6b66b-d666-40f2-91f0-f3d5571be8f7.1@example.com",
      "role": "courier"
    }
  ]
}
```

## Cargar un lote de prueba

Disponible solo en development y test; en production devuelve 404
ROUTE_NOT_FOUND. Usar exclusivamente una base de prueba con transacciones.

`POST /api/mocks/seed` inserta documentos en MongoDB. Por ejemplo,
`POST /api/mocks/seed?qty=10` inserta **10 usuarios, 10 repartidores, 10 pedidos
y 10 entregas**. El total es cuatro veces `qty`, por lo que el máximo es
`qty=25` (100 documentos en el lote) y el mínimo es `qty=1`.

Como alternativa, enviá `POST /api/mocks/seed` con `Content-Type: application/json`
y cantidades explícitas:

```json
{"users":2,"couriers":2,"orders":3,"deliveries":3}
```

Los campos omitidos cuentan como cero. El total debe ser de 1 a 100 documentos,
con cantidades enteras no negativas. Los pedidos requieren al menos un usuario.
Las entregas requieren al menos un repartidor y un pedido distinto por entrega.
Los usuarios y repartidores se asignan en rotación dentro del mismo lote.
Combinar `qty` en la URL con un body que incluya cantidades devuelve HTTP 400.

Una respuesta **201** incluye `batchId`, `counts` e `ids`. Los dos últimos
agrupan cantidades e IDs por `users`, `couriers`, `orders` y `deliveries`.
Cada solicitud exitosa crea un lote nuevo. Los correos usan el UUID del lote,
y todas las referencias apuntan a documentos insertados por esa solicitud.

Ejemplo completo de HTTP 201 para `POST /api/mocks/seed?qty=1`.

```json
{
  "batchId": "b984a582-156e-4fa7-a679-12e6149558bc",
  "counts": {
    "users": 1,
    "couriers": 1,
    "orders": 1,
    "deliveries": 1
  },
  "ids": {
    "users": ["6aebc0251c086be69f9d987c"],
    "couriers": ["6aebc0261c086be69f9d987d"],
    "orders": ["6aebc0261c086be69f9d987e"],
    "deliveries": ["6aebc0261c086be69f9d987f"]
  }
}
```

El seed requiere MongoDB Atlas o un replica set con soporte transaccional.
Usa una sola transacción para todo el lote. Un fallo de inserción revierte
el lote completo. Las entradas inválidas
devuelven **400**, una conexión no disponible o sin soporte transaccional **503**
y un fallo inesperado **500**. Los GET de vistas previas funcionan independientemente.

### Probar los mocks en local

Seguí los pasos de [Ejecutar](#ejecutar), con NODE_ENV=development, y usá el
puerto de `PORT` (3000 en los ejemplos). Para las vistas previas alcanza con que el servidor esté escuchando.
Para ejecutar el seed, apuntá la configuración a una base de prueba con soporte
de transacciones y esperá a que el servidor confirme la conexión.

```powershell
curl.exe "http://localhost:3000/api/mocks/users?qty=2"
curl.exe "http://localhost:3000/api/mocks/couriers?qty=2"
curl.exe "http://localhost:3000/api/mocks/orders?qty=2"
curl.exe "http://localhost:3000/api/mocks/deliveries?qty=1"
curl.exe -X POST "http://localhost:3000/api/mocks/seed?qty=1"
```

En Linux/macOS, usá los mismos comandos reemplazando `curl.exe` por `curl`.

También podés enviar esas solicitudes desde Postman o Thunder Client. Para probar
el formato con body, usá POST sin `qty` y pegá el ejemplo de cantidades como JSON.

## Respuestas de error

El middleware global usa el catálogo de `src/errors/error.catalog.js`. El status
viaja en la respuesta HTTP. En el JSON, `error.code` identifica el error de forma
estable y `error.message` contiene el mensaje público. Algunas validaciones
incluyen `error.details.fields` con nombres de campos permitidos.

```json
{
  "success": false,
  "error": {
    "code": "PRODUCT_VALIDATION_FAILED",
    "message": "Revisá los campos del producto.",
    "details": { "fields": ["price"] }
  }
}
```

| Código | HTTP | Situación |
| --- | --- | --- |
| `DATABASE_UNAVAILABLE` | 503 | Health en production con readyState distinto de 1; recuperación automática al reconectar. |
| `INVALID_PAGINATION` | 400 | page/limit inválidos o desplazamiento mayor a 10000 en los seis listados paginados. |
| `INVALID_JSON` | 400 | El parser rechaza el cuerpo como JSON. |
| `PAYLOAD_TOO_LARGE` | 413 | El cuerpo JSON supera el límite de 100 KB de `express.json()`. |
| `ROUTE_NOT_FOUND` | 404 | Ninguna ruta responde al método y la URL solicitados. |
| `PRODUCT_VALIDATION_FAILED` | 400 | El cuerpo o los campos del producto son inválidos. |
| `PRODUCT_INVALID_STATUS` | 400 | El estado enviado al crear un producto es inválido. |
| `USER_VALIDATION_FAILED` | 400 | El cuerpo o los campos del usuario son inválidos. |
| `USER_INVALID_ROLE` | 400 | El rol enviado al crear un usuario es inválido. |
| `USER_EMAIL_ALREADY_EXISTS` | 409 | El correo ya existe o se produce una colisión con el índice de email al guardar. |
| `ORDER_VALIDATION_FAILED` | 400 | Body inválido, userId mal formado o dirección inválida. Puede incluir campos seguros. |
| `ORDER_INVALID_ID` | 400 | El ID del pedido en la ruta no es hexadecimal de 24 caracteres. |
| `ORDER_INVALID_STATUS` | 400 | Estado inválido al crear un pedido. |
| `ORDER_INVALID_PRIORITY` | 400 | Prioridad inválida al crear un pedido. |
| `ORDER_INVALID_USER_ROLE` | 400 | El usuario referenciado no tiene rol USER. |
| `ORDER_USER_NOT_FOUND` | 404 | El usuario referenciado no existe. |
| `ORDER_NOT_FOUND` | 404 | El ID tiene formato válido pero el pedido no existe. |
| `MOCK_INVALID_QTY` | 400 | `qty` es inválido, está repetido o queda fuera del rango del endpoint. |
| `MOCK_INVALID_SEED_REQUEST` | 400 | El body o las cantidades del seed son inválidos, o se combinan cantidades del body con `qty`. |
| `MOCK_INVALID_SEED_RELATIONS` | 400 | Faltan usuarios para los pedidos o faltan pedidos distintos o repartidores para las entregas. |
| `MOCK_SEED_UNAVAILABLE` | 503 | MongoDB no está disponible para el seed o rechaza la operación transaccional por falta de soporte. |
| `INTERNAL_ERROR` | 500 | Fallo inesperado. El mensaje público es genérico. |
| `FILE_REQUIRED` | 400 | Falta el archivo obligatorio. |
| `FILE_INVALID_TYPE` | 415 | MIME, extensión o firma básica no permitidos o incoherentes. |
| `FILE_TOO_LARGE` | 413 | Archivo de más de 5 MiB. |
| `FILE_INVALID_FIELD` | 400 | Campo de archivo incorrecto o segundo archivo. |
| `FILE_INVALID_DOCUMENT_TYPE` | 400 | Tipo documental ausente, inválido o incompatible. |
| `FILE_INVALID_ENTITY_ID` | 400 | ID de entidad mal formado. |
| `FILE_ENTITY_NOT_FOUND` | 404 | No existe el usuario o pedido indicado. |
| `FILE_INVALID_REQUEST` | 400 | Formato de carga incorrecto, campos desconocidos o repetidos, o límites de campos/partes excedidos. |
| `FILE_STORAGE_FAILED` | 500 | No se pudo almacenar el archivo. |
| `FILE_METADATA_PERSISTENCE_FAILED` | 500 | No se pudieron guardar los metadatos. |
| `FILE_INVALID_ID` | 400 | El identificador de los metadatos del archivo no es un ObjectId válido. |
| `FILE_NOT_FOUND` | 404 | No existen los metadatos o el contenido físico del archivo. |
| `SHIPMENT_INVALID_ID` | 400 | ObjectId del envío inválido. |
| `SHIPMENT_NOT_FOUND` | 404 | Envío inexistente. |
| `SHIPMENT_INVALID_REQUEST` | 400 | Body vacío, IDs mal formados, propiedades desconocidas o internas. |
| `SHIPMENT_ORDER_NOT_ELIGIBLE` | 409 | Pedido fuera de pending. |
| `SHIPMENT_COURIER_NOT_FOUND` | 404 | Repartidor inexistente. |
| `SHIPMENT_INVALID_COURIER_ROLE` | 400 | El usuario no tiene rol COURIER. |
| `SHIPMENT_ALREADY_EXISTS` | 409 | Envío duplicado para un pedido, incluida colisión de índice. |
| `SHIPMENT_INVALID_STATUS` | 400 | Estado fuera del enum. |
| `SHIPMENT_INVALID_TRANSITION` | 409 | Salto, retroceso o modificación de un envío finalizado. |
| `SHIPMENT_REASSIGNMENT_NOT_ALLOWED` | 409 | Cambio de repartidor fuera de assigned. |
| `SHIPMENT_DELETE_NOT_ALLOWED` | 409 | Eliminación fuera de assigned. |
| `SHIPMENT_CONFLICT` | 409 | Conflicto concurrente o escritura condicional no satisfecha. |
| `SHIPMENT_INCONSISTENT_REFERENCES` | 409 | Estados o referencias asociados inconsistentes. |
| `SHIPMENT_UNAVAILABLE` | 503 | Conexión o soporte transaccional no disponible, o índice único no inicializable. |

El ejemplo anterior corresponde a HTTP 400 al enviar un producto con `price`
inválido. Estos son otros cuerpos completos que devuelve la API.

| Caso | HTTP | JSON |
| --- | --- | --- |
| Correo duplicado | 409 | `{"success":false,"error":{"code":"USER_EMAIL_ALREADY_EXISTS","message":"Ya existe un usuario con ese correo electrónico."}}` |
| Cantidad inválida en mocks | 400 | `{"success":false,"error":{"code":"MOCK_INVALID_QTY","message":"Revisá el rango de qty para esta operación."}}` |
| Seed con relaciones inválidas | 400 | `{"success":false,"error":{"code":"MOCK_INVALID_SEED_RELATIONS","message":"El lote no cumple las dependencias entre entidades."}}` |
| MongoDB no disponible para el seed | 503 | `{"success":false,"error":{"code":"MOCK_SEED_UNAVAILABLE","message":"El seed requiere una conexión MongoDB con soporte para transacciones."}}` |
| Ruta inexistente | 404 | `{"success":false,"error":{"code":"ROUTE_NOT_FOUND","message":"La ruta solicitada no existe."}}` |
| Fallo inesperado | 500 | `{"success":false,"error":{"code":"INTERNAL_ERROR","message":"Error interno del servidor."}}` |
| Cuerpo JSON mayor a 100 KB | 413 | `{"success":false,"error":{"code":"PAYLOAD_TOO_LARGE","message":"El cuerpo de la solicitud supera el tamaño permitido."}}` |

### Probar los errores

Con el servidor en ejecución, ajustá el puerto si corresponde. Para el 409,
usá un correo ya registrado en tu base de prueba. Para el 503, ejecutá el comando
indicado contra una instancia de ShipNow en development que esté escuchando con MongoDB desconectado.
En production el arranque exige conexión inicial y el seed está deshabilitado.
El caso 500 usa una prueba automatizada que simula un fallo de persistencia.

**PowerShell**

```powershell
$base = 'http://localhost:3000'
$email = 'ana@example.com' # Reemplazalo por un correo existente en tu base de prueba
'{"name":"Caja","price":"invalido"}' | curl.exe -i "$base/api/products" -H 'Content-Type: application/json' --data-binary '@-'
@{ name = 'Ana'; email = $email } | ConvertTo-Json -Compress | curl.exe -i "$base/api/users" -H 'Content-Type: application/json' --data-binary '@-'
curl.exe -i "$base/api/mocks/users?qty=-1"
'{"orders":1}' | curl.exe -i "$base/api/mocks/seed" -H 'Content-Type: application/json' --data-binary '@-'
curl.exe -i -X POST "$base/api/mocks/seed?qty=1" # Ejecutar con MongoDB desconectado
curl.exe -i "$base/api/no-existe"
node --import ./test-support/setup.js --test --test-name-pattern 'Products propaga errores de escritura' test/*.test.js
```

**Linux/macOS**

```sh
base='http://localhost:3000'
curl -i "$base/api/products" -H 'Content-Type: application/json' --data '{"name":"Caja","price":"invalido"}'
# Reemplazá ana@example.com por un correo existente en tu base de prueba
curl -i "$base/api/users" -H 'Content-Type: application/json' --data '{"name":"Ana","email":"ana@example.com"}'
curl -i "$base/api/mocks/users?qty=-1"
curl -i "$base/api/mocks/seed" -H 'Content-Type: application/json' --data '{"orders":1}'
curl -i -X POST "$base/api/mocks/seed?qty=1" # Ejecutar con MongoDB desconectado
curl -i "$base/api/no-existe"
node --import ./test-support/setup.js --test --test-name-pattern 'Products propaga errores de escritura' test/*.test.js
```

## Logging y monitoreo básico

ShipNow usa `winston` y `winston-daily-rotate-file`. La instancia compartida está
en `src/config/logger.js`, consume `config.nodeEnv` y `config.logLevel` de `src/config/index.js` y se
importa en servidor, middlewares, services y controller de demostración.
`createAppLogger` permite crear instancias aisladas para pruebas.

| Nivel | Prioridad | Propósito |
| --- | --- | --- |
| `fatal` | 0 | Fallo del servidor HTTP o de conexión inicial en production. El endpoint de demostración también emite un evento identificado como prueba. |
| `error` | 1 | Error inesperado o fallo de conexión inicial a MongoDB mientras el servidor sigue disponible parcialmente. |
| `warning` | 2 | Error conocido de validación, conflicto, ruta inexistente o indisponibilidad temporal del seed. |
| `info` | 3 | Arranque, conexión establecida, creación de producto o usuario e inicio y confirmación del seed. |
| `http` | 4 | Resumen de una solicitud completada. |
| `debug` | 5 | Cantidades de resultados de listados y generación de vistas previas. |

Un número menor representa mayor severidad. `LOG_LEVELS` está congelado mediante
`Object.freeze` y define exactamente estos seis niveles, incluido `warning`.

| Entorno | Consola | Archivos |
| --- | --- | --- |
| `development` | Seis niveles por defecto, timestamp, nivel y mensaje legibles, con colores; configurable con LOG_LEVEL. | error.log: error/fatal; combined.log: según LOG_LEVEL. JSON en ambos. |
| `production` | Sin transporte normal de consola. Solo emergencias mínimas si logging no funciona. | error.log: error/fatal; combined.log: hasta info por defecto, configurable con LOG_LEVEL. JSON en ambos. |
| `test` | Instancia predeterminada silenciosa. | Sin transporte de archivos por defecto. Las pruebas usan carpetas temporales y transportes aislados. |

### Archivos, rotación y protección de datos

Los archivos activos son `logs/error.log` y `logs/combined.log`, dentro de la raíz
del proyecto. Son enlaces duros a los archivos regulares rotativos: históricos
`errors-YYYY-MM-DD.log[.N]` y `combined-YYYY-MM-DD.log[.N]`, con auditorías separadas
`error-audit.json` y `combined-audit.json`. No se usan symlinks ni privilegios de administrador. Cada línea contiene JSON válido con `timestamp`, `level` y `message`,
y opcionalmente `diagnostic` en eventos `error` y `fatal`.

```json
{"timestamp":"2026-11-13T12:00:00.000Z","level":"error","message":"MONGODB_CONNECTION_FAILED"}
```

Cada transporte tiene `datePattern: 'YYYY-MM-DD'`, `maxSize: '10m'` (10 MB) y
`maxFiles: '14d'` (14 días). Rota automáticamente al cambiar el día o superar el
tamaño. El cambio se comprueba al escribir un evento, por lo que el archivo puede
superar el umbral en el tamaño de un registro. Durante la rotación se aplica la
retención mediante el archivo de auditoría que mantiene el transporte.
El mecanismo trabaja con los archivos generados, sin intervención manual.

El umbral `error` y un filtro explícito admiten exclusivamente `error` y `fatal`
en error.log, independientemente de LOG_LEVEL. combined.log utiliza LOG_LEVEL y
también incluye error/fatal cuando corresponde a ese umbral. Consola solo en development. `.gitignore` excluye toda la carpeta `logs/`, incluidos
archivos rotados y archivos de auditoría.

La aplicación usa mensajes fijos y cantidades controladas. El formato descarta
metadatos arbitrarios, documentos, cuerpos y objetos Error crudos. Para conservar
diagnósticos privados se usa `diagnosticMetadata(error)` de
`src/config/error-diagnostic.js`: selecciona tipo, mensaje saneado, stack y causas
Error (incluida `AppError.cause`), sin serializar otras propiedades. Solo los
diagnósticos producidos por ese helper se aceptan en `error` y `fatal`.
Las rutas propias del stack se expresan como `<app>/...` con línea y columna;
las rutas externas absolutas se omiten. El arranque, el middleware global y los
fallos de limpieza o streaming conservan así el origen sin enviarlo al cliente.

Ejemplo ficticio de registro privado (el mensaje HTTP sigue siendo genérico):

```json
{"timestamp":"2026-11-23T12:00:00.000Z","level":"error","message":"HTTP_ERROR code=INTERNAL_ERROR status=500","diagnostic":{"name":"Error","message":"Fallo al confirmar la escritura","stack":"Error: Fallo al confirmar la escritura\n    at guardar (<app>/src/repositories/example.repository.js:10:5)"}}
```

El helper limita cada mensaje a 512 caracteres, cada stack a 4096 y 12 frames,
con profundidad de causas de 3 niveles, hasta 5 nodos y 12000 caracteres de
texto diagnóstico. Redacta URI, correos, tokens y credenciales reconocibles,
valores entre comillas y rutas; omite mensajes que aparenten documentos,
validaciones con datos o nombres de archivos personales. No copia consultas,
cuerpos, documentos ni contenido binario. Los niveles inferiores no conservan
diagnósticos. En desarrollo se muestran legibles junto al evento; en producción
se usa JSON. Estos registros requieren acceso privado al sistema de archivos:
no forman parte de las respuestas HTTP ni se sirven desde Express.

La sanitización no identifica cualquier secreto arbitrario dentro de texto libre;
los puntos de logging deben seguir evitando entrada personal sin etiquetas.
Ante fallos de transporte se emite una
advertencia fija a stderr una sola vez por instancia, fuera de Winston para
evitar recursión.

### Eventos de la aplicación

| Origen | Evento y nivel |
| --- | --- |
| Arranque | `SERVER_LISTENING` en `info`. |
| MongoDB | `MONGODB_CONNECTED` y `MONGODB_RECONNECTED` en info; desconexión inesperada en warning y cierre en info. Fallo inicial en error en development/test y fatal en production. |
| Servidor HTTP | `SERVER_LISTEN_FAILED` en `fatal`, con código de salida 1. |
| Middleware global | `HTTP_ERROR code=... status=...` en `error` para HTTP 500, incluidos los fallos conocidos de archivos; `warning` para los demás errores actuales, incluido 503 del seed. |
| Solicitudes | Un `HTTP_REQUEST method=... route=... status=... durationMs=...` en http al finalizar la respuesta; se omiten sondeos de health. |
| Products | `PRODUCT_CREATED` en `info`, `PRODUCTS_LISTED count=...` en `debug`. |
| Users | `USER_CREATED` en `info`, `USERS_LISTED count=...` en `debug`. |
| Orders | `ORDER_CREATED` en info después de persistir. |
| Shipments | SHIPMENT_CREATED, SHIPMENT_REASSIGNED, SHIPMENT_STATUS_CHANGED y SHIPMENT_DELETED en info después del commit. |
| Cierre | SERVER_SHUTDOWN_STARTED y SERVER_STOPPED en info. |
| Descarga | FILE_DOWNLOAD_COMPLETED en info tras finalizar la respuesta binaria exitosa. |
| GET de mocks | `MOCK_PREVIEW entity=... qty=...` en `debug`, una vez por vista previa solicitada. |
| Seed | `MOCK_SEED_STARTED users=... couriers=... orders=... deliveries=...` en `info`, tras validar las cantidades. |
| Seed confirmado | `MOCK_SEED_COMPLETED users=... couriers=... orders=... deliveries=...` en `info`, después del commit. |
| Archivos asociados | `FILE_UPLOAD_COMPLETED entity=... documentType=... size=...` en `info`, después de confirmar los metadatos. |
| Consulta de archivos | `FILES_LISTED entity=... count=...` en `debug`. |
| Fallo de limpieza | `FILE_CLEANUP_FAILED` en `error`, con diagnóstico privado saneado. |

Los services de Products, Users y mocks registran los éxitos descritos en la tabla.
Orders registra ORDER_CREATED después de persistir. Shipments registra sus cuatro
eventos de negocio después del commit; descargas registran FILE_DOWNLOAD_COMPLETED
solo cuando el stream terminó y la respuesta 200 se completó.
El middleware global registra la clasificación de
los errores y mantiene el formato HTTP del Módulo 3, con `success: false` y
`error.code`/`error.message`. Una operación fallida no anuncia éxito.
El evento del seed confirmado se emite fuera del callback transaccional para
evitar duplicaciones durante reintentos. La disponibilidad del seed sigue
requiriendo MongoDB con soporte transaccional.

Los resúmenes HTTP contienen únicamente método, plantilla de ruta, status y
duración. Para rutas inexistentes o solicitudes rechazadas por el parser antes
de resolver una ruta, usan `UNMATCHED_ROUTE`. Se conservan etiquetas estáticas de
los prefijos conocidos. Al agregar nuevos routers debe revisarse esa lista.
El resumen HTTP y la clasificación de error son eventos diferentes. Health
no genera un resumen por sondeo; su indisponibilidad mantiene la supresión de advertencias repetidas.

LOG_LEVEL ajusta combined.log y la consola de development. Para incluir resúmenes
HTTP en combined.log productivo se puede definir LOG_LEVEL=http; no habilita consola.
Los sondeos de la ruta health se omiten en los resúmenes periódicos. Se registra
una advertencia por caída, no stacks por cada sondeo; la recuperación de MongoDB
se registra mediante MONGODB_RECONNECTED. La respuesta HTTP de health no cambia.

### Demostración de los seis niveles

`GET /api/logger-test` se registra solamente en `development`. Devuelve HTTP 200
con el siguiente cuerpo y emite `LOGGER_DEMO_DEBUG`, `LOGGER_DEMO_HTTP`,
`LOGGER_DEMO_INFO`, `LOGGER_DEMO_WARNING`, `LOGGER_DEMO_ERROR` y `LOGGER_DEMO_FATAL`.
El fatal de demostración permite que el servidor siga atendiendo solicitudes.
Los eventos de demostración `error` y `fatal` se guardan en los archivos rotativos.
Además se registra el resumen HTTP normal de la solicitud.

```json
{"status":"ok"}
```

En `production` y `test`, la ruta responde HTTP 404 mediante el middleware global.

```json
{"success":false,"error":{"code":"ROUTE_NOT_FOUND","message":"La ruta solicitada no existe."}}
```

Para probar desde PowerShell, iniciá el servidor en una terminal y ejecutá las
solicitudes en otra. Ajustá el puerto si corresponde. La variable de entorno
del proceso tiene precedencia sobre `.env`.

```powershell
# Terminal del servidor
$env:NODE_ENV = 'development'
npm start
# Otra terminal
curl.exe -i 'http://localhost:3000/api/logger-test'
curl.exe -i 'http://localhost:3000/health'
```

En Linux/macOS se puede seleccionar el entorno para el proceso con este comando.

```sh
# Terminal del servidor
NODE_ENV=development npm start
# Otra terminal
curl -i 'http://localhost:3000/api/logger-test'
curl -i 'http://localhost:3000/health'
```

Para verificar el 404 de producción, detené el proceso y repetí el arranque usando
`production` en lugar de `development`. Lo mismo aplica a `test`, donde el logger
predeterminado será silencioso.

### Verificar niveles persistidos y ejecutar pruebas

Después de una llamada de demostración en desarrollo, los siguientes comandos
leen todos los archivos de errores, incluidos los rotados por tamaño. Los campos
de cada línea son `timestamp`, `level` y `message`; los eventos `error` y `fatal`
pueden incluir además `diagnostic` con información privada saneada.

```powershell
$records = @(Get-ChildItem './logs/errors-*.log*' | Get-Content | Where-Object { $_.Trim() } | ForEach-Object { $_ | ConvertFrom-Json })
$records | Group-Object level | Select-Object Name, Count
if (@($records | Where-Object { $_.level -notin @('error', 'fatal') }).Count -gt 0) { throw 'Nivel inesperado en archivos de errores' }
npm test
```

En Linux/macOS se usa Node.js para leer el JSON, sin herramientas adicionales.

```sh
node --input-type=module <<'JS'
import fs from 'node:fs';
const files = fs.readdirSync('logs').filter(name => /^errors-.*\.log(?:\.\d+)?$/.test(name));
const records = files.flatMap(name => fs.readFileSync('logs/' + name, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line)));
if (records.some(record => !['error', 'fatal'].includes(record.level))) throw new Error('Nivel inesperado');
console.log(records.map(({ level, message }) => ({ level, message })));
JS
npm test
```

La regresión y las funcionales simuladas cargan `test-support/setup.js` y fijan
un entorno de prueba aislado. Usá ese script también al seleccionar pruebas con
`node --import ./test-support/setup.js --test --test-name-pattern 'logger' test/*.test.js`.
Para Mocha se usa `npm run test:functional -- --grep 'Logger'`. La suite comprueba la ausencia de
archivos nuevos en la carpeta real `logs/` y cierra los transportes de pruebas.

Las pruebas de persistencia escriben JSON real en carpetas temporales. Las de
rotación generan más de 10 MB y simulan el reloj para verificar cambios de fecha
y la eliminación de archivos con más de 14 días, usando el transporte real.
Las carpetas temporales se eliminan al finalizar. Las pruebas HTTP de estas dos
suites simulan MongoDB y el transporte del endpoint de demostración para cubrir los tres
entornos sin escribir archivos en el repositorio.

## Módulo 5 · Documentación interactiva con Swagger/OpenAPI

OpenAPI describe los contratos HTTP de ShipNow como datos estructurados.
Swagger UI presenta esa descripción de forma interactiva para consultar schemas,
parámetros, cuerpos y respuestas, y enviar solicitudes a la API desde el navegador.
Se utiliza OpenAPI **3.0.3** con `swagger-ui-express`.

La configuración está en `src/config/swagger.js`, que obtiene la versión de
`package.json` y el puerto de `config.port`. Los schemas y respuestas reutilizables
se encuentran en `src/docs/schemas.js` y `src/docs/responses.js`. Las operaciones
están separadas en `src/docs/paths/products.js`, `users.js`, `orders.js`, `files.js`, `health.js`, `mocks.js`
y `logger.js`.

### Iniciar y abrir la documentación

Seguí la sección [Ejecutar](#ejecutar) para configurar las tres variables
obligatorias. Desde la raíz del proyecto, los siguientes comandos funcionan
tanto en PowerShell como en Linux/macOS.

```sh
npm ci --include=dev
npm start
```

Para trabajar con reinicio automático se puede usar `npm run dev` en lugar de
`npm start`. Abrí [http://localhost:3000/api/docs](http://localhost:3000/api/docs).
La interfaz puede redirigir a `/api/docs/` para servir sus recursos relativos.
Si `PORT` tiene otro valor, usá ese puerto también en la URL. El selector de
servidor de Swagger refleja el puerto configurado.

La documentación y sus recursos están habilitados en los tres entornos y no
ejecutan consultas a MongoDB. En development el servidor puede servirlos sin
conexión; en production el arranque exige primero una conexión inicial exitosa.
El catálogo incluye operaciones deshabilitadas según NODE_ENV: mocks y seed solo
en development/test; logger-test solo en development. Una operación documentada
puede devolver 404 ROUTE_NOT_FOUND por esta política.

Comprobación desde PowerShell, con el servidor en otra terminal.

```powershell
$base = 'http://localhost:3000'
curl.exe -i -L "$base/api/docs"
curl.exe -i "$base/health"
curl.exe -i "$base/api/mocks/deliveries?qty=1"
```

Comprobación equivalente desde Linux/macOS.

```sh
base='http://localhost:3000'
curl -i -L "$base/api/docs"
curl -i "$base/health"
curl -i "$base/api/mocks/deliveries?qty=1"
```

### Alcance documentado

La especificación contiene **25 operaciones** y **36 schemas reutilizables**.
Health documenta 200 y 503 DATABASE_UNAVAILABLE, sus diferencias por entorno y recuperación.

| Tag | Operaciones o representación |
| --- | --- |
| Products | GET y POST `/api/products`. |
| Users | GET y POST `/api/users`, GET y POST `/api/users/{id}/documents`, y vistas previas de usuarios y repartidores con el tag Mocks. |
| Orders | GET y POST `/api/orders`, GET `/api/orders/{id}`, GET y POST `/api/orders/{id}/receipts` y GET `/api/mocks/orders`, junto con Mocks. También participa en el seed. |
| Deliveries | Modelo persistido Delivery, utilizado por Shipments, mocks y seed. |
| Shipments | POST/GET `/api/shipments`, GET/PATCH/DELETE `/api/shipments/{id}` y GET `/api/shipments/{id}/tracking`. |
| Mocks | Cuatro GET de vistas previas y POST `/api/mocks/seed`. |
| Logger | GET `/api/logger-test`, herramienta de validación disponible solo en desarrollo. |
| Health | GET `/health`. |
| Users y Orders | GET `/api/files/{fileId}/download` recupera contenido asociado mediante su ID de metadatos. |

Orders incluye creación y consultas propias; OpenAPI representa `:id` como `{id}`.
Delivery es el modelo de los envíos públicos de `/api/shipments`, además de participar
en mocks y seed. No existe un recurso paralelo `/api/deliveries`.
El modelo actual tampoco incluye ítems de pedido, precios por línea, totales o
relaciones entre Order y Product. Esos conceptos quedan fuera de los schemas.
La API no tiene autenticación y la especificación no declara respuestas 401/403.

Los schemas distinguen entradas, documentos persistidos y objetos simulados.
Los documentos pueden incluir `__v` de Mongoose; los objetos mock omiten ese campo.
`ProductCreate.status` conserva la alternativa String/Boolean temporal mediante
`oneOf`, mientras que las respuestas de Products usan estados String.

### Consultar y probar desde Swagger UI

1. Expandí un tag y elegí una operación para ver sus parámetros, schemas y ejemplos.
2. Revisá las respuestas exitosas y las variantes de error antes de usar **Try it out**.
3. Completá los parámetros o el body aplicables y pulsá **Execute** para enviar la
   solicitud al servidor seleccionado. Este paso sí ejecuta la operación real.
4. Consultá el status HTTP y el JSON recibido en **Server response**.

Los cuatro GET de mocks generan lotes en memoria, sin guardar documentos. `qty`
es opcional, vale 10 por defecto y admite de 0 a 100. Los pedidos y entregas
incluyen las entidades relacionadas en la misma respuesta, con referencias
coherentes dentro de ese lote. Cada llamada crea una vista previa independiente.

**POST `/api/mocks/seed` INSERTA documentos reales en la base configurada.** La
interfaz no lo ejecuta al abrir la página. Usá una base de prueba al elegir
**Execute** para esa operación y verificá previamente el servidor seleccionado.

El seed admite dos formatos alternativos.

| Formato | Uso y límite |
| --- | --- |
| Query `?qty=10` | Crea 10 usuarios, 10 repartidores, 10 pedidos y 10 entregas. Rango de 1 a 25, con un total máximo de 100 documentos. Sin default. |
| Body JSON con cantidades | Por ejemplo `{"users":2,"couriers":2,"orders":3,"deliveries":3}`. Enteros no negativos, total entre 1 y 100. Campos omitidos equivalen a cero. |

El body rechaza campos desconocidos. Combinar `qty` con cantidades en un body
no vacío devuelve 400; `qty` junto con `{}` sí está permitido. En Swagger, elegí
el ejemplo `queryMode` con `{}` al usar `qty`, o quitá `qty` para utilizar el
ejemplo `explicitCounts`. Si se omiten ambos formatos, el lote se rechaza.

Los pedidos requieren al menos un usuario. Las entregas requieren repartidores
y un pedido diferente por entrega. El seed asigna las referencias a documentos
del mismo lote y usa una transacción de MongoDB, por lo que necesita Atlas o un
replica set compatible. La respuesta 201 incluye `batchId`, `counts` e `ids` tras
el commit. Las relaciones, la exclusión entre query y body y la suma total se
describen en OpenAPI y se validan en el service.

`/api/logger-test` permanece visible en Swagger en los tres entornos. En
`development` responde 200 y emite seis eventos de demostración. En `test` y
`production` responde 404 `ROUTE_NOT_FOUND`. Su evento fatal permite continuar
atendiendo solicitudes.

### Errores y verificación de consistencia

Swagger reutiliza el formato centralizado del Módulo 3. El status viaja en la
respuesta HTTP y el JSON contiene el código y mensaje públicos, por ejemplo
este HTTP 400 de mocks.

```json
{
  "success": false,
  "error": {
    "code": "MOCK_INVALID_QTY",
    "message": "Revisá el rango de qty para esta operación."
  }
}
```

Las validaciones de Products, Users y Orders pueden incluir `error.details.fields` con
nombres de campos permitidos. Los ejemplos se construyen a partir del catálogo
de 48 códigos. Si varios códigos usan el mismo status, aparecen como ejemplos
de una única respuesta OpenAPI, sin sobrescribirse.

Ejecutá la regresión con estos comandos, válidos en ambos sistemas.

```sh
npm test
node --import ./test-support/setup.js --test --test-name-pattern 'OpenAPI|schemas|documentado|Swagger|Orders' test/*.test.js
```

Las pruebas comparan métodos de los routers con los paths documentados, verifican
tags, enums, defaults, campos, referencias `$ref`, ejemplos, variantes de error
y respuestas HTTP con persistencia simulada. También comprueban HTML, CSS y
scripts de Swagger UI con MongoDB desconectado y la restricción del logger por
entorno. Importar o cargar la documentación no ejecuta automáticamente el seed.

La revisión manual coteja los prefijos de montaje en `app.js`, las descripciones
y las reglas entre campos con controllers, services y repository. Las pruebas de
schemas verifican las restricciones utilizadas por ShipNow; no reemplazan un
validador general de toda la especificación OpenAPI. Las pruebas de documentación
no envían solicitudes de seed; regresión y funcionales usan MongoDB simulado, sin Atlas
ni archivos nuevos en la carpeta real `logs/`.

## Módulo 6 · Testing funcional

La suite completa tiene **781 pruebas**: 274 de regresión, 461 funcionales
simuladas y 46 de integración real. El verificador de la imagen productiva
continúa separado, con 20 verificaciones reales aprobadas (17 anteriores conservadas y 3 nuevas).

La suite nueva usa **Mocha**, **Chai** y **Supertest**, instalados como
`devDependencies`. Mocha ejecuta y organiza las pruebas, Chai verifica resultados
y Supertest envía solicitudes HTTP a la aplicación exportada por `src/app.js`.
No hay que ejecutar `npm start`. Regresión y funcionales no requieren MongoDB;
integración lo crea automáticamente y requiere Docker.
Instalá también las dependencias de desarrollo: desde un checkout con lockfile,
`npm ci --include=dev` prepara el entorno en PowerShell y Linux/macOS. No usar `--omit=dev`
para ejecutar estas pruebas.

### Suites, estructura y comandos

| Ubicación | Ejecutor y alcance |
| --- | --- |
| `test/` | 274 pruebas de regresión con `node:test` y `node:assert/strict`: configuración, modelos, dominio, logging, errores, HTTP y contratos OpenAPI. |
| `tests/` | 461 pruebas funcionales con Mocha, Chai y Supertest: `health/`, `products/`, `users/`, `orders/`, `mocks/`, `logger/`, `swagger/`, `errors/`, `uploads/`, `pagination/`, `environment/` y `shipments/`. |
| `tests/support/` | Helpers de expectativas, reemplazos, invariantes del dominio y barreras de aislamiento. |
| `test-support/setup.js` | Preparación del entorno de regresión y funcionales simuladas; no se carga en integración. |
| `.mocharc.json` | Carga la preparación y los hooks globales; descubre únicamente `tests/**/*.test.js`. |
| `integration-tests/` | 46 pruebas Mocha/Chai/Supertest reales, con ejecutor Docker, worker y barreras propios. No usa `.mocharc.json` ni los stubs de `tests/`. |

La separación es de ejecutores y organización: la regresión también contiene
pruebas HTTP, mientras que la suite nueva utiliza Supertest de forma sistemática.
No representa una medición porcentual de cobertura de líneas o ramas.

Estos comandos funcionan desde la raíz en ambos sistemas operativos:

```sh
npm run test:regression
npm run test:functional
npm run test:integration
npm test
npm test
```

`npm test` encadena regresión, funcionales simuladas e integración real en procesos
separados; cualquier fallo impide informar éxito. Node descubre `test/*.test.js`,
Mocha simulado `tests/**/*.test.js` y el worker real carga explícitamente los tres
archivos `integration-tests/*.test.mjs`. No se duplican archivos ni se debilitan
los guards existentes. Las dos ejecuciones completas dieron **781 aprobadas y cero
fallos**, sin limpieza manual entre ellas.

Para seleccionar casos de Mocha, por ejemplo Orders:

```sh
npm run test:functional -- --grep 'Orders por HTTP'
```

### Cobertura funcional y contratos

| Recurso | Casos principales |
| --- | --- |
| Health | HTTP 200, cuatro campos, entorno efectivo, uptime y fecha válidos. |
| Products | GET/POST, defaults, campos, precio/stock/estado inválidos y fallos de lectura. |
| Users | GET/POST, normalización, validaciones, duplicados previos y al guardar, fallos internos. |
| Orders | Listado con datos y vacío, creación mínima/completa, defaults, referencias, rol USER, ID inválido, 404 y errores de persistencia. |
| GET de mocks | Las cuatro rutas, qty predeterminado/válido/0/100, cantidades inválidas, roles, enums y relaciones. |
| Seed | HTTP 201 con qty o body, relaciones, IDs devueltos, validaciones, 503 y rollback simulado. |
| Logger | Ruta disponible en development y ausente en test/production. |
| Swagger UI | HTML y recursos servidos sin MongoDB. |
| Errores globales | 400 JSON inválido, 404, 413 y 500 sin datos internos. |
| Archivos | Carga, metadatos, descarga PDF/JPEG/PNG, bytes, aislamiento, limpieza, fallos y cancelaciones. |
| Paginación | Cinco listados, defaults, páginas, límites, parámetros inválidos, filtros y conteos. |
| Entornos | Política development/test/production, health sin consultas activas, readiness productiva y rutas internas deshabilitadas. |

Las respuestas de error se comparan con el catálogo real, incluyendo
`details.fields` solo cuando corresponde. Para Orders se comprueba que un ID
inválido no consulte persistencia y que entradas rechazadas no inserten documentos.
JSON `null` es rechazado por el parser estricto de Express con `INVALID_JSON` antes
de llegar al service. Las comprobaciones documentales de regresión verifican las
operaciones, schemas, enums, defaults, referencias `$ref`, ejemplos y respuestas
HTTP con persistencia simulada.

Se prueban CRUD de Delivery mediante `/api/shipments`, transiciones, sincronización
con Order, concurrencia y tracking. No existe PATCH propio de Order, autenticación,
ítems o totales de pedidos.

### Entorno, persistencia simulada y limpieza

`test-support/setup.js` fija `NODE_ENV=test`, `LOG_LEVEL=debug`, `PORT=3000` y una URI local ficticia
para una base llamada `shipnow_test_unused` antes de importar módulos dependientes
del entorno. Esa URI **no se utiliza para conectar ni requiere una base existente**.
No se usa la conexión principal ni se modifica `.env`. La configuración productiva
sigue centralizada en `src/config/index.js`; dotenv respeta los valores preparados
para el proceso de prueba. El logger predeterminado permanece silencioso en test.

Las pruebas atraviesan Express, routers, controllers, services y repositories.
Se reemplazan las operaciones necesarias de los modelos Mongoose, conservando
las validaciones reales del esquema cuando corresponde. No se depende de registros
persistidos. Las fixtures controladas se crean por prueba; los mocks aleatorios
se verifican mediante invariantes, tipos y relaciones, sin exigir IDs o correos
aleatorios exactos.

Los hooks `beforeEach` instalan reemplazos y preparan estado nuevo; `afterEach`
los restaura. La barrera global de `tests/support/isolation.js` impide conexiones
por `mongoose.connect`/`openUri`, transacciones sin simular y operaciones de escritura
de las colecciones. Al finalizar exige cero intentos prohibidos, conexión cerrada
y ningún archivo nuevo en `logs/`. La URI ficticia por sí sola no es la barrera.
Los reemplazos se restauran también cuando una aserción falla.

Supertest administra servidores temporales; no se importa `server.js` para iniciar
el servidor productivo en la suite funcional. El logger se prueba por entorno en
procesos separados, con transportes simulados y recursos liberados. La regresión
prueba archivos de logging reales únicamente en carpetas temporales que elimina
al finalizar. La suite de Users no depende del número de inicializaciones del
índice de email, cuya promesa se cachea; los escenarios anteriores de regresión
mantienen el aislamiento de procesos de Node.

En las suites simuladas, el seed verifica coordinación y rollback del doble,
sin demostrar atomicidad MongoDB. La nueva integración ejecuta un seed real solo
en su base Docker exclusiva y comprueba además un rollback real por índice único
duplicado, con escrituras previas observadas dentro de la transacción. Nunca usa Atlas.

`.gitignore` mantiene excluidos `.env`, `node_modules/` y `logs/`. Antes de entregar,
revisá los cambios con `git status --short`, ejecutá las tres suites y repetí `npm test`.
El repositorio debe incluir los archivos nuevos de Orders, pruebas y OpenAPI al
registrar manualmente los cambios; los comandos de testing no hacen commits ni pushes.

## Módulo 7 · Documentos y comprobantes

ShipNow permite asociar documentos a usuarios y comprobantes a pedidos mediante
Multer 2.5.0. La configuración está centralizada en `src/config/multer.js`;
`files.routes.js`, `file.controller.js`, `file.service.js` y `file.repository.js`
mantienen las capas existentes. Los bytes se guardan en disco y únicamente los
metadatos en la colección independiente del modelo `UploadedFile`. Los modelos
Los modelos User, Order y Delivery no se modifican para asociar archivos. No se
modifican estados. Los listados usan el contrato paginado del Módulo 8.

| Método y ruta | Entrada y respuesta |
| --- | --- |
| POST `/api/users/:id/documents` | Multipart con `file` y `documentType`; HTTP 201 con metadatos. |
| GET `/api/users/:id/documents` | HTTP 200 con página de metadatos de ese usuario. |
| POST `/api/orders/:id/receipts` | Multipart con `file` y `documentType`; HTTP 201 con metadatos. |
| GET `/api/orders/:id/receipts` | HTTP 200 con página de metadatos de ese pedido. |
| GET `/api/files/:fileId/download` | HTTP 200 con el contenido binario del archivo asociado. |

El parámetro `id` debe ser un ObjectId hexadecimal de 24 caracteres de una entidad
existente. Se comprueba antes de iniciar la escritura. Un ID inválido devuelve 400
`FILE_INVALID_ENTITY_ID`; una entidad inexistente, 404 `FILE_ENTITY_NOT_FOUND`.
Una entidad existente sin archivos devuelve 200 con `data: []` y `pagination.totalPages: 0`. Las referencias se derivan
de la ruta: no se aceptan `ownerModel` ni `ownerId` en el body.

### Multipart y límites

| Campo | Reglas |
| --- | --- |
| `file` | Obligatorio, exactamente un archivo. PDF, JPEG o PNG; extensiones .pdf, .jpg, .jpeg o .png. |
| `documentType` para User | Obligatorio: `identity` o `address_proof`. |
| `documentType` para Order | Obligatorio: `delivery_proof`. |

Máximo **5 MiB (5 242 880 bytes)** por archivo, un campo de texto y dos partes
multipart. El archivo y el texto pueden enviarse en cualquier orden. Se rechazan
campos adicionales o repetidos. MIME, extensión y firma básica deben coincidir;
la firma básica no es un antivirus ni una validación completa del documento.
No configurar manualmente el boundary: `curl.exe` y Swagger lo generan.

`DOCUMENT_TYPES`, `FILE_MIME_TYPES`, `FILE_OWNERS` y `UPLOAD_POLICY` centralizan las
políticas mediante `Object.freeze`. Los errores públicos se detallan en la tabla
general: archivo faltante (400 `FILE_REQUIRED`), tipo incorrecto (415
`FILE_INVALID_TYPE`), tamaño excedido (413 `FILE_TOO_LARGE`), campo incorrecto o
segundo archivo (400 `FILE_INVALID_FIELD`), tipo documental incorrecto (400
`FILE_INVALID_DOCUMENT_TYPE`) y formato/campos inválidos (400 `FILE_INVALID_REQUEST`).
Los fallos de disco y metadatos usan `FILE_STORAGE_FAILED` y
`FILE_METADATA_PERSISTENCE_FAILED`, ambos 500; otros fallos inesperados conservan
`INTERNAL_ERROR`. Si se envía JSON, los errores globales del parser siguen aplicando.
Los errores de archivos no incluyen `details` ni mensajes internos.

### Ejemplos desde PowerShell

Iniciá el servidor según [Ejecutar](#ejecutar), con una base de prueba conectada.
Usá entidades existentes. Los siguientes comandos obtienen sus IDs reales; no
crean usuarios ni pedidos. Si no existen, preparalos con los endpoints respectivos.
**Los POST siguientes sí escriben archivos en disco y metadatos en MongoDB.**

```powershell
$base = 'http://localhost:3000'
$usuarios = @((Invoke-RestMethod -Uri "$base/api/users").data)
$pedidos = @((Invoke-RestMethod -Uri "$base/api/orders").data)
if ($usuarios.Count -eq 0 -or $pedidos.Count -eq 0) { throw 'Se necesitan un usuario y un pedido existentes en la base de prueba' }
$userId = $usuarios[0]._id
$orderId = $pedidos[0]._id
# Reemplazar por archivos PDF reales de prueba del equipo.
$documento = (Resolve-Path './documento.pdf').Path
$comprobante = (Resolve-Path './comprobante.pdf').Path
curl.exe -i -X POST "$base/api/users/$userId/documents" -F "file=@$documento;type=application/pdf" -F 'documentType=identity'
curl.exe -i -X POST "$base/api/orders/$orderId/receipts" -F "file=@$comprobante;type=application/pdf" -F 'documentType=delivery_proof'
curl.exe -i "$base/api/users/$userId/documents"
curl.exe -i "$base/api/orders/$orderId/receipts"
```

En Linux/macOS, utilizá `curl`, las rutas de archivos de tu equipo y variables
`userId`/`orderId` obtenidas de tus GET reales. También se pueden usar Postman o
Swagger: seleccionar multipart y adjuntar el archivo en `file`.

Ejemplo ilustrativo de HTTP 201; estos IDs no representan entidades disponibles
en tu base y no deben copiarse como entradas reales:

```json
{
  "_id": "507f1f77bcf86cd799439051",
  "ownerModel": "User",
  "ownerId": "507f1f77bcf86cd799439011",
  "originalName": "documento.pdf",
  "filename": "5de0805a-f569-4ee2-a2b5-ea567c767991.pdf",
  "path": "users/documents/5de0805a-f569-4ee2-a2b5-ea567c767991.pdf",
  "mimeType": "application/pdf",
  "size": 1234,
  "documentType": "identity",
  "uploadedAt": "2026-11-16T15:00:00.000Z",
  "__v": 0
}
```

El GET devuelve esos objetos dentro de `data`, con metadata `pagination` y orden
ascendente por `_id`. Filtra por
`ownerModel` y `ownerId` y no devuelve archivos de otras entidades. Los comprobantes
de pedido usan `ownerModel: "Order"` y `documentType: "delivery_proof"`.

### Almacenamiento, compensación y límites del alcance

Las carpetas se preparan bajo demanda, no al importar Express:

```text
uploads/
  staging/
  users/documents/
  orders/receipts/
```

El nombre definitivo es un UUID generado por el servidor con extensión canónica.
El nombre original normalizado solo se guarda como metadato. `path` es relativo a
la raíz de almacenamiento: **no es una URL pública ni una ruta absoluta**.
La carpeta no se sirve mediante `express.static` y `/uploads/` está excluida de Git.
Los GET de documentos/comprobantes recuperan solo metadatos. El contenido se
recupera mediante la descarga controlada por `_id`, descrita a continuación.

El modelo registra `ownerModel`, `ownerId` con `refPath`, `originalName`, `filename`,
`path`, `mimeType`, `size`, `documentType` y `uploadedAt`, además de `_id`/`__v` de
Mongoose. Usa un índice compuesto por propietario. Nunca guarda el binario en MongoDB.

Tras validar la entidad se recibe el temporal, se valida y mueve el archivo y se
guardan sus metadatos. Ante validaciones fallidas se elimina staging; ante fallo de
persistencia se intenta eliminar el definitivo. Una asociación ya confirmada no
se elimina si luego falla la respuesta HTTP. Un fallo de limpieza se registra como
`FILE_CLEANUP_FAILED` sin rutas internas. **No existe atomicidad entre MongoDB y
disco**: una caída del proceso o resultado ambiguo de persistencia puede necesitar
reconciliación manual. La raíz debe ser controlada por la aplicación.

La API **no tiene autenticación ni autorización**. Validar que la entidad exista
no comprueba quién puede acceder a sus documentos. Usar datos ficticios en el
entorno académico; no exponer públicamente documentos personales reales.

Winston registra `FILE_UPLOAD_COMPLETED` en info solo tras confirmar la asociación,
`FILES_LISTED` en debug, rechazos mediante el middleware global en warning y fallos
500 en error. No registra nombres originales, contenido, rutas internas ni IDs reales.

### Pruebas y documentación interactiva

Swagger en `/api/docs` documenta las cuatro operaciones con multipart, schemas
`UserDocumentUpload`, `OrderReceiptUpload` y `UploadedFile`, y ejemplos de los diez
errores de carga. También documenta la descarga binaria. El total actual es
**25 operaciones y 36 schemas**.

```sh
npm run test:regression
npm run test:functional
npm run test:integration
npm test
npm test
```

Las pruebas de uploads están en `tests/uploads/`: 28 de infraestructura, 43 de endpoints y 25 de descarga. Usan archivos reales únicamente en carpetas temporales aisladas,
restauradas y eliminadas por hooks; Mongoose se simula. No requieren Atlas ni una
base real y no demuestran por sí solas persistencia MongoDB real o atomicidad. La integración
Docker separada verificó persistencia y reemplazo de la API; `integration-tests/`
comprueba ahora metadatos reales y bytes descargados para User y Order. Las pruebas de
documentación verifican también los contratos y `/api/docs` sin conexión.

Las verificaciones de instalación limpia de la Etapa 2 se realizaron con
`npm install` y `npm ci --include=dev`, esta última también con entorno de
instalación production. Las pruebas se ejecutan con su preparación test, sin
la base real. Mocha 12.0.3, Chai 6.3.0 y Supertest 7.3.2 siguen siendo
herramientas de desarrollo, ausentes de la imagen productiva.

### Descarga controlada

`GET /api/files/:fileId/download` recupera el contenido binario. `fileId` es el
`_id` de UploadedFile devuelto por un POST o GET de documentos/comprobantes,
no el ID del usuario o pedido. El servidor busca los metadatos, comprueba que la
entidad asociada exista y abre el archivo dentro de la raíz configurada. Rechaza
rutas absolutas, traversal, symlinks/junctions y contenido que no sea archivo regular.
No acepta rutas por query o body y no expone un directorio estático.

Responde con `Content-Disposition: attachment` y nombre UUID generado seguro,
`Content-Type` PDF/JPEG/PNG, tamaño real mediante `Content-Length` y
`X-Content-Type-Options: nosniff`. No revela la ruta absoluta ni usa el nombre
original del cliente para los encabezados. No borra el archivo al descargarlo.

Ejemplo PowerShell, continuando con `$base` y `$userId` obtenidos de entidades
existentes en los ejemplos anteriores:

```powershell
$documentos = @((Invoke-RestMethod -Uri "$base/api/users/$userId/documents").data)
if ($documentos.Count -eq 0) { throw 'El usuario no tiene archivos asociados' }
$fileId = $documentos[0]._id
# Elegir un destino local; la extensión real puede ser pdf, jpg o png.
$destino = Join-Path (Get-Location) $documentos[0].filename
curl.exe --fail -o "$destino" "$base/api/files/$fileId/download"
```

En Linux/macOS, después de obtener un `fileId` real del GET de metadatos:

```sh
base='http://localhost:3000'
printf 'ID de metadatos obtenido del GET: '
read -r fileId
curl --fail -o archivo-descargado "$base/api/files/$fileId/download"
```

ID inválido devuelve 400 `FILE_INVALID_ID`; ausencia de metadatos o de archivo físico,
404 `FILE_NOT_FOUND`; entidad asociada eliminada, 404 `FILE_ENTITY_NOT_FOUND`.
Una ruta almacenada insegura o un fallo de lectura devuelve 500 `FILE_STORAGE_FAILED`;
fallos inesperados de consulta conservan `INTERNAL_ERROR`. Los errores anteriores
a enviar headers usan el formato JSON centralizado. Si la lectura falla después,
se registra `FILE_DOWNLOAD_STREAM_FAILED` y se corta la respuesta binaria, sin
agregar JSON. La cancelación del cliente cierra el descriptor y conserva el archivo.

La descarga **no incorpora autenticación ni autorización**: conocer un ID permite
solicitar el archivo. No usar documentos personales reales ni exponer esta API
académica como un servicio público. La raíz debe estar controlada por la aplicación;
la descarga no agrega antivirus ni resuelve la falta de atomicidad entre disco y MongoDB.

`tests/uploads/download.test.js` agrega 25 casos con disco temporal y MongoDB simulado:
PDF/JPEG/PNG, bytes exactos, headers, errores, traversal, junctions, aislamiento de
raíces, fallos antes/después de headers y cancelación con cierre de descriptor.

## Auditoría final y limitaciones del alcance

Auditoría de dependencias realizada el **23 de noviembre de 2026** sobre el
lockfile entregado, sin instalar ni actualizar paquetes:

| Comprobación | Resultado |
| --- | --- |
| `npm audit --omit=dev` | 0 vulnerabilidades productivas. |
| `npm audit` | 3 moderadas en desarrollo: glob, minimatch y Mocha por su cadena de dependencias. Sin altas ni críticas. |
| Sistema operativo de la imagen | No se realizó un escaneo; el resultado npm no lo cubre. |

Los avisos de [glob](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) y
[minimatch](https://github.com/advisories/GHSA-g3hv-75wg-m249) afectan la cadena de
Mocha: son tres paquetes marcados y **dos avisos de seguridad subyacentes**.
Estas herramientas no están instaladas en la imagen productiva. En la simulación
se probó una solución experimental con glob 14.0.6 y minimatch 11.0.9, con cero
avisos y 604 pruebas aprobadas en esa simulación, pero exige versiones transitivas mayores fuera de
los rangos declarados por Mocha. **No se incorporan overrides**: se preservan
package.json y el lockfile y se recomienda esperar una actualización compatible
de Mocha. No se aplican cambios mayores automáticos ni `npm audit fix --force`.

No se identifican requisitos funcionales obligatorios pendientes del Módulo 8.
Las siguientes limitaciones no deben confundirse con funcionalidades implementadas:

- API académica sin autenticación ni autorización: no exponerla públicamente ni
  cargar documentación personal real. No existe JWT ni permisos por identidad.
- Health en production considera el estado local del driver; no valida activamente todas las capacidades de MongoDB.
- Offset limitado a 10000, conteo exacto con costo y sin snapshot entre consultas.
  Cursor, caché y escalado horizontal son mejoras opcionales, sin benchmarks aquí.
- Archivos locales y MongoDB no forman una transacción conjunta. Se requiere
  respaldo coordinado de base, uploads y logs, reconciliación de huérfanos si hay
  caídas y una política administrativa de retención. La firma básica no es antivirus.
- La raíz de archivos debe estar bajo control de la aplicación. No se comparte
  staging entre filesystems ni se usa express.static para publicar uploads.
- Revisar vulnerabilidades de desarrollo y parches de la base Docker es trabajo
  de mantenimiento; cero avisos npm productivos no equivale a seguridad integral.
- No hay autenticación, ítems/totales de pedidos ni PATCH propio de Order.
  El estado operativo y su sincronización se gestionan mediante Shipments.

La separación Service/Repository, constantes, transacciones de seed, errores
centralizados, diagnósticos privados, Swagger, testing aislado y cargas/descargas
atienden las devoluciones de los Módulos 1 a 7. La inyección se aplica en límites
de infraestructura donde se necesita aislamiento; extenderla a todo el dominio
es opcional y no exige una refactorización para esta entrega.

La entrega se realiza en [agostinamasino/ShipNow](https://github.com/agostinamasino/ShipNow).
La Entrega Final Etapa 2 conserva las 604 pruebas y 16 verificaciones anteriores,
y agrega 24 pruebas y una verificación Docker de desconexión/reconexión: total
628 pruebas locales y 17 verificaciones Docker. Hay 19 operaciones, 30 schemas y
34 códigos de error. Se construye una imagen de etapa independiente; shipnow:m8
permanece intacta. El verificador actual requiere una imagen construida con el
health actualizado; una imagen histórica no satisface su comprobación nueva.


## Integración real con MongoDB independiente

La Entrega Final · Etapa 3 incorpora **28 pruebas** en `integration-tests/`, sin
nuevas dependencias ni modificaciones de código productivo. Son 8 comprobaciones
de barreras y 20 casos de persistencia, HTTP, archivos, transacciones y contratos.
Ese hito conservó 656 pruebas. La Etapa 4 amplía integración a 46 casos y el total
a 738, incluyendo creación/actualización de envíos, tracking y concurrencia reales.

### Requisitos y ejecución

Desde un clon limpio: `npm ci --include=dev`. Iniciar Docker Desktop con motor
Linux (en Linux, el daemon Docker) y comprobar `docker info`. No hace falta Atlas,
configurar una URI ni ejecutar manualmente MongoDB o la API. Los comandos son
iguales en PowerShell y Linux/macOS:

```sh
# Sin Docker: solo las suites anteriores, con persistencia simulada.
npm run test:regression
npm run test:functional

# MongoDB real administrado automáticamente.
npm run test:integration

# Las tres suites, en ese orden. Repetible sin limpieza manual.
npm test
npm test
```

Docker debe poder descargar la imagen la primera vez; luego se reutiliza la caché.
El ejecutor busca Docker en PATH y en las ubicaciones usuales de Docker Desktop
para Windows. Si se instaló en otra ubicación:

```powershell
npm run test:integration -- --docker 'C:\ruta\Docker\docker.exe'
```

Si Docker no está instalado, no está iniciado, tiene problemas de permisos o usa
contenedores Windows, la suite **falla con código no cero** y un mensaje accionable.
Iniciar Docker Desktop, seleccionar contenedores Linux y comprobar acceso con
`docker info`; luego repetir. En Linux, revisar permisos del usuario sobre el daemon.
No se omiten pruebas ni se informa éxito parcial como ejecución completa. Un fallo
al descargar requiere revisar conectividad al registro; no sustituir por una URI externa.

### Recursos, replica set y barreras

`integration-tests/run.mjs` usa APIs estándar de Node y argumentos separados con
`shell:false`. Crea una red y un contenedor con nombres/etiquetas exclusivos, publica
un puerto dinámico **solo en 127.0.0.1** e inicializa un replica set de un miembro.
Se utiliza la imagen oficial fijada:

```text
mongo:8.0@sha256:479e85ced54ffb8a40dade1dcde2da2a9ae858515b9415e9cc54bfb8f0575d01
```

Versión efectiva comprobada: **MongoDB 8.0.38**. La base se llama
`shipnow_it_<identificador aleatorio>` y el replica set `rs_<identificador>`.
Se espera PRIMARY con plazo acotado antes de conectar Mongoose. El timeout global
es 300 segundos; cada espera de disponibilidad tiene 45 segundos y cada caso 20.
`directConnection=true` se limita a esta conexión de prueba desde el host: el miembro
anuncia su nombre interno Docker y el driver debe usar el puerto local publicado.
Esto conserva soporte transaccional; no es una configuración productiva de alta disponibilidad.

El worker fuerza NODE_ENV=test y genera la URI a partir del contenedor. Ignora la
MONGODB_URI heredada, no toma credenciales de `.env` y verifica la configuración
efectiva antes de importar modelos. Antes de limpiar datos comprueba base, host,
puerto, ID/etiqueta/red del contenedor, nombre del replica set, miembro anunciado
y PRIMARY. Las pruebas rechazan configuraciones externas sin conectarse a ellas.
El manifiesto y uploadRoot están en una carpeta temporal propia; Winston permanece
silencioso y no escribe logs reales. No se guardan binarios en MongoDB.

### Aislamiento y cobertura real

`worker.mjs` ejecuta Mocha programáticamente sin cargar `.mocharc.json`; los guards
de las suites anteriores siguen intactos. Sus hooks verifican el destino y limpian
las cinco colecciones antes de cada caso, **sin eliminar índices**. Inicializa los
modelos y el índice único de email. No utiliza stubs Mongoose ni datos precargados.

- Products: POST, documento real/defaults, paginación y rechazo sin inserción.
- Users: persistencia, listado, roles USER/ADMIN/COURIER y duplicado por HTTP e índice real.
- Orders: referencias, defaults, consulta individual/listado, usuario inexistente,
  roles incompatibles, IDs inválidos y pedido inexistente.
- Archivos: documento User y comprobante Order, metadatos/fecha reales, asociación,
  paginación, aislamiento por propietario, descarga idéntica y limpieza tras rechazo.
- Transacciones: seed confirmado y consultado por IDs; rollback provocado por un
  duplicado real después de insertar Product y Order en la misma sesión. Se verifica
  que las escrituras existieron dentro de la transacción y ninguna quedó fuera.
- Health y Swagger: contratos accesibles; Logger sigue ausente en test.

El seed de esta suite solo se ejecuta tras validar la identidad de su base exclusiva.
No hay seed contra bases externas. Los tests no importan `server.js`; Supertest
administra sus servidores temporales y el worker desconecta Mongoose al terminar.

### Limpieza y diagnóstico de fallos

Un `finally` elimina únicamente contenedor, volúmenes anónimos y red etiquetados
por esa ejecución, además de su carpeta temporal. Las imágenes quedan en caché;
no se eliminan `shipnow:m8` ni `shipnow:final-stage2`, ni se usa prune. SIGINT,
SIGTERM y timeout solicitan cancelación y limpieza; si un recurso no puede retirarse,
se informa su etiqueta y el resultado es fallido. Un cierre forzado del sistema o
del motor Docker puede impedir la limpieza: revisar solo los recursos indicados,
no ejecutar limpiezas globales.

Para comprobar el camino de fallo después de alcanzar PRIMARY:

```sh
npm run test:integration -- --fail-after-ready
```

Es deliberadamente fallido (código 1), pero elimina sus recursos. También se comprobó
el rechazo con un ejecutable Docker inexistente y que variables heredadas no cambian
el destino. La infraestructura de pruebas no utiliza Compose ni sustituye el
verificador `docker-tests/verify.mjs` de la imagen productiva (20 comprobaciones
separadas, incluidas las 17 anteriores). La Etapa 6 añade Dockerfile multi-stage y un Compose académico separado; la suite
de integración conserva su infraestructura temporal independiente.


## Envíos y tracking · Entrega Final

Un **envío** es un documento del modelo existente **Delivery**. La API pública
lo representa como `/api/shipments`: no se crea un modelo Shipment ni una colección
paralela. Delivery.orderId referencia Order y Delivery.courierId referencia un User
COURIER; Order.userId sigue apuntando a un User cliente. Los comprobantes continúan
asociados a Order y no se trasladan al envío.

### Endpoints y representación pública

| Método y ruta | Éxito | Contrato |
| --- | --- | --- |
| POST `/api/shipments` | 201 | Body estricto con `orderId` y `courierId`. |
| GET `/api/shipments` | 200 | `{data, pagination}`, posiblemente vacío. |
| GET `/api/shipments/:id` | 200 | Envío encontrado. |
| PATCH `/api/shipments/:id` | 200 | Body no vacío, solo `status` y/o `courierId`. |
| DELETE `/api/shipments/:id` | 204 | Sin cuerpo; eliminación física restringida. |
| GET `/api/shipments/:id/tracking` | 200 | `{shipmentId, status, history}`. |

La representación pública del envío incluye `_id`, `orderId`, `courierId`, `status`
y `history`. No expone `__v` ni información personal. El listado utiliza lean,
orden `_id` ascendente y las utilidades comunes: page=1, limit=10 por defecto,
limit máximo 100 y skip máximo 10000. No hay populate ni consultas por cada fila.

```json
{
  "_id": "507f1f77bcf86cd799439051",
  "orderId": "507f1f77bcf86cd799439031",
  "courierId": "507f1f77bcf86cd799439021",
  "status": "assigned",
  "history": [{"status":"assigned","occurredAt":"2026-01-01T12:00:00.000Z"}]
}
```

### Reglas de creación y transiciones

El pedido y repartidor deben existir. El pedido debe estar pending, referenciar un
cliente USER y no tener otro envío; el repartidor debe tener rol COURIER. El cliente
no puede elegir el estado inicial ni modificar historial, fechas, `_id`, `__v` u
otros campos internos. Los IDs inválidos en el body producen SHIPMENT_INVALID_REQUEST;
en la ruta, SHIPMENT_INVALID_ID. Un pedido inexistente reutiliza ORDER_NOT_FOUND.

La creación inserta Delivery assigned, su evento inicial con fecha del servidor
y cambia Order a in_progress dentro de la misma transacción.

| Estado actual | Próximo permitido | Estado de Order |
| --- | --- | --- |
| assigned | in_transit | in_progress |
| in_transit | delivered | delivered al confirmar la transición |
| delivered | Ninguno | delivered |

No se permiten saltos o retrocesos. Repetir **solo** el estado actual es idempotente
y no agrega eventos, incluso delivered. Un envío delivered rechaza cualquier otra
modificación, incluyendo enviar courierId aunque sea el mismo. Las transiciones
están centralizadas y congeladas en DELIVERY_TRANSITIONS.

Se permite reasignar únicamente desde assigned, a un COURIER existente. Combinar
reasignación con transición a in_transit se acepta **atómicamente**. Una reasignación
sin cambio de estado no agrega eventos. Cualquier referencia o estado asociado
inconsistente se rechaza con 409; no hay reparación automática de datos históricos.

### Eliminación, tracking y transacciones

DELETE solo permite assigned, con pedido in_progress y referencias coherentes.
En una transacción elimina Delivery y su historial embebido y restaura Order a
pending. Conserva pedido, usuarios y comprobantes. Puede crearse un envío nuevo
para el pedido después de confirmar la eliminación. In_transit y delivered no
pueden eliminarse.

Tracking usa el ID del envío, sin código adicional, y devuelve el historial
cronológico disponible, con `status` y `occurredAt` por evento. Los registros
anteriores, mocks y seed no reciben fechas ni eventos ficticios: si no hay historial,
la API devuelve `[]`. Si un registro anterior es coherente, las transiciones futuras
registran solo los eventos nuevos; no se reconstruye su pasado.

Todas las escrituras coordinadas requieren **replica set o MongoDB con soporte
transaccional**. No existe fallback standalone. Los repositories ejecutan MongoDB,
el service coordina las reglas con la misma sesión y el controller solo responde
éxitos. No se paralelizan operaciones dentro de una sesión. Las actualizaciones y
eliminaciones usan condiciones de estado/revisión; las escrituras de Order también
son condicionales. El driver puede reintentar transacciones y revalidar el estado.
El índice único de orderId impide envíos duplicados concurrentes. Repetir transiciones
no duplica tracking; un fallo revierte también los eventos y la sincronización.

Los logs seguros SHIPMENT_CREATED, SHIPMENT_REASSIGNED, SHIPMENT_STATUS_CHANGED y
SHIPMENT_DELETED se emiten solo después del commit. Los conflictos/fallos son
registrados por el middleware global, sin duplicación en el service ni IDs/direcciones.
Los errores mantienen `{success:false,error:{code,message}}`; consultar la tabla
central para 400, 404, 409, 500 y 503. JSON inválido y payload mayor a 100 KB conservan
sus errores globales 400 y 413.

### Compatibilidad e índice sobre datos históricos

Order conserva todos sus campos y su contrato POST, incluidos estados avanzados.
Un Order in_progress/delivered sin envío no se incorpora automáticamente al flujo:
se rechaza su creación de envío. No se modifica ni migra Atlas. Mocks y seed siguen
produciendo una entrega por pedido, con estados coherentes y sin historial inventado;
el seed conserva la transacción completa. Un seed delivered no permite cambios de
negocio; uno assigned coherente puede continuar el flujo.

Delivery incorpora `history` opcional y el índice único `delivery_order_unique`
sobre `{orderId:1}`. **Antes de desplegar sobre una base existente**, hacer respaldo
y revisar, en un entorno administrativo autorizado, si hay pedidos duplicados en
Delivery (agrupación por orderId con cantidad mayor a uno), referencias faltantes,
roles incorrectos o estados inconsistentes. No se incluyen scripts que eliminen
registros. Cualquier corrección histórica necesita revisión y autorización aparte;
no debe decidirse automáticamente qué entrega conservar.

MongoDB rechazará crear el índice si hay duplicados o entradas incompatibles; las
operaciones de escritura de Shipments esperan su inicialización y devolverán 503
si no puede establecerse. Revisar los datos y permisos con autorización y reiniciar
la aplicación tras la corrección. No desactivar la unicidad para permitir el flujo.
No se ejecutó esa revisión ni migración contra bases externas durante esta etapa.

### Ejemplos manuales

Estos comandos **escriben datos**: utilizar únicamente una base ficticia propia,
transaccional. Sustituir los IDs por un pedido pending de un USER y un COURIER existentes.
Swagger muestra los contratos completos en `/api/docs/`, tag Shipments.

PowerShell:

```powershell
$base = 'http://localhost:3000'
$orderId = '507f1f77bcf86cd799439031'
$courierId = '507f1f77bcf86cd799439021'
$body = @{orderId=$orderId; courierId=$courierId} | ConvertTo-Json
$shipment = Invoke-RestMethod "$base/api/shipments" -Method Post -ContentType 'application/json' -Body $body
$shipmentId = $shipment._id
curl.exe -i "$base/api/shipments?page=1&limit=10"
curl.exe -i "$base/api/shipments/$shipmentId/tracking"
Invoke-RestMethod "$base/api/shipments/$shipmentId" -Method Patch -ContentType 'application/json' -Body '{"status":"in_transit"}'
Invoke-RestMethod "$base/api/shipments/$shipmentId" -Method Patch -ContentType 'application/json' -Body '{"status":"delivered"}'
# DELETE solo sobre otro envío que todavía esté assigned:
# curl.exe -i -X DELETE "$base/api/shipments/ID_DEL_ENVIO_ASSIGNED"
```

Linux/macOS:

```sh
base='http://localhost:3000'
curl -i -X POST "$base/api/shipments" -H 'Content-Type: application/json' \
  -d '{"orderId":"507f1f77bcf86cd799439031","courierId":"507f1f77bcf86cd799439021"}'
# Sustituir por el _id devuelto:
shipmentId='507f1f77bcf86cd799439051'
curl -i "$base/api/shipments/$shipmentId"
curl -i -X PATCH "$base/api/shipments/$shipmentId" -H 'Content-Type: application/json' -d '{"status":"in_transit"}'
curl -i "$base/api/shipments/$shipmentId/tracking"
# DELETE solo mientras siga assigned; después de in_transit responde 409.
```

### Verificación de esta etapa

Se conservan las 656 pruebas anteriores y se agregan **82**: 5 de regresión,
59 funcionales simuladas y 18 de integración real. Total: **738 (232 + 460 + 46)**.
Las pruebas reales comprueban índices, referencias, ciclo completo, tracking,
idempotencia, reasignación, carreras de creación/actualización/eliminación y
rollback de creación, actualización y eliminación. Para cada rollback se observa
una escritura MongoDB exitosa dentro de la transacción antes de provocar el fallo
posterior, y se verifica la ausencia de efectos parciales. No se simula Mongoose.

Se construye la imagen exclusiva `shipnow:final-stage4` con el Dockerfile existente.
El verificador anterior conserva sus 17 comprobaciones con MongoDB standalone:
verifica la imagen productiva y las funciones previas, **no las transacciones de
envíos**. Estas se verifican con el replica set real de `test:integration`. No se
implementó Compose ni multi-stage en aquella etapa. Actualmente están incorporados
en la Etapa 6; la política de Winston corresponde a la Etapa 5.
La API sigue sin autenticación: no exponerla públicamente ni usar datos personales reales.


## Logging de Entrega Final · Etapa 5

La instancia central sigue en `src/config/logger.js`; no se modifican dependencias,
niveles ni defaults: fatal=0, error=1, warning=2, info=3, http=4 y debug=5.
Development/test tienen LOG_LEVEL=debug por defecto; production, info.

| Destino | Filtro | Disponibilidad |
| --- | --- | --- |
| logs/error.log | Solo error y fatal, aunque LOG_LEVEL=fatal. | Development y production; test únicamente con carpeta temporal explícita. |
| logs/combined.log | Niveles hasta LOG_LEVEL inclusive; incluye error/fatal según el umbral. | Igual que error.log. |
| Consola legible con colores | LOG_LEVEL. | Solo development. |
| stderr de emergencia | Texto mínimo fijo, sin objetos Error ni datos privados. | Solo cuando no puede inicializarse configuración/logging, falla un transporte o no puede registrarse un fallo de cierre. |

`ActiveLogTransport` extiende el transporte rotativo existente para mantener los
nombres literales activos. Un enlace duro comparte el mismo archivo regular:
**no duplica escrituras ni espacio** y no requiere permisos de creación de symlinks.
Al abrir o rotar se actualiza el nombre activo con operaciones asíncronas; los
eventos se escriben en el archivo fechado. No hay escrituras síncronas añadidas
por evento. Ambos destinos tienen rotación diaria, 10 MB y retención de 14 días,
con auditorías independientes. El umbral puede excederse por un registro antes
de rotar; retención y cambio de fecha se evalúan al escribir, no mediante un cron.

Se verificó realmente en **Windows NTFS y Linux Docker**, como usuario habitual
sin cambios de políticas ni ejecución administrativa. El directorio de logs debe
estar en un filesystem que admita enlaces duros y mantener activo/históricos en
el mismo volumen. Para bind mounts con otro filesystem, validar esta capacidad
y permisos antes de desplegar. Un fallo se informa con una emergencia segura;
no se oculta ni se inventa que existe el archivo activo.

Nombres efectivos:

```text
logs/error.log                   # nombre activo del último errors-...
logs/combined.log                # nombre activo del último combined-...
logs/errors-2026-11-28.log        # archivo fechado; .1, .2, ... por tamaño
logs/combined-2026-11-28.log
logs/error-audit.json
logs/combined-audit.json
```

Durante la actualización asíncrona del enlace, el nombre activo puede apuntar
brevemente al archivo anterior; los eventos nuevos ya están en el archivo fechado.
Al reiniciar se vuelve a asociar el nombre activo. Para consultar o respaldar el
historial completo, recorrer **solo los archivos fechados**, no sumar además los
activos, porque son el mismo contenido. No editar ni eliminar auditorías sin una
política administrativa: el rotador las necesita para la retención.
Los históricos de instalaciones anteriores con auditorías de nombre hash no se
migran automáticamente a error-audit.json: respaldarlos y revisar su retención
administrativamente. Esta etapa no leyó ni eliminó archivos privados existentes.

En Docker, montar un volumen persistente en `/app/logs`, con permisos de escritura
para node/UID 1000. Tanto activos como históricos y auditorías sobreviven al
reemplazo del contenedor; se comprobó sobre `shipnow:final-stage5`. No usar una
carpeta pública ni exponer logs mediante la API. Se recomienda un escritor de la
aplicación por directorio/volumen; no se implementa coordinación de rotación entre
múltiples réplicas. Respaldar los archivos fechados y auditorías de manera coherente,
controlar espacio y permisos y conservar los diagnósticos como información privada.

Para consultar localmente los activos (pueden contener diagnósticos privados):

```powershell
Get-Content ./logs/error.log -Tail 20
Get-Content ./logs/combined.log -Tail 20
```

```sh
tail -n 20 logs/error.log
tail -n 20 logs/combined.log
```

Cada línea es JSON estructurado. Ejemplos ficticios seguros:

```json
{"timestamp":"2026-11-28T12:00:00.000Z","level":"info","message":"SHIPMENT_CREATED"}
{"timestamp":"2026-11-28T12:00:01.000Z","level":"error","message":"HTTP_ERROR code=INTERNAL_ERROR status=500","diagnostic":{"name":"Error","message":"Fallo controlado","stack":"Error: Fallo controlado\n    at guardar (<app>/src/repositories/example.repository.js:10:5)"}}
```

El primer registro aparece solo en combined.log si su filtro incluye info. El
segundo puede aparecer en ambos destinos: eso es distribución intencional, no
una doble emisión del error. Se conserva `diagnosticMetadata` con saneamiento,
frames relativos, límites y causas. No se copian bodies, documentos, direcciones,
contenido binario, correos, URI privadas ni metadatos arbitrarios. El cliente
HTTP sigue recibiendo únicamente el error público centralizado.

SIGINT y SIGTERM conservan el cierre de diez segundos: servidor HTTP, MongoDB,
fin de Winston y cierre de transports. Winston espera ambos archivos, **incluidos
los streams anteriores pendientes por una rotación**, y los enlaces activos antes
de anunciar finish. No se promete recuperación total ante SIGKILL, corte de energía
o timeout forzado, ni durabilidad equivalente a una transacción de base de datos.
Los fallos de transporte emiten un mensaje seguro una vez por instancia, fuera de
Winston para evitar recursión. Si no se puede construir ningún destino persistente,
se usa un destino de emergencia mínimo, sin el fallback de Winston que imprime objetos.

Si la configuración impide construir el logger, el bootstrap muestra solo un
mensaje mínimo en stderr (indicando la variable conocida cuando es posible) y
sale con código 1, sin escuchar ni conectarse. Los fallos iniciales de MongoDB en
production se guardan como fatal en ambos archivos según sus filtros, y el proceso
termina sin abrir el puerto. No depender de docker logs para la actividad normal
productiva; sí puede contener una emergencia del logger/configuración.

`/api/logger-test` conserva `{status:"ok"}` y emite los seis eventos únicamente en
development; production y test siguen devolviendo 404. No se agregan rutas para
leer logs. Los eventos de Shipments siguen fuera del callback transaccional y
solo se emiten tras commit. Una prueba funcional lee combined.log y comprueba
creación, reasignación, transiciones y eliminación, y ausencia del éxito de un rollback.

La etapa conserva las 738 pruebas anteriores y agrega **32**: 31 de regresión y
una funcional. Total **770 (263 + 461 + 46)**. Se comprueba contenido real de ambos
archivos, 18 combinaciones entorno/LOG_LEVEL, hardlinks, reinicio, rotación por
tamaño y fecha, retención, saneamiento, fallos y cierre. Las dos ejecuciones de
npm test son repetibles sin limpieza manual. El verificador Docker conserva 17
comprobaciones y añade tres: **20 aprobadas**. No se modifica el flujo de envíos,
los modelos, los 25 endpoints, los 36 schemas ni los 48 códigos de error.

Git y el contexto Docker excluyen activos, históricos, auditorías y diagnósticos
generados. Las suites usan carpetas temporales y no generan logs reales en el
repositorio ni acceden a Atlas. Compose y multi-stage se incorporan en la Etapa 6
sin modificar esta política de logging.


## Docker Compose — API y MongoDB transaccional

El despliegue de la Entrega Final se define en `docker-compose.yml`. Es una
configuración **académica local**, sin Atlas, credenciales privadas ni configuración
manual del replica set. La API conserva NODE_ENV=production y su política de endpoints.
No presenta alta disponibilidad, autenticación o TLS; no debe exponerse públicamente.

### Desde un clon limpio

Requiere Docker con motor Linux y Docker Compose v2 actual o posterior; se verificó
con Docker 29.9.3 y Compose 5.7.1 en Docker Desktop/Windows. Los siguientes comandos
son iguales en PowerShell y Linux/macOS:

```sh
git clone https://github.com/agostinamasino/ShipNow.git
cd ShipNow
docker compose config
docker compose up --build
```

No copiar un .env ni configurar Atlas para este despliegue. El primer arranque
puede descargar las imágenes y dependencias. La API espera MongoDB healthy antes
de iniciar y su healthcheck tarda unos segundos adicionales. En otra terminal:

```sh
docker compose ps
```

Ambos servicios deben aparecer healthy. Acceder a `/health` y `/api/docs/` en
`http://localhost:3000`. Para ejecución en segundo plano: `docker compose up -d --build`.
`docker compose config` solo representa la configuración; no inicia servicios.

### Servicios, redes y almacenamiento

| Servicio | Función | Persistencia y exposición |
| --- | --- | --- |
| mongo | Imagen oficial MongoDB 8.0.38 fijada por digest; replica set shipnow_rs. | mongo_data en /data/db; sin puerto publicado. |
| api | Imagen multi-stage, usuario node/UID 1000, init y cierre ordenado. | uploads en /app/uploads y logs en /app/logs; puerto publicado solo en 127.0.0.1. |

No se usan container_name ni nombres globales de volúmenes. Compose administra
los recursos bajo su nombre de proyecto. La red backend es interna y solo conecta
API/MongoDB; mongo no está en la red frontend. La API también usa frontend para
publicar el puerto local. Una red exclusivamente interna impedía la publicación
en el motor verificado: esta separación permite acceso local sin exponer MongoDB.

Los tres volúmenes nombrados son independientes. Los nuevos volúmenes de API
reciben los permisos preparados para node. Uploads conserva staging y destino
en un mismo filesystem; logs mantiene los enlaces duros, rotación y auditorías.
MongoDB usa tmpfs en /data/configdb para evitar un volumen anónimo innecesario:
la configuración del replica set de este mongod se conserva en /data/db.

### Inicialización y healthchecks

`docker/mongo/init-replica.js` se monta de solo lectura **solo en MongoDB** y se
invoca mediante mongosh en su healthcheck, cada cinco segundos. No se incorpora
al contexto ni a la imagen de la API.

Si MongoDB informa NotYetInitialized, el script configura exactamente un miembro,
`mongo:27017`, en shipnow_rs y espera la elección en los sondeos posteriores.
Una configuración existente se valida y reutiliza; nunca ejecuta rs.reconfig,
borra datos ni reemplaza una configuración incompatible. Healthy requiere
`isWritablePrimary=true` y el nombre de replica set esperado. Un puerto abierto
sin PRIMARY no alcanza. No hay servicio de inicialización ni dependencia circular.

La API declara depends_on con service_healthy y mantiene su validación productiva
de conexión antes de escuchar. El HEALTHCHECK nativo usa el PORT efectivo. Se
verificó por timestamps que MongoDB alcanzó PRIMARY antes de arrancar el contenedor
API. Tras el arranque, depends_on no gestiona las caídas: Mongoose reconecta,
health pasa a 503/unhealthy y vuelve a 200/healthy sin reiniciar la API.

El replica set de un miembro **habilita transacciones, pero no proporciona alta
disponibilidad**. No usar MongoDB standalone para crear/actualizar/eliminar envíos
o ejecutar seed. Los ejemplos Docker individuales anteriores con standalone sirven
para sus comprobaciones previas, no para demostrar operaciones transaccionales.

### Variables externas y protección frente a Atlas

| Variable de Compose | Default | Uso |
| --- | --- | --- |
| SHIPNOW_HTTP_PORT | 3000 | Puerto publicado, siempre en 127.0.0.1. |
| SHIPNOW_CONTAINER_PORT | 3000 | PORT de la API y destino de la publicación. |
| SHIPNOW_LOG_LEVEL | info | LOG_LEVEL de Winston. |
| SHIPNOW_IMAGE | shipnow:final-stage6 | Etiqueta de la imagen construida; usar imágenes confiables. |

Dentro de la API se establecen NODE_ENV=production y una URI fija:
`mongodb://mongo:27017/shipnow_compose?replicaSet=shipnow_rs`. **No se interpolan
MONGODB_URI, NODE_ENV, PORT ni LOG_LEVEL del .env nativo** y no hay env_file privado
montado en el contenedor. Las variables específicas están comentadas en .env.example.
No se necesitan credenciales para la red local académica; MongoDB permanece aislado
sin puerto host. No se implementan JWT, TLS ni exposición pública.

Si existe un .env, Compose puede leerlo para sus variables específicas; no se debe
imprimir su representación si contiene ajustes privados. La verificación utilizó
un .env ficticio en cwd/project-directory temporales y otro uso con --env-file
explícito: no leyó ni modificó el .env real y comprobó que una URI externa y entorno
heredados no redirigen la API ni habilitan mocks en production.

Ejemplo de puerto host alternativo, sin editar .env:

```powershell
$env:SHIPNOW_HTTP_PORT = '8080'
$env:SHIPNOW_CONTAINER_PORT = '8080'
docker compose up --build
```

```sh
SHIPNOW_HTTP_PORT=8080 SHIPNOW_CONTAINER_PORT=8080 docker compose up --build
```

En ese caso usar `http://localhost:8080`. Elegir un puerto libre; cambiar el puerto
interno mediante SHIPNOW_CONTAINER_PORT también está soportado y fue probado con 3109.
Swagger obtiene su servidor local del PORT interno: mantener ambos puertos iguales
para que Try it out apunte al puerto publicado. Si difieren, la interfaz sigue
accesible pero sus solicitudes deben dirigirse al puerto host correcto con un cliente HTTP.

### Probar el flujo de envíos

Los siguientes ejemplos escriben únicamente fixtures ficticias en el despliegue
local. Conservar los IDs devueltos para consultar sus referencias y tracking.

```powershell
$base = 'http://localhost:3000'
$user = Invoke-RestMethod "$base/api/users" -Method Post -ContentType 'application/json' -Body '{"name":"Cliente ficticio","email":"compose-demo-user@example.com","role":"user"}'
$courier = Invoke-RestMethod "$base/api/users" -Method Post -ContentType 'application/json' -Body '{"name":"Repartidor ficticio","email":"compose-demo-courier@example.com","role":"courier"}'
$orderBody = @{userId=$user._id; destinationAddress='Destino ficticio'} | ConvertTo-Json
$order = Invoke-RestMethod "$base/api/orders" -Method Post -ContentType 'application/json' -Body $orderBody
$shipmentBody = @{orderId=$order._id; courierId=$courier._id} | ConvertTo-Json
$shipment = Invoke-RestMethod "$base/api/shipments" -Method Post -ContentType 'application/json' -Body $shipmentBody
curl.exe -i "$base/api/orders/$($order._id)"
Invoke-RestMethod "$base/api/shipments/$($shipment._id)" -Method Patch -ContentType 'application/json' -Body '{"status":"in_transit"}'
Invoke-RestMethod "$base/api/shipments/$($shipment._id)" -Method Patch -ContentType 'application/json' -Body '{"status":"delivered"}'
curl.exe -i "$base/api/shipments/$($shipment._id)/tracking"
```

En Linux/macOS, crear usuario y repartidor con curl y copiar sus IDs:

```sh
base='http://localhost:3000'
curl -i "$base/api/users" -H 'Content-Type: application/json' -d '{"name":"Cliente ficticio","email":"compose-demo-user@example.com","role":"user"}'
curl -i "$base/api/users" -H 'Content-Type: application/json' -d '{"name":"Repartidor ficticio","email":"compose-demo-courier@example.com","role":"courier"}'
# Sustituir IDs antes de ejecutar:
curl -i "$base/api/orders" -H 'Content-Type: application/json' -d '{"userId":"ID_USER","destinationAddress":"Destino ficticio"}'
curl -i "$base/api/shipments" -H 'Content-Type: application/json' -d '{"orderId":"ID_ORDER","courierId":"ID_COURIER"}'
shipmentId='ID_SHIPMENT'
curl -i -X PATCH "$base/api/shipments/$shipmentId" -H 'Content-Type: application/json' -d '{"status":"in_transit"}'
curl -i -X PATCH "$base/api/shipments/$shipmentId" -H 'Content-Type: application/json' -d '{"status":"delivered"}'
curl -i "$base/api/shipments/$shipmentId/tracking"
```

El pedido pasa a in_progress al crear el envío y a delivered al completarlo.
Tracking conserva assigned, in_transit y delivered. Solo un envío assigned puede
eliminarse; restaura el pedido a pending. No elimina sus comprobantes.
Repetir los emails produce 409: usar fixtures nuevas si ya existen.
Mocks, seed y logger-test responden 404 en este despliegue productivo; Swagger sigue disponible.

### Logs, detención y persistencia

```sh
docker compose ps
docker compose logs --tail 20
# Winston productivo se consulta en sus archivos, no en la consola normal:
docker compose exec api node --input-type=module -e "import fs from 'node:fs';console.log(fs.readFileSync('/app/logs/combined.log','utf8'));"
docker compose exec api node --input-type=module -e "import fs from 'node:fs';console.log(fs.readFileSync('/app/logs/error.log','utf8'));"
docker compose stop
docker compose start
docker compose down
# Sin -v, los volúmenes permanecen:
docker compose up -d
```

Esos comandos sirven en PowerShell y Linux/macOS. Los logs de Compose incluyen
infraestructura MongoDB; la consola normal Winston de producción permanece vacía.
API dispone de stop_grace_period=15s, por encima de los diez segundos del cierre
interno; MongoDB dispone de veinte segundos. No hay reinicios automáticos agresivos.

`down` **sin -v conserva datos, uploads, logs y configuración del replica set**.
**docker compose down -v elimina los volúmenes y sus datos**: no ejecutarlo sobre
un proyecto con información importante. El verificador lo utiliza solo después
de validar su proyecto exclusivo, con recursos ficticios propios.

Para recrear únicamente la API sin perder persistencia:

```sh
docker compose up -d --no-deps --force-recreate api
```

Se verificó que sobreviven usuarios, pedidos, envíos, tracking, archivos y ambos
logs. Después de stop/start y down/up, el replica set reutiliza su configuración,
los datos permanecen y las transacciones siguen funcionando.

### Multi-stage y resultados medidos

El Dockerfile tiene dos etapas reales sobre la misma imagen oficial fijada:
`node:22-bookworm-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee`.
Dependencies ejecuta npm ci --omit=dev; runtime copia node_modules productivos,
package.json y src. No copia lockfile, caché npm, pruebas, helpers Docker, .env,
.git, uploads/logs locales ni dependencias de desarrollo. No hay transpilation
ni etapa artificial de compilación. La allowlist de .dockerignore se conserva.

| Imagen | Tamaño Docker inspect |
| --- | ---: |
| shipnow:final-stage5 | 377.504.743 bytes |
| shipnow:final-stage6 | 374.096.806 bytes |

La reducción medida es 3.407.937 bytes, aproximadamente **3,25 MiB (0,90 %)**.
Multi-stage no garantiza por sí mismo imágenes mucho más pequeñas; aquí mejora
la separación de dependencias/ejecución y conserva cache de instalación. Node
real de la imagen: **v22.23.5**, compatible con el mínimo del proyecto. La API
corre como UID 1000 y conserva HEALTHCHECK y entrega de señales mediante init.
No se realizó un escaneo completo del sistema operativo ni se actualizaron dependencias.

### Verificadores reproducibles y pruebas

Desde la raíz, con Node >=22.21.0 en el host y Docker/Compose activos:

```sh
docker build -t shipnow:final-stage6 .
node docker-tests/verify.mjs --image shipnow:final-stage6
node docker-tests/verify-compose.mjs
# Las tres suites nativas, en recursos independientes de Compose:
npm ci --include=dev
npm run test:regression
npm run test:functional
npm run test:integration
npm test
npm test
```

Los verificadores admiten la ruta del ejecutable Docker como argumento posicional
cuando no está en PATH. Compose usa un proyecto aleatorio shipnow-c6-..., puerto
dinámico en 127.0.0.1, .env ficticio y volúmenes exclusivos; valida las etiquetas
antes de limpiar. Tiene plazo global de 420 segundos, esperas acotadas y cancelación
SIGINT/SIGTERM con intento de limpieza. No utiliza Atlas ni recursos de otro proyecto.
La base se llama shipnow_compose dentro de su instancia exclusiva, no la base del usuario.
No redirigir npm test a esta base: su integración sigue creando otro MongoDB temporal.

Resultados de la Etapa 6: **781 pruebas (274 regresión + 461 funcionales + 46 reales)**,
con las 770 anteriores conservadas y 11 nuevas. Las dos ejecuciones completas pasan
sin limpieza manual. Se conservan las **20 verificaciones Docker individuales** y
se incorporan **15 verificaciones Compose**: configuración, orden de arranque,
endpoints, flujo transaccional, conflictos/eliminación, archivos, permisos/logs,
error real de lectura, reemplazo de API, caída/recuperación, stop/start, down/up y
continuidad transaccional. Todos los recursos temporales se eliminan, conservando
las imágenes de las etapas previas y shipnow:final-stage6.

### Solución de problemas y límites

- Docker apagado o motor Windows: iniciar Docker Desktop y seleccionar contenedores Linux.
- Puerto 3000 ocupado: definir SHIPNOW_HTTP_PORT con otro puerto libre.
- MongoDB unhealthy: revisar docker compose ps y los resultados de su healthcheck;
  una configuración persistida incompatible se rechaza, no se reconfigura ni se borra.
- API unhealthy: revisar MongoDB, permisos de volúmenes y logs/error.log; depende
  de conexión inicial y recupera disponibilidad al reconectar después de una caída.
- Script de inicialización no encontrado: conservar docker/mongo/init-replica.js
  junto al Compose; debe poder montarse de solo lectura en MongoDB.
- Volúmenes anteriores con permisos incompatibles: respaldar y revisar permisos
  administrativamente; no ejecutar la API como root ni borrar datos para resolverlo.
- Red académica sin autenticación/TLS y replica set de un miembro: no es un despliegue
  público ni de alta disponibilidad. Mantener respaldos de MongoDB, uploads y logs.
- Ejecución local usa Node/.env propios; Docker individual requiere MongoDB externo
  accesible; Compose administra su MongoDB. Testing siempre usa recursos temporales separados.
