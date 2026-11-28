"""Core line-crossing people counting logic (pure Python, UI-independent)."""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Dict, List, Literal, Optional, Sequence, Tuple

Point = Tuple[float, float]
BBox = Tuple[float, float, float, float]  # (x1, y1, x2, y2)
AnchorMode = Literal["bottom_center", "center"]
DirectionLabel = Literal["entry", "exit"]


@dataclass
class TrackDetection:
    """Minimal tracked-person observation consumed by LineCounter."""

    track_id: int
    bbox: BBox
    confidence: float = 1.0


@dataclass
class CountingEvent:
    """Represents a single verified entry or exit crossing event."""

    frame_index: int
    track_id: int
    direction: DirectionLabel
    anchor: Point


@dataclass
class TrackState:
    """Per-ID history maintained across frames to prevent duplicate counts."""

    last_anchor: Point
    last_side: int  # -1 or +1 once outside the deadband; 0 if undetermined
    last_seen_frame: int
    last_counted_frame: int = -10_000
    last_counted_direction: Optional[DirectionLabel] = None


@dataclass
class CountSummary:
    """Snapshot of current counting metrics returned after each update."""

    entered: int
    exited: int
    occupancy: int
    active_tracks: int
    new_events: List[CountingEvent] = field(default_factory=list)


def compute_anchor(bbox: BBox, mode: AnchorMode = "bottom_center") -> Point:
    """Extract the tracking anchor point from a bounding box (x1, y1, x2, y2).

    'bottom_center' tracks where a person's feet touch the floor, which reduces
    perspective shift compared to bounding-box center on angled cameras.
    """
    x1, y1, x2, y2 = bbox
    cx = (x1 + x2) / 2.0
    if mode == "center":
        return (cx, (y1 + y2) / 2.0)
    return (cx, float(y2))


def resolve_entry_sides(entry_direction: str) -> Tuple[int, int]:
    """Map a human-readable direction to (from_side, to_side) sign transitions.

    Uses standard image coordinates (origin at top-left, +x right, +y down)
    with the canonical line orientation:
      - Horizontal line: left -> right
      - Vertical line:   top  -> bottom
    """
    mapping = {
        "top_to_bottom": (-1, 1),
        "bottom_to_top": (1, -1),
        "left_to_right": (1, -1),
        "right_to_left": (-1, 1),
    }
    if entry_direction not in mapping:
        raise ValueError(
            f"Unsupported entry_direction '{entry_direction}'. "
            f"Expected one of {tuple(mapping.keys())}."
        )
    return mapping[entry_direction]


