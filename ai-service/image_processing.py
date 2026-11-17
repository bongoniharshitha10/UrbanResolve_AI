import os
from typing import Union
import cv2
import numpy as np


def preprocess_image(
    image_path: Union[str, os.PathLike],
    max_dim: int = 640,
    upscale: bool = False,
) -> np.ndarray:
    """Load an image using OpenCV, validate it, and resize it to a maximum dimension

    while preserving aspect ratio.

    Args:
        image_path: Path to the image file (str or PathLike).
        max_dim: Maximum width or height allowed (default: 640 pixels).
        upscale: If True, also upscale smaller images so their maximum dimension
          reaches max_dim. If False (default), only downscale images whose
          maximum dimension exceeds max_dim.

    Returns:
        np.ndarray: The preprocessed image as a NumPy array.

    Raises:
        ValueError: If image_path is invalid, the file cannot be found/read,
                    or the image is corrupted or has invalid dimensions.
    """
    if image_path is None:
        raise ValueError("Image path cannot be None.")

    if not isinstance(image_path, (str, os.PathLike)):
        raise ValueError(
            f"Image path must be a string or path-like object, got {type(image_path).__name__}."
        )

    path_str = str(image_path).strip()
    if not path_str:
        raise ValueError("Image path cannot be empty.")

    if not os.path.exists(path_str):
        raise ValueError(f"Image file does not exist: {path_str}")

    if not os.path.isfile(path_str):
        raise ValueError(f"Image path is not a file: {path_str}")

    # Load image using OpenCV
    image = cv2.imread(path_str)

    # Validate that OpenCV successfully decoded the image
    if image is None:
        raise ValueError(f"Failed to read image from path (corrupt or unsupported format): {path_str}")

    if not isinstance(image, np.ndarray) or image.size == 0:
        raise ValueError(f"Invalid or empty image data decoded from: {path_str}")

    h, w = image.shape[:2]
    if h <= 0 or w <= 0:
        raise ValueError(f"Image has invalid dimensions ({w}x{h}): {path_str}")

    # Resize preserving aspect ratio
    max_current = max(h, w)
    if max_current > max_dim or (upscale and max_current != max_dim):
        scale = float(max_dim) / float(max_current)
        new_w = max(1, int(round(w * scale)))
        new_h = max(1, int(round(h * scale)))

        # Use INTER_AREA for downscaling (higher quality) and INTER_LINEAR for upscaling
        interpolation = cv2.INTER_AREA if scale < 1.0 else cv2.INTER_LINEAR
        image = cv2.resize(image, (new_w, new_h), interpolation=interpolation)

    return image


# Convenient aliases for callers
process_image = preprocess_image
load_and_preprocess_image = preprocess_image
resize_image = preprocess_image
