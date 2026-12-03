# Prompt para IA: Implementar Login con Confirmación de Email (Supabase + React)

Copiá todo este texto y pegalo en tu asistente de IA para que implemente el mismo sistema de login en otra app.

---

## PROMPT PARA IA:

Necesito que implementes un sistema de autenticación completo con Supabase Auth en mi app React. El sistema debe tener:

### ARQUITECTURA DEL LOGIN

**2 tabs en la pantalla de login:**
1. **Iniciar Sesión** — para usuarios ya registrados
2. **Registrarse** — para nuevos usuarios (crea cuenta + negocio/organización)

### DISEÑO VISUAL (MUY IMPORTANTE)

La UI debe tener:
- **Fondo oscuro** con gradiente: `bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900`
- **Logo/Ícono** arriba del card en un cuadrado con gradiente violet/purple
- **Card blanco** con esquinas redondeadas y sombra
- **Selector de idioma** (ES/EN/PT) en la esquina superior derecha del card
- **2 Tabs** con borde inferior que indica el activo (color violet-600)
- **Inputs** con bordes redondeados y focus en violet
- **Botón principal** color violet-600
- **Botón mostrar/ocultar contraseña** con íconos Eye/EyeOff
- **Footer** con copyright al fondo

### FLUJO DE REGISTRO (IMPORTANTE — leer todo)

El registro tiene 2 fases separadas porque Supabase con confirmación de email NO crea sesión hasta que el usuario confirme:

**Fase 1: signUp (al hacer click en "Crear cuenta")**
```javascript
const { data, error } = await supabase.auth.signUp({
  email,
  password,
  options: {
    data: {
      // Guardar datos del negocio en metadata del usuario
      // porque NO podemos insertar en la BD aún (auth.uid() es NULL)
      business_name: businessName,
      business_email: email,
    },
  },
});
```

**Después del signUp exitoso:**
- NO intentar insertar en la BD (da error de RLS porque no hay sesión)
- Mostrar pantalla de "Revisá tu email" con:
  - Ícono de sobre/email (color verde)
  - Título: "¡Revisá tu email!"
  - Texto: "Te enviamos un email de confirmación a **{email}**"
  - 3 pasos visuales con checks:
    1. "Abrí tu bandeja de entrada"
    2. "Buscá el email de [NombreApp]"
    3. "Hacé click en 'Confirmar mi cuenta'"
  - Botón: "Ya confirmé, iniciar sesión" → te lleva al tab de Login
  - **Recuadro amarillo/ámbar prominente** con:
    - "⚠️ ¿No encontrás el email?"
    - "Revisá las carpetas de Spam, Correo no deseado, Promociones o Social. A veces el email tarda unos minutos en llegar."

**Fase 2: Auto-crear negocio al primer login (después de confirmar email)**
```javascript
const loadRestaurantContext = async (userId, userObj) => {
  try {
    // 1. Buscar si ya tiene negocio
    const { data: profile } = await supabase
      .from('profiles')
      .select('*, restaurants(*)')
      .eq('id', userId)
      .single();
    
    if (profile && profile.restaurants) {
      // Ya tiene negocio, usarlo
      setRestaurant(profile.restaurants);
    } else {
      // 2. No tiene → leer metadata del usuario y crearlo
      const meta = userObj?.user_metadata;
      if (meta?.restaurant_name) {
        const slug = meta.restaurant_name
          .toLowerCase()
          .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');

        // Crear restaurant
        const { data: newRest, error: restError } = await supabase
          .from('restaurants')
          .insert({
            owner_id: userId,
            name: meta.restaurant_name,
            slug,
            email: meta.restaurant_email || userObj?.email || '',
          })
          .select()
          .single();

        if (restError) {
          console.error("Error auto-creating restaurant:", restError);
          return;
        }

        // Crear profile
        const { error: profileError } = await supabase
          .from('profiles')
          .insert({
            id: userId,
            restaurant_id: newRest.id,
            role: 'owner',
            name: 'Admin'
          });

        setRestaurant(newRest);
      }
    }
  } catch (error) {
    console.error("Error loading restaurant context", error);
  }
};
```

