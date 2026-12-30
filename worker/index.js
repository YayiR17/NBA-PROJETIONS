/* Servidor del Analista (Cloudflare Workers). Dueño: Edgardo.
   Existe por una sola razón: la llave de la IA no puede estar en el navegador.
   Recibe la conversación, revisa que quien escribe tenga permiso, le agrega las
   instrucciones y pasa la respuesta tal como va llegando. No guarda nada.

   Secretos (Cloudflare → proyeccioneshub → Settings → Variables and Secrets):
     ANTHROPIC_API_KEY   llave de la API de Claude
     CORREOS_ANALISTA    correos que pueden usarlo, separados por comas
   Opcional: MODELO_IA. */

import Anthropic from '@anthropic-ai/sdk';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { INSTRUCCIONES, HERRAMIENTAS } from './instrucciones.js';

const PROYECTO_FIREBASE = 'bettinghub-cb23c'; // el mismo de assets/js/firebase-config.js
const MODELO = 'claude-opus-5-6';
const MAX_BYTES = 1_500_000;

const llavesGoogle = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));

const responde = (status, error) => Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });

/** Datos de la sesión de Firebase, o null si el token no vale. */
async function sesionDe(request) {
  const token = request.headers.get('Authorization')?.replace(/^Bearer /, '');
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, llavesGoogle, {
      algorithms: ['RS256'], audience: PROYECTO_FIREBASE, issuer: `https://securetoken.google.com/${PROYECTO_FIREBASE}`,
    });
    return payload.sub ? payload : null;
  } catch (err) {
    console.warn('Sesión rechazada:', err.code || err.message);
    return null;
  }
}

const correosPermitidos = (env) => (env.CORREOS_ANALISTA || '').toLowerCase().split(/[\s,;]+/).filter(Boolean);

const mensajesValidos = (m) => Array.isArray(m) && m.length > 0 && m[0].role === 'user'
  && m.every((x) => (x?.role === 'user' || x?.role === 'assistant') && Array.isArray(x.content) && x.content.length > 0);

async function chat(request, env) {
  if (!env.ANTHROPIC_API_KEY || !env.CORREOS_ANALISTA) return responde(503, 'El Analista todavía no está activado: falta poner la llave de la IA en Cloudflare.');
  const sesion = await sesionDe(request);
  if (!sesion) return responde(401, 'Tu sesión venció. Vuelve a entrar con tu cuenta.');
  // Cualquiera puede crear una cuenta en la página, y cada pregunta cuesta: solo entra quien está en la lista
  if (!correosPermitidos(env).includes(String(sesion.email || '').toLowerCase())) return responde(403, 'Tu cuenta no tiene permiso para usar el Analista.');
  if (env.LIMITE && !(await env.LIMITE.limit({ key: sesion.sub })).success) return responde(429, 'Van muchas preguntas seguidas. Espera un minuto.');

  const texto = await request.text();
  if (texto.length > MAX_BYTES) return responde(413, 'La conversación ya es muy larga. Empieza una nueva.');
  let messages;
  try { ({ messages } = JSON.parse(texto)); } catch { /* se contesta abajo */ }
  if (!mensajesValidos(messages)) return responde(400, 'No se entendió la conversación. Empieza una nueva.');

  const ia = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  try {
    // Se pasa el flujo sin tocarlo: el plan gratis de Cloudflare da 10 ms de CPU por llamada
    const r = await ia.messages.create({
      model: env.MODELO_IA || MODELO,
      max_tokens: 16000,
      stream: true,
      output_config: { effort: 'medium' },
      cache_control: { type: 'ephemeral' },
      system: [{ type: 'text', text: INSTRUCCIONES, cache_control: { type: 'ephemeral' } }],
      tools: HERRAMIENTAS,
      messages,
    }, { signal: request.signal }).asResponse();
    return new Response(r.body, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('Falló la IA:', err.status, err.message);
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return responde(502, 'La llave de la IA no es válida. Hay que revisarla en Cloudflare.');
    if (err instanceof Anthropic.RateLimitError) return responde(429, 'La IA está al tope de uso. Intenta en un minuto.');
    if (err instanceof Anthropic.BadRequestError) {
      return /credit balance|usage limits/i.test(err.message)
        ? responde(402, 'Se acabó el saldo de la IA, o llegó al tope de gasto. Se revisa en la consola de Claude.')
        : responde(400, 'La IA no aceptó esta conversación. Empieza una nueva.');
    }
    return responde(502, 'La IA no respondió. Intenta otra vez.');
  }
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname !== '/api/chat') return new Response('No existe esta página.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    if (request.method !== 'POST') return responde(405, 'Método no permitido.');
    return chat(request, env);
  },
};
