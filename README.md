# Smart Refactor Assistant

![Interfaz de Smart Refactor Assistant](public/assets/captura-proyecto.png)

**Demo:** [femcodersclub.github.io/smart-refactor-assistant](https://femcodersclub.github.io/smart-refactor-assistant/)

> La demo de GitHub Pages ejecuta el linter local. El análisis con Gemini requiere iniciar el servidor Node para mantener protegida la clave de API.

Proyecto del artículo [JavaScript + IA aplicada con Gemini](https://www.femcodersclub.com/recursos/js/ia-javascript-gemini) de la serie de FemCoders Club.

Analiza código JavaScript combinando dos capas: un **linter propio** que detecta anti-patterns comunes al instante (sin gastar cuota de ninguna API) y **Gemini** (la API gratuita de Google AI Studio) para el análisis profundo, el refactoring, la generación de tests y las explicaciones en español. Vanilla JS en el frontend, Node.js nativo en el backend, sin frameworks ni dependencias externas.

## Por qué esta arquitectura

Llamar a una API de IA directamente desde el navegador expondría tu clave a cualquiera que abra las DevTools. Por eso el servidor Node actúa de proxy: la clave vive solo en el backend, y el navegador solo habla con `/api/analyze`.

El linter (`src/linter.js`) no depende de Node en ningún punto, así que se importa **tal cual** tanto en el backend (para construir el prompt) como en el navegador (para dar feedback instantáneo mientras escribes, con debounce). Una sola fuente de verdad para las reglas.

La caché de respuestas reutiliza el patrón LRU explicado en [Estructuras de datos en JavaScript](https://www.femcodersclub.com/recursos/js/estructuras-datos-js) y el manejo de reintentos con backoff exponencial reutiliza el del artículo sobre el [event loop de JavaScript](https://www.femcodersclub.com/recursos/js/event-loop-javascript) — ambos son necesarios de verdad aquí, porque el free tier de Gemini tiene límites de peticiones muy ajustados.

## Configuración

1. Consigue una clave gratuita en [Google AI Studio](https://aistudio.google.com/apikey) (no requiere tarjeta de crédito).
2. Copia `.env.example` a `.env` y añade tu clave:

   ```bash
   cp .env.example .env
   # edita .env y pega tu GEMINI_API_KEY
   ```

3. Instala Node.js 18 o superior (no hay dependencias de npm que instalar).

## Uso — interfaz web

```bash
export $(cat .env | xargs)
npm start
# abre http://localhost:3000
```

Pega tu código, elige un modo (Analizar, Refactorizar, Generar tests, Explicar) y pulsa "Enviar a Gemini". La respuesta se muestra en streaming, y el indicador de cuota te avisa de cuántas peticiones te quedan.

## Uso — línea de comandos

```bash
node bin/cli.js ruta/a/tu-archivo.js --mode refactor
```

Los modos disponibles son `analyze`, `refactor`, `tests` y `explain`.

## Tests

```bash
npm test
```

Cubren el linter (casos que sí y que no debe detectar), la caché LRU (eviction, hits/misses) y el cliente de Gemini (streaming, reintentos, cuota, cancelación) con `fetch` mockeado — no consumen cuota real.

## Limitaciones conocidas

El linter es heurístico, basado en texto y conteo de llaves, no un parser AST completo como el que usa ESLint. Puede tener falsos negativos en código muy anidado o con patrones inusuales — es intencional: el objetivo es dar señales rápidas, no sustituir a ESLint.
