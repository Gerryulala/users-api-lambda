# Users API - Prueba Tecnica NodeJS

Microservicio de gestion de usuarios para una plataforma interna. Permite alta, consulta, actualizacion y baja de usuarios, autenticacion con JWT y proteccion de datos personales (email, telefono y CURP) con cifrado **AES-256-GCM** antes de guardarlos en MongoDB. La misma aplicacion de Express se despliega en **AWS Lambda + API Gateway** mediante **Serverless Framework** y `serverless-http`.

## Stack

- **Node.js 20+** y **TypeScript** (ESM, `module: nodenext`)
- **Express 5** para rutas, middlewares de autenticacion/validacion y manejo centralizado de errores
- **MongoDB** con **Mongoose 9** (compatible con Amazon DocumentDB)
- **AWS Lambda + API Gateway HTTP API** con **Serverless Framework 4** y `serverless-http`
- **Zod 4** para validacion de entrada
- **bcryptjs** para hash de contrasenas
- **jsonwebtoken** para JWT
- **Jest 30 + @swc/jest + supertest** para pruebas
- **ESLint 10 + typescript-eslint** para lint

## Arquitectura

Separacion por capas: `routes -> controllers -> services -> repositories`, con la logica de negocio independiente de Express y de Lambda.

```
src/
  app.ts                      # Construye la app Express (middlewares, rutas, errores)
  server.ts                   # Ejecucion local con Express directo
  lambda.ts                   # Handler de AWS Lambda (serverless-http) + conexion cacheada
  container.ts                # Inyeccion de dependencias (repositorio, servicios, crypto)
  config/
    env.ts                    # Carga y valida variables de entorno; arma el keyring
    db.ts                     # Conexion Mongoose reutilizable entre invocaciones Lambda
  domain/
    user.ts                   # Entidades, DTOs y tipos de dominio
    auth.ts                   # Tipos de autenticacion
  models/
    user.model.ts             # Schema Mongoose e indices
  repositories/
    user.repository.ts        # Interfaz UserRepository + implementacion Mongoose
  services/
    user.service.ts           # Reglas de negocio y autorizacion de usuarios
    auth.service.ts           # Login y firma/verificacion de JWT
  controllers/
    user.controller.ts
    auth.controller.ts
  routes/
    user.routes.ts
    auth.routes.ts
  middlewares/
    auth.middleware.ts        # Autenticacion Bearer y autorizacion por rol
    validate.middleware.ts    # Validacion con Zod (body/query/params)
    error.middleware.ts       # Manejo centralizado de errores
    request-context.middleware.ts # Correlation id y log de acceso
  validators/
    user.validator.ts
    auth.validator.ts
  utils/
    crypto.ts                 # AES-256-GCM, keyring con versiones y blind index HMAC
    password.ts               # Interfaz PasswordHasher + bcrypt
    errors.ts                 # Errores de aplicacion (status/code/message)
    logger.ts                 # Logger JSON estructurado
    request.ts                # Helpers para datos validados y actor autenticado
  scripts/
    seed-admin.ts             # Crea el primer usuario ADMIN
  types/
    express.d.ts              # Aumento de tipos de Express (requestId, user, validated)
tests/
  unit/                       # crypto, user.service, auth.service, env
  integration/                # Pruebas HTTP con supertest
  helpers/                    # Repositorio en memoria y harness de pruebas
```

## Modelo de usuario

Coleccion `users`:

| Campo | Tipo | Reglas |
|---|---|---|
| `nombre` | string | Requerido, 2-100 caracteres |
| `email` | objeto cifrado | Requerido, formato valido, unico. Se guarda cifrado (`{ v, iv, tag, ct }`) |
| `emailHash` | string | Indice ciego HMAC-SHA256 del email normalizado. Indice unico |
| `telefono` | objeto cifrado | Opcional, 10 digitos. Se guarda cifrado |
| `curp` | objeto cifrado | Opcional, 18 caracteres con formato CURP. Se guarda cifrado |
| `passwordHash` | string | Requerido, hash bcrypt. Nunca se devuelve |
| `rol` | enum | `ADMIN` \| `USER`. Por defecto `USER` |
| `estatus` | enum | `ACTIVO` \| `INACTIVO` |
| `createdAt` / `updatedAt` | date | Automaticos (`timestamps: true`) |

