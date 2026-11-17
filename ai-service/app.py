import os
import tempfile
from flask import Flask, jsonify, request
from werkzeug.exceptions import RequestEntityTooLarge

from object_detection import detect_objects, load_model

app = Flask(__name__)

# Enforce 5 MB upload limit
MAX_UPLOAD_SIZE = 5 * 1024 * 1024
app.config['MAX_CONTENT_LENGTH'] = MAX_UPLOAD_SIZE

MODEL_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models", "yolov8n.pt")
_cached_model = None


def get_model():
    """Load and cache the YOLO model instance, loading only when needed."""
    global _cached_model
    if _cached_model is None:
        if not os.path.exists(MODEL_PATH) or not os.path.isfile(MODEL_PATH):
            raise FileNotFoundError("Local model weights file not found.")
        _cached_model = load_model(MODEL_PATH)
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
    return jsonify({
        "status": "ok",
        "service": "urbanresolve-ai"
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

    # Write temporarily to run through preprocessing and detection
    temp_file = tempfile.NamedTemporaryFile(suffix=".jpg", delete=False)
    temp_path = temp_file.name
    try:
        temp_file.write(image_bytes)
        temp_file.close()

        detections = detect_objects(temp_path, model=model)
        return jsonify({
            "success": True,
            "detections": detections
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
