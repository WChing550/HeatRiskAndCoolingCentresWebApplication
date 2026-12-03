
import csv
import os
from pathlib import Path
from datetime import datetime

import joblib


# 1. Define file paths
BASE_DIR = Path(__file__).resolve().parent

MODEL_PATH = (
    BASE_DIR / "models" / "report_category_model_v5.joblib"
)

INPUT_CSV = (
    BASE_DIR / "dataset" / "manual_test_cases.csv"
)

OUTPUT_DIR = (
    BASE_DIR / "evaluation" / "manual_testing"
)


# 2. Define decision-score threshold and categories
DECISION_THRESHOLD = 0.20
SCORE_METHOD = "max"

VALID_CATEGORIES = {
    "Unsafe heat conditions",
    "Cooling centre issue"
}

ALL_CATEGORIES = VALID_CATEGORIES | {"Unrelated"}


# 3. Load trained model
MODEL_PATH = Path(os.environ.get("HEATSAFE_REPORT_MODEL", str(MODEL_PATH)))
artifact = joblib.load(MODEL_PATH)
if isinstance(artifact, dict):
    model = artifact["model"]
    SCORE_METHOD = artifact.get("method", "max")
    DECISION_THRESHOLD = float(artifact["threshold"])
else:
    model = artifact


# 4. Predict report category
def predict_category(description):

    description = description.strip()

    if not description:
        raise ValueError("Description cannot be empty.")

    # Predict category
    category = str(model.predict([description])[0])

    # Calculate the model's decision score or probability score
    scores = (model.decision_function([description])[0] if hasattr(model, "decision_function") else model.predict_proba([description])[0])

    ordered = sorted(scores)
    decision_score = float(ordered[-1] - ordered[-2] if SCORE_METHOD == "margin" else ordered[-1])

    # Only suggest supported report categories
    auto_suggest = (
        category in VALID_CATEGORIES
        and decision_score >= DECISION_THRESHOLD
    )

    return {
        "category": category,
        "decision_score": decision_score,
        "auto_suggest": auto_suggest,
        "suggested_category": (
            category if auto_suggest else None
        )
    }


# 5. Single description prediction
def single_prediction():

    print("\nSINGLE DESCRIPTION PREDICTION")
    print("Type 'back' to return to the main menu.")

    while True:

        description = input("\nEnter report description: ")

        if description.strip().lower() == "back":
            break

        if not description.strip():
            print("Please enter a description.")
            continue

        result = predict_category(description)

        print("Predicted category:", result["category"])

        print(
            f"Decision score: "
            f"{result['decision_score']:.4f}"
        )

        if result["auto_suggest"]:

            print("Status: Automatic suggestion")

            print(
                "Suggested category:",
                result["suggested_category"]
            )

        elif result["category"] not in VALID_CATEGORIES:

            print("Status: Unrelated or unsupported description")
            print("Please select a category manually.")

        else:

            print("Status: Insufficient decision score")
            print("Please select a category manually.")


# 6. Calculate percentage
def percentage(numerator, denominator):

    if denominator == 0:
        return "N/A"

    return f"{numerator / denominator * 100:.2f}%"


