import os
from typing import Any, Dict, List, Optional, Union
import numpy as np
from ultralytics import YOLO

from image_processing import preprocess_image


def load_model(weights_path: Union[str, os.PathLike]) -> YOLO:
    """Load a YOLOv8 model from a local weights file.

    Explicitly checks that the weights file exists locally before loading
    to prevent automatic remote weight downloads.

    Args:
        weights_path: File path to the local model weights (.pt file).

    Returns:
        YOLO: An Ultralytics YOLO model instance.

    Raises:
        ValueError: If weights_path is empty or not provided.
        FileNotFoundError: If weights file does not exist locally.
        RuntimeError: If model loading fails.
    """
    if not weights_path or not str(weights_path).strip():
        raise ValueError("Model weights path cannot be empty.")

    weights_path_str = str(weights_path).strip()
    if not os.path.exists(weights_path_str) or not os.path.isfile(weights_path_str):
        raise FileNotFoundError(
            f"Model weights file not found locally at: '{weights_path_str}'. "
            "Pretrained model weights must be provided locally; remote download requires approval."
        )

    try:
        model = YOLO(weights_path_str)
        return model
    except Exception as e:
        raise RuntimeError(f"Failed to load YOLO model from '{weights_path_str}': {e}") from e


def detect_objects(
    image: Union[str, os.PathLike, np.ndarray],
    model: Optional[YOLO] = None,
    weights_path: Optional[Union[str, os.PathLike]] = None,
    conf_threshold: float = 0.25,
) -> List[Dict[str, Any]]:
    """Run object detection using a YOLOv8 model on a preprocessed image array or image path.

    Args:
        image: Preprocessed numpy ndarray or path to image file.
        model: Preloaded YOLO instance. If None, weights_path must be provided.
        weights_path: Path to local model weights (used if model is None).
        conf_threshold: Confidence threshold for filtering detections (default:
          0.25).

    Returns:
        List of structured detection dictionaries:
        [
            {
                "class_name": str,
                "confidence": float,
                "bbox": [x1, y1, x2, y2],
            },
            ...
        ]

    Raises:
        ValueError: If input image is invalid or confidence threshold is out of range.
        FileNotFoundError: If local model weights are missing.
        RuntimeError: If model loading or inference fails.
    """
    if (
        not isinstance(conf_threshold, (int, float))
        or isinstance(conf_threshold, bool)
        or not (0.0 <= float(conf_threshold) <= 1.0)
    ):
        raise ValueError(f"Confidence threshold must be a number between 0.0 and 1.0, got {conf_threshold}")

    if image is None:
        raise ValueError("Image input cannot be None.")

    processed_img: np.ndarray
    if isinstance(image, (str, os.PathLike)):
        processed_img = preprocess_image(image)
    elif isinstance(image, np.ndarray):
        if image.size == 0 or len(image.shape) < 2:
            raise ValueError("Input image array is empty or has invalid dimensions.")
        processed_img = image
    else:
        raise ValueError(
            f"Image must be a file path or numpy.ndarray, got {type(image).__name__}."
        )

    active_model: YOLO
    if model is not None:
        if not isinstance(model, YOLO):
            raise ValueError(f"Expected ultralytics.YOLO model instance, got {type(model).__name__}.")
        active_model = model
    elif weights_path is not None:
        active_model = load_model(weights_path)
    else:
        raise ValueError("Either a loaded YOLO model or a valid local weights_path must be provided.")

    try:
        results = active_model.predict(
            source=processed_img,
            conf=conf_threshold,
            verbose=False,
        )
    except Exception as e:
        raise RuntimeError(f"YOLO inference failed: {e}") from e

    detections: List[Dict[str, Any]] = []

    if not results:
        return detections

    result = results[0]
    boxes = result.boxes
    names = result.names or {}

    if boxes is not None and len(boxes) > 0:
        for box in boxes:
            cls_id = int(box.cls[0].item())
            confidence = float(box.conf[0].item())
            class_name = names.get(cls_id, str(cls_id))
            xyxy = [round(float(coord), 2) for coord in box.xyxy[0].tolist()]

            detections.append({
                "class_name": class_name,
                "confidence": round(confidence, 4),
                "bbox": xyxy,
            })

    return detections
