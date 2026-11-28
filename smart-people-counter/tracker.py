"""ByteTrack tracking wrapper producing persistent person TrackDetection objects."""

from __future__ import annotations

from typing import Dict, List

import numpy as np

from counter import TrackDetection
from detector import PersonDetector


class PersonTracker:
    """Manages persistent ByteTrack IDs across frames using PersonDetector."""

    def __init__(self, detector: PersonDetector) -> None:
        self.detector = detector
        self._last_known_tracks: Dict[int, TrackDetection] = {}

    def reset(self) -> None:
        """Reset Ultralytics internal ByteTrack state when switching sources or resetting."""
        self._last_known_tracks.clear()
        predictor = getattr(self.detector.model, "predictor", None)
        if predictor is not None and hasattr(predictor, "trackers"):
            for tracker in predictor.trackers:
                if hasattr(tracker, "reset"):
                    tracker.reset()

    def update(self, frame: np.ndarray) -> List[TrackDetection]:
        """Track people in the given frame and return normalized TrackDetection items."""
        if frame is None or frame.size == 0:
            return []

        result = self.detector.track_frame(frame, persist=True)
        if result is None or result.boxes is None or len(result.boxes) == 0:
            return []

        boxes = result.boxes
        # When ByteTrack hasn't assigned an ID yet on an ambiguous detection, boxes.id can be None.
        if boxes.id is None:
            return []

        xyxy_arr = boxes.xyxy.cpu().numpy()
        ids_arr = boxes.id.int().cpu().numpy()
        conf_arr = boxes.conf.cpu().numpy()

        detections: List[TrackDetection] = []
        for bbox, track_id, conf in zip(xyxy_arr, ids_arr, conf_arr):
            det = TrackDetection(
                track_id=int(track_id),
                bbox=(float(bbox[0]), float(bbox[1]), float(bbox[2]), float(bbox[3])),
                confidence=float(conf),
            )
            detections.append(det)
            self._last_known_tracks[det.track_id] = det

        return detections
