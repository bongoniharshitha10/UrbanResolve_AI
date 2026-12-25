import math
from typing import Any, Dict, List, Optional

CIVIC_CLASSES = (
    "pothole",
    "garbage",
    "road_damage",
    "water_leakage",
    "broken_streetlight",
    "drainage_issue",
)

# Base hazard weights reflecting typical municipal safety & infrastructure urgency
CLASS_BASE_WEIGHTS: Dict[str, float] = {
    "water_leakage": 3.0,
    "drainage_issue": 2.8,
    "pothole": 2.7,
    "broken_streetlight": 2.3,
    "road_damage": 2.2,
    "garbage": 1.8,
}

MIN_CONFIDENCE_THRESHOLD = 0.25


def _is_valid_number(value: Any) -> bool:
    return (
        isinstance(value, (int, float))
        and not isinstance(value, bool)
        and math.isfinite(float(value))
    )


def assess_severity(
    detections: Optional[List[Dict[str, Any]]],
    image_width: int,
    image_height: int,
    min_confidence: float = MIN_CONFIDENCE_THRESHOLD,
) -> Dict[str, Any]:
    """Estimate advisory civic severity from YOLOv8 civic detections.

    Combines four rule-based factors on a 0.0 - 10.0 scale:
      1. Primary hazard score: max(class_base_weight * confidence)
      2. Relative bounding-box area coverage: min(3.0, total_area_ratio * 10.0)
      3. Instance count bonus: min(1.5, (valid_count - 1) * 0.5)
      4. Multi-hazard diversity bonus: min(1.5, (unique_classes - 1) * 0.75)

    Severity levels:
      - Critical: score >= 7.0
      - High:     5.0 <= score < 7.0
      - Medium:   3.0 <= score < 5.0
      - Low:      score < 3.0

    Returns None severity when no valid civic detections exist.
    Severity is strictly advisory and never auto-verifies or resolves complaints.
    """
    if not _is_valid_number(image_width) or not _is_valid_number(image_height):
        raise ValueError("image_width and image_height must be positive numbers.")
    if image_width <= 0 or image_height <= 0:
        raise ValueError("image_width and image_height must be positive numbers.")

    if not isinstance(detections, list) or len(detections) == 0:
        return {
            "severity": None,
            "severity_score": None,
            "explanation": "No civic issue detections found.",
        }

    image_area = float(image_width) * float(image_height)
    valid_items = []

    for det in detections:
        if not isinstance(det, dict):
            continue

        class_name = det.get("class_name")
        confidence = det.get("confidence")
        bbox = det.get("bbox")

        if class_name not in CLASS_BASE_WEIGHTS:
            continue

        if not _is_valid_number(confidence) or not (0.0 <= float(confidence) <= 1.0):
            continue
        conf_val = float(confidence)
        if conf_val < min_confidence:
            continue

        if not isinstance(bbox, (list, tuple)) or len(bbox) != 4:
            continue
        if not all(_is_valid_number(coord) for coord in bbox):
            continue

        x1, y1, x2, y2 = (float(c) for c in bbox)
        if x2 <= x1 or y2 <= y1:
            continue

        # Clamp coordinates to image bounds
        cx1 = max(0.0, min(float(image_width), x1))
        cy1 = max(0.0, min(float(image_height), y1))
        cx2 = max(0.0, min(float(image_width), x2))
        cy2 = max(0.0, min(float(image_height), y2))

        box_area = max(0.0, cx2 - cx1) * max(0.0, cy2 - cy1)
        if box_area <= 0.0:
            continue

        area_ratio = min(1.0, box_area / image_area)
        instance_score = CLASS_BASE_WEIGHTS[class_name] * conf_val

        valid_items.append({
            "class_name": class_name,
            "confidence": conf_val,
            "area_ratio": area_ratio,
            "instance_score": instance_score,
        })

    if not valid_items:
        return {
            "severity": None,
            "severity_score": None,
            "explanation": "No valid civic issue detections above confidence threshold.",
        }

    primary_item = max(valid_items, key=lambda item: (item["instance_score"], item["confidence"]))
    total_area_ratio = min(1.0, sum(item["area_ratio"] for item in valid_items))
    unique_classes = sorted({item["class_name"] for item in valid_items})

    primary_score = primary_item["instance_score"]
    area_bonus = min(3.0, total_area_ratio * 10.0)
    count_bonus = min(1.5, (len(valid_items) - 1) * 0.5)
    hazard_bonus = min(1.5, (len(unique_classes) - 1) * 0.75)

    raw_score = primary_score + area_bonus + count_bonus + hazard_bonus
    severity_score = round(min(10.0, raw_score), 2)

    if severity_score >= 7.0:
        severity = "Critical"
    elif severity_score >= 5.0:
        severity = "High"
    elif severity_score >= 3.0:
        severity = "Medium"
    else:
        severity = "Low"

    explanation = (
        f"Advisory severity '{severity}' (score {severity_score}/10): "
        f"detected {len(valid_items)} civic issue(s) across {len(unique_classes)} hazard type(s) "
        f"[{', '.join(unique_classes)}], primary '{primary_item['class_name']}' "
        f"at {primary_item['confidence'] * 100:.1f}% confidence "
        f"covering {total_area_ratio * 100:.1f}% of image area."
    )

    return {
        "severity": severity,
        "severity_score": severity_score,
        "explanation": explanation,
    }
