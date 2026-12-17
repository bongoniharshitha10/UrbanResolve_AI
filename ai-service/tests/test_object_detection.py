import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch
import cv2
import numpy as np
from ultralytics import YOLO

# Ensure ai-service root is on sys.path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from object_detection import (
    DEFAULT_MODEL_PATH,
    detect_objects,
    detect_objects_with_metadata,
    get_configured_model_path,
    inspect_model_capabilities,
    load_model,
)


class TestObjectDetection(unittest.TestCase):
    """Test suite for YOLOv8 object detection utility using mocked inference."""

    def setUp(self):
        self.mock_model = MagicMock(spec=YOLO)
        self.dummy_image = np.zeros((100, 100, 3), dtype=np.uint8)
        self.temp_files = []

    def tearDown(self):
        for temp_file in self.temp_files:
            if os.path.exists(temp_file):
                try:
                    os.remove(temp_file)
                except OSError:
                    pass

    def _create_mock_box(self, cls_id: int, conf: float, xyxy: list) -> MagicMock:
        """Create a mock Box object matching Ultralytics YOLO structure."""
        box = MagicMock()
        box.cls = [MagicMock(item=MagicMock(return_value=cls_id))]
        box.conf = [MagicMock(item=MagicMock(return_value=conf))]
        box.xyxy = [MagicMock(tolist=MagicMock(return_value=xyxy))]
        return box

    def _create_mock_result(self, detections_spec: list, names: dict = None) -> MagicMock:
        """Create a mock Result object.

        detections_spec: list of tuples (cls_id, conf, [x1, y1, x2, y2])
        """
        if names is None:
            names = {0: "person", 1: "bicycle", 2: "car"}

        result = MagicMock()
        result.boxes = [
            self._create_mock_box(cls_id, conf, xyxy)
            for cls_id, conf, xyxy in detections_spec
        ]
        result.names = names
        return result

    # --- 1. Confidence Threshold Validation ---

    def test_valid_confidence_threshold_boundary_zero(self):
        """Boundary value 0.0 must be accepted without error."""
        self.mock_model.predict.return_value = [self._create_mock_result([])]
        result = detect_objects(self.dummy_image, model=self.mock_model, conf_threshold=0.0)
        self.assertIsInstance(result, list)

    def test_valid_confidence_threshold_boundary_one(self):
        """Boundary value 1.0 must be accepted without error."""
        self.mock_model.predict.return_value = [self._create_mock_result([])]
        result = detect_objects(self.dummy_image, model=self.mock_model, conf_threshold=1.0)
        self.assertIsInstance(result, list)

    def test_valid_confidence_threshold_midpoint(self):
        """Intermediate values like 0.25 and 0.5 must be accepted."""
        self.mock_model.predict.return_value = [self._create_mock_result([])]
        for val in [0.25, 0.5, 0.75]:
            with self.subTest(val=val):
                res = detect_objects(self.dummy_image, model=self.mock_model, conf_threshold=val)
                self.assertIsInstance(res, list)

    def test_invalid_confidence_threshold_below_zero(self):
        """Thresholds strictly below 0.0 must raise ValueError."""
        for invalid_val in [-0.01, -1.0, -100.0]:
            with self.subTest(val=invalid_val):
                with self.assertRaises(ValueError) as ctx:
                    detect_objects(self.dummy_image, model=self.mock_model, conf_threshold=invalid_val)
                self.assertIn("Confidence threshold must be", str(ctx.exception))

    def test_invalid_confidence_threshold_above_one(self):
        """Thresholds strictly above 1.0 must raise ValueError."""
        for invalid_val in [1.001, 1.5, 100.0]:
            with self.subTest(val=invalid_val):
                with self.assertRaises(ValueError) as ctx:
                    detect_objects(self.dummy_image, model=self.mock_model, conf_threshold=invalid_val)
                self.assertIn("Confidence threshold must be", str(ctx.exception))

    def test_invalid_confidence_threshold_non_numeric(self):
        """Non-numeric values, booleans, and None must raise ValueError."""
        for non_num in ["0.5", None, [0.5], {"conf": 0.5}, True, False]:
            with self.subTest(val=non_num):
                with self.assertRaises(ValueError) as ctx:
                    detect_objects(self.dummy_image, model=self.mock_model, conf_threshold=non_num)
                self.assertIn("Confidence threshold must be", str(ctx.exception))

    # --- 2. Model Weights & Path Validation (Without Downloading) ---

    def test_missing_weights_raises_file_not_found(self):
        """Missing weights path must raise FileNotFoundError and not trigger downloads."""
        with self.assertRaises(FileNotFoundError) as ctx:
            load_model("non_existent_weights_xyz.pt")
        self.assertIn("not found locally", str(ctx.exception))

    @patch("object_detection.YOLO")
    def test_missing_weights_never_calls_yolo_constructor(self, mock_yolo_class):
        """Verify YOLO constructor is never called when local weights are missing."""
        with self.assertRaises(FileNotFoundError):
            load_model("missing_weights_file.pt")
        mock_yolo_class.assert_not_called()

    def test_empty_weights_path_raises_value_error(self):
        """Empty or None weights path must raise ValueError."""
        for empty_val in ["", "   ", None]:
            with self.subTest(val=empty_val):
                with self.assertRaises(ValueError) as ctx:
                    load_model(empty_val)
                self.assertIn("cannot be empty", str(ctx.exception))

    def test_detect_objects_missing_weights_path(self):
        """detect_objects with a non-existent weights_path must raise FileNotFoundError."""
        with self.assertRaises(FileNotFoundError) as ctx:
            detect_objects(self.dummy_image, weights_path="non_existent_weights_abc.pt")
        self.assertIn("not found locally", str(ctx.exception))

    def test_detect_objects_neither_model_nor_weights(self):
        """Calling detect_objects without model or weights_path must raise ValueError."""
        with self.assertRaises(ValueError) as ctx:
            detect_objects(self.dummy_image, model=None, weights_path=None)
        self.assertIn("Either a loaded YOLO model or a valid local weights_path", str(ctx.exception))

    def test_detect_objects_invalid_model_type(self):
        """Passing an invalid object as model must raise ValueError."""
        for invalid_model in ["not_a_model", 12345, {}]:
            with self.subTest(model=invalid_model):
                with self.assertRaises(ValueError) as ctx:
                    detect_objects(self.dummy_image, model=invalid_model)
                self.assertIn("Expected ultralytics.YOLO model instance", str(ctx.exception))

    # --- 3. Invalid Image Inputs ---

    def test_none_image_raises_value_error(self):
        """Passing None as image must raise ValueError."""
        with self.assertRaises(ValueError) as ctx:
            detect_objects(None, model=self.mock_model)
        self.assertIn("cannot be None", str(ctx.exception))

    def test_empty_numpy_array_raises_value_error(self):
        """Passing an empty numpy array must raise ValueError."""
        empty_img = np.zeros((0, 0, 3), dtype=np.uint8)
        with self.assertRaises(ValueError) as ctx:
            detect_objects(empty_img, model=self.mock_model)
        self.assertIn("empty or has invalid dimensions", str(ctx.exception))

    def test_1d_numpy_array_raises_value_error(self):
        """Passing a 1D array must raise ValueError."""
        flat_img = np.array([1, 2, 3], dtype=np.uint8)
        with self.assertRaises(ValueError) as ctx:
            detect_objects(flat_img, model=self.mock_model)
        self.assertIn("empty or has invalid dimensions", str(ctx.exception))

    def test_invalid_image_type_raises_value_error(self):
        """Passing non-path non-array type must raise ValueError."""
        for invalid_img in [123, ["image.jpg"], {"img": "data"}]:
            with self.subTest(img=invalid_img):
                with self.assertRaises(ValueError) as ctx:
                    detect_objects(invalid_img, model=self.mock_model)
                self.assertIn("must be a file path or numpy.ndarray", str(ctx.exception))

    def test_missing_image_file_path_raises_value_error(self):
        """Passing a non-existent image file path must raise ValueError."""
        with self.assertRaises(ValueError) as ctx:
            detect_objects("non_existent_img_xyz.jpg", model=self.mock_model)
        self.assertIn("does not exist", str(ctx.exception))

    # --- 4. Detection Output Normalization & Structure ---

    def test_single_detection_output_structure(self):
        """Verify detection output dictionary keys, types, and values."""
        spec = [(0, 0.8856, [10.123, 20.456, 150.789, 250.123])]
        names = {0: "person"}
        self.mock_model.predict.return_value = [self._create_mock_result(spec, names)]

        detections = detect_objects(self.dummy_image, model=self.mock_model, conf_threshold=0.25)

        self.assertEqual(len(detections), 1)
        det = detections[0]

        # Verify keys
        self.assertIn("class_name", det)
        self.assertIn("confidence", det)
        self.assertIn("bbox", det)

        # Verify types
        self.assertIsInstance(det["class_name"], str)
        self.assertIsInstance(det["confidence"], float)
        self.assertIsInstance(det["bbox"], list)
        self.assertEqual(len(det["bbox"]), 4)

        # Verify values
        self.assertEqual(det["class_name"], "person")
        self.assertEqual(det["confidence"], 0.8856)
        self.assertEqual(det["bbox"], [10.12, 20.46, 150.79, 250.12])

    def test_multiple_detections_output(self):
        """Verify multiple detections are correctly parsed with names and bounding boxes."""
        spec = [
            (0, 0.9234, [5.0, 10.0, 50.0, 100.0]),
            (2, 0.7511, [150.0, 200.0, 300.0, 400.0]),
        ]
        names = {0: "person", 2: "car"}
        self.mock_model.predict.return_value = [self._create_mock_result(spec, names)]

        detections = detect_objects(self.dummy_image, model=self.mock_model)

        self.assertEqual(len(detections), 2)
        self.assertEqual(detections[0]["class_name"], "person")
        self.assertEqual(detections[0]["confidence"], 0.9234)
        self.assertEqual(detections[0]["bbox"], [5.0, 10.0, 50.0, 100.0])

        self.assertEqual(detections[1]["class_name"], "car")
        self.assertEqual(detections[1]["confidence"], 0.7511)
        self.assertEqual(detections[1]["bbox"], [150.0, 200.0, 300.0, 400.0])

    def test_empty_boxes_returns_empty_list(self):
        """When the model finds 0 boxes, detect_objects must return an empty list."""
        self.mock_model.predict.return_value = [self._create_mock_result([])]
        detections = detect_objects(self.dummy_image, model=self.mock_model)
        self.assertEqual(detections, [])

    def test_empty_results_returns_empty_list(self):
        """When predict returns an empty list, detect_objects must return an empty list."""
        self.mock_model.predict.return_value = []
        detections = detect_objects(self.dummy_image, model=self.mock_model)
        self.assertEqual(detections, [])

    def test_boxes_none_returns_empty_list(self):
        """When result.boxes is None, detect_objects must return an empty list."""
        mock_result = MagicMock()
        mock_result.boxes = None
        mock_result.names = {}
        self.mock_model.predict.return_value = [mock_result]

        detections = detect_objects(self.dummy_image, model=self.mock_model)
        self.assertEqual(detections, [])

    def test_unmapped_class_id_fallback_to_string(self):
        """If a class ID is not present in result.names, its string ID is used."""
        spec = [(99, 0.6543, [1.0, 2.0, 3.0, 4.0])]
        names = {}  # Empty names dict
        self.mock_model.predict.return_value = [self._create_mock_result(spec, names)]

        detections = detect_objects(self.dummy_image, model=self.mock_model)
        self.assertEqual(len(detections), 1)
        self.assertEqual(detections[0]["class_name"], "99")

    def test_predict_called_with_expected_arguments(self):
        """Verify model.predict is called with source, conf, and verbose=False."""
        self.mock_model.predict.return_value = [self._create_mock_result([])]

        detect_objects(self.dummy_image, model=self.mock_model, conf_threshold=0.42)

        self.mock_model.predict.assert_called_once()
        _, kwargs = self.mock_model.predict.call_args
        self.assertEqual(kwargs.get("conf"), 0.42)
        self.assertFalse(kwargs.get("verbose"))
        np.testing.assert_array_equal(kwargs.get("source"), self.dummy_image)

    def test_image_file_path_input_preprocessed(self):
        """Passing an image file path loads and preprocesses it before predict."""
        temp_file = tempfile.NamedTemporaryFile(suffix=".jpg", delete=False)
        temp_path = temp_file.name
        temp_file.close()
        self.temp_files.append(temp_path)

        cv2.imwrite(temp_path, self.dummy_image)

        self.mock_model.predict.return_value = [self._create_mock_result([])]
        detect_objects(temp_path, model=self.mock_model)

        self.mock_model.predict.assert_called_once()
        _, kwargs = self.mock_model.predict.call_args
        self.assertIsInstance(kwargs.get("source"), np.ndarray)

    # --- 5. Model Path Configuration & Civic Capability Inspection ---

    def test_get_configured_model_path_uses_env_and_fallback(self):
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("YOLO_MODEL_PATH", None)
            self.assertEqual(get_configured_model_path(), DEFAULT_MODEL_PATH)

        with patch.dict(os.environ, {"YOLO_MODEL_PATH": "C:/custom/civic_best.pt"}):
            self.assertEqual(get_configured_model_path(), "C:/custom/civic_best.pt")

    def test_inspect_model_capabilities_coco_vs_civic(self):
        coco_model = MagicMock()
        coco_model.names = {0: "person", 1: "bicycle", 2: "car"}
        coco_caps = inspect_model_capabilities(coco_model)
        self.assertFalse(coco_caps["supports_civic_detection"])
        self.assertEqual(coco_caps["civic_classes_supported"], [])

        civic_model = MagicMock()
        civic_model.names = {0: "pothole", 1: "garbage", 2: "road_damage"}
        civic_caps = inspect_model_capabilities(civic_model)
        self.assertTrue(civic_caps["supports_civic_detection"])
        self.assertEqual(civic_caps["civic_classes_supported"], ["pothole", "garbage", "road_damage"])

    def test_detect_objects_with_metadata_includes_processed_size(self):
        self.mock_model.predict.return_value = [self._create_mock_result([])]
        res = detect_objects_with_metadata(self.dummy_image, model=self.mock_model)
        self.assertEqual(res["detections"], [])
        self.assertEqual(res["processed_size"], {"width": 100, "height": 100})


if __name__ == "__main__":
    unittest.main()
