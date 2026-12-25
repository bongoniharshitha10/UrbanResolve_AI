import os
import tempfile
from flask import Flask, jsonify, request
from werkzeug.exceptions import RequestEntityTooLarge

from image_processing import preprocess_image
from object_detection import (
    detect_objects,
    get_configured_model_path,
    inspect_model_capabilities,
    load_model,
)
from severity_assessment import CIVIC_CLASSES, assess_severity

app = Flask(__name__)

# Enforce 5 MB upload limit
MAX_UPLOAD_SIZE = 5 * 1024 * 1024
app.config['MAX_CONTENT_LENGTH'] = MAX_UPLOAD_SIZE

MODEL_PATH = get_configured_model_path()
_cached_model = None
_cached_model_path = None


def get_model():
    """Load and cache the YOLO model instance from YOLO_MODEL_PATH or default fallback."""
    global _cached_model, _cached_model_path
    model_path = get_configured_model_path()
    if _cached_model is None or (_cached_model_path is not None and _cached_model_path != model_path):
        if not os.path.exists(model_path) or not os.path.isfile(model_path):
            raise FileNotFoundError("Local model weights file not found.")
        _cached_model = load_model(model_path)
        _cached_model_path = model_path
    return _cached_model


@app.errorhandler(413)
@app.errorhandler(RequestEntityTooLarge)
def request_entity_too_large(error):
    return jsonify({
        "success": False,
        "error": "File size exceeds the 5 MB limit."
    }), 413


@app.after_request
def add_cors_headers(response):
    response.headers['Access-Control-Allow-Origin'] = '*'
    response.headers['Access-Control-Allow-Headers'] = 'Content-Type,Authorization'
    response.headers['Access-Control-Allow-Methods'] = 'GET,POST,OPTIONS'
    return response


@app.route('/health', methods=['GET'])
def health():
    model_path = get_configured_model_path()
    model_name = os.path.basename(model_path)
    model_loaded = False
    capabilities = {
        "supported_classes": [],
        "civic_classes_supported": [],
        "supports_civic_detection": False,
    }

    try:
        model = get_model()
        model_loaded = True
        capabilities = inspect_model_capabilities(model)
    except Exception:
        model_loaded = False

    return jsonify({
        "status": "ok",
        "service": "urbanresolve-ai",
        "model_loaded": model_loaded,
        "model_name": model_name,
        "supported_classes": capabilities["supported_classes"],
        "civic_classes_supported": capabilities["civic_classes_supported"],
        "supports_civic_detection": capabilities["supports_civic_detection"],
    }), 200


@app.route('/detect', methods=['POST', 'OPTIONS'])
def detect():
    if request.method == 'OPTIONS':
        return ('', 204)

    if 'image' not in request.files:
        return jsonify({
            "success": False,
            "error": "No image field provided in multipart form data."
        }), 400

    file = request.files['image']
    if not file or not file.filename or file.filename.strip() == '':
        return jsonify({
            "success": False,
            "error": "Empty or no file selected for upload."
        }), 400

    try:
        image_bytes = file.read()
    except Exception:
        return jsonify({
            "success": False,
            "error": "Failed to read uploaded image stream."
        }), 400

    if not image_bytes or len(image_bytes) == 0:
        return jsonify({
            "success": False,
            "error": "Uploaded image file is empty."
        }), 400

    if len(image_bytes) > MAX_UPLOAD_SIZE:
        return jsonify({
            "success": False,
            "error": "File size exceeds the 5 MB limit."
        }), 413

    # Load / retrieve cached model
    try:
        model = get_model()
    except FileNotFoundError:
        return jsonify({
            "success": False,
            "error": "Object detection model is currently unavailable."
        }), 500
    except Exception:
        return jsonify({
            "success": False,
            "error": "Failed to initialize detection model."
        }), 500

    # Preserve safe image suffix when creating temp file
    _, ext = os.path.splitext(file.filename.strip())
    safe_ext = ext.lower() if ext.lower() in ('.jpg', '.jpeg', '.png', '.webp') else '.jpg'
    temp_file = tempfile.NamedTemporaryFile(suffix=safe_ext, delete=False)
    temp_path = temp_file.name
    try:
        temp_file.write(image_bytes)
        temp_file.close()

        processed_img = preprocess_image(temp_path)
        proc_h, proc_w = processed_img.shape[:2]
        processed_size = {"width": int(proc_w), "height": int(proc_h)}
        detections = detect_objects(processed_img, model=model)

        capabilities = inspect_model_capabilities(model)
        supports_civic = capabilities["supports_civic_detection"]
        model_version = os.path.basename(get_configured_model_path())

        if not supports_civic:
            return jsonify({
                "success": True,
                "detections": detections,
                "supports_civic_detection": False,
                "primary_issue": None,
                "top_confidence": None,
                "ai_severity": None,
                "severity_score": None,
                "severity_explanation": (
                    "Loaded model does not support civic issue detection "
                    "(generic or non-civic model)."
                ),
                "model_version": model_version,
                "processed_size": processed_size,
            }), 200

        civic_detections = [
            d for d in detections
            if isinstance(d, dict) and d.get("class_name") in CIVIC_CLASSES
        ]

        if civic_detections:
            top_det = max(civic_detections, key=lambda d: d.get("confidence", 0.0))
            primary_issue = top_det.get("class_name")
            top_confidence = top_det.get("confidence")
        else:
            primary_issue = None
            top_confidence = None

        severity_result = assess_severity(
            civic_detections,
            image_width=processed_size["width"],
            image_height=processed_size["height"],
        )

        return jsonify({
            "success": True,
            "detections": detections,
            "supports_civic_detection": True,
            "primary_issue": primary_issue,
            "top_confidence": top_confidence,
            "ai_severity": severity_result["severity"],
            "severity_score": severity_result["severity_score"],
            "severity_explanation": severity_result["explanation"],
            "model_version": model_version,
            "processed_size": processed_size,
        }), 200
    except ValueError:
        return jsonify({
            "success": False,
            "error": "Invalid or unreadable image file."
        }), 400
    except Exception:
        return jsonify({
            "success": False,
            "error": "Inference error occurred during object detection."
        }), 500
    finally:
        if os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except OSError:
                pass


if __name__ == '__main__':
    app.run(host='127.0.0.1', port=8000, debug=False)
