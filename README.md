# Users API - Prueba Tecnica NodeJS

Microservicio de usuarios con **Node.js 20+, TypeScript, Express 5, MongoDB/Mongoose, AWS Lambda (Serverless Framework + serverless-http)**.

- Alta, consulta, actualizacion y baja de usuarios.
- Login con **JWT**.
- Cifrado **AES-256-GCM** de `email`, `telefono` y `curp` antes de guardar en MongoDB.
- Contrasenas con **bcrypt** (nunca se devuelven).
- Validacion con **Zod** y manejo centralizado de errores.
- Capas separadas: `routes -> controllers -> services -> repositories`.

## Servicio desplegado en AWS

El proyecto tambien esta desplegado en AWS Lambda + API Gateway:

- **URL base:** `https://kzhizeozp3.execute-api.us-east-2.amazonaws.com`
- **Region:** `us-east-2`
- **Health check:** `https://kzhizeozp3.execute-api.us-east-2.amazonaws.com/health`
- **CloudFormation stack:** `users-api-lambda-dev`
- **Funcion Lambda:** `users-api-lambda-dev-api`
- **API Gateway:** HTTP API `kzhizeozp3`
- **Base de datos:** MongoDB Atlas (`users_api`)

## Estructura

```
src/
  app.ts / server.ts / lambda.ts   # Express local y handler Lambda
  config/                          # variables de entorno y conexion MongoDB cacheada
  domain/                          # tipos y DTOs
  models/                          # schema Mongoose e indices
  repositories/                    # contrato UserRepository + implementacion Mongoose
  services/                        # logica de usuarios y auth (JWT)
  controllers/ routes/ middlewares/ validators/ utils/
  scripts/seed-admin.ts            # crea el primer ADMIN
tests/                             # unitarias + integracion HTTP (Jest + supertest)
postman/users-api.postman_collection.json
serverless.yml
```

## Ejecutar en local

Requisitos: Node.js 20+, pnpm 12 y MongoDB local o Atlas.

```bash
pnpm install
cp .env.example .env    # ajustar secretos y MONGODB_URI
pnpm seed:admin         # crea el ADMIN con las variables SEED_ADMIN_*
pnpm dev                # http://localhost:3000
```

### Crear el primer usuario ADMIN

El primer ADMIN se crea con el script `src/scripts/seed-admin.ts`, que lee del `.env`:

```env
SEED_ADMIN_NOMBRE=Administrador
SEED_ADMIN_EMAIL=admin@example.com
SEED_ADMIN_PASSWORD=Admin1234!
SEED_ADMIN_TELEFONO=5512345678
SEED_ADMIN_CURP=GODE561231HDFRRN09
```

Con MongoDB corriendo, ejecuta:

```bash
pnpm seed:admin
```

Esto inserta el usuario con rol `ADMIN`, cifra sus datos y hashea el password. Si ya existe un usuario con ese email, no lo duplica. Despues puedes iniciar sesion con ese email y password:

```bash
curl -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"Admin1234!"}'
```

Generar llaves de 32 bytes:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Otras opciones:

```bash
pnpm build && pnpm start                          # build + Node local
pnpm test                                         # pruebas (no requieren MongoDB)
pnpm lint && pnpm typecheck                       # calidad de codigo
pnpm build && pnpm offline                        # serverless-offline
pnpm deploy                                       # Lambda + API Gateway
```

> `serverless offline` / `deploy` requieren cuenta o `SERVERLESS_ACCESS_KEY` de Serverless Framework v4.

## Desplegar en AWS (Lambda + API Gateway)

Requisitos:

- Credenciales de AWS con permisos para CloudFormation, Lambda, API Gateway, IAM y S3 (en `~/.aws/credentials` o variables de entorno; nunca en el repo).
- Serverless Framework v4 autenticado: `pnpm exec serverless login` o definir `SERVERLESS_ACCESS_KEY`.
- Una base de datos accesible desde AWS (MongoDB Atlas o DocumentDB): en `.env` usar `MONGODB_URI` de Atlas/DocumentDB y `MONGODB_TLS=true`. Una URI `mongodb://127.0.0.1...` no es accesible desde Lambda.

