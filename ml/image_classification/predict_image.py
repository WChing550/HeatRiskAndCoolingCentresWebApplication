import csv
import importlib
from pathlib import Path

import torch
import torch.nn.functional as F
from PIL import Image, ImageOps
from transformers import AutoProcessor, AutoModel

if __package__:
    from . import prompts
else:
    import prompts


MODEL_NAME = "google/siglip-base-patch16-256-multilingual"
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"

BASE_DIR = Path(__file__).resolve().parent
TEST_DIR = BASE_DIR / "test_images"
RESULTS_CSV = BASE_DIR / "relevance_results_150.csv"
VALID_CATEGORIES = {"Unsafe heat conditions", "Cooling centre issue"}
UNRELATED_THRESHOLD = 0.0005
RELEVANT_THRESHOLD = 0.01
MIN_SCORE_RATIO = 2.0
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}


print("Loading SigLIP model...")
print(f"Device: {DEVICE}")

processor = AutoProcessor.from_pretrained(MODEL_NAME)
model = AutoModel.from_pretrained(MODEL_NAME)
model = model.to(DEVICE)
model.eval()

print("Model loaded successfully!")


# ---------------------------------------------------------------------------
# Core functions (these are also what the FastAPI service should import)
# ---------------------------------------------------------------------------

def _to_tensor(output):
    """Some transformers versions return a tensor, others an output object."""
    if isinstance(output, torch.Tensor):
        return output
    return output.pooler_output


def load_image(image_path):
    with Image.open(image_path) as original:
        return ImageOps.exif_transpose(original).convert("RGB")


def encode_image(image):
    inputs = processor(images=image, return_tensors="pt").to(DEVICE)
    with torch.inference_mode():
        features = _to_tensor(model.get_image_features(**inputs))
    return F.normalize(features, dim=-1)


def encode_prompts(category_prompts):
    texts = []
    categories = []

    for category, descriptions in category_prompts.items():
        for description in descriptions:
            texts.append(description)
            categories.append(category)

    inputs = processor(
        text=texts,
        padding="max_length",
        return_tensors="pt"
    ).to(DEVICE)

    with torch.inference_mode():
        features = _to_tensor(model.get_text_features(**inputs))

    return F.normalize(features, dim=-1), categories


def score_categories(image_features, text_features, categories):
    """Return {category: best prompt score}, sorted from highest to lowest."""
    with torch.inference_mode():
        logits = (
            image_features @ text_features.T
            * model.logit_scale.exp()
            + model.logit_bias
        )
        scores = torch.sigmoid(logits)[0].cpu().tolist()

    category_scores = {}
    for category, score in zip(categories, scores):
        category_scores[category] = max(
            category_scores.get(category, 0.0), score
        )

    return dict(
        sorted(category_scores.items(), key=lambda x: x[1], reverse=True)
    )

# Prompt features for the single-image / website use case.
_text_features, _categories = encode_prompts(prompts.CATEGORY_PROMPTS)


def assess_relevance(category_scores, selected_category):
    if selected_category not in VALID_CATEGORIES:
        raise ValueError("Invalid report category.")
    ranked = sorted(category_scores.items(), key=lambda item: item[1], reverse=True)
    predicted, score = ranked[0]
    second_score = ranked[1][1]
    strong = score >= MIN_SCORE_RATIO * second_score
    if predicted == "Unrelated" and score >= UNRELATED_THRESHOLD and strong:
        relevance, reason = "unrelated", "strong_unrelated_match"
    elif predicted == selected_category and score >= RELEVANT_THRESHOLD and strong:
        relevance, reason = "relevant", "category_match"
    else:
        relevance = "partially_relevant"
        reason = ("uncertain_unrelated" if predicted == "Unrelated" else
                  "category_mismatch" if predicted != selected_category else "weak_category_match")
    return {"relevance": relevance, "reason": reason,
            "allow_post": relevance != "unrelated"}


def predict_image(image_path, selected_category=None):
    image_features = encode_image(load_image(image_path))
    category_scores = score_categories(
        image_features, _text_features, _categories
    )

    predicted_category, score = next(iter(category_scores.items()))

    result = {
        "category": predicted_category,
        "score": score,
        "category_scores": category_scores,
    }
    if selected_category is not None:
        result.update(assess_relevance(category_scores, selected_category))
    return result


# ---------------------------------------------------------------------------
# Folder testing: test_images/<true category>/<image files>
# ---------------------------------------------------------------------------

_feature_cache = {}  # path -> (modified time, image features)


def _cached_image_features(path):
    mtime = path.stat().st_mtime
    cached = _feature_cache.get(path)
    if cached and cached[0] == mtime:
        return cached[1]
    features = encode_image(load_image(path))
    _feature_cache[path] = (mtime, features)
    return features


