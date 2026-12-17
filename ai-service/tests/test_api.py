import io
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch
import cv2
import numpy as np

# Ensure ai-service root is on sys.path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import app


class TestFlaskAPI(unittest.TestCase):
    """Test suite for Flask API endpoints (/health and /detect)."""

    def setUp(self):
        self.client = app.test_client()
        # Create a valid minimal in-memory JPEG for testing
        test_img = np.zeros((100, 100, 3), dtype=np.uint8)
        test_img[:, :] = (120, 180, 240)
        success, encoded = cv2.imencode(".jpg", test_img)
        self.assertTrue(success)
        self.valid_jpeg_bytes = encoded.tobytes()

    # --- 1. Health Endpoint ---

    @patch("app.get_model")
    def test_health_endpoint_returns_200(self, mock_get_model):
        """GET /health must return HTTP 200 with model capability metadata."""
        fake_model = MagicMock()
        fake_model.names = {0: "person", 2: "car"}
        mock_get_model.return_value = fake_model

        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        data = response.get_json()
        self.assertIsInstance(data, dict)
        self.assertEqual(data.get("status"), "ok")
        self.assertEqual(data.get("service"), "urbanresolve-ai")
        self.assertTrue(data.get("model_loaded"))
        self.assertFalse(data.get("supports_civic_detection"))
        self.assertEqual(data.get("civic_classes_supported"), [])
        self.assertEqual(data.get("supported_classes"), ["person", "car"])

    @patch("app.get_model")
    def test_health_endpoint_handles_missing_model(self, mock_get_model):
        """GET /health reports model_loaded False when weights are missing."""
        mock_get_model.side_effect = FileNotFoundError("Missing weights")
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        data = response.get_json()
        self.assertEqual(data.get("status"), "ok")
        self.assertFalse(data.get("model_loaded"))
        self.assertFalse(data.get("supports_civic_detection"))

    # --- 2. Valid Image Upload & Schema ---

    @patch("app.detect_objects")
    @patch("app.get_model")
    def test_valid_image_upload_returns_expected_schema(self, mock_get_model, mock_detect_objects):
        """Valid JPEG upload with COCO model must not fabricate civic severity."""
        fake_model = MagicMock()
        fake_model.names = {0: "person", 2: "car"}
        mock_get_model.return_value = fake_model
        mock_detect_objects.return_value = [
            {
                "class_name": "car",
                "confidence": 0.8923,
                "bbox": [10.0, 20.0, 100.0, 200.0],
            }
        ]

        response = self.client.post(
            "/detect",
            data={"image": (io.BytesIO(self.valid_jpeg_bytes), "test_image.jpg")},
            content_type="multipart/form-data",
        )

        self.assertEqual(response.status_code, 200)
        data = response.get_json()
        self.assertIsInstance(data, dict)
        self.assertTrue(data.get("success"))
        self.assertIn("detections", data)
        self.assertFalse(data.get("supports_civic_detection"))
        self.assertIsNone(data.get("primary_issue"))
        self.assertIsNone(data.get("ai_severity"))
        self.assertIsNone(data.get("severity_score"))
        self.assertEqual(data.get("processed_size"), {"width": 100, "height": 100})

        detections = data["detections"]
        self.assertIsInstance(detections, list)
        self.assertEqual(len(detections), 1)

        detection = detections[0]
        self.assertEqual(detection["class_name"], "car")
        self.assertEqual(detection["confidence"], 0.8923)
        self.assertEqual(detection["bbox"], [10.0, 20.0, 100.0, 200.0])

    @patch("app.detect_objects")
    @patch("app.get_model")
    def test_civic_model_returns_primary_issue_and_severity(self, mock_get_model, mock_detect_objects):
        """Civic model detections must compute primary_issue, top_confidence, and ai_severity."""
        civic_model = MagicMock()
        civic_model.names = {
            0: "pothole",
            1: "garbage",
            2: "road_damage",
            3: "water_leakage",
            4: "broken_streetlight",
            5: "drainage_issue",
        }
        mock_get_model.return_value = civic_model
        mock_detect_objects.return_value = [
            {"class_name": "pothole", "confidence": 0.88, "bbox": [10.0, 10.0, 70.0, 70.0]},
        ]

        response = self.client.post(
            "/detect",
            data={"image": (io.BytesIO(self.valid_jpeg_bytes), "pothole.jpg")},
            content_type="multipart/form-data",
        )

        self.assertEqual(response.status_code, 200)
        data = response.get_json()
        self.assertTrue(data.get("success"))
        self.assertTrue(data.get("supports_civic_detection"))
        self.assertEqual(data.get("primary_issue"), "pothole")
        self.assertEqual(data.get("top_confidence"), 0.88)
        self.assertIn(data.get("ai_severity"), ("Low", "Medium", "High", "Critical"))
        self.assertIsNotNone(data.get("severity_score"))
        self.assertEqual(data.get("processed_size"), {"width": 100, "height": 100})

    @patch("app.detect_objects")
    @patch("app.get_model")
    def test_valid_image_upload_empty_detections(self, mock_get_model, mock_detect_objects):
        """Valid upload with 0 detections must return success: true and detections: []."""
        mock_get_model.return_value = MagicMock()
        mock_detect_objects.return_value = []

        response = self.client.post(
            "/detect",
            data={"image": (io.BytesIO(self.valid_jpeg_bytes), "clear_road.jpg")},
            content_type="multipart/form-data",
        )

        self.assertEqual(response.status_code, 200)
        data = response.get_json()
        self.assertTrue(data.get("success"))
        self.assertEqual(data.get("detections"), [])

    # --- 3. Missing and Empty Uploads ---

    def test_missing_image_field(self):
        """POST /detect without an 'image' field must return HTTP 400."""
        response = self.client.post(
            "/detect",
            data={"other_field": "some_data"},
            content_type="multipart/form-data",
        )
        self.assertEqual(response.status_code, 400)
        data = response.get_json()
        self.assertFalse(data.get("success"))
        self.assertIn("No image field provided", data.get("error", ""))

    def test_empty_filename_upload(self):
        """POST /detect with an empty filename must return HTTP 400."""
        response = self.client.post(
            "/detect",
            data={"image": (io.BytesIO(b""), "")},
            content_type="multipart/form-data",
        )
        self.assertEqual(response.status_code, 400)
        data = response.get_json()
        self.assertFalse(data.get("success"))
        self.assertIn("Empty or no file selected", data.get("error", ""))

    def test_zero_byte_image_upload(self):
        """POST /detect with a 0-byte file must return HTTP 400."""
        response = self.client.post(
            "/detect",
            data={"image": (io.BytesIO(b""), "empty.jpg")},
            content_type="multipart/form-data",
        )
        self.assertEqual(response.status_code, 400)
        data = response.get_json()
        self.assertFalse(data.get("success"))
        self.assertIn("empty", data.get("error", "").lower())

    # --- 4. Corrupt or Unreadable Images ---

    @patch("app.get_model")
    def test_corrupt_or_unreadable_image(self, mock_get_model):
        """POST /detect with non-image corrupt bytes must return HTTP 400."""
        mock_get_model.return_value = MagicMock()
        corrupt_bytes = b"NOT_A_VALID_JPEG_HEADER_CORRUPT_BYTES"

        response = self.client.post(
            "/detect",
            data={"image": (io.BytesIO(corrupt_bytes), "corrupt.jpg")},
            content_type="multipart/form-data",
        )
        self.assertEqual(response.status_code, 400)
        data = response.get_json()
        self.assertFalse(data.get("success"))
        self.assertIn("Invalid or unreadable", data.get("error", ""))

    # --- 5. Upload Size Limit (5 MB) ---

    def test_file_larger_than_5mb_rejected(self):
        """POST /detect with file exceeding 5 MB must return HTTP 413."""
        # 5 MB + 1024 bytes
        oversized_bytes = b"0" * (5 * 1024 * 1024 + 1024)

        response = self.client.post(
            "/detect",
            data={"image": (io.BytesIO(oversized_bytes), "large_image.jpg")},
            content_type="multipart/form-data",
        )
        self.assertEqual(response.status_code, 413)
        data = response.get_json()
        self.assertFalse(data.get("success"))
        self.assertIn("5 MB", data.get("error", ""))

    # --- 6. Missing Local Model Weights ---

    @patch("app.get_model")
    def test_missing_local_model_weights_returns_500(self, mock_get_model):
        """Missing local model file must return controlled 500 without leaking paths or traces."""
        mock_get_model.side_effect = FileNotFoundError("Local model weights file not found.")

        response = self.client.post(
            "/detect",
            data={"image": (io.BytesIO(self.valid_jpeg_bytes), "test.jpg")},
            content_type="multipart/form-data",
        )
        self.assertEqual(response.status_code, 500)
        data = response.get_json()
        self.assertFalse(data.get("success"))
        self.assertEqual(data.get("error"), "Object detection model is currently unavailable.")
        # Ensure no file path or stack trace is leaked
        self.assertNotIn("D:\\", str(data))
        self.assertNotIn("Traceback", str(data))

    # --- 7. Controlled Handling of Inference Exceptions ---

    @patch("app.detect_objects")
    @patch("app.get_model")
    def test_inference_exception_handled_safely(self, mock_get_model, mock_detect_objects):
        """Inference runtime errors must return controlled 500 without leaking stack traces."""
        mock_get_model.return_value = MagicMock()
        mock_detect_objects.side_effect = RuntimeError("Simulated internal inference GPU/CPU failure.")

        response = self.client.post(
            "/detect",
            data={"image": (io.BytesIO(self.valid_jpeg_bytes), "test.jpg")},
            content_type="multipart/form-data",
        )
        self.assertEqual(response.status_code, 500)
        data = response.get_json()
        self.assertFalse(data.get("success"))
        self.assertEqual(data.get("error"), "Inference error occurred during object detection.")
    # --- 8. Model Caching Verification ---

    @patch("app.load_model")
    @patch("app.os.path.exists", return_value=True)
    @patch("app.os.path.isfile", return_value=True)
    def test_model_cached_across_multiple_calls(self, mock_isfile, mock_exists, mock_load_model):
        """get_model() must load model only once and reuse the cached instance."""
        import app as app_module
        app_module._cached_model = None
        fake_model = MagicMock()
        mock_load_model.return_value = fake_model

        m1 = app_module.get_model()
        m2 = app_module.get_model()

        self.assertIs(m1, fake_model)
        self.assertIs(m2, fake_model)
        mock_load_model.assert_called_once()
        app_module._cached_model = None


if __name__ == "__main__":
    unittest.main()