`serverless.yml` define runtime `nodejs22.x`, region `us-east-2` (configurable con `AWS_REGION`), empaqueta la Lambda con el esbuild integrado de Serverless (`build.esbuild`, `bundle: true`) usando `src/lambda.ts` con `serverless-http`, y pasa las variables del `.env` como environment variables de la funcion.

```bash
pnpm deploy   # pnpm build + serverless deploy
```

Resultado esperado:

```
Deploying "users-api-lambda" to stage "dev" (us-east-2)
Service deployed to stack users-api-lambda-dev

endpoint: https://kzhizeozp3.execute-api.us-east-2.amazonaws.com
functions:
  api: users-api-lambda-dev-api
```

## Variables de entorno

Copia `.env.example` a `.env` (el `.env` real no se sube al repo).

| Variable | Requerida | Descripcion |
|---|---|---|
| `PORT` | No | Puerto local, por defecto `3000` |
| `MONGODB_URI` | Si | URI de MongoDB/Atlas/DocumentDB |
| `MONGODB_DB_NAME` | No | Nombre de la base |
| `MONGODB_TLS` | No | `true` para DocumentDB/Atlas |
| `JWT_SECRET` | Si | Secreto JWT, minimo 32 caracteres |
| `JWT_EXPIRES_IN` | No | Expiracion del token, por defecto `1h` |
| `ENCRYPTION_KEY` | Si | Llave AES-256 actual (32 bytes hex o base64) |
| `ENCRYPTION_KEY_VERSION` | No | Version de llave actual, por defecto `1` |
| `ENCRYPTION_PREVIOUS_KEYS` | No | JSON `{"1":"<llave>"}` con llaves anteriores para rotacion |
| `BLIND_INDEX_KEY` | Si | Llave HMAC-SHA256 para el indice ciego del email |
| `BCRYPT_ROUNDS` | No | Costo bcrypt, por defecto `10` |
| `AWS_REGION` | No | Region de AWS para `pnpm deploy`, por defecto `us-east-2` |
| `SEED_ADMIN_NOMBRE`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | Seed | Datos del primer ADMIN |
| `SEED_ADMIN_TELEFONO`, `SEED_ADMIN_CURP` | Seed | Opcionales |

## Endpoints

| Metodo | Ruta | Auth | Descripcion |
|---|---|---|---|
| `GET` | `/health` | Publica | Health check |
| `POST` | `/auth/login` | Publica | Recibe `email` y `password`; devuelve JWT |
| `POST` | `/users` | `ADMIN` | Alta de usuario (`201`, sin password) |
| `GET` | `/users/:id` | `ADMIN` o el propio usuario | Consulta por id con datos descifrados |
| `GET` | `/users` | `ADMIN` | Listado paginado (`page`, `limit`) y filtro opcional `estatus` |
| `PATCH` | `/users/:id` | `ADMIN` o el propio usuario | Actualizacion parcial; un `USER` no puede cambiar `rol` ni `estatus` |
| `DELETE` | `/users/:id` | `ADMIN` | Baja del usuario (`204`) |

Respuesta de error consistente (sin stack traces):

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Datos de entrada invalidos", "details": [] } }
```

Codigos: `400` validacion, `401` sin token/token invalido/credenciales incorrectas, `403` sin permisos o cuenta inactiva, `404` no encontrado, `409` email duplicado, `500` error interno generico.

Listado: `GET /users?page=1&limit=10&estatus=ACTIVO` (defaults `page=1`, `limit=10`, max `100`).

## Ejemplos de uso

```bash
# Login
curl -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"Admin1234!"}'

