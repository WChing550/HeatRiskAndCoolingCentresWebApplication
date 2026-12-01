
from io import BytesIO

from fastapi import (
    FastAPI,
    HTTPException,
    UploadFile,
    File,
    Form
)
from pydantic import BaseModel
from PIL import Image, UnidentifiedImageError

from report_classification.predict_report_category import (
    predict_category
)

# 1. Initialise FastAPI
app = FastAPI(
    title="HeatSafe KL Machine Learning API",
    version="1.0.0"
)

VALID_CATEGORIES = {
    "Unsafe heat conditions",
    "Cooling centre issue"
}

ALLOWED_IMAGE_TYPES = {
    "image/jpeg",
    "image/png",
    "image/webp"
}

MAX_IMAGE_SIZE = 5 * 1024 * 1024


# 2. Define request structure
class ReportRequest(BaseModel):
    description: str


# 3. Health check endpoint
@app.get("/")
def health_check():
    return {
        "status": "running",
        "service": "HeatSafe KL ML API"
    }


# 4. Report category prediction endpoint
@app.post("/predict/report-category")
def predict_report(request: ReportRequest):

    description = request.description.strip()

    if not description:
        raise HTTPException(
            status_code=400,
            detail="Description cannot be empty."
        )

    return predict_category(description)


# 5. Image relevance prediction endpoint
@app.post("/predict/image-relevance")
def predict_report_image(
    image: UploadFile = File(...),
    selected_category: str = Form(...)
):

    # Validate selected report category
    selected_category = selected_category.strip()

    if selected_category not in VALID_CATEGORIES:
        raise HTTPException(
            status_code=400,
            detail="Invalid report category."
        )

    # Validate image format
    if image.content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(
            status_code=400,
            detail="Only JPEG, PNG and WebP images are supported."
        )

    # Validate image size
    image_data = image.file.read(MAX_IMAGE_SIZE + 1)

    if not image_data:
        raise HTTPException(
            status_code=400,
            detail="The uploaded image is empty."
        )

    if len(image_data) > MAX_IMAGE_SIZE:
        raise HTTPException(
            status_code=400,
            detail="Image size must not exceed 5 MB."
        )

    # Validate actual image content
    try:
        with Image.open(BytesIO(image_data)) as uploaded:
            if uploaded.format not in {"JPEG", "PNG", "WEBP"}:
                raise HTTPException(
                    status_code=400,
                    detail="Unsupported image format."
                )

            if uploaded.width * uploaded.height > 25_000_000:
                raise HTTPException(
                    status_code=400,
                    detail="Image resolution is too large."
                )

            uploaded.verify()

    except (
        UnidentifiedImageError,
        OSError,
        Image.DecompressionBombError
    ):
        raise HTTPException(
            status_code=400,
            detail="Invalid or corrupted image."
        )

    # Run image relevance prediction
    try:
        from image_classification.predict_image import (
            predict_image
        )

        result = predict_image(
            BytesIO(image_data),
            selected_category
        )

        return result

    except Exception as error:
        print(f"Image prediction failed: {error}")

        raise HTTPException(
            status_code=503,
            detail="Image classification is temporarily unavailable."
        )
