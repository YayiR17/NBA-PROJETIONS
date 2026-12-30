# Analista: chat con IA

`analista.html` es un chat donde cada quien pregunta por partidos, props, matchups y
rachas, y pide que se anoten sus apuestas: "anótame 1 unidad para Rockets ML en -120".

## Activarlo (una sola vez)

Hasta que se haga esto, la página abre pero contesta que falta activarlo.

1. **Llave de la IA.** En <https://platform.claude.com> crea una cuenta, carga saldo y
   crea una llave (API key). Es un cobro aparte de la suscripción de Claude. Pon ahí
   mismo un tope de gasto mensual.
2. **Cloudflare** (cuenta de Luis): Workers & Pages → proyeccioneshub → Settings →
   Variables and Secrets → Add, los dos de tipo **Secret**:
   - `ANTHROPIC_API_KEY`: la llave.
   - `CORREOS_ANALISTA`: los correos que pueden usarlo, separados por comas. Son los
     mismos con los que entran a "Mis apuestas", y cada quien debe tener ya su cuenta.

La llave no va en el repositorio, en la página ni en un chat.

Opcional: `MODELO_IA` cambia el modelo. Sin ella usa Claude Opus 5.6.

## Cómo está hecho

| Parte | Qué hace |
|---|---|
| `worker/index.js` | Servidor en Cloudflare. Guarda la llave, revisa la sesión de Firebase y la lista de correos, y pasa la conversación. No guarda nada. |
| `worker/instrucciones.js` | Lo que la IA sabe de su trabajo y las consultas que puede pedir. |
| `assets/js/analista-datos.js` | Las consultas. Corren en el navegador con los datos de la página. |
| `assets/js/analista.js` | El chat. |

- **De dónde salen los datos:** proyecciones y últimos partidos de `data/`, líneas de
  `data/playdoit/`, `data/top10.json` y las apuestas de quien pregunta. Récords de
  equipos y bajas no están en la página: los busca en internet y cita la fuente.
- **Matchups:** cuánto hacen bases y escoltas, aleros y pívots contra cada equipo,
  comparado con el promedio de cada jugador en sus demás partidos (15+ minutos).
- **Anotar:** guarda una apuesta sencilla igual que el boleto, en pendiente, con botón
  para deshacer. No repite una igual sin preguntar. Los parlays siguen en Mi boleto.
- **La conversación** vive en la pestaña y se borra al cerrarla.
- **Topes:** 30 llamadas por minuto por persona, 4 búsquedas por pregunta y 40
  preguntas por conversación.

## Costo

Se paga por uso: Claude Opus 5.6 cuesta 4 USD por millón de tokens de entrada y 20 USD
por millón de salida, y las búsquedas 10 USD por cada mil. Cálculo sin medir todavía:
de 0.05 a 0.20 USD por análisis, y unos centavos por anotar una apuesta.

## Probarlo en la computadora

```bash
npm install
mkdir -p _sitio && cp -r *.html assets data _sitio/
npx wrangler dev        # lee ANTHROPIC_API_KEY y CORREOS_ANALISTA de .dev.vars
```
