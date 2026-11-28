# Smart People Counter (Python + Streamlit)

A real-time computer vision application that detects and tracks people from a live webcam or uploaded video, counts directional entries and exits across a configurable virtual counting line, and visualizes live occupancy and traffic analytics in a Streamlit dashboard.

Its counting engine (`counter.py`), YOLO person detector (`detector.py`), ByteTrack wrapper (`tracker.py`), and stream processor (`video_processor.py`) are cleanly decoupled so you can also **import and reuse them directly in your own Python scripts or backend services**.

---

## Features

- **Real-Time & Recorded Video Support**: Works with a live webcam or `.mp4`, `.avi`, `.mov`, and `.mkv` video files.
- **Person-Only Detection**: Uses Ultralytics YOLO Nano (`yolo11n.pt` or `yolov8n.pt`) restricted to COCO class `0` (`person`).
- **Persistent Tracking IDs**: Integrates ByteTrack to maintain consistent IDs across frames.
- **Configurable Virtual Counting Line**: Supports horizontal, vertical, or custom diagonal lines with configurable entry direction.
- **Anti-Duplicate & Occlusion Handling**: Combines bottom-center (or center) bounding box anchors, 2D cross-product side checks, segment bounds verification, deadband filtering, per-ID cooldowns, and temporary track-loss retention.
- **CPU-Friendly Performance**: Frame resizing and frame skipping allow smooth execution on standard laptops without a dedicated GPU.

---

## Project Architecture

```text
smart-people-counter/
├── app.py                  # Streamlit dashboard, controls, KPIs & charts
├── config.py               # Centralized dataclasses & normalized line helpers
├── detector.py             # Safe YOLO Nano loader & person-only inference
├── tracker.py              # ByteTrack wrapper producing TrackDetection records
├── counter.py              # Pure-Python line-crossing & occupancy state machine
├── video_processor.py      # OpenCV stream loop, resizing, skipping, FPS & cleanup
├── utils.py                # Bounding box, tracking ID, line & HUD rendering
├── requirements.txt        # Python dependencies
├── README.md               # Project documentation
├── data/                   # Optional folder for local test videos
├── outputs/                # Optional folder for saved outputs
└── tests/
    └── test_counter.py     # Unit tests for entry, exit, cooldown, occlusion & occupancy
```

---

## Installation

### Windows (PowerShell)
```powershell
cd smart-people-counter
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
```

### macOS / Linux
```bash
cd smart-people-counter
python3 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt
```

---

## How to Run the Dashboard

```bash
streamlit run app.py
```

Open `http://localhost:8501` in your browser. On first run, Ultralytics downloads `yolo11n.pt` (~6 MB) automatically if not cached locally.

---

## Using This Repo in Your Own Code

### Option A: Use `LineCounter` with Any Detector/Tracker

`counter.py` uses only the Python standard library—you can drop it into any project:

```python
from counter import LineCounter, TrackDetection, resolve_entry_sides

counter = LineCounter(
    line_start=(40.0, 250.0),
    line_end=(600.0, 250.0),
    entry_transition=resolve_entry_sides("top_to_bottom"),
    anchor_mode="bottom_center",
    cooldown_frames=15,
    max_lost_frames=30,
)

# Frame 1
counter.update(
    [TrackDetection(track_id=1, bbox=(280, 140, 320, 230), confidence=0.91)],
    frame_index=1,
)

# Frame 2 (person crosses line downward)
summary = counter.update(
    [TrackDetection(track_id=1, bbox=(280, 175, 320, 265), confidence=0.93)],
    frame_index=2,
)

print(summary.entered, summary.exited, summary.occupancy)
```

### Option B: Use `VideoProcessor` in a Custom Script or API

```python
from config import AppConfig, DetectionConfig, LineConfig, VideoConfig
from video_processor import VideoProcessor

cfg = AppConfig(
    detection=DetectionConfig(model_path="yolo11n.pt", confidence_threshold=0.40),
    line=LineConfig(
        orientation="horizontal",
        start_norm=(0.05, 0.55),
        end_norm=(0.95, 0.55),
        entry_direction="top_to_bottom",
    ),
    video=VideoConfig(resize_width=720, frame_skip=1),
)

processor = VideoProcessor(cfg)

for result in processor.process_stream("data/sample.mp4", is_webcam=False):
    print(
        f"Frame {result.frame_index} | "
        f"IN={result.summary.entered} OUT={result.summary.exited} "
        f"OCC={result.summary.occupancy} FPS={result.fps:.1f}"
    )
```

### Option C: Use `PersonDetector` + `PersonTracker` Directly

```python
import cv2
from config import DetectionConfig
from detector import PersonDetector
from tracker import PersonTracker

detector = PersonDetector(DetectionConfig(model_path="yolo11n.pt", confidence_threshold=0.40))
tracker = PersonTracker(detector)

cap = cv2.VideoCapture(0)
try:
    while cap.isOpened():
        ok, frame = cap.read()
        if not ok:
            break
        tracks = tracker.update(frame)
        for t in tracks:
            print(t.track_id, t.bbox, t.confidence)
finally:
    cap.release()
```

---

## How the Counting Algorithm Works

1. **Anchor Extraction**: Extracts the **bottom-center** point `((x1 + x2) / 2, y2)` (or center point) of each person bounding box to minimize perspective distortion on angled cameras.
2. **Signed Side Calculation**: Evaluates the 2D cross product between `(line_end - line_start)` and `(anchor - line_start)` to determine which side (`-1` or `+1`) the person is on, ignoring points inside `deadband_px`.
3. **Line-Segment Intersection Check**: Confirms the crossing path intersects the configured line segment `[0, 1]` (plus `segment_margin`), preventing people walking outside a doorway line from being counted.
4. **Anti-Duplicate & Occlusion Handling**: Enforces `cooldown_frames` per track ID and preserves track state for `max_lost_frames` across brief missed detections.
5. **Safe Occupancy Calculation**: Increments `occupancy` on entry and clamps exits via `max(0, occupancy - 1)` so occupancy never goes negative.

---

## Running Unit Tests

```bash
pytest -v
# or using Python's built-in unittest:
python -m unittest discover -s tests -v
```

---

## Limitations & Future Improvements

- **Occlusions & Crowds**: Dense crowd overlap can cause ByteTrack to reassign IDs if occluded longer than `max_lost_frames`.
- **Single-Line Counting**: Currently tracks one virtual line at a time; future additions can extend `counter.py` to multi-line or polygon ROI zones and CSV/video export to `outputs/`.
