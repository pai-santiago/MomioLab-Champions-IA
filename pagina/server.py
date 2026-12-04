"""Servidor local: página estática más API Python para los tres modelos."""

from __future__ import annotations

import json
import mimetypes
import os
import re
import sys
import unicodedata
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

PROJECT_DIR = Path(__file__).resolve().parents[1]
PAGE_DIR = PROJECT_DIR / "pagina"
sys.dont_write_bytecode = True
sys.path.insert(0, str(PROJECT_DIR))


def load_project_env(env_path: Path) -> None:
    """Carga las claves locales de .env sin reemplazar variables del sistema."""
    if not env_path.is_file():
        return
    for line in env_path.read_text(encoding="utf-8").splitlines():
        value_line = line.strip()
        if not value_line or value_line.startswith("#") or "=" not in value_line:
            continue
        key, value = value_line.split("=", 1)
        key = key.strip()
        if key not in {"FOOTBALL_DATA_TOKEN", "FOOTBALL_DATA_API_KEY"}:
            continue
        value = value.strip().strip('"').strip("'")
        if value:
            os.environ.setdefault(key, value)


load_project_env(PROJECT_DIR / ".env")

from models import (  # noqa: E402 - primero se agrega la raíz local al import path
    FEATURES,
    FEATURE_DETAILS,
    RESULT_CLASSES,
    build_examples,
    evaluate,
    explain_naive_bayes,
    fit_monte_carlo,
    fit_naive_bayes,
    fit_random_forest,
    load_matches,
    predict,
    simulate_match,
    temporal_split_index,
    upcoming_features,
)
from integrations.football_data import FootballDataClient  # noqa: E402


STATIC_FILES = {
    "/": PAGE_DIR / "index.html",
    "/index.html": PAGE_DIR / "index.html",
    "/styles.css": PAGE_DIR / "styles.css",
    "/app.js": PAGE_DIR / "app.js",
    "/server.py": PAGE_DIR / "server.py",
    "/cli.py": PAGE_DIR / "cli.py",
    "/models/__init__.py": PROJECT_DIR / "models" / "__init__.py",
    "/models/common.py": PROJECT_DIR / "models" / "common.py",
    "/models/naive_bayes.py": PROJECT_DIR / "models" / "naive_bayes.py",
    "/models/random_forest.py": PROJECT_DIR / "models" / "random_forest.py",
    "/integrations/football_data.py": PROJECT_DIR / "integrations" / "football_data.py",
    "/champions_matches.csv": PROJECT_DIR / "champions_matches.csv",
    "/explicacion_codigo.html": PAGE_DIR / "explicacion_codigo.html",
    "/README.md": PROJECT_DIR / "README.md",
    "/pagina/README.md": PAGE_DIR / "README.md",
    "/FUENTES.md": PAGE_DIR / "FUENTES.md",
    "/referencias/LICENSE-legacy-source.txt": PAGE_DIR / "referencias" / "LICENSE-legacy-source.txt",
    "/MomioLab_Champions_IA.pptx": PAGE_DIR / "presentacion" / "MomioLab_Champions_IA.pptx",
}

CLUB_ALIASES = {
    "feyenoord rotterdam": "Feyenoord",
    "paris saint-germain fc": "Paris Saint-Germain",
    "manchester united fc": "Manchester United",
    "pae aek": "AEK Athens FC",
    "galatasaray sk": "Galatasaray",
}
CLUB_SUFFIXES = {"fc", "cf", "afc", "sc", "sk", "fk", "ac", "ssc", "club"}


def normalized_club_name(name: str) -> str:
    """Normaliza acentos y siglas de clubes para comparar nombres de dos fuentes."""
    ascii_name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode("ascii")
    tokens = re.findall(r"[a-z0-9]+", ascii_name.casefold())
    return "".join(token for token in tokens if token not in CLUB_SUFFIXES)