class LineCounter:
    """Counts entries and exits across a configurable virtual line segment."""

    def __init__(
        self,
        line_start: Point,
        line_end: Point,
        entry_transition: Tuple[int, int] = (-1, 1),
        anchor_mode: AnchorMode = "bottom_center",
        cooldown_frames: int = 15,
        max_lost_frames: int = 30,
        deadband_px: float = 0.5,
        segment_margin: float = 0.05,
    ) -> None:
        if line_start == line_end:
            raise ValueError("line_start and line_end must be distinct points.")
        if entry_transition not in ((-1, 1), (1, -1)):
            raise ValueError("entry_transition must be (-1, 1) or (1, -1).")
        if cooldown_frames < 0:
            raise ValueError("cooldown_frames must be non-negative.")
        if max_lost_frames < 1:
            raise ValueError("max_lost_frames must be at least 1.")

        self.line_start: Point = (float(line_start[0]), float(line_start[1]))
        self.line_end: Point = (float(line_end[0]), float(line_end[1]))
        self.entry_transition: Tuple[int, int] = entry_transition
        self.exit_transition: Tuple[int, int] = (
            entry_transition[1],
            entry_transition[0],
        )
        self.anchor_mode: AnchorMode = anchor_mode
        self.cooldown_frames: int = cooldown_frames
        self.max_lost_frames: int = max_lost_frames
        self.deadband_px: float = deadband_px
        self.segment_margin: float = segment_margin

        self.entered: int = 0
        self.exited: int = 0
        self.occupancy: int = 0
        self._frame_index: int = 0
        self._tracks: Dict[int, TrackState] = {}
        self.events: List[CountingEvent] = []

    def update_line(
        self,
        line_start: Point,
        line_end: Point,
        entry_transition: Optional[Tuple[int, int]] = None,
    ) -> None:
        """Update the virtual line geometry without resetting existing counters."""
        if line_start == line_end:
            raise ValueError("line_start and line_end must be distinct points.")
        self.line_start = (float(line_start[0]), float(line_start[1]))
        self.line_end = (float(line_end[0]), float(line_end[1]))
        if entry_transition is not None:
            if entry_transition not in ((-1, 1), (1, -1)):
                raise ValueError("entry_transition must be (-1, 1) or (1, -1).")
            self.entry_transition = entry_transition
            self.exit_transition = (entry_transition[1], entry_transition[0])

        # Re-evaluate side signs for active tracks against the moved line so
        # moving the line mid-stream does not create phantom crossings.
        for state in self._tracks.values():
            state.last_side = self._point_side(state.last_anchor)

    def reset(self) -> None:
        """Reset all counters, event history, and active track states."""
        self.entered = 0
        self.exited = 0
        self.occupancy = 0
        self._frame_index = 0
        self._tracks.clear()
        self.events.clear()

    def _line_length(self) -> float:
        dx = self.line_end[0] - self.line_start[0]
        dy = self.line_end[1] - self.line_start[1]
        return math.hypot(dx, dy)

    def _point_side(self, point: Point) -> int:
        """Return -1, +1, or 0 (within deadband) relative to the directed line."""
        x1, y1 = self.line_start
        x2, y2 = self.line_end
        px, py = point

        # 2D cross product of (line_end - line_start) and (point - line_start).
        cross = (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1)
        length = self._line_length()
        if length == 0.0:
            return 0

        perp_distance = abs(cross) / length
        if perp_distance <= self.deadband_px:
            return 0
        return 1 if cross > 0 else -1

    def _crosses_segment(self, p_prev: Point, p_curr: Point) -> bool:
        """Verify that movement p_prev -> p_curr intersects near the line segment."""
        x1, y1 = self.line_start
        x2, y2 = self.line_end
        x3, y3 = p_prev
        x4, y4 = p_curr

        denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4)
        if abs(denom) < 1e-9:
            return False

        # Parameter t along the counting line segment [0, 1]
        t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom
        return -self.segment_margin <= t <= 1.0 + self.segment_margin

    def update(
        self,
        detections: Sequence[TrackDetection],
        frame_index: Optional[int] = None,
    ) -> CountSummary:
        """Process one frame's tracked detections and update entry/exit counts."""
        if frame_index is None:
            self._frame_index += 1
            current_frame = self._frame_index
        else:
            current_frame = frame_index
            self._frame_index = frame_index

        new_events: List[CountingEvent] = []

        for det in detections:
            anchor = compute_anchor(det.bbox, self.anchor_mode)
            curr_side = self._point_side(anchor)

            state = self._tracks.get(det.track_id)
            if state is None:
                # First frame we see this track ID: record position without counting.
                self._tracks[det.track_id] = TrackState(
                    last_anchor=anchor,
                    last_side=curr_side,
                    last_seen_frame=current_frame,
                )
                continue

            prev_anchor = state.last_anchor
            prev_side = state.last_side

            # Only evaluate crossing when both previous and current sides are clear
            # (non-zero) and opposite, and the path intersects the virtual segment.
            if (
                prev_side != 0
                and curr_side != 0
                and prev_side != curr_side
                and self._crosses_segment(prev_anchor, anchor)
            ):
                frames_since_count = current_frame - state.last_counted_frame
                if frames_since_count >= self.cooldown_frames:
                    transition = (prev_side, curr_side)
                    if transition == self.entry_transition:
                        self.entered += 1
                        self.occupancy += 1
                        event = CountingEvent(
                            frame_index=current_frame,
                            track_id=det.track_id,
                            direction="entry",
                            anchor=anchor,
                        )
                        new_events.append(event)
                        self.events.append(event)
                        state.last_counted_frame = current_frame
                        state.last_counted_direction = "entry"
                    elif transition == self.exit_transition:
                        self.exited += 1
                        # Clamp occupancy so an early exit never makes it negative.
                        self.occupancy = max(0, self.occupancy - 1)
                        event = CountingEvent(
                            frame_index=current_frame,
                            track_id=det.track_id,
                            direction="exit",
                            anchor=anchor,
                        )
                        new_events.append(event)
                        self.events.append(event)
                        state.last_counted_frame = current_frame
                        state.last_counted_direction = "exit"

            state.last_anchor = anchor
            state.last_seen_frame = current_frame
            if curr_side != 0:
                state.last_side = curr_side

        self._prune_stale_tracks(current_frame)

        return CountSummary(
            entered=self.entered,
            exited=self.exited,
            occupancy=self.occupancy,
            active_tracks=len(detections),
            new_events=new_events,
        )

    def _prune_stale_tracks(self, current_frame: int) -> None:
        """Remove tracks lost longer than max_lost_frames while preserving short occlusions."""
        stale_ids = [
            track_id
            for track_id, state in self._tracks.items()
            if (current_frame - state.last_seen_frame) > self.max_lost_frames
        ]
        for track_id in stale_ids:
            del self._tracks[track_id]
