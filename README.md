# MomioLab · Champions IA

Prototipo académico de fútbol limitado a la UEFA Champions League y su antecesora, la Copa de Europa. Compara **Naive Bayes Gaussiano**, **Random Forest** y **Monte Carlo** (goles Poisson con peso por recencia), muestra su evaluación cronológica y calcula probabilidades Local/Empate/Visitante. Monte Carlo además estima los marcadores exactos más probables.

La página incluye una hoja de consulta de las 12 variables con descripción, cálculo, unidad y valor del cruce; en pantallas angostas se adapta a fichas completas para evitar columnas ocultas. **Cómo funciona** abre una presentación interactiva integrada de ocho diapositivas, navegable con botones, indicadores o las flechas del teclado.

## Estructura

- `pagina/`: interfaz, servidor web, demostración de terminal, guía del código y presentación.
- `champions_matches.csv`: historial consolidado que entrena y evalúa los modelos (1955–56 a 2025–26).
- `models/`: variables, entrenamiento, predicción y evaluación de los tres algoritmos.
- `integrations/football_data.py`: conector para calendario, marcadores y estados de partidos de Champions.
- `.env.example`: plantilla de configuración local. El archivo `.env` real se ignora en Git.

## Iniciar en Visual Studio Code

1. Abre la carpeta `MomioLab_Champions_IA` en VS Code.
2. Abre **Terminal → Nueva terminal** en la raíz.
3. Ejecuta:

```powershell
python pagina/server.py
```

4. Abre <http://127.0.0.1:4180>.

## Publicar en Vercel

El proyecto incluye `vercel.json` y una función Python que conserva las rutas de predicción. Sigue [`VERCEL.md`](VERCEL.md) para conectar el repositorio y agregar el token del calendario. El enlace directo a la presentación usa `/#presentacion`.

Se requiere Python 3.10 o posterior. El proyecto usa la biblioteca estándar; no necesita instalar paquetes con `pip`.

## Activar el calendario actualizado de Champions

El historial local y las predicciones funcionan sin credenciales. Para mostrar el calendario y los marcadores de la temporada vigente:

1. Registra una cuenta gratuita en [football-data.org](https://www.football-data.org/client/register) y copia el token asignado.
2. En VS Code, copia `.env.example` con el nombre `.env` en la raíz del proyecto.
3. Abre `.env` y reemplaza `pega_aqui_tu_token`:

```dotenv
FOOTBALL_DATA_TOKEN=tu_token
```

4. Guarda el archivo y reinicia `python pagina/server.py`.

La interfaz consulta solo el código de competición `CL`, conserva la respuesta en caché durante 60 segundos y actualiza el calendario una vez por minuto. Si no hay token, el panel explica cómo configurarlo y el resto del proyecto sigue funcionando con el CSV. El token no se incluye en las respuestas del servidor ni se sube al repositorio.

## Predicción desde la terminal

Desde la raíz del proyecto:

```powershell
python pagina/cli.py "Real Madrid CF" "FC Bayern München" naiveBayes
python pagina/cli.py "Real Madrid CF" "FC Bayern München" randomForest
python pagina/cli.py "Real Madrid CF" "FC Bayern München" monteCarlo
```

Los equipos deben existir con el mismo nombre en `champions_matches.csv`.

## Cómo se calcula

1. `models/common.py` carga y valida los registros de Champions, crea las clases Local/Empate/Visitante y calcula 12 variables históricas.
2. `models/naive_bayes.py` ajusta probabilidades gaussianas por clase.
3. `models/random_forest.py` promedia 17 árboles construidos con muestras y variables aleatorias.
4. `models/monte_carlo.py` estima la fuerza de ataque y defensa de cada equipo ponderando más los partidos recientes (decaimiento exponencial con vida media de ~18 meses), define los goles esperados y simula el marcador 10,000 veces con una distribución de Poisson. Devuelve el 1X2 y los marcadores exactos más probables.
5. La evaluación separa cronológicamente el 80% inicial y el 20% más reciente; la predicción interactiva reentrena con todo el CSV disponible.

El feed actual se muestra por separado del conjunto de entrenamiento. Sus partidos no se agregan automáticamente al CSV ni a las métricas para evitar cambiar la evaluación sin revisar los datos. Los nombres actuales solo habilitan la predicción rápida cuando coinciden con el historial.

## Alcance y límites

- Momios mostrados = `1 / probabilidad`, una conversión matemática del modelo; no son cuotas tomadas de una casa de apuestas.
- La API no es una API de momios, y no se consultan cuotas ni se recomiendan apuestas.
- No se incluyen alineaciones, lesiones o disponibilidad de jugadores.
- La fuente gratuita de partidos limita las consultas a 10 por minuto; la página se actualiza cada 60 segundos y el servidor aplica caché.
- El feed depende de una conexión a internet y de un token gratuito válido. Sin ambos, permanecen disponibles la predicción histórica y los datos locales.

## Material para la exposición

- Abre `pagina/explicacion_codigo.html` para la guía visual.
- La presentación editable está en `pagina/presentacion/MomioLab_Champions_IA.pptx`.
- Las fuentes, cobertura y atribución están en `pagina/FUENTES.md`.
