# Guion E2E — Multi-tenant: alta de clientes (/admin/clientes)

> Conducido con Playwright (MCP) contra `pnpm dev` (org ya creada,
> `SUPERADMIN_EMAILS` apuntando al correo del owner de la primera org).

1. **Sin `SUPERADMIN_EMAILS`**: `/admin/clientes` redirige a `/inbox` para
   CUALQUIER usuario, incluido el owner de la única organización.
   ✅ `GET /api/admin/clients` responde 403.
2. **Con la variable, correo NO listado**: mismo resultado que (1) — ser
   owner de una organización no da acceso a `/admin/clientes`.
3. **Con la variable, correo listado**: el link "Clientes" aparece en el nav
   (arriba de "Ajustes") y la página carga.
4. **Crear cliente**: llenar nombre del negocio + nombre/correo/contraseña
   del dueño → 201.
   ✅ La lista de clientes se actualiza con la fila nueva.
   ✅ El nuevo usuario puede iniciar sesión en `/login` con esas credenciales.
   ✅ Al entrar, ve una bandeja VACÍA (pipeline con las 5 etapas sembradas,
   sin contactos ni conversaciones) — NO ve nada de la organización del
   súper-admin ni de otros clientes.
5. **Aislamiento cruzado**: con dos clientes creados, cada uno conecta un
   número de WhatsApp de prueba (o carga datos de demostración) y verifica
   que el otro cliente no ve esos contactos/conversaciones/plantillas/agente
   en ninguna pantalla ni en `/api/*` (todo pasa por `scoped()`).
6. **Correo duplicado**: crear un cliente con el correo de un usuario ya
   existente (owner, miembro de equipo, u otro cliente) → 409 con mensaje
   claro, sin crear una organización huérfana.