### Respuesta publica de usuario

El servicio descifra `email`, `telefono` y `curp` al construir la respuesta y **nunca** incluye `passwordHash`, `emailHash` ni los objetos cifrados:

```json
{
  "id": "665f1c2ab8f4e2a1c9d0e123",
  "nombre": "Maria Lopez",
  "email": "maria@example.com",
  "telefono": "5512345678",
  "curp": "LOMM900101MDFRRN09",
  "rol": "USER",
  "estatus": "ACTIVO",
  "createdAt": "2026-01-15T12:00:00.000Z",
  "updatedAt": "2026-01-15T12:00:00.000Z"
}
```

`telefono` y `curp` se omiten de la respuesta si no estan definidos.

### Indices

- `{ emailHash: 1 }` **unico** (`uniq_email_hash`): garantiza unicidad del email a nivel de base de datos aunque el email este cifrado (y cubre condiciones de carrera).
- `{ estatus: 1, createdAt: -1 }` (`idx_estatus_created_at`): optimiza el listado paginado ordenado por fecha con filtro opcional por estatus.

Todos son indices estandar de MongoDB, compatibles con DocumentDB.

## Endpoints

| Metodo | Ruta | Auth | Descripcion |
|---|---|---|---|
| `GET` | `/health` | Publica | Health check |
| `POST` | `/auth/login` | Publica | Recibe `email` y `password`; devuelve JWT de acceso |
| `POST` | `/users` | `ADMIN` | Alta de usuario. Responde `201` sin password |
| `GET` | `/users/:id` | `ADMIN` o el propio usuario | Consulta por id con datos descifrados |
| `GET` | `/users` | `ADMIN` | Listado paginado (`page`, `limit`) con filtro opcional `estatus` |
| `PATCH` | `/users/:id` | `ADMIN` o el propio usuario | Actualizacion parcial. Un `USER` no puede cambiar su `rol` ni su `estatus` |
| `DELETE` | `/users/:id` | `ADMIN` | Baja fisica del usuario. Responde `204` |