**Esta función se llama desde handleSession:**
```javascript
const handleSession = useCallback(async (currentSession) => {
  setSession(currentSession);
  const currentUser = currentSession?.user ?? null;
  setUser(currentUser);
  
  if (currentUser) {
    await loadRestaurantContext(currentUser.id, currentUser);
  } else {
    setRestaurant(null);
  }
  setLoading(false);
}, []);

// Se usa en:
supabase.auth.getSession().then(({ data: { session } }) => handleSession(session));
supabase.auth.onAuthStateChange((_event, session) => handleSession(session));
```

### FLUJO COMPLETO VISUAL

```
Usuario → "Crear cuenta"
  → supabase.auth.signUp() con metadata
  → Pantalla "Revisá tu email" (con warning de spam prominente)
  → Usuario confirma email (click en link del mail)
  → Redirige a la app (Site URL configurado en Supabase)
  → Usuario hace login con email/password
  → loadRestaurantContext() → no encuentra → lee metadata → INSERT restaurant + profile
  → Entra al panel admin con su negocio creado
```

### CONFIGURACIÓN EN SUPABASE DASHBOARD

Después de implementar el código, hay que configurar estas cosas en el Dashboard de Supabase:

#### 1. Authentication → URL Configuration
- **Site URL**: `https://TU-APP.up.railway.app` (la URL de tu app en producción)
- **Redirect URLs**: agregar `https://TU-APP.up.railway.app/**`

#### 2. Authentication → Email Templates → Confirm Sign Up
**Subject:**
```
Confirmá tu cuenta en [NombreApp]
```

**Body (HTML):**
```html
<h2>Bienvenido a [NombreApp] 🎉</h2>

<p>Gracias por registrarte. Confirmá tu email haciendo click en el siguiente enlace:</p>

<p><a href="{{ .ConfirmationURL }}" style="display:inline-block;padding:12px 24px;background-color:#7C3AED;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:bold;">Confirmar mi cuenta</a></p>

<p style="color:#666;font-size:12px;">Si no creaste esta cuenta, ignorá este email.</p>

<p style="color:#999;font-size:11px;">— Equipo [NombreApp]</p>
```

> **IMPORTANTE:** `{{ .ConfirmationURL }}` es una variable de Supabase que se reemplaza automáticamente con el link de confirmación. NO la cambies.

#### 3. Authentication → Email Templates → Reset Password
**Subject:**
```
Restablecé tu contraseña en [NombreApp]
```

**Body (HTML):**
```html
<h2>Restablecer contraseña 🔒</h2>

<p>Recibimos una solicitud para restablecer tu contraseña. Hacé click en el siguiente enlace:</p>

<p><a href="{{ .ConfirmationURL }}" style="display:inline-block;padding:12px 24px;background-color:#7C3AED;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:bold;">Restablecer contraseña</a></p>

<p style="color:#666;font-size:12px;">Si no solicitaste esto, ignorá este email.</p>

<p style="color:#999;font-size:11px;">— Equipo [NombreApp]</p>
```

#### 4. RLS Policies (Row Level Security)
La tabla `businesses` o `restaurants` necesita estas policies:
```sql
-- El owner puede hacer todo con su negocio
CREATE POLICY "owners_manage_business" ON restaurants
  FOR ALL USING (owner_id = auth.uid());

-- Usuarios autenticados pueden crear un negocio
CREATE POLICY "users_create_business" ON restaurants
  FOR INSERT WITH CHECK (owner_id = auth.uid());
```

### TRADUCCIONES NECESARIAS

