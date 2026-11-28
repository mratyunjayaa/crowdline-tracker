"""Video stream capture, frame processing pipeline, and resource management."""

from __future__ import annotations

import time
from dataclasses import dataclass
from pathlib import Path
from typing import Iterator, List, Optional, Union

import cv2
import numpy as np

from config import AppConfig, build_line_points
from counter import CountSummary, LineCounter, TrackDetection, resolve_entry_sides
from detector import PersonDetector
from tracker import PersonTracker
from utils import (
    draw_counting_line,
    draw_detections,
    draw_hud_overlay,
    resize_frame_keep_aspect,
)


class VideoStreamError(RuntimeError):
    """Raised when a webcam or video file cannot be opened or read reliably."""


@dataclass
class FrameResult:
    """Processed frame output returned to the UI layer."""

    frame_rgb: np.ndarray
    summary: CountSummary
    detections: List[TrackDetection]
    fps: float
    avg_confidence: float
    frame_index: int


class VideoProcessor:
    """Coordinates OpenCV capture, YOLO+ByteTrack tracking, and LineCounter."""

    def __init__(
        self,
        config: AppConfig,
        detector: Optional[PersonDetector] = None,
    ) -> None:
        self.config = config
        self.detector = detector or PersonDetector(config.detection)
        self.tracker = PersonTracker(self.detector)
        self.counter: Optional[LineCounter] = None
        self._cap: Optional[cv2.VideoCapture] = None
        self._last_detections: List[TrackDetection] = []
        self._last_summary = CountSummary(entered=0, exited=0, occupancy=0, active_tracks=0)
        self._flash_event: Optional[str] = None
        self._flash_frames_left: int = 0

    def open_source(self, source: Union[int, str, Path]) -> tuple[int, int]:
        """Open a webcam index or video file and validate the first frame dimensions."""
        self.release()

        if isinstance(source, (str, Path)):
            source_path = Path(source)
            if not source_path.exists() or not source_path.is_file():
                raise VideoStreamError(f"Video file not found: {source_path}")
            cap = cv2.VideoCapture(str(source_path))
        else:
            # On Windows, CAP_DSHOW avoids slow webcam startup; fallback to default if unavailable.
            cap = cv2.VideoCapture(int(source))

        if not cap.isOpened():
            cap.release()
            if isinstance(source, int):
                raise VideoStreamError(
                    f"Unable to open webcam at index {source}. "
                    "Verify the camera is connected and not used by another app."
                )
            raise VideoStreamError(
                f"Unable to decode video file '{source}'. The file may be invalid or corrupted."
            )

        self._cap = cap
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)) or self.config.video.resize_width
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)) or 480
        return width, height

    def _ensure_counter(self, frame_width: int, frame_height: int) -> LineCounter:
        """Lazily initialize or update the LineCounter for the current frame size."""
        p1, p2 = build_line_points(frame_width, frame_height, self.config.line)
        transition = resolve_entry_sides(self.config.line.entry_direction)

        if self.counter is None:
            self.counter = LineCounter(
                line_start=p1,
                line_end=p2,
                entry_transition=transition,
                anchor_mode=self.config.line.anchor_point,
                cooldown_frames=self.config.counter.cooldown_frames,
                max_lost_frames=self.config.counter.max_lost_frames,
                deadband_px=self.config.counter.deadband_px,
                segment_margin=self.config.counter.segment_margin,
            )
        else:
            self.counter.anchor_mode = self.config.line.anchor_point
            self.counter.update_line(p1, p2, transition)
        return self.counter

    def update_runtime_config(self, config: AppConfig) -> None:
        """Apply live UI setting changes without interrupting an active stream."""
        self.config = config
        self.detector.config = config.detection

    def reset_counts(self) -> None:
        """Reset counters and ByteTrack track IDs."""
        if self.counter is not None:
            self.counter.reset()
        self.tracker.reset()
        self._last_detections = []
        self._last_summary = CountSummary(entered=0, exited=0, occupancy=0, active_tracks=0)
        self._flash_event = None
        self._flash_frames_left = 0

    def process_stream(
        self,
        source: Union[int, str, Path],
        is_webcam: bool = False,
    ) -> Iterator[FrameResult]:
        """Yield annotated FrameResult items until the stream ends or is released."""
        self.open_source(source)
        frame_index = 0
        consecutive_empty = 0
        max_empty_reads = 15 if is_webcam else 3
        prev_time = time.perf_counter()
        smoothed_fps = 0.0

        try:
            while self._cap is not None and self._cap.isOpened():
                ok, raw_frame = self._cap.read()
                if not ok or raw_frame is None or raw_frame.size == 0:
                    consecutive_empty += 1
                    if not is_webcam:
                        # Clean end-of-file for recorded videos unless nothing could be read.
                        if frame_index == 0 and consecutive_empty >= max_empty_reads:
                            raise VideoStreamError(
                                "Video stream contained no readable frames."
                            )
                        break
                    if consecutive_empty >= max_empty_reads:
                        raise VideoStreamError(
                            "Webcam stream was interrupted or stopped sending frames."
                        )
                    time.sleep(0.03)
                    continue

                consecutive_empty = 0
                frame_index += 1

                frame = resize_frame_keep_aspect(raw_frame, self.config.video.resize_width)
                height, width = frame.shape[:2]
                counter = self._ensure_counter(width, height)

                skip = max(1, int(self.config.video.frame_skip))
                if frame_index == 1 or (frame_index % skip == 0):
                    detections = self.tracker.update(frame)
                    summary = counter.update(detections, frame_index=frame_index)
                    self._last_detections = detections
                    self._last_summary = summary

                    if summary.new_events:
                        self._flash_event = summary.new_events[-1].direction
                        self._flash_frames_left = 6
                else:
                    detections = self._last_detections
                    summary = self._last_summary

                if self._flash_frames_left > 0:
                    self._flash_frames_left -= 1
                else:
                    self._flash_event = None

                avg_conf = (
                    sum(d.confidence for d in detections) / len(detections)
                    if detections
                    else 0.0
                )

                now = time.perf_counter()
                dt = max(1e-6, now - prev_time)
                prev_time = now
                instant_fps = 1.0 / dt
                smoothed_fps = (
                    instant_fps
                    if smoothed_fps == 0.0
                    else (0.8 * smoothed_fps + 0.2 * instant_fps)
                )

                annotated = frame.copy()
                p1, p2 = build_line_points(width, height, self.config.line)
                draw_counting_line(
                    annotated,
                    p1,
                    p2,
                    entry_direction=self.config.line.entry_direction,
                    thickness=self.config.line.line_thickness,
                    flash_event=self._flash_event,
                )
                draw_detections(
                    annotated,
                    detections,
                    anchor_mode=self.config.line.anchor_point,
                )
                draw_hud_overlay(
                    annotated,
                    summary=summary,
                    fps=smoothed_fps,
                    avg_confidence=avg_conf,
                )

                frame_rgb = cv2.cvtColor(annotated, cv2.COLOR_BGR2RGB)
                yield FrameResult(
                    frame_rgb=frame_rgb,
                    summary=summary,
                    detections=detections,
                    fps=smoothed_fps,
                    avg_confidence=avg_conf,
                    frame_index=frame_index,
                )
        finally:
            self.release()

    def release(self) -> None:
        """Release the underlying OpenCV VideoCapture resource safely."""
        if self._cap is not None:
            try:
                self._cap.release()
            finally:
                self._cap = None