Formato de errores (siempre consistente, sin stack traces):

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Datos de entrada invalidos",
    "details": [
      { "field": "email", "message": "Formato de email invalido" }
    ]
  }
}
```

Codigos usados: `400` validacion/JSON/ID invalido, `401` sin token o token invalido/expirado/credenciales incorrectas, `403` autenticado sin permisos (rol insuficiente, acceso a otro usuario, cambio de rol/estatus prohibido, usuario inactivo), `404` recurso inexistente, `409` email duplicado, `500` error interno generico.

Paginacion (`GET /users?page=1&limit=10&estatus=ACTIVO`):

```json
{
  "data": [ /* usuarios */ ],
  "pagination": { "page": 1, "limit": 10, "total": 25, "totalPages": 3 }
}
```

Valores por defecto: `page=1`, `limit=10`, maximo `limit=100`.

## Decisiones de diseno

### 1. Email cifrado + busqueda y unicidad (indice ciego)

El email debe guardarse cifrado pero tambien debe buscarse para el login y validarse su unicidad. Un cifrado aleatorio (AES-GCM con IV aleatorio) produce textos cifrados distintos para el mismo email, por lo que no permite indexar ni consultar por igualdad.

**Solucion:** se almacenan dos valores por cada email:

1. `email`: el email normalizado (`trim` + minusculas) cifrado con AES-256-GCM.
2. `emailHash`: un **indice ciego** determinista `HMAC-SHA256(emailNormalizado, BLIND_INDEX_KEY)`. Sobre este campo se crea un **indice unico**.

Asi:
- La unicidad se valida con `findByEmailHash` y la garantiza el indice unico (`emailHash`).
- El login normaliza el email, calcula el mismo HMAC y busca el documento; luego compara el password con bcrypt.
- En la base no queda el email en claro ni un hash simple reversible/atacable por diccionario sin la llave HMAC.
- El indice ciego usa una llave **separada** de la llave de cifrado (`BLIND_INDEX_KEY` distinta de `ENCRYPTION_KEY`).

Trade-offs documentados: el indice ciego permite igualdad (no busquedas parciales ni ordenamiento por email), y si se rota `BLIND_INDEX_KEY` habria que recalcular `emailHash` de todos los documentos (proceso de reindexacion). Para rotar la llave de **cifrado** no hace falta reindexar gracias a la version de llave (ver punto 2).

### 2. Cifrado AES-256-GCM con rotacion de llave

Implementado en `src/utils/crypto.ts` con el modulo nativo `node:crypto`:

- Algoritmo `aes-256-gcm`, IV aleatorio de 12 bytes por cada operacion, tag de autenticacion de 16 bytes.
- Cada campo cifrado se guarda como `{ v, iv, tag, ct }` (version de llave, IV, tag y texto cifrado en base64). Con eso se puede descifrar y verificar integridad sin nada mas.
- Se usa **AAD** (Additional Authenticated Data) con el nombre del campo (`email`, `telefono`, `curp`) para que un valor cifrado no pueda reutilizarse en otro campo.
- **Rotacion de llave:** la version actual se configura con `ENCRYPTION_KEY_VERSION` y `ENCRYPTION_KEY`; las llaves anteriores se pasan en `ENCRYPTION_PREVIOUS_KEYS` (JSON `{"1":"<llave>"}`). Los datos nuevos se cifran con la version actual; al descifrar se elige la llave segun el campo `v` del documento. El cambio de llave no requiere migracion inmediata.
- Cualquier alteracion de `ct`, `tag`, `iv`, version o AAD hace fallar el descifrado (GCM es AEAD).

### 3. Contrasenas

- Hash con **bcrypt** (`bcryptjs`), costo configurable con `BCRYPT_ROUNDS` (por defecto 10).
- Validacion: minimo 8 caracteres y maximo 72 (limite de bcrypt para no truncar silenciosamente).
- El hash nunca se incluye en respuestas ni en logs.

### 4. JWT y autorizacion (401 vs 403)

- Firma `HS256` con `JWT_SECRET`, expiracion configurable (`JWT_EXPIRES_IN`, por defecto `1h`), `issuer` y `audience`; payload `{ sub: userId, rol }`.
- El middleware `createAuthenticate` valida presencia/formato del header `Authorization: Bearer ...` y verifica firma, expiracion, issuer, audience, `sub` y rol. Cualquier fallo responde **401**.
- `requireRole('ADMIN')` y las comprobaciones del servicio (propietario o ADMIN) responden **403** cuando el usuario esta autenticado pero no tiene permisos.
- Reglas del servicio:
  - `POST /users`, `GET /users`, `DELETE /users/:id`: solo `ADMIN` (403 para `USER`).
  - `GET/PATCH /users/:id`: `ADMIN` o el propio usuario (403 para otro `USER`).
  - En `PATCH`, un `USER` que intente cambiar `rol` o `estatus` recibe **403**.
- Login: credenciales incorrectas o email inexistente -> **401** (mensaje generico, sin revelar si el email existe); usuario `INACTIVO` con credenciales correctas -> **403**.

### 5. Baja: fisica (justificacion)

`DELETE /users/:id` realiza una **baja fisica** (`deleteOne`). Se eligio frente a una baja logica porque:

- Minimiza la retencion de datos personales cifrados (principio de minimizacion de datos) y no hay requisito de auditoria historica en el enunciado.
- Simplifica el modelo: `estatus: INACTIVO` ya cubre la desactivacion reversible via `PATCH`, sin mezclar "inactivo" con "eliminado".
- Libera el email para que pueda registrarse de nuevo, cosa que una baja logica impediria por el indice unico de `emailHash`.
- Responde `204 No Content`; si el id no existe responde `404`.

Si en el futuro se requiriera trazabilidad/auditoria, se podria migrar a baja logica con `deletedAt` y un indice unico parcial, ajustando el listado para excluir eliminados.

### 6. Validacion y manejo de errores

- Esquemas **Zod** estrictos (rechazan campos desconocidos) para `body`, `query` y `params` en todos los endpoints. Los errores devuelven `400` con `details` por campo.
- El middleware de errores centraliza: `AppError` (400/401/403/404/409), `ZodError`, duplicado de Mongo (`11000` -> 409), `CastError`, JSON malformado y errores inesperados (`500` generico).
- No se devuelven stack traces ni mensajes internos. En logs estructurados solo se registran metadatos (`requestId`, metodo, ruta, status, codigo, duracion, nombre de error); nunca body, tokens, passwords ni datos personales.

### 7. Reutilizacion de conexion en Lambda

- `src/config/db.ts` cachea la promesa de `mongoose.connect` a nivel de modulo. En Lambda el contenedor se reutiliza entre invocaciones, por lo que no se abre una conexion por request. Si la conexion falla, se limpia la promesa para permitir reintento.
- `src/lambda.ts` inicializa la app y el handler `serverless-http` una sola vez (cache en promesa) y pone `context.callbackWaitsForEmptyEventLoop = false` para permitir el congelamiento del contenedor.
- Opciones de conexion: `retryWrites: false` (requerido por DocumentDB, aceptado tambien por MongoDB), `tls` segun `MONGODB_TLS`, `serverSelectionTimeoutMS`, `maxPoolSize: 5`, `bufferCommands: false`.

### 8. Compatibilidad con Amazon DocumentDB

- Se usan solo operaciones estandar: `find` con `sort/skip/limit`, `countDocuments`, `findById`, `findOne`, `findByIdAndUpdate`, `deleteOne`, `create`.
- No se usan pipelines de agregacion ni operadores especiales.
- Indices estandar (unico simple y compuesto).
- Conexion con `retryWrites=false` y soporte de TLS via `MONGODB_TLS=true`.
- `autoIndex` de Mongoose crea los indices al inicializar el modelo; en produccion tambien pueden crearse manualmente (ver Indices).

### 9. Logs estructurados y correlation id

- `src/utils/logger.ts` emite JSON en una linea (`timestamp`, `level`, `message`, campos).
- Cada request recibe (o respeta si es valido) `x-correlation-id`, se devuelve en la respuesta y se incluye en logs de acceso y de error.

### 10. Primer usuario ADMIN (seed)

`pnpm seed:admin` ejecuta `src/scripts/seed-admin.ts`. Lee `SEED_ADMIN_NOMBRE`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, y opcionalmente `SEED_ADMIN_TELEFONO` y `SEED_ADMIN_CURP`. Crea el usuario con rol `ADMIN` usando el mismo servicio (cifrado y hash); si ya existe un usuario con ese email, no lo duplica y termina correctamente.

## Variables de entorno

Copia `.env.example` a `.env` y reemplaza los secretos de ejemplo.

| Variable | Requerida | Default | Descripcion |
|---|---|---|---|
| `NODE_ENV` | No | `development` | Ambiente |
| `PORT` | No | `3000` | Puerto HTTP local |
| `LOG_LEVEL` | No | `info` | `debug` \| `info` \| `warn` \| `error` \| `silent` |
| `MONGODB_URI` | Si | - | URI de MongoDB/Atlas/DocumentDB |
| `MONGODB_DB_NAME` | No | - | Nombre de base de datos (opcional) |
| `MONGODB_TLS` | No | `false` | `true` para DocumentDB / Atlas con TLS |
| `JWT_SECRET` | Si | - | Secreto JWT, minimo 32 caracteres |
| `JWT_EXPIRES_IN` | No | `1h` | Expiracion del token (formato `jsonwebtoken`, p. ej. `15m`, `1h`) |
| `JWT_ISSUER` | No | `users-api` | Issuer del JWT |
| `JWT_AUDIENCE` | No | `users-api-clients` | Audience del JWT |
| `ENCRYPTION_KEY` | Si | - | Llave AES-256 actual: 32 bytes en hex (64 chars) o base64 |
| `ENCRYPTION_KEY_VERSION` | No | `1` | Version de la llave actual |
| `ENCRYPTION_PREVIOUS_KEYS` | No | - | JSON opcional `{"1":"<llave>"}` con llaves anteriores para rotacion |
| `BLIND_INDEX_KEY` | Si | - | Llave HMAC-SHA256 (32 bytes hex/base64) para el indice ciego del email |
| `BCRYPT_ROUNDS` | No | `10` | Costo bcrypt (4-15) |
| `SEED_ADMIN_NOMBRE` | Seed | `Administrador` | Nombre del admin inicial |
| `SEED_ADMIN_EMAIL` | Seed | - | Email del admin inicial |
| `SEED_ADMIN_PASSWORD` | Seed | - | Password del admin inicial (min. 8) |
| `SEED_ADMIN_TELEFONO` | Seed | - | Telefono opcional (10 digitos) |
| `SEED_ADMIN_CURP` | Seed | - | CURP opcional |

Genera llaves de 32 bytes:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## Ejecucion local

Requisitos: Node.js 20+, pnpm 12 y MongoDB local (por ejemplo `docker run -d -p 27017:27017 --name mongo-users mongo:7`) o MongoDB Atlas free tier.

```bash
pnpm install
cp .env.example .env    # ajusta secretos y MONGODB_URI
pnpm seed:admin         # crea el primer ADMIN con las variables SEED_ADMIN_*
pnpm dev                # Express directo con recarga (tsx watch) en http://localhost:3000
```

Alternativas:

```bash
pnpm build && pnpm start        # build a dist/ y ejecucion local con Node
pnpm offline                    # serverless-offline (requiere serverless login/licencia v4)
```

> Nota: Serverless Framework v4 requiere iniciar sesion (`pnpm exec serverless login`) o configurar `SERVERLESS_ACCESS_KEY`/`SERVERLESS_LICENSE_KEY` para usar `serverless offline` o `deploy`. El modo `pnpm dev` no depende de Serverless.

### Ejemplos con curl

```bash
# Health
curl -i http://localhost:3000/health