def test_folder():
    if not TEST_DIR.is_dir():
        print(f"Folder '{TEST_DIR}' not found. Create it next to this script.")
        return

    # Reload prompts.py so edits take effect without restarting.
    importlib.reload(prompts)
    text_features, categories = encode_prompts(prompts.CATEGORY_PROMPTS)
    valid_categories = set(prompts.CATEGORY_PROMPTS)

    rows = []
    per_category = {}  # true category -> [correct, total]

    for folder in sorted(p for p in TEST_DIR.iterdir() if p.is_dir()):
        if folder.name not in valid_categories:
            print(f"Skipping folder '{folder.name}' (not a category name)")
            continue

        for path in sorted(folder.iterdir()):
            if path.suffix.lower() not in IMAGE_EXTENSIONS:
                continue

            try:
                features = _cached_image_features(path)
            except Exception as error:
                print(f"Could not read {path.name}: {error}")
                continue

            scores = score_categories(features, text_features, categories)
            ranked = list(scores.items())
            predicted, top_score = ranked[0]
            second, second_score = ranked[1]

            correct = predicted == folder.name
            related = "UNRELATED" if predicted == "Unrelated" else "RELATED"

            stats = per_category.setdefault(folder.name, [0, 0])
            stats[0] += correct
            stats[1] += 1

            # For unrelated test images, evaluate against both possible report categories.
            selected_categories = sorted(VALID_CATEGORIES) if folder.name == "Unrelated" else [folder.name]
            for selected in selected_categories:
                assessment = assess_relevance(scores, selected)
                rows.append([
                folder.name, path.name, predicted, related,
                f"{top_score:.4f}", second, f"{second_score:.4f}",
                "OK" if correct else "WRONG", selected,
                assessment["relevance"], assessment["reason"], assessment["allow_post"],
                ])

    if not rows:
        print("No images found.")
        return

    print(f"\n{'TRUE':<26}{'FILE':<24}{'PREDICTED':<26}"
          f"{'':<11}{'SCORE':<8}RESULT")
    print("-" * 100)
    for r in rows:
        print(f"{r[0]:<26}{r[1][:22]:<24}{r[2]:<26}{r[3]:<11}{r[4]:<8}{r[7]}")

    total_correct = sum(v[0] for v in per_category.values())
    total = sum(v[1] for v in per_category.values())

    print("\nAccuracy per category:")
    for category, (ok, count) in per_category.items():
        print(f"  {category:<26}{ok}/{count}")
    print(f"\nOverall accuracy: {total_correct}/{total}")

    genuine = [r for r in rows if r[0] != "Unrelated"]
    unrelated = [r for r in rows if r[0] == "Unrelated" and r[8] == "Cooling centre issue"]
    print(f"Genuine images blocked: {sum(not r[11] for r in genuine)}/{len(genuine)}")
    print(f"Unrelated images blocked: {sum(not r[11] for r in unrelated)}/{len(unrelated)}")
    wrong = [r for r in rows if r[7] == "WRONG"]
    if wrong:
        print("\nWRONG cases (check which prompt needs changing):")
        for r in wrong:
            print(f"  {r[0]} / {r[1]} -> predicted {r[2]} ({r[4]}), "
                  f"second: {r[5]} ({r[6]})")

    with open(RESULTS_CSV, "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow([
            "true", "file", "predicted", "related?", "score",
            "second", "second_score", "result", "selected_category",
            "relevance", "reason", "allow_post",
        ])
        writer.writerows(rows)
    print(f"\nSaved to {RESULTS_CSV}")

    # Generate confusion matrix using unique images
    import matplotlib.pyplot as plt
    from sklearn.metrics import confusion_matrix, ConfusionMatrixDisplay
    unique_results = {}

    for row in rows:
        key = (row[0], row[1])
        unique_results[key] = row[2]

    y_true = [key[0] for key in unique_results]
    y_pred = list(unique_results.values())

    labels = [
        "Unsafe heat conditions",
        "Cooling centre issue",
        "Unrelated"
    ]

    cm = confusion_matrix(
        y_true,
        y_pred,
        labels=labels
    )

    fig, ax = plt.subplots(figsize=(9, 7))

    display = ConfusionMatrixDisplay(
        confusion_matrix=cm,
        display_labels=labels
    )

    display.plot(
        cmap="Blues",
        values_format="d",
        ax=ax
    )

    plt.title("Photo Classification Confusion Matrix")
    plt.xticks(rotation=20, ha="right")
    plt.tight_layout()

    matrix_path = BASE_DIR / "confusion_matrix_150.png"

    plt.savefig(matrix_path, dpi=300, bbox_inches="tight")
    plt.close(fig)

    print(f"Confusion matrix saved to {matrix_path}")


# ---------------------------------------------------------------------------
# Single image mode
# ---------------------------------------------------------------------------

def test_single_image():
    image_path = input("Enter image path: ").strip().strip('"').strip("'")

    if not Path(image_path).is_file():
        print("Image not found.")
        return

    try:
        print("1 = Unsafe heat conditions; 2 = Cooling centre issue")
        selected = {"1": "Unsafe heat conditions", "2": "Cooling centre issue"}.get(input("Select report category: ").strip())
        if selected is None:
            print("Invalid category.")
            return
        result = predict_image(image_path, selected)
    except Exception as error:
        print(f"Prediction failed: {error}")
        return

    print("\n--- Prediction Result ---")
    print(f"Predicted category: {result['category']}")
    print(f"Matching score: {result['score']:.4f}")
    print(f"Relevance: {result['relevance']}")
    print(f"Reason: {result['reason']}")
    print(f"Allow post: {result['allow_post']}")
    print("\nAll category scores:")
    for category, score in result["category_scores"].items():
        print(f"{category}: {score:.4f}")


if __name__ == "__main__":

    print("\nHeatSafe KL Image Evidence Classifier")

    while True:
        print("\n1 = test all images in 'test_images' folder")
        print("    (edit prompts.py first, it reloads automatically)")
        print("2 = test one image path")
        print("exit = quit")

        choice = input("Choose: ").strip().lower()

        if choice == "1":
            test_folder()
        elif choice == "2":
            test_single_image()
        elif choice == "exit":
            break
        else:
            print("Please choose 1, 2 or exit.")