```javascript
// Español (es)
register_tab: "Registrarse",
app_tagline: "Gestión profesional",
check_email_title: "¡Revisá tu email!",
confirmation_sent_to: "Te enviamos un email de confirmación a",
confirm_step_1: "Abrí tu bandeja de entrada",
confirm_step_2: "Buscá el email de [NombreApp]",
confirm_step_3: "Hacé click en \"Confirmar mi cuenta\"",
already_confirmed_login: "Ya confirmé, iniciar sesión",
cant_find_email: "¿No encontrás el email?",
check_spam_folder: "Revisá las carpetas de Spam, Correo no deseado, Promociones o Social. A veces el email tarda unos minutos en llegar.",

// English (en)
register_tab: "Register",
app_tagline: "Professional management",
check_email_title: "Check your email!",
confirmation_sent_to: "We sent a confirmation email to",
confirm_step_1: "Open your inbox",
confirm_step_2: "Look for the [AppName] email",
confirm_step_3: "Click \"Confirm my account\"",
already_confirmed_login: "Already confirmed, log in",
cant_find_email: "Can't find the email?",
check_spam_folder: "Check your Spam, Junk, Promotions or Social folders. Sometimes the email takes a few minutes to arrive.",

// Português (pt)
register_tab: "Registrar",
app_tagline: "Gestão profissional",
check_email_title: "Verifique seu email!",
confirmation_sent_to: "Enviamos um email de confirmação para",
confirm_step_1: "Abra sua caixa de entrada",
confirm_step_2: "Procure o email do [NomeApp]",
confirm_step_3: "Clique em \"Confirmar minha conta\"",
already_confirmed_login: "Já confirmei, fazer login",
cant_find_email: "Não encontrou o email?",
check_spam_folder: "Verifique as pastas de Spam, Lixo eletrônico, Promoções ou Social. Às vezes o email demora alguns minutos para chegar.",
```

### COMPONENTE JSX DE LA PANTALLA DE CONFIRMACIÓN

```jsx
// 2. Email Confirmation Screen (after registration)
if (emailSent) {
    return (
        <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900">
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-8">
                <div className="text-center space-y-5">
                    {/* Icon */}
                    <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-green-100 mx-auto">
                        <Mail className="w-8 h-8 text-green-600" />
                    </div>
                    
                    {/* Title and email */}
                    <div>
                        <h3 className="text-xl font-semibold text-slate-900">{t('check_email_title')}</h3>
                        <p className="text-sm text-slate-500 mt-2">
                            {t('confirmation_sent_to')}{' '}
                            <span className="font-medium text-violet-600">{registeredEmail}</span>
                        </p>
                    </div>

                    {/* Steps */}
                    <div className="bg-violet-50 rounded-xl p-4 text-left space-y-2">
                        <div className="flex items-start gap-2">
                            <CheckCircle className="w-4 h-4 text-violet-600 mt-0.5 flex-shrink-0" />
                            <p className="text-sm text-slate-700">{t('confirm_step_1')}</p>
                        </div>
                        <div className="flex items-start gap-2">
                            <CheckCircle className="w-4 h-4 text-violet-600 mt-0.5 flex-shrink-0" />
                            <p className="text-sm text-slate-700">{t('confirm_step_2')}</p>
                        </div>
                        <div className="flex items-start gap-2">
                            <CheckCircle className="w-4 h-4 text-violet-600 mt-0.5 flex-shrink-0" />
                            <p className="text-sm text-slate-700">{t('confirm_step_3')}</p>
                        </div>
                    </div>

                    {/* Go to login button */}
                    <Button 
                        onClick={() => { setEmailSent(false); setMode('login'); }} 
                        className="w-full bg-violet-600 text-white h-12 hover:bg-violet-700 rounded-lg"
                    >
                        {t('already_confirmed_login')} →
                    </Button>

                    {/* Spam warning - PROMINENTE */}
                    <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-left">
                        <p className="text-sm text-amber-800 font-medium mb-1">⚠️ {t('cant_find_email')}</p>
                        <p className="text-xs text-amber-700">{t('check_spam_folder')}</p>
                    </div>
                </div>
            </motion.div>
        </div>
    );
}
```

### VARIABLES DE ESTADO NECESARIAS EN EL COMPONENTE LOGIN

```javascript
const [mode, setMode] = useState('login'); // login, register, forgot_password
const [email, setEmail] = useState('');
const [password, setPassword] = useState('');
const [businessName, setBusinessName] = useState('');
const [loading, setLoading] = useState(false);
const [showPassword, setShowPassword] = useState(false);
const [emailSent, setEmailSent] = useState(false);
const [registeredEmail, setRegisteredEmail] = useState('');
```

### FUNCIÓN registerBusiness EN EL CONTEXT

```javascript
const registerBusiness = async (email, password, businessName) => {
  try {
    const { data: authData, error: authError } = await supabase.auth.signUp({ 
      email, 
      password,
      options: {
        data: {
          business_name: businessName,
          business_email: email,
        },
      },
    });
    if (authError) throw authError;
    
    if (authData.user && authData.user.identities && authData.user.identities.length === 0) {
      throw new Error('Este email ya está registrado');
    }

    if (!authData.user) throw new Error('Error creando usuario');

    return { success: true, emailSent: true };
  } catch (error) {
    toast({ variant: "destructive", title: "Error de registro", description: error.message });
    return { error };
  }
};
```

