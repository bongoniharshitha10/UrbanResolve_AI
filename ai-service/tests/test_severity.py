import sys
import unittest
from pathlib import Path

# Ensure ai-service root is on sys.path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from severity_assessment import CIVIC_CLASSES, assess_severity


class TestSeverityAssessment(unittest.TestCase):
    """Test suite for rule-based civic severity estimation."""

    def test_empty_detections_returns_none(self):
        result = assess_severity([], image_width=640, image_height=480)
        self.assertIsNone(result["severity"])
        self.assertIsNone(result["severity_score"])
        self.assertIn("No civic issue detections", result["explanation"])

    def test_low_confidence_detections_ignored(self):
        detections = [
            {"class_name": "pothole", "confidence": 0.24, "bbox": [10, 10, 200, 200]},
            {"class_name": "garbage", "confidence": 0.10, "bbox": [20, 20, 100, 100]},
        ]
        result = assess_severity(detections, image_width=640, image_height=480)
        self.assertIsNone(result["severity"])
        self.assertIsNone(result["severity_score"])

    def test_invalid_and_non_civic_detections_ignored(self):
        detections = [
            None,
            "not-a-dict",
            {"class_name": "car", "confidence": 0.95, "bbox": [0, 0, 300, 300]},
            {"class_name": "pothole", "confidence": 1.5, "bbox": [0, 0, 100, 100]},
            {"class_name": "pothole", "confidence": True, "bbox": [0, 0, 100, 100]},
            {"class_name": "pothole", "confidence": 0.9, "bbox": [100, 100, 50, 50]},
            {"class_name": "pothole", "confidence": 0.9, "bbox": [0, 0, 10]},
        ]
        result = assess_severity(detections, image_width=640, image_height=480)
        self.assertIsNone(result["severity"])
        self.assertIsNone(result["severity_score"])

    def test_invalid_image_dimensions_raise_value_error(self):
        for w, h in [(0, 480), (640, -10), ("640", 480), (True, 480)]:
            with self.subTest(w=w, h=h):
                with self.assertRaises(ValueError):
                    assess_severity([], image_width=w, image_height=h)

    def test_low_severity_level(self):
        # garbage (1.8) * 0.50 = 0.90 + small ~1% area (~0.10) => ~1.00 -> Low
        detections = [
            {"class_name": "garbage", "confidence": 0.50, "bbox": [0, 0, 64, 48]},
        ]
        result = assess_severity(detections, image_width=640, image_height=480)
        self.assertEqual(result["severity"], "Low")
        self.assertLess(result["severity_score"], 3.0)
        self.assertIn("garbage", result["explanation"])

    def test_medium_severity_level(self):
        # pothole (2.7) * 0.85 = 2.295 + 10% area (1.0) => ~3.30 -> Medium
        # 10% of 640x480 = 30,720 px (e.g. 200x153.6)
        detections = [
            {"class_name": "pothole", "confidence": 0.85, "bbox": [0, 0, 200, 154]},
        ]
        result = assess_severity(detections, image_width=640, image_height=480)
        self.assertEqual(result["severity"], "Medium")
        self.assertGreaterEqual(result["severity_score"], 3.0)
        self.assertLess(result["severity_score"], 5.0)

    def test_high_severity_level(self):
        # water_leakage (3.0) * 0.90 = 2.70 + 25% area (2.50) => 5.20 -> High
        detections = [
            {"class_name": "water_leakage", "confidence": 0.90, "bbox": [0, 0, 320, 240]},
        ]
        result = assess_severity(detections, image_width=640, image_height=480)
        self.assertEqual(result["severity"], "High")
        self.assertGreaterEqual(result["severity_score"], 5.0)
        self.assertLess(result["severity_score"], 7.0)

    def test_critical_severity_level_with_multiple_hazards(self):
        # water_leakage + pothole: 2 instances (+0.5), 2 hazard types (+0.75),
        # large area (+3.0), primary 3.0 * 0.95 (2.85) => 7.10 -> Critical
        detections = [
            {"class_name": "water_leakage", "confidence": 0.95, "bbox": [0, 0, 400, 300]},
            {"class_name": "pothole", "confidence": 0.88, "bbox": [100, 100, 350, 280]},
        ]
        result = assess_severity(detections, image_width=640, image_height=480)
        self.assertEqual(result["severity"], "Critical")
        self.assertGreaterEqual(result["severity_score"], 7.0)
        self.assertLessEqual(result["severity_score"], 10.0)
        self.assertIn("2 civic issue(s)", result["explanation"])
        self.assertIn("2 hazard type(s)", result["explanation"])

    def test_all_six_civic_classes_supported(self):
        for civic_cls in CIVIC_CLASSES:
            with self.subTest(civic_cls=civic_cls):
                res = assess_severity(
                    [{"class_name": civic_cls, "confidence": 0.80, "bbox": [10, 10, 110, 110]}],
                    image_width=640,
                    image_height=480,
                )
                self.assertIn(res["severity"], ("Low", "Medium", "High", "Critical"))
                self.assertIsNotNone(res["severity_score"])

    def test_larger_bbox_area_increases_severity_score(self):
        small_box = [{"class_name": "road_damage", "confidence": 0.80, "bbox": [0, 0, 40, 40]}]
        large_box = [{"class_name": "road_damage", "confidence": 0.80, "bbox": [0, 0, 400, 300]}]

        small_res = assess_severity(small_box, image_width=640, image_height=480)
        large_res = assess_severity(large_box, image_width=640, image_height=480)

        self.assertGreater(large_res["severity_score"], small_res["severity_score"])

    def test_out_of_bounds_bbox_clamped_to_image_area(self):
        clamped = [{"class_name": "drainage_issue", "confidence": 0.90, "bbox": [-100, -100, 2000, 2000]}]
        exact = [{"class_name": "drainage_issue", "confidence": 0.90, "bbox": [0, 0, 640, 480]}]

        res_clamped = assess_severity(clamped, image_width=640, image_height=480)
        res_exact = assess_severity(exact, image_width=640, image_height=480)

        self.assertEqual(res_clamped["severity_score"], res_exact["severity_score"])
        self.assertEqual(res_clamped["severity"], res_exact["severity"])

    def test_nan_and_inf_values_safely_ignored(self):
        invalid_items = [
            {"class_name": "pothole", "confidence": float("nan"), "bbox": [0, 0, 100, 100]},
            {"class_name": "pothole", "confidence": 0.80, "bbox": [0, 0, float("inf"), 100]},
        ]
        res = assess_severity(invalid_items, image_width=640, image_height=480)
        self.assertIsNone(res["severity"])
        self.assertIsNone(res["severity_score"])


if __name__ == "__main__":
    unittest.main()
