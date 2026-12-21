/* Piezas comunes de las ventanas de apuesta (apuesta-rapida.js y parlay.js).
   Dueño: Edgardo. */

import { almacen, entrarLocal } from './almacen.js';

const CLAVE_PREFERENCIAS = 'nba_apuesta_rapida_v1'; // última casa y stake usados

export function crearVentana(etiqueta) {
  const dlg = document.createElement('dialog');
  dlg.className = 'apuesta';
  dlg.setAttribute('aria-label', etiqueta);
  document.body.appendChild(dlg);
  return dlg;
}

export function leerPreferencias() {
  try { return JSON.parse(localStorage.getItem(CLAVE_PREFERENCIAS) || '{}'); } catch { return {}; }
}

export function guardarPreferencias(p) {
  try { localStorage.setItem(CLAVE_PREFERENCIAS, JSON.stringify(p)); } catch { /* sin almacenamiento */ }
}

/** Aviso breve. Con una ventana abierta va dentro de ella: si no, queda tapado. */
export function avisar(texto) {
  document.querySelectorAll('.toast').forEach((x) => x.remove()); // uno a la vez
  const t = Object.assign(document.createElement('div'), { className: 'toast', textContent: texto });
  t.setAttribute('role', 'status');
  (document.querySelector('dialog[open]') || document.body).appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

export function pintarAcceso() {
  if (almacen.modo === 'firebase') {
    return `<div class="modelo-box">Para guardar tus apuestas entra con tu cuenta.
      <div style="margin-top:.6rem;display:flex;gap:.5rem;flex-wrap:wrap"><button type="button" class="btn btn-main" data-r="google">Entrar con Google</button><a class="btn" href="apuestas.html">Crear cuenta o entrar con correo</a></div></div>`;
  }
  return `<label class="modelo-box" style="display:flex;flex-direction:column;gap:.35rem">
      <span class="dim small">Modo local: ¿a nombre de quién guardo la apuesta?</span>
      <input name="nombre" placeholder="Tu nombre" autocomplete="name">
    </label>`;
}

/** true si ya hay a nombre de quién guardar; si no, lo pide en el formulario. */
export function hayUsuario(f) {
  if (almacen.usuario) return true;
  if (almacen.modo === 'firebase') { avisar('Primero entra a tu cuenta.'); return false; }
  const nombre = f.elements.nombre?.value.trim();
  if (!nombre) { f.elements.nombre?.focus(); avisar('Escribe tu nombre.'); return false; }
  entrarLocal(nombre);
  return true;
}
