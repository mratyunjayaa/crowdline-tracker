"""OpenCV drawing utilities for bounding boxes, tracking IDs, virtual line, and HUD."""

from __future__ import annotations

from typing import Sequence, Tuple

import cv2
import numpy as np

from counter import AnchorMode, CountSummary, Point, TrackDetection, compute_anchor

COLOR_BOX = (46, 204, 113)       # Emerald green (BGR)
COLOR_ANCHOR = (0, 215, 255)     # Amber gold
COLOR_LINE = (52, 152, 219)      # Bright blue
COLOR_ENTRY = (46, 204, 113)     # Green
COLOR_EXIT = (60, 76, 231)       # Coral red
COLOR_TEXT_BG = (24, 24, 28)     # Dark slate
COLOR_WHITE = (255, 255, 255)


def resize_frame_keep_aspect(frame: np.ndarray, target_width: int) -> np.ndarray:
    """Resize a frame proportionally to target_width for faster CPU inference."""
    if frame is None or frame.size == 0 or target_width <= 0:
        return frame

    height, width = frame.shape[:2]
    if width <= target_width:
        return frame

    scale = target_width / float(width)
    new_height = max(1, int(round(height * scale)))
    return cv2.resize(frame, (target_width, new_height), interpolation=cv2.INTER_AREA)


def draw_detections(
    frame: np.ndarray,
    detections: Sequence[TrackDetection],
    anchor_mode: AnchorMode = "bottom_center",
) -> np.ndarray:
    """Draw person bounding boxes, tracking IDs, confidence scores, and anchor dots."""
    for det in detections:
        x1, y1, x2, y2 = [int(round(v)) for v in det.bbox]
        cv2.rectangle(frame, (x1, y1), (x2, y2), COLOR_BOX, 2)

        ax, ay = compute_anchor(det.bbox, anchor_mode)
        cv2.circle(frame, (int(round(ax)), int(round(ay))), 5, COLOR_ANCHOR, -1)

        label = f"ID {det.track_id} ({det.confidence:.2f})"
        (tw, th), baseline = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.52, 2)
        top_y = max(th + 8, y1)
        cv2.rectangle(
            frame,
            (x1, top_y - th - 8),
            (x1 + tw + 10, top_y + baseline - 2),
            COLOR_BOX,
            -1,
        )
        cv2.putText(
            frame,
            label,
            (x1 + 5, top_y - 4),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.52,
            (15, 20, 15),
            2,
            cv2.LINE_AA,
        )
    return frame


def draw_counting_line(
    frame: np.ndarray,
    line_start: Point,
    line_end: Point,
    entry_direction: str,
    thickness: int = 3,
    flash_event: str | None = None,
) -> np.ndarray:
    """Draw the virtual counting line and a directional IN arrow indicator."""
    p1 = (int(round(line_start[0])), int(round(line_start[1])))
    p2 = (int(round(line_end[0])), int(round(line_end[1])))

    line_color = COLOR_LINE
    if flash_event == "entry":
        line_color = COLOR_ENTRY
    elif flash_event == "exit":
        line_color = COLOR_EXIT

    cv2.line(frame, p1, p2, line_color, thickness, cv2.LINE_AA)
    cv2.circle(frame, p1, 6, line_color, -1)
    cv2.circle(frame, p2, 6, line_color, -1)

    # Draw a clear IN directional arrow near the midpoint of the virtual line.
    mid_x = int(round((p1[0] + p2[0]) / 2.0))
    mid_y = int(round((p1[1] + p2[1]) / 2.0))
    arrow_vec = _direction_vector(entry_direction, length=34)
    arrow_start = (mid_x - arrow_vec[0] // 2, mid_y - arrow_vec[1] // 2)
    arrow_end = (mid_x + arrow_vec[0] // 2, mid_y + arrow_vec[1] // 2)
    cv2.arrowedLine(
        frame, arrow_start, arrow_end, COLOR_ANCHOR, 2, cv2.LINE_AA, tipLength=0.35
    )
    cv2.putText(
        frame,
        "IN",
        (arrow_end[0] + 6, arrow_end[1] + 5),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.55,
        COLOR_ANCHOR,
        2,
        cv2.LINE_AA,
    )
    return frame


def draw_hud_overlay(
    frame: np.ndarray,
    summary: CountSummary,
    fps: float,
    avg_confidence: float,
) -> np.ndarray:
    """Render a compact status bar on the top-left of the annotated frame."""
    overlay_text = (
        f"IN: {summary.entered}  |  OUT: {summary.exited}  |  "
        f"OCCUPANCY: {summary.occupancy}  |  FPS: {fps:.1f}  |  "
        f"CONF: {avg_confidence:.2f}"
    )
    (tw, th), _ = cv2.getTextSize(overlay_text, cv2.FONT_HERSHEY_SIMPLEX, 0.55, 2)
    cv2.rectangle(frame, (10, 10), (min(frame.shape[1] - 10, 26 + tw), 26 + th), COLOR_TEXT_BG, -1)
    cv2.putText(
        frame,
        overlay_text,
        (18, 18 + th),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.55,
        COLOR_WHITE,
        2,
        cv2.LINE_AA,
    )
    return frame


def _direction_vector(entry_direction: str, length: int = 34) -> Tuple[int, int]:
    """Return an (dx, dy) pixel vector pointing in the configured entry direction."""
    vectors = {
        "top_to_bottom": (0, length),
        "bottom_to_top": (0, -length),
        "left_to_right": (length, 0),
        "right_to_left": (-length, 0),
    }
    return vectors.get(entry_direction, (0, length))
