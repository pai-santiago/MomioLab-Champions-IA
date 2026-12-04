# MomioLab · Guía de uso

El proyecto analiza únicamente la UEFA Champions League y la Copa de Europa. Tiene tres algoritmos en Python, Naive Bayes, Random Forest y Monte Carlo; el navegador sirve para explorar el historial, comparar modelos y ver sus estimaciones.

Para abrir el proyecto, sigue la guía principal en [`../README.md`](../README.md). La interfaz se inicia con `python pagina/server.py` desde la raíz y se abre en `http://127.0.0.1:4180`.

## Calendario de Champions

El panel de partidos usa la API gratuita de [football-data.org](https://www.football-data.org/). Configura tu token privado en `.env` a partir de `.env.example`; no lo compartas ni lo agregues a Git. Si falta el token, la aplicación conserva su modo histórico local.

La API del calendario se consulta con el código `CL`. El panel actualiza una vez por minuto y muestra partidos en juego, próximos encuentros y resultados recientes. La API de partidos no proporciona cuotas de apuestas al prototipo: los momios que calcula el modelo siguen siendo `1 / probabilidad`.

## Archivos útiles

- `../models/common.py`: prepara el historial y sus variables.
- `../models/naive_bayes.py`: algoritmo Naive Bayes.
- `../models/random_forest.py`: algoritmo Random Forest.
- `../integrations/football_data.py`: cliente externo del calendario.
- `explicacion_codigo.html`: guía visual para exponer el código.
- `FUENTES.md`: cobertura, fuentes y notas de uso de datos.