# 7. Batch prediction from CSV
def batch_prediction():

    print("\nBATCH PREDICTION TESTING")

    if not INPUT_CSV.exists():

        print("Test dataset not found.")
        print(f"Expected location: {INPUT_CSV}")
        return

    results = []

    total = 0
    correct = 0

    valid_total = 0
    unrelated_total = 0

    correct_suggestions = 0
    incorrect_suggestions = 0
    rejected_unrelated = 0
    valid_suggestions = 0
    manual_selection = 0

    with open(
        INPUT_CSV,
        newline="",
        encoding="utf-8-sig"
    ) as file:

        reader = csv.DictReader(file)

        required_columns = {
            "description",
            "expected_category"
        }

        if not required_columns.issubset(
            reader.fieldnames or []
        ):
            print("Invalid CSV columns.")
            print("Required: description, expected_category")
            return

        for index, row in enumerate(reader, start=1):

            description = (
                row.get("description") or ""
            ).strip()

            expected = (
                row.get("expected_category") or ""
            ).strip()

            if not description:
                continue

            if expected not in ALL_CATEGORIES:
                print(f"Skipping row {index}: invalid category")
                continue

            prediction = predict_category(description)

            predicted = prediction["category"]
            score = prediction["decision_score"]
            auto_suggest = prediction["auto_suggest"]
            suggested = prediction["suggested_category"]

            is_correct = predicted == expected

            total += 1

            if is_correct:
                correct += 1

            # Count valid and unsupported reports
            if expected == "Unrelated":

                unrelated_total += 1

                if not auto_suggest:
                    rejected_unrelated += 1

            else:

                valid_total += 1

                if auto_suggest:
                    valid_suggestions += 1

            # Evaluate automatic suggestions
            if auto_suggest:

                if suggested == expected:

                    correct_suggestions += 1
                    status = "Correct suggestion"

                else:

                    incorrect_suggestions += 1
                    status = "Incorrect suggestion"

            else:

                manual_selection += 1

                if expected == "Unrelated":

                    status = "Correct rejection"

                else:

                    status = "Manual selection required"

            results.append({
                "id": index,
                "description": description,
                "expected_category": expected,
                "predicted_category": predicted,
                "decision_score": round(score, 6),
                "decision_threshold": DECISION_THRESHOLD,
                "auto_suggest": auto_suggest,
                "suggested_category": suggested or "",
                "classification_correct": is_correct,
                "status": status
            })

            print(
                f"[{index:02d}] "
                f"{predicted} | "
                f"{score:.4f} | "
                f"{status}"
            )

    if not results:

        print("No valid test descriptions found.")
        return

    # 8. Save batch prediction results
    OUTPUT_DIR.mkdir(
        parents=True,
        exist_ok=True
    )

    timestamp = datetime.now().strftime(
        "%Y%m%d_%H%M%S_%f"
    )

    output_csv = OUTPUT_DIR / (
        f"manual_prediction_results_{timestamp}.csv"
    )

    with open(
        output_csv,
        "w",
        newline="",
        encoding="utf-8-sig"
    ) as file:

        writer = csv.DictWriter(
            file,
            fieldnames=results[0].keys()
        )

        writer.writeheader()
        writer.writerows(results)

    # 9. Display evaluation summary
    total_suggestions = (
        correct_suggestions + incorrect_suggestions
    )

    print("\n" + "=" * 60)
    print("BATCH PREDICTION SUMMARY")
    print("=" * 60)

    print(f"Model: {MODEL_PATH.name}")
    print(f"Decision threshold: {DECISION_THRESHOLD:.6f}")
    print(f"Total descriptions: {total}")
    print(f"Valid reports: {valid_total}")
    print(f"Unsupported reports: {unrelated_total}")

    print("\nPERFORMANCE METRICS")
    print("-" * 60)

    print(
        "Classification accuracy:",
        percentage(correct, total)
    )

    print(
        "Automatic suggestion accuracy:",
        percentage(correct_suggestions, total_suggestions)
    )

    print(
        "Valid report coverage:",
        percentage(valid_suggestions, valid_total)
    )

    print(
        "Correct suggestion coverage:",
        percentage(correct_suggestions, valid_total)
    )

    print(
        "Unsupported report rejection:",
        percentage(rejected_unrelated, unrelated_total)
    )

    print("\nPREDICTION COUNTS")
    print("-" * 60)

    print(f"Correct classifications: {correct}")
    print(f"Incorrect classifications: {total - correct}")
    print(f"Total automatic suggestions: {total_suggestions}")
    print(f"Correct suggestions: {correct_suggestions}")
    print(f"Incorrect suggestions: {incorrect_suggestions}")
    print(f"Manual selections required: {manual_selection}")
    print(f"Rejected unsupported reports: {rejected_unrelated}")

    # 10. Display incorrect classifications
    print("\nINCORRECT CLASSIFICATIONS")
    print("-" * 60)

    incorrect_results = [
        row for row in results
        if not row["classification_correct"]
    ]

    if not incorrect_results:

        print("No incorrect classifications.")

    else:

        for row in incorrect_results:

            print(f"\nDescription: {row['description']}")
            print(f"Expected: {row['expected_category']}")
            print(f"Predicted: {row['predicted_category']}")
            print(f"Score: {row['decision_score']:.4f}")
            print(f"Status: {row['status']}")

    print("\n" + "=" * 60)
    print("Results saved successfully!")
    print(output_csv)
    print("=" * 60)


# 11. Main menu
def main():

    while True:

        print("\n" + "=" * 45)
        print("HEATSAFE KL REPORT CATEGORY CLASSIFIER")
        print("=" * 45)

        print(f"Model: {MODEL_PATH.name}")
        print(f"Decision threshold: {DECISION_THRESHOLD:.6f}")

        print("\n1. Predict a single description")
        print("2. Batch predict from CSV")
        print("3. Exit")

        choice = input("\nEnter your choice: ").strip()

        if choice == "1":

            single_prediction()

        elif choice == "2":

            batch_prediction()

        elif choice == "3":

            print("Exiting report category classifier.")
            break

        else:

            print("Invalid choice. Please enter 1, 2 or 3.")


# 12. Run menu only when executed directly
if __name__ == "__main__":

    main()
