# Primeros pasos: subir esto a GitHub e invitar a Edgardo

Una sola vez. Después, el día a día está en `README.md` y `CONTRIBUTING.md`.

## 1. Cuenta

Si no tienes cuenta de GitHub, créala en <https://github.com/signup>. Edgardo
necesita la suya también; pídele su nombre de usuario (o el correo con el que se
registró).

## 2. Crear el repositorio

En <https://github.com/new>:

- **Repository name:** `NBA-PROJETIONS`
- **Description:** Proyecciones de jugadores NBA por jornada
- **Private** si quieren que solo lo vean ustedes. **Public** si lo van a
  publicar con GitHub Pages en una cuenta gratuita.
- **No** marques "Add a README file" ni ninguna de las casillas de abajo: este
  proyecto ya los trae y chocarían.
- **Create repository**

GitHub te muestra una página con comandos. Ignórala, usa los de abajo.

## 3. Subir los archivos

Necesitas git instalado (`git --version` para comprobarlo; si no lo tienes,
<https://git-scm.com/downloads>).

En una terminal, dentro de la carpeta del proyecto:

```bash
git init
git add .
git commit -m "Primera versión: dashboard, convertidor y jornada del 11 de noviembre"
git branch -M main
git remote add origin https://github.com/YayiR17/NBA-PROJETIONS.git
git push -u origin main
```

La primera vez te va a pedir iniciar sesión.

## 4. Invitar a Edgardo

En la página del repositorio:

1. **Settings** (arriba, en la barra del repositorio).
2. En la barra lateral, sección **Access** → **Collaborators**.
3. **Add people**.
4. Escribe su usuario o su correo y selecciónalo de la lista.
5. **Add … to …**

Le llega un correo con la invitación. Cuando la acepte puede subir cambios.

## 5. Publicar la página

**Settings → Pages → Source: Deploy from a branch → Branch: `main`, carpeta
`/ (root)` → Save.**

En un par de minutos queda en `https://yayir17.github.io/NBA-PROJETIONS/`.
Ese enlace abre bien en el iPhone y se actualiza solo cada vez que suban algo a
`main`.

Si el repositorio es privado, GitHub Pages pide plan de paga. Con cuenta
gratuita, para publicar hay que ponerlo público.

## 6. Que Edgardo baje el proyecto

```bash
git clone https://github.com/YayiR17/NBA-PROJETIONS.git
cd NBA-PROJETIONS
python3 -m http.server 8000
```

Y abre <http://localhost:8000>.

---

## Lo primero que conviene acordar entre los dos

1. **Qué estadísticas van a entrar y en qué orden.** Ese orden es el de las
   pestañas de la página. Hoy están puntos y asistencias.
2. **Si los márgenes de la regla se quedan como están** (PTS ±1.5, REB ±1,
   AST ±1, STL ±0.5, BLK ±0.5). Se cambian en `scripts/excel_to_json.py`.
3. **Quién sube la jornada cada día**, para no generar el mismo archivo dos veces.