# Login (guarda el token)
TOKEN=$(curl -s -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"Admin1234!"}' \
  | node -pe "JSON.parse(require('fs').readFileSync(0,'utf8')).accessToken")
```

Respuesta de login:

```json
{
  "accessToken": "<jwt>",
  "tokenType": "Bearer",
  "expiresIn": "1h"
}
```

```bash
# Crear usuario (ADMIN)
curl -s -X POST http://localhost:3000/users \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "nombre": "Maria Lopez",
    "email": "maria@example.com",
    "telefono": "5512345678",
    "curp": "LOMM900101MDFRRN09",
    "password": "Password123!"
  }'

# Consultar por id
curl -s http://localhost:3000/users/<ID> -H "Authorization: Bearer $TOKEN"

# Listar paginado con filtro
curl -s "http://localhost:3000/users?page=1&limit=10&estatus=ACTIVO" \
  -H "Authorization: Bearer $TOKEN"

# Actualizacion parcial (ADMIN o propio usuario)
curl -s -X PATCH http://localhost:3000/users/<ID> \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"nombre": "Maria Lopez Actualizada", "telefono": "5598765432"}'

# Baja (ADMIN)
curl -i -X DELETE http://localhost:3000/users/<ID> \
  -H "Authorization: Bearer $TOKEN"