# Crear usuario (con el accessToken anterior)
curl -X POST http://localhost:3000/users \
  -H "Authorization: Bearer <TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"nombre":"Maria Lopez","email":"maria@example.com","telefono":"5512345678","curp":"LOMM900101MDFRRN09","password":"Password123!"}'

# Consultar por id
curl http://localhost:3000/users/<ID> -H "Authorization: Bearer <TOKEN>"

# Listar paginado
curl "http://localhost:3000/users?page=1&limit=10&estatus=ACTIVO" -H "Authorization: Bearer <TOKEN>"

# Actualizar parcialmente
curl -X PATCH http://localhost:3000/users/<ID> \
  -H "Authorization: Bearer <TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"nombre":"Maria Actualizada"}'

# Eliminar
curl -X DELETE http://localhost:3000/users/<ID> -H "Authorization: Bearer <TOKEN>"
```

Tambien incluye ejemplos en Postman: `postman/users-api.postman_collection.json`.

La coleccion tiene un selector de URL para probar local o AWS:

- `localBaseUrl`: `http://localhost:3000`
- `awsBaseUrl`: `https://kzhizeozp3.execute-api.us-east-2.amazonaws.com`
- `target`: `local` o `aws` (un pre-request script actualiza `baseUrl` automaticamente)

Para probar el servicio desplegado, en Postman abre la coleccion -> **Variables**, cambia `target` a `aws` y ejecuta **Login ADMIN**, **Crear usuario**, **Consultar**, **Listar**, etc. Para local, vuelve `target` a `local`.

## Pruebas

```bash
pnpm test            # 5 suites, 56 pruebas (unitarias + integracion HTTP)
pnpm test:coverage
pnpm lint
pnpm typecheck
pnpm build
```

- Unitarias: cifrado AES-256-GCM/rotacion/blind index, servicio de usuarios, auth/JWT y configuracion.
- Integracion: todos los endpoints HTTP con `supertest` usando un repositorio en memoria con el contrato `UserRepository`.
- CI en `.github/workflows/ci.yml`: lint + typecheck + tests + build.

## Decisiones de diseno (resumen)

- **Email cifrado y buscable:** se guarda cifrado con AES-256-GCM y ademas un indice ciego `emailHash = HMAC-SHA256(email normalizado, BLIND_INDEX_KEY)` con indice unico. Sirve para validar unicidad y para el login sin guardar el email en claro.
- **Cifrado:** AES-256-GCM con `node:crypto`, IV aleatorio y tag de autenticacion por valor. Cada campo cifrado guarda `{ v, iv, tag, ct }`; `v` es la version de llave (soporta rotacion con `ENCRYPTION_PREVIOUS_KEYS`). Se usa AAD con el nombre del campo para evitar reutilizacion entre campos.
- **Contrasenas:** bcrypt con costo configurable; nunca se guardan ni devuelven en claro.
- **JWT:** firma HS256 con expiracion, issuer y audience. `401` si falta/invalido/expira; `403` si el usuario autenticado no tiene permisos (rol o recurso ajeno).
- **Baja:** fisica (`deleteOne`) para minimizar retencion de datos personales, liberar el email y porque `estatus: INACTIVO` ya cubre la desactivacion reversible.
- **Indices:** `emailHash` unico (`uniq_email_hash`) y `{ estatus: 1, createdAt: -1 }` (`idx_estatus_created_at`).
- **Validacion y errores:** esquemas Zod estrictos en body/query/params; middleware central que no expone stack traces ni datos sensibles en respuestas ni logs.
- **DocumentDB:** solo consultas e indices estandar, sin aggregation pipeline; conexion con `retryWrites=false` y TLS configurable (`MONGODB_TLS`).
- **Lambda:** conexion Mongoose y handler `serverless-http` cacheados a nivel de modulo para reutilizarse entre invocaciones; `callbackWaitsForEmptyEventLoop = false`.
- **Logs:** JSON estructurado con `x-correlation-id`.
