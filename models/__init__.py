"""Punto de entrada del paquete: datos compartidos y tres algoritmos."""

from .common import (
    FEATURES,
    FEATURE_DETAILS,
    RESULT_CLASSES,
    build_examples,
    evaluate,
    load_matches,
    predict,
    temporal_split_index,
    upcoming_features,
)
from .naive_bayes import explain_naive_bayes, fit_naive_bayes, predict_naive_bayes
from .random_forest import fit_random_forest, predict_random_forest
from .monte_carlo import fit_monte_carlo, predict_monte_carlo, simulate_match

__all__ = [
    "FEATURES",
    "FEATURE_DETAILS",
    "RESULT_CLASSES",
    "build_examples",
    "evaluate",
    "explain_naive_bayes",
    "fit_naive_bayes",
    "fit_monte_carlo",
    "fit_random_forest",
    "load_matches",
    "predict",
    "predict_monte_carlo",
    "predict_naive_bayes",
    "predict_random_forest",
    "simulate_match",
    "temporal_split_index",
    "upcoming_features",
]
