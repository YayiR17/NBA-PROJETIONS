# Firebase para "Mis apuestas"

La página de proyecciones sigue siendo estática. Solo `apuestas.html` usa Firebase,
para que cada quien cree su cuenta (correo y contraseña, o Google) y sus apuestas queden guardadas
en la nube (y las de todos se vean en la pestaña **Grupo**).

Mientras `assets/js/firebase-config.js` tenga `const FIREBASE_CONFIG = null;`, la
página funciona en **modo local**: guarda solo en ese navegador, así que esas
apuestas de prueba no pasan a Firebase.

## Configurarlo (una vez, unos 15 minutos)

1. Entra a <https://console.firebase.google.com> y crea un proyecto (por ejemplo
   `nba-projections-hub`). Google Analytics no hace falta.
2. **Build → Authentication → Get started → Sign-in method.** Activa
   **Email/Password** (solo el primer interruptor) y **Google**.
3. **Build → Firestore Database → Create database.** Modo producción, región
   `us-central1` (o la más cercana).
4. En Firestore → **Rules**, pega el contenido de `firestore.rules` y publica.
5. **Project settings (engrane) → General → Your apps → `</>` (Web).** Ponle un
   nombre, no marques Hosting, y copia el objeto `firebaseConfig`.
6. Pega ese objeto en `assets/js/firebase-config.js`:

   ```js
   const FIREBASE_CONFIG = {
     apiKey: "...",
     authDomain: "....firebaseapp.com",
     projectId: "...",
     storageBucket: "...",
     messagingSenderId: "...",
     appId: "...",
   };
   ```

7. **Authentication → Settings → Authorized domains → Add domain:** el dominio
   donde quede publicada la página (por ejemplo `hub-nba.netlify.app`).
   `localhost` ya viene por defecto para probar.
8. Sube el cambio por PR como siempre.

## Dónde publicarla

El repo es privado, y GitHub Pages en repos privados solo funciona con un plan de
pago. La opción gratis es **Netlify**: *Add new site → Import from Git → GitHub →
NBA-PROJETIONS*, rama `main`, sin comando de build y con publish directory `.`
(la raíz). Cada merge a `main` se publica solo.

## Cuentas (colección `usuarios`)

Al crear cuenta, o la primera vez que alguien entra con Google, se crea
`usuarios/{uid}` con el nombre que ven los demás. El correo y la contraseña los
guarda Firebase Authentication: no se copian a Firestore, así que nadie ve el
correo de otro.

| Campo | Ejemplo | Nota |
| --- | --- | --- |
| nombre | `"Edgardo"` | Máximo 40 caracteres. Se copia a `usuarioNombre` en cada apuesta |
| creadoEn, ultimoAcceso | | Fechas del servidor |

Las reglas solo dejan que cada quien escriba su propio perfil, y rechazan
apuestas sin fecha `AAAA-MM-DD`, con momio decimal ≤ 1, monto ≤ 0 o un estado
que no sea pendiente, ganada, perdida, anulada o cashout.

La configuración web de Firebase **no es secreta** (cualquiera la ve en el
navegador). Lo que protege los datos son las reglas: solo alguien con sesión lee,
y cada quien solo crea o edita sus propias apuestas.

## Qué se guarda (colección `apuestas`)

| Campo | Ejemplo | Nota |
| --- | --- | --- |
| usuarioId, usuarioNombre | `"abc123"`, `"Edgardo"` | De la cuenta de Google |
| fecha | `"2026-11-11"` | Fecha del partido |
| casa | `"Caliente"` | |
| mercado | `"Prop de jugador"` | Prop de jugador, Moneyline, Hándicap, Total (O/U), Parlay, Otro |
| stat | `"pts"` | Mismas claves que `data/SCHEMA.md` |
| jugador, jugadorId | `"Luka Dončić"`, `"luka-doncic"` | `jugadorId` es el `id` de las proyecciones |
| equipo, rival | `"LAL"`, `"MIL"` | 3 letras |
| lado, linea | `"OVER"`, `34.5` | |
| momioDecimal, monto | `1.909`, `200` | |
| proyeccion, probModelo, segunModelo | `39.5`, `0.86`, `"si"` | Lo que decía el modelo al apostar (`si`, `no`, `nobet`) |
| probManual, ev | `null`, `0.64` | EV con tu probabilidad si la escribiste, si no con la del modelo |
| estado, cobrado, ganancia | `"ganada"`, `null`, `181.8` | pendiente, ganada, perdida, anulada, cashout |
| activo, creadoEn, actualizadoEn | | Nunca se borra: se marca `activo: false` |

Con `segunModelo` y `probModelo` guardados, la pestaña **¿Dónde me va bien?**
puede agrupar por "Contra el modelo" y medir si seguir las proyecciones deja
ganancia.
