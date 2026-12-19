"""Train four delay models and export dependency-free trees and scorer fixtures."""
import json
from pathlib import Path

import lightgbm as lgb
import numpy as np
from sklearn.model_selection import train_test_split
import xgboost as xgb

FEATURES = [
    "mode", "distance", "plannedDuration", "progress", "remainingTime", "scheduleSlip",
    "destinationCongestion", "weatherSeverity", "corridorTraffic", "customsHold", "queueTime",
    "carrierReliability", "weight", "reefer", "dangerousGoods", "departureWeekday",
    "departureHour", "destinationDwell", "corridorDelayRate", "weatherExposure", "trafficExposure",
]
OUT = Path(__file__).resolve().parents[1] / "src" / "server" / "ml"


def generate(rng, n):
    mode = rng.choice(3, n, p=[0.5, 0.25, 0.25])
    distance = rng.uniform(80, 21000, n) * np.where(mode == 2, 0.08, 1)
    duration = 60 * distance / np.choose(mode, [41, 840, 73]) + 90
    progress = rng.uniform(0, 1, n)
    congestion = rng.beta(2, 5, n)
    weather = rng.beta(1.3, 8, n)
    traffic = rng.beta(2, 5, n)
    customs = rng.binomial(1, 0.06, n)
    slip = rng.exponential(9, n) + rng.binomial(1, 0.075, n) * rng.uniform(25, 155, n)
    queue = rng.exponential(13, n) + 45 * customs
    reliability = rng.uniform(0.72, 0.99, n)
    dwell = rng.uniform(8, 65, n)
    lane_rate = rng.beta(1.6, 10, n)
    wx_exposure = weather * progress + rng.uniform(0, 0.12, n)
    tx_exposure = traffic * progress + rng.uniform(0, 0.12, n)
    matrix = np.column_stack([
        mode, distance, duration, progress, duration * (1 - progress), slip, congestion,
        weather, traffic, customs, queue, reliability, rng.uniform(500, 28600, n),
        rng.binomial(1, 0.18, n), rng.binomial(1, 0.07, n), rng.integers(0, 7, n),
        rng.integers(0, 24, n), dwell, lane_rate, wx_exposure, tx_exposure,
    ]).astype(np.float32)
    noise = rng.normal(0, np.choose(mode, [13, 8, 14]), n)
    delay = np.maximum(0, slip * 0.87 + congestion * 19 + weather * 36 + traffic * 20
                       + customs * 27 + queue * 0.12 + (1 - reliability) * 24 + dwell * 0.13
                       + lane_rate * 43 + wx_exposure * 15 + tx_exposure * 13
                       + np.choose(mode, [3, -23, 4]) + noise - 14)
    return matrix, delay


def light_tree(node):
    if "leaf_value" in node:
        return node["leaf_value"]
    return [node["split_feature"], node["threshold"],
            light_tree(node["left_child"]), light_tree(node["right_child"])]


def xg_tree(node):
    if "leaf" in node:
        return node["leaf"]
    children = {child["nodeid"]: child for child in node["children"]}
    return [int(node["split"][1:]), node["split_condition"],
            xg_tree(children[node["yes"]]), xg_tree(children[node["no"]])]


def export_light(model, classification):
    document = model.booster_.dump_model()
    return {"base": 0, "classification": classification, "comparison": "lte",
            "trees": [light_tree(tree["tree_structure"]) for tree in document["tree_info"]]}


def export_xg(model, classification):
    booster = model.get_booster()
    config = json.loads(booster.save_config())
    raw_base = config["learner"]["learner_model_param"]["base_score"]
    base = float(raw_base.strip("[]"))
    if classification:
        base = float(np.log(base / (1 - base)))
    return {"base": base, "classification": classification, "comparison": "lt",
            "trees": [xg_tree(json.loads(tree)) for tree in booster.get_dump(dump_format="json")]}


def write_json(path, data):
    path.write_text(json.dumps(data, separators=(",", ":")) + "\n", encoding="utf-8")


def main():
    rng = np.random.default_rng(2026)
    vectors, delay = generate(rng, 60000)
    training, holdout, y_train, _ = train_test_split(vectors, delay, test_size=0.16, random_state=2026)
    config = dict(n_estimators=40, max_depth=4, learning_rate=0.12, random_state=2026, n_jobs=2)
    models = {
        "lightgbmRegression": lgb.LGBMRegressor(**config, verbosity=-1),
        "lightgbmClassification": lgb.LGBMClassifier(**config, verbosity=-1),
        "xgboostRegression": xgb.XGBRegressor(**config, objective="reg:squarederror"),
        "xgboostClassification": xgb.XGBClassifier(**config, objective="binary:logistic"),
    }
    artifacts, results = {}, {}
    needles = holdout[:32]
    for name, model in models.items():
        classification = name.endswith("Classification")
        model.fit(training, (y_train >= 60).astype(int) if classification else y_train)
        export = export_light if name.startswith("lightgbm") else export_xg
        artifacts[name] = export(model, classification)
        results[name] = model.predict_proba(needles)[:, 1] if classification else model.predict(needles)
    write_json(OUT / "trees.json", artifacts)
    write_json(OUT / "parity.json", [
        {"features": dict(zip(FEATURES, map(float, row))),
         "expected": {name: float(values[i]) for name, values in results.items()}}
        for i, row in enumerate(needles)
    ])


if __name__ == "__main__":
    main()
