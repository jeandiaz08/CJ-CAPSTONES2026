# NexusWST: instrucciones de instalación

**Contenido:** base de NexusWST, commit `c6d0147`, rama `main` del repositorio. El código está en la carpeta `NexsusWST/`; todos los comandos se ejecutan desde ella.

## 1. Requisitos

- Docker con Docker Compose 2.24 o superior.
- `make` (opcional) y acceso a Internet para construir las imágenes.

## 2. Levantar en desarrollo

Incluye datos y usuarios de demostración.

```bash
cp .env.example .env      # cambiar los valores que dicen CAMBIAR
make up
```

Sin `make`, primero se compila el tema de Keycloak (no viene compilado y Keycloak lo necesita):

```bash
docker run --rm -v "$PWD/infrastructure/keycloak/theme:/app" -w /app node:22-bookworm-slim sh docker-build.sh
docker compose up -d --build
```

La aplicación queda en http://localhost. La contraseña de las cuentas demo es **solo de desarrollo: no reutilizarla**.

## 3. Levantar en producción

Completar antes la sección 4.

```bash
make prod-up
```

Sin `make`, compilar el tema como en la sección 2 y luego:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

> **Advertencia:** en un servidor no usar `docker compose up` sin `-f`. Ese comando carga `docker-compose.override.yml`, con usuarios demo y datos ficticios.

## 4. Antes de producción

1. Copiar `.env.example` a `.env` y ajustar:

   | Variable | Valor |
   |---|---|
   | `APP_ENV` | `production` |
   | `LOG_LEVEL` | `info` |
   | `KC_WEB_DIRECT_GRANTS` | `false` |
   | `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM` y demás `SMTP_*` | Servidor de correo real (Mailpit es solo de desarrollo) |
   | `APP_DOMAIN`, `APP_PUBLIC_URL` | Dominio y URL `https://` de la aplicación |
   | `AUTH_DOMAIN`, `KEYCLOAK_PUBLIC_URL` | Dominio y URL `https://…/auth` de Keycloak |

2. Definir secretos propios, uno distinto por variable:
   - `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `KEYCLOAK_ADMIN_PASSWORD` y `KEYCLOAK_DB_PASSWORD`, sin los caracteres `@ : / ? #`.
   - `KEYCLOAK_CORE_CLIENT_SECRET` e `INTEGRATIONS_KEY`: `openssl rand -hex 32`.
   - `AUTH_SECRET`: `openssl rand -base64 32`.
3. Dominio y TLS en Traefik: apuntar el DNS al servidor, abrir los puertos 80 y 443, cambiar el correo `cambiar-por-correo@westorage.cl` en `infrastructure/traefik/traefik.prod.yml` (y en `traefik.cloudflare.yml` si se usa Cloudflare) y evaluar HSTS, que no está activado.
4. Volumen `attachments`: el servicio de órdenes escribe con el usuario 65532. Un volumen nuevo queda con ese dueño; si se reutiliza uno existente, verificar sus permisos de escritura.
5. Migraciones (Core 14, Orders 15): se aplican solas antes de iniciar los servicios. En una base con datos, respaldar y ejecutar primero la consulta que está al inicio de `orders-service/migrations/000015_address_line_max.up.sql`; debe devolver 0 filas.
6. Primer administrador: producción parte sin usuarios. Crear el usuario en el realm `nexuswst` de Keycloak, con correo verificado y contraseña, y registrar el mismo correo en la base:

   ```sql
   INSERT INTO users (email, name, role, permissions, all_companies)
   VALUES ('<correo>', '<nombre>', 'admin', '{gestionar_perfiles}', TRUE);
   ```

   El perfil se vincula en el primer ingreso. Los demás usuarios se crean desde la aplicación.

TLS, Cloudflare, correo, Microsoft Entra ID y los sistemas reales no se han probado en un entorno de WeStorage.

## 5. Integraciones

- Sin credenciales, Invas y los couriers usan **adaptadores simulados**, también con la configuración de producción.
- Con el API Mock, **stock, olas y preparación siguen simulados** (PV-03). No operar con datos reales mientras sea así.
- Las credenciales van solo en `.env` o, por cliente, en la pantalla Integraciones, que las guarda cifradas.

## 6. Referencias

- `NexsusWST/README.md`: instalación, respaldo, Cloudflare y solución de problemas. Conserva algunas instrucciones de acceso anteriores; el acceso vigente es automático vía `/login` con Keycloak.
- `NexsusWST/docs/API.md`: contrato de la API.

## 7. Pendientes conocidos

- **DEF-SEG-04:** revisar los atributos de las cookies de Keycloak con HTTPS.
- **DEF-INS-08:** comodines `%` y `_` en la búsqueda de Productos.
- Limpieza de código sin uso y del botón de simulación en `/incidencias`.
