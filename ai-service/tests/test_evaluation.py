from evaluation.evaluate_meals import evaluate


def test_evaluation_measures_accuracy_and_portion_error():
    rows = [{"acceptable_labels": "Rice|White rice", "grams": "100", "kcal": "130"}]
    result = evaluate(rows, lambda _: {"name": "Rice", "gramsMin": 80, "gramsMax": 120, "kcal": 140})
    assert result["identification_accuracy"] == 1
    assert result["mean_absolute_grams_error"] == 0
    assert result["mean_absolute_kcal_error"] == 10
    assert result["portion_range_coverage"] == 1


def test_missing_portions_and_failed_calls_are_counted():
    rows = [{"acceptable_labels": "Rice", "grams": "100", "kcal": "130"}]
    result = evaluate(rows, lambda _: {"name": "Other", "kcal": None})
    assert result["identification_accuracy"] == 0
    assert result["mean_absolute_grams_error"] is None
    assert result["successful"] == 1
    result = evaluate(rows, lambda _: {})
    assert result["successful"] == 0