def resolve_historical_team(name: str, team_lookup: dict[str, str], team_names: list[str]) -> str | None:
    """Resuelve aliases inequívocos; conserva como no elegibles los clubes sin historial."""
    exact = team_lookup.get(name.casefold())
    if exact:
        return exact
    alias = CLUB_ALIASES.get(name.casefold())
    if alias:
        return team_lookup.get(alias.casefold())
    key = normalized_club_name(name)
    if not key:
        return None
    matches = [team for team in team_names if normalized_club_name(team) == key]
    return matches[0] if len(matches) == 1 else None


def prepare_project_state() -> dict:
    """Carga el CSV una vez, evalúa por fecha y deja los modelos listos para consultas."""
    matches = load_matches(PROJECT_DIR / "champions_matches.csv")
    if not matches:
        raise RuntimeError("El CSV no contiene partidos válidos de Champions League.")

    examples = build_examples(matches)
    if len(examples) < 20:
        raise RuntimeError("No hay suficientes partidos con historial previo para entrenar los modelos.")

    split_index = temporal_split_index(examples)
    train_rows = examples[:split_index]
    test_rows = examples[split_index:]
    if not test_rows:
        raise RuntimeError("No hay suficientes ejemplos para hacer la evaluación cronológica.")

    factories = {
        "naiveBayes": fit_naive_bayes,
        "randomForest": fit_random_forest,
        # Monte Carlo reconstruye fuerzas desde los goles que ya traen los ejemplos,
        # así respeta la misma separación cronológica que los otros dos modelos.
        "monteCarlo": fit_monte_carlo,
    }
    metrics = []
    models = {}
    for key, factory in factories.items():
        evaluation_model = factory(train_rows)
        metrics.append({"name": evaluation_model["name"], **evaluate(evaluation_model, test_rows)})
        # Para predicciones interactivas se vuelve a entrenar usando todo el historial disponible.
        models[key] = factory(examples)

    validation_note = (
        f"Entrenamiento: {len(train_rows):,} partidos hasta {train_rows[-1]['date']}. "
        f"Evaluación: {len(test_rows):,} partidos posteriores, del {test_rows[0]['date']} "
        f"al {test_rows[-1]['date']}. La separación es cronológica para simular el uso de datos pasados."
    )
    return {
        "matches": matches,
        "examples": examples,
        "models": models,
        "metrics": metrics,
        "validationNote": validation_note,
    }


def json_bytes(value: object) -> bytes:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def prepare_runtime_state() -> dict:
    """Prepara los modelos y el feed compartido por el servidor local y Vercel."""
    state = prepare_project_state()
    state["football_data"] = FootballDataClient(
        os.environ.get("FOOTBALL_DATA_TOKEN") or os.environ.get("FOOTBALL_DATA_API_KEY", "")
    )
    state["team_names"] = sorted({
        name for match in state["matches"] for name in (match["home_team"], match["away_team"])
    })
    return state


def dashboard_payload(state: dict) -> dict:
    """Construye los datos iniciales que consume el frontend."""
    return {
        "matches": state["matches"],
        "featureNames": FEATURES,
        "featureDetails": FEATURE_DETAILS,
        "resultClasses": RESULT_CLASSES,
        "metrics": state["metrics"],
        "validationNote": state["validationNote"],
    }


def fixtures_payload(state: dict) -> dict:
    """Consulta la API y marca los equipos que admiten predicción histórica."""
    feed = state["football_data"].get_champions_matches()
    team_lookup = {name.casefold(): name for name in state["team_names"]}
    matches = []
    for match in feed.get("matches", []):
        historical_home = resolve_historical_team(match["home_team"], team_lookup, state["team_names"])
        historical_away = resolve_historical_team(match["away_team"], team_lookup, state["team_names"])
        matches.append({
            **match,
            "prediction_available": bool(historical_home and historical_away),
            "prediction_home_team": historical_home,
            "prediction_away_team": historical_away,
        })
    return {**feed, "matches": matches}


