"""Simulación de Monte Carlo con goles Poisson y peso por recencia.

A diferencia de Naive Bayes y Random Forest, este modelo no clasifica sobre las
doce variables: estima la cantidad de goles esperados (lambda) de cada equipo a
partir de su ataque y defensa recientes, y después simula el marcador miles de
veces para obtener probabilidades 1X2 y los resultados exactos más probables.

El peso por recencia hace que los partidos del último año influyan mucho más que
los antiguos: cada encuentro recibe un peso que decae de forma exponencial según
su antiguedad, usando una "vida media" configurable en dias.
"""

from __future__ import annotations

import math
import random
from datetime import date

from .common import CLASS_COUNT, RESULT_CLASSES, _normalize, _result_index


# Parametros del modelo. Se dejan como constantes para ajustarlos con facilidad
# durante la exposicion del proyecto.
HALF_LIFE_DAYS = 540          # Vida media del peso: ~18 meses. Menor = mas peso a lo reciente.
SIMULATIONS = 10_000          # Partidos simulados por cruce.
MAX_GOALS = 10                # Tope de goles por equipo al reportar marcadores exactos.
TOP_SCORELINES = 6            # Cuantos marcadores exactos se devuelven.
DEFAULT_SEED = 777            # Semilla fija para que la demostracion sea reproducible.


def _parse_date(value: str) -> date | None:
    """Convierte una fecha ISO (YYYY-MM-DD) del CSV a objeto date."""
    try:
        year, month, day = (int(part) for part in value.split("-")[:3])
        return date(year, month, day)
    except (ValueError, AttributeError):
        return None


def _recency_weight(match_date: date | None, reference: date, half_life: float) -> float:
    """Peso exponencial: 1.0 para hoy y la mitad cada 'half_life' dias hacia atras."""
    if match_date is None:
        return 0.0
    age_days = max((reference - match_date).days, 0)
    return 0.5 ** (age_days / half_life)


def fit_monte_carlo(
    rows: list[dict],
    matches: list[dict] | None = None,
    half_life: float = HALF_LIFE_DAYS,
) -> dict:
    """Calcula fuerzas de ataque/defensa ponderadas por recencia a partir del CSV.

    'rows' se recibe por compatibilidad con los otros modelos (misma firma que
    fit_naive_bayes / fit_random_forest), pero Monte Carlo trabaja con los
    partidos crudos: usa 'matches' si se entrega, o reconstruye desde 'rows'.
    """
    source = matches if matches is not None else _matches_from_rows(rows)
    if not source:
        raise ValueError("No hay partidos para entrenar Monte Carlo.")

    dated = [(match, _parse_date(match["date"])) for match in source]
    reference = max((parsed for _, parsed in dated if parsed), default=date.today())

    # Promedios ligados: goles por partido del local y del visitante en todo el
    # historial ponderado. Sirven de linea base para las fuerzas relativas.
    total_weight = 0.0
    home_goals_weighted = 0.0
    away_goals_weighted = 0.0

    # Acumuladores por equipo: goles anotados/recibidos como local y visitante.
    attack_home: dict[str, list[float]] = {}
    defense_home: dict[str, list[float]] = {}
    attack_away: dict[str, list[float]] = {}
    defense_away: dict[str, list[float]] = {}

    def _bucket(store: dict[str, list[float]], team: str) -> list[float]:
        return store.setdefault(team, [0.0, 0.0])  # [goles acumulados, peso acumulado]

    for match, parsed in dated:
        weight = _recency_weight(parsed, reference, half_life)
        if weight <= 0.0:
            continue
        home = match["home_team"]
        away = match["away_team"]
        hg = match["home_goals"]
        ag = match["away_goals"]

        total_weight += weight
        home_goals_weighted += hg * weight
        away_goals_weighted += ag * weight

        for store, team, goals in (
            (attack_home, home, hg),
            (defense_home, home, ag),
            (attack_away, away, ag),
            (defense_away, away, hg),
        ):
            bucket = _bucket(store, team)
            bucket[0] += goals * weight
            bucket[1] += weight

    if total_weight <= 0.0:
        raise ValueError("Los pesos por recencia quedaron en cero; revisa las fechas del CSV.")

    league_home_avg = home_goals_weighted / total_weight
    league_away_avg = away_goals_weighted / total_weight

    def _ratio(store: dict[str, list[float]], team: str, league_avg: float) -> float:
        bucket = store.get(team)
        if not bucket or bucket[1] <= 0.0 or league_avg <= 0.0:
            return 1.0
        return (bucket[0] / bucket[1]) / league_avg

    teams = set(attack_home) | set(attack_away) | set(defense_home) | set(defense_away)
    strengths = {}
    for team in teams:
        strengths[team] = {
            "attack_home": _ratio(attack_home, team, league_home_avg),
            "defense_home": _ratio(defense_home, team, league_away_avg),
            "attack_away": _ratio(attack_away, team, league_away_avg),
            "defense_away": _ratio(defense_away, team, league_home_avg),
        }

    return {
        "type": "monteCarlo",
        "name": "Monte Carlo",
        "league_home_avg": max(league_home_avg, 0.05),
        "league_away_avg": max(league_away_avg, 0.05),
        "strengths": strengths,
        "half_life": half_life,
        "simulations": SIMULATIONS,
        # Importancia nominal: Monte Carlo no usa las 12 variables, pero el frontend
        # espera una lista. Se marca vacia y la UI la oculta para este modelo.
        "importance": [],
    }


