"""Evaluate the private AI endpoint on a consented, weighed meal manifest."""
import argparse
import csv
import json
import statistics
import time
import urllib.request
import uuid
from pathlib import Path


def evaluate(rows, call):
    results = []
    for row in rows:
        before = time.monotonic()
        try:
            draft = call(row)
            low, high = draft.get("gramsMin"), draft.get("gramsMax")
            grams = (low + high) / 2 if low is not None and high is not None else None
            results.append({
                "identified": draft["name"].strip().casefold() in {
                    label.strip().casefold() for label in row["acceptable_labels"].split("|")
                },
                "grams_error": abs(grams - float(row["grams"])) if grams is not None else None,
                "kcal_error": abs(float(draft["kcal"]) - float(row["kcal"])) if draft["kcal"] is not None else None,
                "in_range": low <= float(row["grams"]) <= high if grams is not None else None,
                "seconds": time.monotonic() - before,
            })
        except Exception:
            results.append({"failure": True, "seconds": time.monotonic() - before})

    def mean(field):
        values = [row[field] for row in results if row.get(field) is not None]
        return statistics.mean(values) if values else None

    successful = sum(not result.get("failure", False) for result in results)
    return {
        "samples": len(results),
        "successful": successful,
        "identification_accuracy": mean("identified"),
        "mean_absolute_grams_error": mean("grams_error"),
        "mean_absolute_kcal_error": mean("kcal_error"),
        "portion_range_coverage": mean("in_range"),
        "mean_latency_seconds": mean("seconds"),
    }


def request_draft(base_url, row, root):
    path = (root / row["image"]).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        raise ValueError("Image must be inside manifest directory")
    photo = path.read_bytes()
    if not photo or len(photo) > 8 * 1024 * 1024:
        raise ValueError("Invalid photo size")
    boundary = uuid.uuid4().hex
    data = (
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"photo\"; filename=\"sample\"\r\n"
        "Content-Type: application/octet-stream\r\n\r\n"
    ).encode() + photo + f"\r\n--{boundary}--\r\n".encode()
    request = urllib.request.Request(base_url.rstrip("/") + "/v1/vision/analyze", data=data,
                                     headers={"Content-Type": "multipart/form-data; boundary=" + boundary})
    with urllib.request.urlopen(request, timeout=55) as response:
        return json.load(response)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--max-samples", type=int, required=True)
    parser.add_argument("--estimated-usd-per-request", type=float)
    args = parser.parse_args()
    if args.max_samples < 1:
        parser.error("max-samples must be positive")
    if args.estimated_usd_per_request is not None and args.estimated_usd_per_request < 0:
        parser.error("estimated cost must be nonnegative")
    with args.manifest.open(newline="", encoding="utf-8") as source:
        rows = list(csv.DictReader(source))[:args.max_samples]
    if not rows or any(row.get("consent", "").lower() != "true" for row in rows):
        parser.error("All selected samples must have explicit consent")
    for row in rows:
        if not row["acceptable_labels"].strip() or float(row["grams"]) <= 0 or float(row["kcal"]) < 0:
            parser.error("Each row needs valid labels, measured grams and calories")
    report = evaluate(rows, lambda row: request_draft(args.base_url, row, args.manifest.parent.resolve()))
    if args.estimated_usd_per_request is not None:
        report["estimated_cost_usd"] = report["samples"] * args.estimated_usd_per_request
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
