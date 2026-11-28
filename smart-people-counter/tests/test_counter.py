"""Unit tests for the Smart People Counter line-crossing logic."""

import sys
import unittest
from pathlib import Path

# Allow running tests directly from project root or tests/ folder.
PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from counter import LineCounter, TrackDetection, resolve_entry_sides  # noqa: E402


def make_bbox_from_foot(cx: float, foot_y: float, width: float = 40.0, height: float = 100.0):
    """Helper to build (x1, y1, x2, y2) given a bottom-center anchor point."""
    half_w = width / 2.0
    return (cx - half_w, foot_y - height, cx + half_w, foot_y)


class TestLineCounter(unittest.TestCase):
    """Verifies entry, exit, anti-duplicate, multi-person, and occupancy logic."""

    def setUp(self) -> None:
        # Horizontal line across y = 200 (x from 0 to 600), entry = top -> bottom.
        self.counter = LineCounter(
            line_start=(0.0, 200.0),
            line_end=(600.0, 200.0),
            entry_transition=resolve_entry_sides("top_to_bottom"),
            cooldown_frames=10,
            max_lost_frames=15,
        )

    def test_entry_counting(self) -> None:
        """Moving across the line in the entry direction increments entered and occupancy."""
        self.counter.update([TrackDetection(1, make_bbox_from_foot(300, 170))], frame_index=1)
        summary = self.counter.update(
            [TrackDetection(1, make_bbox_from_foot(300, 230))], frame_index=2
        )

        self.assertEqual(summary.entered, 1)
        self.assertEqual(summary.exited, 0)
        self.assertEqual(summary.occupancy, 1)
        self.assertEqual(len(summary.new_events), 1)
        self.assertEqual(summary.new_events[0].direction, "entry")

    def test_exit_counting(self) -> None:
        """Moving across the line in the exit direction increments exited and updates occupancy."""
        # Person 1 enters first so occupancy reaches 1
        self.counter.update([TrackDetection(1, make_bbox_from_foot(200, 160))], frame_index=1)
        self.counter.update([TrackDetection(1, make_bbox_from_foot(200, 240))], frame_index=2)

        # Person 2 exits (bottom -> top)
        self.counter.update([TrackDetection(2, make_bbox_from_foot(400, 240))], frame_index=3)
        summary = self.counter.update(
            [TrackDetection(2, make_bbox_from_foot(400, 160))], frame_index=4
        )

        self.assertEqual(summary.entered, 1)
        self.assertEqual(summary.exited, 1)
        self.assertEqual(summary.occupancy, 0)
        self.assertEqual(summary.new_events[0].direction, "exit")

    def test_no_counting_when_not_crossing(self) -> None:
        """Moving parallel to or only on one side of the line must not count."""
        positions = [120, 150, 180, 195, 170, 140]
        for idx, y_pos in enumerate(positions, start=1):
            summary = self.counter.update(
                [TrackDetection(10, make_bbox_from_foot(250 + idx * 10, y_pos))],
                frame_index=idx,
            )

        self.assertEqual(summary.entered, 0)
        self.assertEqual(summary.exited, 0)
        self.assertEqual(summary.occupancy, 0)

    def test_no_counting_outside_line_segment(self) -> None:
        """Crossing beyond the horizontal span of a doorway line must not count."""
        doorway_counter = LineCounter(
            line_start=(200.0, 200.0),
            line_end=(400.0, 200.0),
            entry_transition=(-1, 1),
        )
        # Person walks past the doorway at x = 500
        doorway_counter.update([TrackDetection(5, make_bbox_from_foot(500, 160))], frame_index=1)
        summary = doorway_counter.update(
            [TrackDetection(5, make_bbox_from_foot(500, 240))], frame_index=2
        )

        self.assertEqual(summary.entered, 0)
        self.assertEqual(summary.exited, 0)

    def test_no_duplicate_counting_and_cooldown(self) -> None:
        """Lingering or jittering around the line within cooldown must only count once."""
        # Genuine entry on frame 2
        self.counter.update([TrackDetection(7, make_bbox_from_foot(300, 180))], frame_index=1)
        self.counter.update([TrackDetection(7, make_bbox_from_foot(300, 215))], frame_index=2)

        # Jitter back and forth across y = 200 during frames 3..6 (within cooldown=10)
        for frame_idx, y_pos in [(3, 195), (4, 210), (5, 196), (6, 220)]:
            self.counter.update([TrackDetection(7, make_bbox_from_foot(300, y_pos))], frame_index=frame_idx)

        self.assertEqual(self.counter.entered, 1)
        self.assertEqual(self.counter.exited, 0)
        self.assertEqual(self.counter.occupancy, 1)

    def test_same_id_re_crossing_after_cooldown(self) -> None:
        """If the same person returns and crosses back after cooldown, count the exit."""
        # Enter on frame 2
        self.counter.update([TrackDetection(3, make_bbox_from_foot(300, 170))], frame_index=1)
        self.counter.update([TrackDetection(3, make_bbox_from_foot(300, 230))], frame_index=2)

        # Walk around inside until frame 15, then exit on frame 16 (cooldown=10 elapsed)
        self.counter.update([TrackDetection(3, make_bbox_from_foot(300, 260))], frame_index=15)
        summary = self.counter.update(
            [TrackDetection(3, make_bbox_from_foot(300, 170))], frame_index=16
        )

        self.assertEqual(summary.entered, 1)
        self.assertEqual(summary.exited, 1)
        self.assertEqual(summary.occupancy, 0)

    def test_temporary_tracking_loss_recovery(self) -> None:
        """Brief missed detections (< max_lost_frames) should preserve crossing continuity."""
        # Seen above the line on frame 1
        self.counter.update([TrackDetection(9, make_bbox_from_foot(300, 180))], frame_index=1)
        # Temporarily lost on frames 2..5
        for f in range(2, 6):
            self.counter.update([], frame_index=f)
        # Re-acquired below the line on frame 6
        summary = self.counter.update(
            [TrackDetection(9, make_bbox_from_foot(300, 225))], frame_index=6
        )

        self.assertEqual(summary.entered, 1)
        self.assertEqual(summary.occupancy, 1)

    def test_multiple_people_crossing_simultaneously(self) -> None:
        """Multiple distinct track IDs crossing in different directions on the same frame."""
        # Seed initial occupancy = 1
        self.counter.update(
            [
                TrackDetection(1, make_bbox_from_foot(100, 170)),
                TrackDetection(2, make_bbox_from_foot(250, 170)),
                TrackDetection(3, make_bbox_from_foot(450, 230)),
            ],
            frame_index=1,
        )
        # Frame 2: ID 1 enters, ID 2 enters, ID 3 exits
        summary = self.counter.update(
            [
                TrackDetection(1, make_bbox_from_foot(100, 230)),
                TrackDetection(2, make_bbox_from_foot(250, 230)),
                TrackDetection(3, make_bbox_from_foot(450, 170)),
            ],
            frame_index=2,
        )

        self.assertEqual(summary.entered, 2)
        self.assertEqual(summary.exited, 1)
        self.assertEqual(summary.occupancy, 1)

    def test_occupancy_never_negative_and_reset(self) -> None:
        """Occupancy must clamp at 0 on early exits, and reset() clears everything."""
        # Person exits before any entry is recorded
        self.counter.update([TrackDetection(20, make_bbox_from_foot(300, 240))], frame_index=1)
        self.counter.update([TrackDetection(20, make_bbox_from_foot(300, 160))], frame_index=2)
        self.assertEqual(self.counter.exited, 1)
        self.assertEqual(self.counter.occupancy, 0)

        # Subsequent entry still increases occupancy cleanly to 1
        self.counter.update([TrackDetection(21, make_bbox_from_foot(320, 160))], frame_index=3)
        self.counter.update([TrackDetection(21, make_bbox_from_foot(320, 240))], frame_index=4)
        self.assertEqual(self.counter.entered, 1)
        self.assertEqual(self.counter.occupancy, 1)

        # Reset clears all state
        self.counter.reset()
        self.assertEqual(self.counter.entered, 0)
        self.assertEqual(self.counter.exited, 0)
        self.assertEqual(self.counter.occupancy, 0)
        self.assertEqual(len(self.counter.events), 0)

    def test_vertical_line_left_to_right(self) -> None:
        """Verify vertical line orientation with left-to-right configured as entry."""
        v_counter = LineCounter(
            line_start=(300.0, 0.0),
            line_end=(300.0, 480.0),
            entry_transition=resolve_entry_sides("left_to_right"),
        )
        v_counter.update([TrackDetection(1, make_bbox_from_foot(260, 300))], frame_index=1)
        summary = v_counter.update(
            [TrackDetection(1, make_bbox_from_foot(340, 300))], frame_index=2
        )

        self.assertEqual(summary.entered, 1)
        self.assertEqual(summary.exited, 0)
        self.assertEqual(summary.occupancy, 1)


if __name__ == "__main__":
    unittest.main()
