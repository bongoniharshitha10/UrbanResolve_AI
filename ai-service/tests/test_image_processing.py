import os
import sys
import tempfile
import unittest
from pathlib import Path
import cv2
import numpy as np

# Ensure ai-service root is on sys.path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from image_processing import (
    load_and_preprocess_image,
    preprocess_image,
    process_image,
    resize_image,
)


class TestImageProcessing(unittest.TestCase):
    """Test suite for image preprocessing utility."""

    def setUp(self):
        self.temp_files = []

    def tearDown(self):
        for temp_file in self.temp_files:
            if os.path.exists(temp_file):
                try:
                    os.remove(temp_file)
                except OSError:
                    pass

    def _create_temp_image(self, width: int, height: int, channels: int = 3) -> str:
        """Create a temporary synthetic image file and return its path."""
        temp_file = tempfile.NamedTemporaryFile(suffix=".jpg", delete=False)
        temp_path = temp_file.name
        temp_file.close()
        self.temp_files.append(temp_path)

        img = np.zeros((height, width, channels), dtype=np.uint8)
        # Fill with a non-zero test pattern
        img[:, :] = (120, 180, 240)
        cv2.imwrite(temp_path, img)
        return temp_path

    # --- 1. Valid Images: Landscape, Portrait, and Small ---

    def test_landscape_image_resizing(self):
        """Landscape image with max dimension exceeding 640 is resized preserving aspect ratio."""
        path = self._create_temp_image(width=1200, height=800)
        result = preprocess_image(path, max_dim=640)

        self.assertIsInstance(result, np.ndarray)
        h, w = result.shape[:2]
        self.assertEqual(w, 640)
        self.assertEqual(h, 427)
        self.assertLessEqual(max(h, w), 640)

        # Check aspect ratio preservation within 1%
        orig_aspect = 1200 / 800
        new_aspect = w / h
        self.assertAlmostEqual(orig_aspect, new_aspect, places=2)

    def test_portrait_image_resizing(self):
        """Portrait image with height exceeding 640 is resized preserving aspect ratio."""
        path = self._create_temp_image(width=600, height=1200)
        result = preprocess_image(path, max_dim=640)

        self.assertIsInstance(result, np.ndarray)
        h, w = result.shape[:2]
        self.assertEqual(h, 640)
        self.assertEqual(w, 320)
        self.assertLessEqual(max(h, w), 640)

        orig_aspect = 600 / 1200
        new_aspect = w / h
        self.assertAlmostEqual(orig_aspect, new_aspect, places=2)

    def test_small_image_preservation_without_upscale(self):
        """Small image (max dim <= 640) retains its original dimensions by default."""
        path = self._create_temp_image(width=300, height=200)
        result = preprocess_image(path, max_dim=640)

        self.assertIsInstance(result, np.ndarray)
        h, w = result.shape[:2]
        self.assertEqual(w, 300)
        self.assertEqual(h, 200)
        self.assertLessEqual(max(h, w), 640)

    def test_small_image_with_upscale_enabled(self):
        """Small image with upscale=True scales up to max_dim while preserving aspect ratio."""
        path = self._create_temp_image(width=300, height=200)
        result = preprocess_image(path, max_dim=640, upscale=True)

        h, w = result.shape[:2]
        self.assertEqual(w, 640)
        self.assertEqual(h, 427)
        orig_aspect = 300 / 200
        new_aspect = w / h
        self.assertAlmostEqual(orig_aspect, new_aspect, places=2)

    def test_square_image_resizing(self):
        """Square image is scaled to max_dim x max_dim."""
        path = self._create_temp_image(width=1000, height=1000)
        result = preprocess_image(path, max_dim=640)

        h, w = result.shape[:2]
        self.assertEqual(h, 640)
        self.assertEqual(w, 640)

    def test_custom_max_dim(self):
        """preprocess_image respects a custom max_dim parameter."""
        path = self._create_temp_image(width=1000, height=500)
        result = preprocess_image(path, max_dim=320)

        h, w = result.shape[:2]
        self.assertEqual(w, 320)
        self.assertEqual(h, 160)
        self.assertLessEqual(max(h, w), 320)

    # --- 2. Missing Files, Invalid Paths, Corrupt Images, and Invalid Input ---

    def test_missing_file_raises_value_error(self):
        """Non-existent file path must raise ValueError."""
        with self.assertRaises(ValueError) as ctx:
            preprocess_image("non_existent_file_path_xyz123.jpg")
        self.assertIn("does not exist", str(ctx.exception))

    def test_none_path_raises_value_error(self):
        """None image_path must raise ValueError."""
        with self.assertRaises(ValueError) as ctx:
            preprocess_image(None)
        self.assertIn("cannot be None", str(ctx.exception))

    def test_empty_string_path_raises_value_error(self):
        """Empty string image_path must raise ValueError."""
        with self.assertRaises(ValueError) as ctx:
            preprocess_image("   ")
        self.assertIn("cannot be empty", str(ctx.exception))

    def test_invalid_type_path_raises_value_error(self):
        """Non-string/PathLike types must raise ValueError."""
        for invalid_input in [123, ["image.jpg"], {"path": "image.jpg"}]:
            with self.subTest(invalid_input=invalid_input):
                with self.assertRaises(ValueError) as ctx:
                    preprocess_image(invalid_input)
                self.assertIn("must be a string or path-like", str(ctx.exception))

    def test_directory_path_raises_value_error(self):
        """Passing a directory path instead of a file must raise ValueError."""
        temp_dir = tempfile.mkdtemp()
        try:
            with self.assertRaises(ValueError) as ctx:
                preprocess_image(temp_dir)
            self.assertIn("not a file", str(ctx.exception))
        finally:
            if os.path.exists(temp_dir):
                os.rmdir(temp_dir)

    def test_corrupt_image_raises_value_error(self):
        """Corrupt file with non-image data must raise ValueError."""
        corrupt_file = tempfile.NamedTemporaryFile(suffix=".jpg", delete=False)
        self.temp_files.append(corrupt_file.name)
        corrupt_file.write(b"NOT_A_VALID_JPEG_HEADER_RANDOM_TEXT_DATA")
        corrupt_file.close()

        with self.assertRaises(ValueError) as ctx:
            preprocess_image(corrupt_file.name)
        self.assertIn("Failed to read image", str(ctx.exception))

    def test_zero_byte_file_raises_value_error(self):
        """0-byte file must raise ValueError."""
        empty_file = tempfile.NamedTemporaryFile(suffix=".jpg", delete=False)
        self.temp_files.append(empty_file.name)
        empty_file.close()

        with self.assertRaises(ValueError) as ctx:
            preprocess_image(empty_file.name)
        self.assertIn("Failed to read image", str(ctx.exception))

    # --- 3. Function Aliases ---

    def test_function_aliases(self):
        """Verify that process_image, load_and_preprocess_image, and resize_image match preprocess_image."""
        path = self._create_temp_image(width=800, height=600)
        res1 = preprocess_image(path)
        res2 = process_image(path)
        res3 = load_and_preprocess_image(path)
        res4 = resize_image(path)

        np.testing.assert_array_equal(res1, res2)
        np.testing.assert_array_equal(res1, res3)
        np.testing.assert_array_equal(res1, res4)


if __name__ == "__main__":
    unittest.main()
