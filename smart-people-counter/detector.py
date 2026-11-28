"""YOLO Nano person-only detector wrapper with safe CPU loading."""

from __future__ import annotations

from typing import Any, List, Tuple

import numpy as np

from config import DetectionConfig


class ModelLoadError(RuntimeError):
    """Raised when the YOLO detection model cannot be loaded or initialized."""


class PersonDetector:
    """Loads a lightweight YOLO model and restricts predictions to the person class."""

    def __init__(self, config: DetectionConfig) -> None:
        self.config = config
        self._model = self._load_model(config.model_path)

    @staticmethod
    def _load_model(model_path: str) -> Any:
        """Load the Ultralytics YOLO model safely."""
        try:
            from ultralytics import YOLO
        except ImportError as exc:
            raise ModelLoadError(
                "Ultralytics is not installed. Run `pip install -r requirements.txt`."
            ) from exc

        try:
            return YOLO(model_path)
        except Exception as exc:
            raise ModelLoadError(
                f"Failed to load YOLO model '{model_path}'. "
                f"Check the model path or network availability for initial weights download. "
                f"Details: {exc}"
            ) from exc

    @property
    def model(self) -> Any:
        """Expose the underlying YOLO model instance."""
        return self._model

    def detect_people(
        self, frame: np.ndarray
    ) -> List[Tuple[Tuple[float, float, float, float], float]]:
        """Run person-only detection without tracking.

        Returns a list of ((x1, y1, x2, y2), confidence) tuples.
        """
        if frame is None or frame.size == 0:
            return []

        results = self._model.predict(
            source=frame,
            conf=self.config.confidence_threshold,
            iou=self.config.iou_threshold,
            classes=[self.config.person_class_id],
            device=self.config.device,
            imgsz=self.config.imgsz,
            verbose=False,
        )
        if not results:
            return []

        boxes = results[0].boxes
        if boxes is None or len(boxes) == 0:
            return []

        xyxy_list = boxes.xyxy.cpu().numpy().tolist()
        conf_list = boxes.conf.cpu().numpy().tolist()
        return [
            ((float(b[0]), float(b[1]), float(b[2]), float(b[3])), float(c))
            for b, c in zip(xyxy_list, conf_list)
        ]

    def track_frame(self, frame: np.ndarray, persist: bool = True) -> Any:
        """Run YOLO + ByteTrack tracking on a single frame for class 'person' only."""
        if frame is None or frame.size == 0:
            return None

        results = self._model.track(
            source=frame,
            conf=self.config.confidence_threshold,
            iou=self.config.iou_threshold,
            classes=[self.config.person_class_id],
            tracker=self.config.tracker_config,
            persist=persist,
            device=self.config.device,
            imgsz=self.config.imgsz,
            verbose=False,
        )
        return results[0] if results else None