### handleAuth EN EL COMPONENTE LOGIN

```javascript
const handleAuth = async (e) => {
  e.preventDefault();
  
  if (mode === 'register' && password.length < 6) {
    toast({ variant: "destructive", title: "Error", description: "La contraseña debe tener al menos 6 caracteres" });
    return;
  }

  setLoading(true);
  try {
    if (mode === 'login') {
      const { error } = await signIn({ email, password });
      if (error) throw error;
    } else if (mode === 'register') {
      const { error, emailSent: wasEmailSent } = await registerBusiness(email, password, businessName);
      if (error) throw error;
      if (wasEmailSent) {
        setRegisteredEmail(email);
        setEmailSent(true);
      }
    }
  } catch (error) {
    console.warn("Auth failed:", error.message);
  } finally {
    setLoading(false);
  }
};
```

### ESTRUCTURA JSX DEL LOGIN CON TABS

```jsx
// 3. Initial Login/Register Screen with Tabs
if (mode === 'login' || mode === 'register') {
    return (
        <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900">
            {/* Logo and Title */}
            <div className="mb-6 text-center">
                <div className="w-20 h-20 bg-gradient-to-br from-violet-500 to-purple-600 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg">
                    <YourIcon className="w-10 h-10 text-white" />
                </div>
                <h1 className="text-3xl font-bold text-white">[NombreApp]</h1>
                <p className="text-slate-400 text-sm mt-1">{t('app_tagline')}</p>
            </div>

            {/* Card with Tabs */}
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden">
                {/* Language Switcher */}
                <div className="flex justify-end items-center gap-1 p-3 pb-0">
                    <div className="flex items-center gap-1 bg-slate-100 rounded-lg p-1">
                        {['es','en','pt'].map(l => (
                            <button 
                              key={l} 
                              onClick={() => setLang(l)} 
                              className={`text-xs font-bold uppercase px-3 py-1.5 rounded-md transition-all ${
                                lang === l 
                                  ? 'bg-violet-600 text-white shadow-sm' 
                                  : 'text-slate-500 hover:bg-slate-200'
                              }`}
                            >
                              {l}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Tabs */}
                <div className="flex border-b border-slate-200 px-4 pt-2">
                    <button
                        onClick={() => setMode('login')}
                        className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-all ${
                            mode === 'login' 
                                ? 'border-violet-600 text-violet-600' 
                                : 'border-transparent text-slate-500 hover:text-slate-700'
                        }`}
                    >
                        <User className="w-4 h-4" />
                        {t('login_title')}
                    </button>
                    <button
                        onClick={() => setMode('register')}
                        className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-all ${
                            mode === 'register' 
                                ? 'border-violet-600 text-violet-600' 
                                : 'border-transparent text-slate-500 hover:text-slate-700'
                        }`}
                    >
                        <Store className="w-4 h-4" />
                        {t('register_tab')}
                    </button>
                </div>

                {/* Form Content */}
                <div className="p-6">
                    {/* ... formularios de login y register ... */}
                </div>
            </motion.div>

            {/* Footer */}
            <p className="text-slate-500 text-sm mt-6">[NombreApp] © {new Date().getFullYear()} — {t('all_rights_reserved')}</p>
        </div>
    );
}
```

### ERRORES COMUNES Y SOLUCIONES

| Error | Causa | Solución |
|-------|-------|----------|
| `email rate limit exceeded` | Muchos intentos de signUp al mismo email | Esperar 1 hora o borrar el usuario en Supabase → Users |
| `For security purposes, you can only request this after 50 seconds` | Rate limit de Supabase Auth | Esperar 50 segundos |
| `new row violates row-level security policy` | Intentar INSERT en BD sin sesión activa | Usar el patrón de metadata + auto-crear en primer login |
| Email redirige a localhost:3000 | Site URL no configurado | Cambiar Site URL en Supabase → Auth → URL Configuration |

---

**Reemplazá `[NombreApp]` / `[AppName]` / `[NomeApp]` con el nombre real de tu aplicación.**
