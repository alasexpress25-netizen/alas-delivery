# Fix: Registro de usuario y perfil huérfano en RestoGo-Delivery

## Resumen del problema

Al registrar un nuevo usuario/restaurante, si ocurre un error al crear el perfil en la tabla `profiles` (por ejemplo, por RLS o error silencioso), el usuario queda bloqueado: el restaurante se crea en la tabla `restaurants`, pero el perfil no. En el siguiente login, el sistema intenta crear el restaurante de nuevo y falla por conflicto, dejando al usuario sin acceso.

## Cambios realizados

- Se modificó la función `loadRestaurantContext` en el contexto de autenticación para que:
  1. Busque el perfil del usuario (`profiles`) y su restaurante asociado.
  2. Si no existe el perfil pero sí existe un restaurante con `owner_id = userId`, recrea el perfil con `upsert` y asocia el restaurante.
  3. Solo crea un restaurante nuevo si realmente no existe ninguno.
  4. Usa `upsert` para el perfil en vez de `insert`, evitando conflictos si ya existe parcialmente.
- Se recomienda revisar las políticas RLS de la tabla `profiles` para permitir `INSERT` y `SELECT` al usuario autenticado sobre su propio perfil.

## Prompt para IA (app standard)

---

**PROMPT PARA VERIFICAR Y CORREGIR BUG DE REGISTRO DE USUARIOS**

**Contexto del proyecto:**
Esta es una app de delivery/restaurante que usa Supabase Auth + Supabase DB. El flujo de registro es:
1. Usuario se registra con email + password + nombre del restaurante
2. Supabase Auth crea el usuario y guarda `restaurant_name` y `restaurant_email` en `user_metadata`
3. Se envía email de confirmación
4. Al confirmar y hacer login, la función `loadRestaurantContext` debe auto-crear el restaurante y el perfil en la DB

**Bug encontrado:**
Cuando se crea un nuevo usuario, el registro se completa "a medias": el restaurante se crea en la tabla `restaurants`, pero el perfil en la tabla `profiles` falla (por RLS, permisos, o error silencioso). En los siguientes intentos de login:

1. `loadRestaurantContext` busca el perfil del usuario → **no existe**
2. Intenta crear el restaurante de nuevo con `INSERT` → **FALLA** porque ya existe (conflict en `owner_id` o slug duplicado)
3. El error hace que `setRestaurant(null)` → **el usuario no puede entrar**

**Datos de ejemplo del bug (restaurante creado sin perfil asociado):**
```
restaurants:
id: 7c0b536a-f6c7-4263-aef1-073ce404278a
name: "Pizzería Juancito"
owner_id: 5aeb6a64-45a4-4136-9758-9f476b36c245
(sin registro correspondiente en tabla profiles)
```

**Solución que se debe verificar/aplicar:**
En el archivo que contiene la función `loadRestaurantContext` (contexto de autenticación), el flujo debe ser:

1. Buscar perfil del usuario en `profiles` con join a `restaurants` → si existe, usar ese restaurante ✓
2. **NUEVO PASO:** Si no hay perfil, buscar si ya existe un restaurante con `owner_id = userId` en la tabla `restaurants`
   - Si existe → recrear el perfil con `upsert` (no `insert`, para evitar conflictos) y usar ese restaurante
3. Solo si no existe restaurante → crear uno nuevo desde `user_metadata`
4. Al crear el perfil, usar `upsert` con `onConflict: 'id'` en vez de `insert` simple

**Verificar en estos archivos:**
- El archivo del contexto de autenticación (equivalente a `SupabaseAuthContext.jsx`) - buscar la función `loadRestaurantContext` o equivalente
- El archivo de registro de usuario (función `registerRestaurant` o equivalente)
- Las políticas RLS en Supabase para la tabla `profiles` - asegurarse de que el usuario autenticado puede hacer INSERT/UPSERT en su propio perfil

**Verificaciones adicionales en la base de datos:**
1. Revisar que la tabla `profiles` tenga una política RLS que permita:
   - `INSERT` cuando `auth.uid() = id`
   - `SELECT` cuando `auth.uid() = id`
   - `UPDATE` cuando `auth.uid() = id`
2. Revisar que la tabla `restaurants` permita `SELECT` por `owner_id` al usuario autenticado
3. Buscar restaurantes huérfanos (sin perfil):
```sql
SELECT r.id, r.name, r.owner_id 
FROM restaurants r 
LEFT JOIN profiles p ON p.restaurant_id = r.id 
WHERE p.id IS NULL;
```
4. Para cada restaurante huérfano, crear el perfil manualmente:
```sql
INSERT INTO profiles (id, restaurant_id, role, name) 
VALUES ('owner_id_aqui', 'restaurant_id_aqui', 'owner', 'Admin')
ON CONFLICT (id) DO NOTHING;
```

**Resultado esperado después de la corrección:**
- Un usuario nuevo se registra → confirma email → hace login → entra correctamente
- Un usuario que quedó "a medias" (restaurante creado, perfil no) → hace login → el sistema detecta el restaurante existente, crea el perfil faltante, y lo deja entrar
- No más errores silenciosos que dejan al usuario bloqueado

---