def _matches_from_rows(rows: list[dict]) -> list[dict]:
    """Reconstruye partidos minimos cuando solo se reciben 'rows' de ejemplos."""
    rebuilt = []
    for row in rows:
        if {"home", "away", "date"} <= row.keys():
            rebuilt.append({
                "home_team": row["home"],
                "away_team": row["away"],
                "date": row["date"],
                "home_goals": row.get("home_goals", 0),
                "away_goals": row.get("away_goals", 0),
            })
    return rebuilt


def _expected_goals(model: dict, home_name: str, away_name: str) -> tuple[float, float]:
    """Combina fuerza ofensiva local con debilidad defensiva rival para la lambda."""
    neutral = {"attack_home": 1.0, "defense_home": 1.0, "attack_away": 1.0, "defense_away": 1.0}
    home = model["strengths"].get(home_name, neutral)
    away = model["strengths"].get(away_name, neutral)
    lambda_home = model["league_home_avg"] * home["attack_home"] * away["defense_away"]
    lambda_away = model["league_away_avg"] * away["attack_away"] * home["defense_home"]
    # Pequenos topes para evitar lambdas degeneradas con equipos de muy pocos datos.
    return max(min(lambda_home, 8.0), 0.05), max(min(lambda_away, 8.0), 0.05)


def _poisson_sample(lam: float, rng: random.Random) -> int:
    """Genera un conteo de goles Poisson por el metodo de Knuth."""
    target = math.exp(-lam)
    product = 1.0
    goals = 0
    while True:
        product *= rng.random()
        if product <= target:
            return goals
        goals += 1


def simulate_match(model: dict, home_name: str, away_name: str, seed: int = DEFAULT_SEED) -> dict:
    """Simula el cruce muchas veces y resume 1X2 y marcadores exactos."""
    lambda_home, lambda_away = _expected_goals(model, home_name, away_name)
    rng = random.Random(seed)
    runs = model.get("simulations", SIMULATIONS)

    outcome_counts = [0, 0, 0]
    scoreline_counts: dict[tuple[int, int], int] = {}
    for _ in range(runs):
        hg = _poisson_sample(lambda_home, rng)
        ag = _poisson_sample(lambda_away, rng)
        outcome_counts[_result_index(hg, ag)] += 1
        key = (min(hg, MAX_GOALS), min(ag, MAX_GOALS))
        scoreline_counts[key] = scoreline_counts.get(key, 0) + 1

    probabilities = _normalize([count + 1 for count in outcome_counts])
    top = sorted(scoreline_counts.items(), key=lambda item: item[1], reverse=True)[:TOP_SCORELINES]
    scorelines = [
        {"home": home, "away": away, "probability": count / runs}
        for (home, away), count in top
    ]
    return {
        "probabilities": probabilities,
        "scorelines": scorelines,
        "expectedHome": lambda_home,
        "expectedAway": lambda_away,
    }


def _poisson_pmf(k: int, lam: float) -> float:
    """Probabilidad exacta de anotar k goles bajo una Poisson de media lam."""
    return math.exp(-lam) * (lam ** k) / math.factorial(k)


def _analytic_probabilities(lambda_home: float, lambda_away: float) -> list[float]:
    """Calcula 1X2 sumando la rejilla de marcadores, sin simular.

    Es matematicamente equivalente a la simulacion con infinitas corridas, pero
    instantaneo. Se usa en la evaluacion cronologica, donde hay que puntuar
    cientos de partidos y simular cada uno seria muy lento.
    """
    home_pmf = [_poisson_pmf(goals, lambda_home) for goals in range(MAX_GOALS + 1)]
    away_pmf = [_poisson_pmf(goals, lambda_away) for goals in range(MAX_GOALS + 1)]
    home_win = draw = away_win = 0.0
    for hg, p_home in enumerate(home_pmf):
        for ag, p_away in enumerate(away_pmf):
            joint = p_home * p_away
            if hg > ag:
                home_win += joint
            elif hg == ag:
                draw += joint
            else:
                away_win += joint
    return _normalize([home_win, draw, away_win])


def predict_monte_carlo(model: dict, features: list[float], home_name: str = "", away_name: str = "") -> list[float]:
    """Devuelve solo las probabilidades 1X2 para encajar con la interfaz comun.

    Monte Carlo necesita los nombres de los equipos (no las 12 variables). La
    evaluacion cronologica los pasa por los argumentos home_name/away_name y usa
    la version analitica (rapida) de las probabilidades.
    """
    if not home_name or not away_name:
        # Sin nombres no hay cruce que simular; se reparte de forma uniforme.
        return _normalize([1.0] * CLASS_COUNT)
    lambda_home, lambda_away = _expected_goals(model, home_name, away_name)
    return _analytic_probabilities(lambda_home, lambda_away)