def prediction_payload(state: dict, request: dict) -> dict:
    """Valida la selección y calcula las probabilidades del partido."""
    home_name = str(request.get("home", ""))
    away_name = str(request.get("away", ""))
    model_key = str(request.get("model", "naiveBayes"))
    if model_key not in state["models"]:
        raise ValueError("Elige Naive Bayes, Random Forest o Monte Carlo.")
    if not home_name or not away_name or home_name == away_name:
        raise ValueError("Elige dos equipos distintos.")

    features = upcoming_features(state["matches"], home_name, away_name)
    model = state["models"][model_key]

    scorelines = None
    expected_goals = None
    if model_key == "monteCarlo":
        # Simulación completa: entrega 1X2 más los marcadores exactos más probables.
        simulation = simulate_match(model, home_name, away_name)
        probabilities = simulation["probabilities"]
        scorelines = simulation["scorelines"]
        expected_goals = {
            "home": simulation["expectedHome"],
            "away": simulation["expectedAway"],
        }
    else:
        probabilities = predict(model, features, home_name, away_name)

    predicted_index = probabilities.index(max(probabilities))
    importance = [
        {"name": name, "value": value}
        for name, value in zip(FEATURES, model["importance"])
    ]
    explanation = explain_naive_bayes(model, features, predicted_index) if model_key == "naiveBayes" else []
    return {
        "model": model["name"],
        "modelKey": model_key,
        "probabilities": probabilities,
        "predicted": RESULT_CLASSES[predicted_index],
        "importance": importance,
        "featureValues": [
            {"name": name, "value": value}
            for name, value in zip(FEATURES, features)
        ],
        "explanation": explanation,
        "treeCount": model.get("tree_count"),
        "scorelines": scorelines,
        "expectedGoals": expected_goals,
        "simulations": model.get("simulations") if model_key == "monteCarlo" else None,
        "halfLifeDays": model.get("half_life") if model_key == "monteCarlo" else None,
    }


class MomioLabHandler(BaseHTTPRequestHandler):
    """Sirve los archivos permitidos y expone el análisis por una API local."""

    state: dict

    def do_GET(self) -> None:
        pathname = urlparse(self.path).path
        if pathname == "/api/dashboard":
            self.send_json(dashboard_payload(self.state))
            return

        if pathname == "/api/fixtures":
            self.send_json(fixtures_payload(self.state))
            return

        file_path = STATIC_FILES.get(pathname)
        if file_path is None and pathname.startswith("/assets/") and ".." not in pathname.split("/"):
            candidate = (PAGE_DIR / pathname.lstrip("/")).resolve()
            try:
                candidate.relative_to(PAGE_DIR.resolve())
            except ValueError:
                candidate = None
            if candidate is not None and candidate.is_file():
                file_path = candidate
        if file_path is None:
            self.send_error(404, "Archivo no encontrado")
            return
        self.send_file(file_path)

    def do_POST(self) -> None:
        if urlparse(self.path).path != "/api/predict":
            self.send_error(404, "Ruta API no encontrada")
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            request = json.loads(self.rfile.read(size).decode("utf-8"))
            self.send_json(prediction_payload(self.state, request))
        except (ValueError, KeyError, json.JSONDecodeError) as error:
            self.send_json({"error": str(error)}, status=400)
        except Exception as error:  # responde con claridad si hay una fila inesperada o un problema del modelo
            self.send_json({"error": f"No se pudo calcular la predicción: {error}"}, status=500)

    def send_json(self, value: object, status: int = 200) -> None:
        body = json_bytes(value)
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def send_file(self, file_path: Path) -> None:
        try:
            body = file_path.read_bytes()
        except OSError:
            self.send_error(404, "Archivo no encontrado")
            return
        content_type = mimetypes.guess_type(file_path.name)[0] or "application/octet-stream"
        if file_path.suffix in {".html", ".css", ".js", ".py", ".md", ".txt"}:
            content_type += "; charset=utf-8"
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format: str, *args: object) -> None:
        print("[MomioLab] " + (format % args))


def main() -> None:
    state = prepare_runtime_state()
    MomioLabHandler.state = state
    port = int(os.environ.get("PORT", "4180"))
    server = ThreadingHTTPServer(("127.0.0.1", port), MomioLabHandler)
    print("MomioLab Champions listo en http://127.0.0.1:" + str(port))
    print(f"Datos: {len(state['matches']):,} partidos de Champions | modelos: Naive Bayes, Random Forest y Monte Carlo")
    print("Para detenerlo, vuelve a esta terminal y presiona Ctrl+C.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServidor detenido.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