```

Tambien tienes ejemplos listos para importar en Postman en `postman/users-api.postman_collection.json` (ejecuta primero `Login ADMIN` para guardar `adminToken` y luego `Crear usuario (ADMIN)` que guarda `userId`).

## Pruebas

```bash
pnpm test            # Jest (unitarias + integracion HTTP)
pnpm test:coverage   # con cobertura
pnpm typecheck       # TypeScript estricto
pnpm lint            # ESLint
pnpm build           # compila a dist/
```

Cobertura de pruebas incluida:

- **Unitarias de cifrado** (`tests/unit/crypto.test.ts`): round-trip, IV aleatorio, deteccion de alteraciones en ct/tag/iv/version, AAD, rotacion de llaves y blind index.
- **Unitarias de servicio de usuarios** (`tests/unit/user.service.test.ts`): creacion con cifrado en reposo, email unico normalizado, defaults, permisos, paginacion/filtro, actualizaciones parciales, prohibicion de cambio de rol/estatus para `USER`, baja y manejo de duplicados.
- **Unitarias de autenticacion** (`tests/unit/auth.service.test.ts`): login, 401 vs 403, expiracion, firma y rol en JWT.
- **Unitarias de configuracion** (`tests/unit/env.test.ts`): variables requeridas, defaults y armado del keyring con rotacion.
- **Integracion HTTP** (`tests/integration/api.test.ts`): toda la API con `supertest` sobre Express, usando un repositorio en memoria que cumple el contrato `UserRepository` (validaciones 400, 401, 403, 404, 409, 201, 204, errores 500 sin fuga de datos y logs sin secretos).

Nota: las pruebas no requieren MongoDB porque la capa de servicio depende de la interfaz `UserRepository`. La implementacion Mongoose (`MongooseUserRepository`) se usa en ejecucion real y compila con el mismo contrato.

## AWS Lambda y Serverless Framework

`serverless.yml` define:

- Runtime `nodejs20.x`, API Gateway tipo `httpApi` con CORS y una ruta catch-all `httpApi: '*'`.
- Handler `dist/lambda.handler` (`serverless-http` envolviendo la app Express).
- Variables de entorno inyectadas desde el entorno/CI (secretos nunca en el repo; para produccion se recomienda AWS Secrets Manager o SSM Parameter Store con `${ssm:/ruta}` o `serverless-secrets`/variables resueltas en despliegue).
- Plugin `serverless-offline` para pruebas locales.

```bash
pnpm build
pnpm offline              # local via serverless-offline (requiere cuenta/licencia v4)
pnpm deploy               # build + despliegue (requiere credenciales AWS y licencia v4)
```

En AWS, el handler cachea conexion y handler entre invocaciones (cold start vs warm). Para DocumentDB configurar `MONGODB_URI` con TLS y `MONGODB_TLS=true`.

## Puntos extra implementados

- **Pipeline de CI** (`.github/workflows/ci.yml`): lint + typecheck + pruebas + build.
- **Rotacion de llave de cifrado** con version en el dato cifrado (`v`) y llaves anteriores en `ENCRYPTION_PREVIOUS_KEYS`.
- **Logs estructurados JSON con correlation id** (`x-correlation-id`).
- **Compatible con DocumentDB** (`retryWrites=false`, TLS, consultas e indices estandar).
- **Coleccion Postman** incluida.
- **Tests de integracion HTTP** con supertest.

## Notas y posibles mejoras

- Se uso **TypeScript 6** en lugar de 7 porque `typescript-eslint` (y otras herramientas) aun no soportan la API de TypeScript 7; el codigo mantiene toda la configuracion estricta (`strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`).
- No se implementaron refresh tokens/revocacion: un JWT sigue siendo valido hasta expirar aunque el usuario se elimine o desactive (se recomienda expiracion corta o lista de revocacion/version de token). Si un usuario `INACTIVO` intenta hacer login se rechaza con 403, pero un token emitido antes de desactivarlo no se invalida automaticamente.
- No hay validacion externa de CURP/CP ni rate limiting; se podrian anadir como middleware/servicio externo con timeout.
- En `PATCH` no se permite limpiar `telefono`/`curp` (no se acepta `null`); se podria extender si se requiere.
- No se incluyo infraestructura IaC mas alla de `serverless.yml` (VPC/roles IAM adicionales para DocumentDB).
