"""Demostración del entrenamiento y la predicción desde la terminal de VS Code."""

from __future__ import annotations

import sys
from pathlib import Path

PROJECT_DIR = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
sys.path.insert(0, str(PROJECT_DIR))

from models import (  # noqa: E402 - la raíz del proyecto se agrega antes de importar
    FEATURES,
    RESULT_CLASSES,
    build_examples,
    explain_naive_bayes,
    fit_monte_carlo,
    fit_naive_bayes,
    fit_random_forest,
    load_matches,
    predict,
    simulate_match,
    upcoming_features,
)


ALGORITHMS = {
    "naiveBayes": fit_naive_bayes,
    "randomForest": fit_random_forest,
    "monteCarlo": fit_monte_carlo,
}


def main() -> int:
    if len(sys.argv) < 3:
        print('Uso: python pagina/cli.py "Real Madrid CF" "FC Bayern München" [naiveBayes|randomForest]')
        return 1

    home_name, away_name = sys.argv[1:3]
    algorithm = sys.argv[3] if len(sys.argv) > 3 else "naiveBayes"
    if home_name.casefold() == away_name.casefold():
        print("Elige dos equipos distintos.")
        return 1
    if algorithm not in ALGORITHMS:
        print("Algoritmo válido: naiveBayes, randomForest o monteCarlo.")
        return 1

    try:
        matches = load_matches(PROJECT_DIR / "champions_matches.csv")
    except OSError as error:
        print(f"No se pudo abrir el archivo de partidos: {error}")
        return 1
    if not matches:
        print("El CSV no contiene resultados válidos de Champions League.")
        return 1
    examples = build_examples(matches)
    if len(examples) < 20:
        print("No hay suficientes partidos históricos para entrenar el modelo.")
        return 1
    model = ALGORITHMS[algorithm](examples)
    try:
        features = upcoming_features(matches, home_name, away_name)
    except ValueError as error:
        print("No se pudo analizar ese partido: " + str(error))
        return 1
    simulation = simulate_match(model, home_name, away_name) if algorithm == "monteCarlo" else None
    probabilities = simulation["probabilities"] if simulation else predict(model, features, home_name, away_name)
    predicted_index = probabilities.index(max(probabilities))

    print("\nMOMIOLAB · ANÁLISIS DE CHAMPIONS LEAGUE")
    print(f"Partidos históricos: {len(matches):,} | ejemplos con historial previo: {len(examples):,}")
    print("Algoritmo: " + model["name"])
    print("Idea: usar forma reciente y duelos anteriores para estimar Local / Empate / Visitante.")
    print(f"\nPartido de ejemplo: {home_name} vs {away_name}")
    for result, probability in zip(RESULT_CLASSES, probabilities):
        print(f"  {result:<10}{probability * 100:5.1f}%")
    print("Resultado con mayor probabilidad: " + RESULT_CLASSES[predicted_index])

    if algorithm == "monteCarlo":
        print(f"\nGoles esperados: {home_name} {simulation['expectedHome']:.2f} · {away_name} {simulation['expectedAway']:.2f}")
        print("Marcadores más probables (simulación):")
        for line in simulation["scorelines"]:
            print(f"  {line['home']}-{line['away']}  {line['probability'] * 100:5.1f}%")
        half_months = round(model["half_life"] / 30)
        print(f"\nMonte Carlo pondera más los partidos recientes (vida media ~{half_months} meses) y simula el")
        print(f"marcador {model['simulations']:,} veces con una distribución de Poisson.")
        print("\nAviso: son estimaciones académicas basadas en resultados pasados, no una garantía de marcador.")
        return 0

    print("\nVariables más importantes (estimación del modelo):")
    ranked = sorted(zip(FEATURES, model["importance"]), key=lambda item: item[1], reverse=True)
    for name, value in ranked[:5]:
        print(f"  {value * 100:5.1f}%  {name}")

    if algorithm == "naiveBayes":
        print("\nNaive Bayes combina la probabilidad previa de cada resultado con la densidad de sus variables.")
        print("Señales que más distinguen el resultado sugerido:")
        for item in explain_naive_bayes(model, features, predicted_index):
            direction = "+" if item["impact"] >= 0 else "-"
            print(f"  {direction} {item['name']}")
    else:
        print(f"\nRandom Forest promedia las probabilidades de {model['tree_count']} árboles internos.")
        print("Cada árbol ve una muestra bootstrap y considera variables aleatorias en sus cortes.")

    print("\nAviso: son estimaciones académicas basadas en resultados pasados, no una garantía de marcador.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
