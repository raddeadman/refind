"""Index evidence for the statistics report (§4.5): explain("executionStats")
for each of the four pipelines GET /api/stats runs, on the seeded data.

Run from backend/ after seeding:  python -m scripts.explain_stats
Writes ../db/explain_stats_output.txt (and prints the same table).
The pipelines come from app.services.stats_service, so this explains
exactly what the endpoint sends.
"""

from datetime import UTC, datetime
from pathlib import Path

from pymongo import MongoClient

from app.config import get_settings
from app.services import stats_service

OUT = Path(__file__).resolve().parents[2] / "db" / "explain_stats_output.txt"
PIPELINES = ["category_month", "return_rate", "busiest_buildings", "reporting_delay"]


def plan(explain: dict) -> tuple[str, dict]:
    cursor = explain["stages"][0]["$cursor"] if "stages" in explain else explain
    node = cursor["queryPlanner"]["winningPlan"]
    node = node.get("queryPlan", node)
    stages = []
    while node:
        stages.append(node["stage"] + (f"({node['indexName']})" if "indexName" in node else ""))
        node = node.get("inputStage")
    return " > ".join(stages), cursor["executionStats"]


def main() -> None:
    settings = get_settings()
    db = MongoClient(settings.app_uri, tz_aware=True)[settings.mongo_db]
    date_from, date_to = stats_service.default_range(datetime.now(UTC).date())
    lines = [f"GET /api/stats, {date_from} to {date_to}; items in collection: {db.items.count_documents({})}", ""]
    lines.append(f"{'pipeline':<18} {'returned':>8} {'keys':>6} {'docs':>6} {'ms':>4}  plan")
    for name in PIPELINES:
        pipeline = getattr(stats_service, f"{name}_pipeline")(date_from, date_to)
        explain = db.command("explain", {"aggregate": "items", "pipeline": pipeline, "cursor": {}},
                             verbosity="executionStats")
        stages, stats = plan(explain)
        lines.append(f"{name:<18} {stats['nReturned']:>8} {stats['totalKeysExamined']:>6} "
                     f"{stats['totalDocsExamined']:>6} {stats['executionTimeMillis']:>4}  {stages}")
    lines += ["", "returned/keys/docs are for the $match stage (rows fed into $group/$bucket).",
              "PROJECTION_COVERED with docs 0: answered from type_category_status_date alone."]
    text = "\n".join(lines) + "\n"
    OUT.write_text(text)
    print(text, end="")
    print(f"Wrote {OUT}")


if __name__ == "__main__":
    main()
