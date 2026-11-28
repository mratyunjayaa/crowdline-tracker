# Smart People Counter

A modular, CPU-friendly **people detection, tracking, and directional line-crossing counter** built with **Python 3.11+**, **Ultralytics YOLO Nano**, **ByteTrack**, **OpenCV**, and **Streamlit**—plus an interactive **React + TypeScript** browser demo.

Use it either as a **ready-to-run dashboard** for webcams and video files, or **import its decoupled tracking & line-counting modules directly into your own Python or TypeScript applications**.

---

## Table of Contents

- [Features](#features)
- [Project Structure](#project-structure)
- [Quick Start (Python + Streamlit App)](#quick-start-python--streamlit-app)
- [Use This Repo in Your Code](#use-this-repo-in-your-code)
  - [1. Standalone Line Counting (Bring Your Own Detector/Tracker)](#1-standalone-line-counting-bring-your-own-detectortracker)
  - [2. Headless OpenCV + YOLO + ByteTrack Pipeline](#2-headless-opencv--yolo--bytetrack-pipeline)
  - [3. Streaming Frame Generator (`VideoProcessor`)](#3-streaming-frame-generator-videoprocessor)
  - [4. TypeScript / Node.js / Web Integration](#4-typescript--nodejs--web-integration)
- [Configuration Reference](#configuration-reference)
- [How the Counting Algorithm Works](#how-the-counting-algorithm-works)
- [Interactive Web Demo](#interactive-web-demo)
- [Running Tests](#running-tests)
- [Limitations & Tips](#limitations--tips)

---

## Features

- **Person-Only Detection**: Runs Ultralytics YOLO Nano (`yolo11n.pt` / `yolov8n.pt`) filtered strictly to COCO class `0` (`person`).
- **Persistent Multi-Object Tracking**: Integrates ByteTrack (`bytetrack.yaml`) to preserve tracking IDs across frames.
- **Zero-Dependency Counting Engine**: `counter.py` (and `src/counter/lineCounter.ts`) uses pure geometry with no UI or framework coupling—easy to drop into any codebase.
- **Configurable Virtual Line**: Supports horizontal, vertical, or custom diagonal lines with configurable entry direction (`top_to_bottom`, `bottom_to_top`, `left_to_right`, `right_to_left`).
- **Anti-Duplicate & Occlusion Handling**: Combines bottom-center anchors, perpendicular deadband filtering, line-segment bounds checks, per-ID cooldowns, and temporary track-loss retention.
- **Safe Occupancy Clamping**: Occupancy never drops below `0`, even if an exit is observed before any entry.
- **CPU-Optimized**: Supports frame resizing, frame skipping, and standard laptop CPU inference without requiring a GPU.

---

## Project Structure

```text
.
├── smart-people-counter/         # Complete Python + Streamlit application
│   ├── app.py                    # Streamlit dashboard, controls, KPIs & charts
│   ├── config.py                 # Dataclasses for detection, line, counter & video
│   ├── counter.py                # Pure-Python virtual line-crossing state machine
│   ├── detector.py               # Safe YOLO Nano loader & person-only inference
│   ├── tracker.py                # ByteTrack wrapper returning TrackDetection objects
│   ├── video_processor.py        # OpenCV stream loop, resizing, skipping & cleanup
│   ├── utils.py                  # OpenCV drawing helpers (boxes, IDs, line, HUD)
│   ├── requirements.txt          # Python dependencies
│   ├── data/                     # Local test videos
│   ├── outputs/                  # Optional exports/snapshots
│   └── tests/
│       └── test_counter.py       # Python unit tests (10 test cases)
├── src/                          # Interactive React + TypeScript web demo
│   ├── counter/
│   │   ├── lineCounter.ts        # 1:1 TypeScript port of counter.py
│   │   └── lineCounter.test.ts   # Node test suite (4 test cases)
│   ├── components/               # Dashboard sidebar & analytics charts
│   └── demo/                     # Pedestrian simulator & canvas renderer
├── package.json
└── README.md
```

---

## Quick Start (Python + Streamlit App)

### 1. Clone the Repository
```bash
git clone https://github.com/<your-username>/smart-people-counter.git
cd smart-people-counter/smart-people-counter
```

### 2. Create a Virtual Environment & Install Dependencies

**Windows (PowerShell):**
```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
```

**macOS / Linux:**
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt
```

### 3. Launch the Dashboard
```bash
streamlit run app.py
```
Open `http://localhost:8501` in your browser, choose **Webcam** or **Upload Video**, adjust the virtual line, and click **Start**.

> On first run, Ultralytics automatically downloads `yolo11n.pt` (~6 MB) if not already cached locally.

---

## Use This Repo in Your Code

All core components inside `smart-people-counter/` are decoupled so you can reuse only the pieces you need.

> **Import Tip:** Add `smart-people-counter/` to your `PYTHONPATH` (or copy `counter.py`, `detector.py`, `tracker.py`, `config.py` into your project package).

### 1. Standalone Line Counting (Bring Your Own Detector/Tracker)

`counter.py` has **zero external dependencies** (pure Python stdlib). Pair it with any detector/tracker (YOLO, DeepSORT, MediaPipe, RT-DETR, etc.):

```python
from counter import LineCounter, TrackDetection, resolve_entry_sides

# Define a horizontal counting line at y=250 across a 640px-wide frame
counter = LineCounter(
    line_start=(40.0, 250.0),
    line_end=(600.0, 250.0),
    entry_transition=resolve_entry_sides("top_to_bottom"),
    anchor_mode="bottom_center",
    cooldown_frames=15,
    max_lost_frames=30,
)

# Pass tracked bounding boxes (x1, y1, x2, y2) per frame
frame_1_tracks = [
    TrackDetection(track_id=1, bbox=(280, 140, 320, 230), confidence=0.91),
]
counter.update(frame_1_tracks, frame_index=1)

frame_2_tracks = [
    TrackDetection(track_id=1, bbox=(280, 175, 320, 265), confidence=0.93),
]
summary = counter.update(frame_2_tracks, frame_index=2)

print(f"Entered: {summary.entered}, Exited: {summary.exited}, Occupancy: {summary.occupancy}")
for event in summary.new_events:
    print(f"Crossing event -> ID {event.track_id}: {event.direction} at frame {event.frame_index}")
```

### 2. Headless OpenCV + YOLO + ByteTrack Pipeline

Run detection, tracking, counting, and OpenCV annotation in your own CLI script, RTSP camera worker, or edge device without Streamlit:

```python
import cv2
from config import DetectionConfig
from counter import LineCounter, resolve_entry_sides
from detector import PersonDetector
from tracker import PersonTracker
from utils import draw_counting_line, draw_detections, resize_frame_keep_aspect

detector = PersonDetector(DetectionConfig(model_path="yolo11n.pt", confidence_threshold=0.40))
tracker = PersonTracker(detector)
counter = LineCounter(
    line_start=(30.0, 260.0),
    line_end=(690.0, 260.0),
    entry_transition=resolve_entry_sides("top_to_bottom"),
)

cap = cv2.VideoCapture("data/sample.mp4")  # or 0 for webcam
frame_idx = 0

try:
    while cap.isOpened():
        ok, frame = cap.read()
        if not ok:
            break

        frame_idx += 1
        frame = resize_frame_keep_aspect(frame, target_width=720)
        detections = tracker.update(frame)
        summary = counter.update(detections, frame_index=frame_idx)

        draw_counting_line(frame, counter.line_start, counter.line_end, "top_to_bottom")
        draw_detections(frame, detections)
        cv2.imshow("People Counter", frame)

        if cv2.waitKey(1) & 0xFF == ord("q"):
            break
finally:
    cap.release()
    cv2.destroyAllWindows()
```

### 3. Streaming Frame Generator (`VideoProcessor`)

Integrate the full pipeline into a **FastAPI**, **Flask**, or background worker using `VideoProcessor.process_stream()`:

```python
from config import AppConfig, DetectionConfig, LineConfig, VideoConfig
from video_processor import VideoProcessor

cfg = AppConfig(
    detection=DetectionConfig(model_path="yolo11n.pt", confidence_threshold=0.45),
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
    # result.frame_rgb -> annotated NumPy RGB image
    # result.summary   -> CountSummary(entered, exited, occupancy, active_tracks, new_events)
    # result.fps       -> smoothed processing FPS
    if result.summary.new_events:
        print(
            f"Frame {result.frame_index} | "
            f"IN={result.summary.entered} OUT={result.summary.exited} "
            f"OCC={result.summary.occupancy}"
        )
```

### 4. TypeScript / Node.js / Web Integration

If you are building a browser or Node.js app (for example, paired with TensorFlow.js, ONNX Runtime Web, or WebRTC), copy `src/counter/lineCounter.ts` directly:

```ts
import { LineCounter, resolveEntrySides } from './src/counter/lineCounter';

const counter = new LineCounter({
  lineStart: [40, 240],
  lineEnd: [680, 240],
  entryTransition: resolveEntrySides('top_to_bottom'),
  anchorMode: 'bottom_center',
  cooldownFrames: 15,
});

counter.update([{ trackId: 4, bbox: [300, 120, 340, 220], confidence: 0.9 }], 1);
const summary = counter.update(
  [{ trackId: 4, bbox: [300, 160, 340, 260], confidence: 0.92 }],
  2,
);

console.log(summary.entered, summary.exited, summary.occupancy);
```

---

## Configuration Reference

All defaults live in `smart-people-counter/config.py`:

| Config Class | Field | Default | Description |
| :--- | :--- | :--- | :--- |
| `DetectionConfig` | `model_path` | `"yolo11n.pt"` | Ultralytics model weights (`yolo11n.pt` or `yolov8n.pt`) |
| `DetectionConfig` | `confidence_threshold` | `0.40` | Minimum person detection confidence |
| `DetectionConfig` | `device` | `"cpu"` | Inference device (`"cpu"` or `"cuda:0"`) |
| `LineConfig` | `start_norm` / `end_norm` | `(0.05, 0.55)` -> `(0.95, 0.55)` | Normalized `[0..1]` virtual line endpoints |
| `LineConfig` | `entry_direction` | `"top_to_bottom"` | `"top_to_bottom"`, `"bottom_to_top"`, `"left_to_right"`, `"right_to_left"` |
| `LineConfig` | `anchor_point` | `"bottom_center"` | `"bottom_center"` (feet) or `"center"` |
| `CounterConfig` | `cooldown_frames` | `15` | Minimum frames before same track ID can re-trigger |
| `CounterConfig` | `max_lost_frames` | `30` | Frames to retain track history across brief occlusions |
| `CounterConfig` | `deadband_px` | `1.0` | Perpendicular buffer around line to ignore detector jitter |
| `VideoConfig` | `resize_width` | `720` | Resize frame width before inference for higher CPU FPS |
| `VideoConfig` | `frame_skip` | `1` | Process every `N`th frame (`1` = every frame) |

---

## How the Counting Algorithm Works

1. **Anchor Extraction**: Extracts the bottom-center point `((x1 + x2) / 2, y2)` (or box center) for each tracked person. Using bottom-center anchors reduces perspective drift when cameras are mounted above eye level.
2. **Signed Side Evaluation**: Computes the 2D cross product `(x2 - x1)*(py - y1) - (y2 - y1)*(px - x1)` to classify which side (`-1` or `+1`) the person is on, ignoring points inside `deadband_px`.
3. **Line-Segment Intersection**: Confirms the trajectory from `prev_anchor` to `curr_anchor` intersects within the configured line segment `[0, 1]` (plus `segment_margin`), so people walking past a doorway line are not counted.
4. **Cooldown & Occlusion Recovery**: Enforces `cooldown_frames` per track ID to prevent double-counting on line hesitation, and preserves track history for `max_lost_frames` so short occlusions do not drop crossings.
5. **Non-Negative Occupancy**: Increments `occupancy` on entry and clamps exits via `max(0, occupancy - 1)`.

---

## Interactive Web Demo

This repository also includes a browser-based interactive simulator and analytics UI (`src/`) powered by `src/counter/lineCounter.ts`:

```bash
npm install
npm run dev
```

Open `http://localhost:3000` to test horizontal, vertical, and diagonal virtual lines, spawn entrants/exiters/loiterers, and inspect real-time occupancy charts without needing camera hardware.

---

## Running Tests

**Python Unit Tests (`smart-people-counter/tests/test_counter.py`):**
```bash
cd smart-people-counter
pytest -v
# or without pytest:
python -m unittest discover -s tests -v
```

**TypeScript Unit Tests (`src/counter/lineCounter.test.ts`):**
```bash
npx tsx --test src/counter/lineCounter.test.ts
```

---

## Limitations & Tips

- **Crowded Occlusions**: Heavy overlap in dense crowds can cause ByteTrack to swap IDs if a person remains occluded longer than `max_lost_frames`.
- **Camera Placement**: Mount cameras at a 30°–60° downward angle and place the virtual line across unobstructed floor space using `bottom_center` anchor mode for highest accuracy.
- **CPU Speed Tuning**: Lower `resize_width` (e.g., `480` or `640`) or set `frame_skip=2` if running on older laptops.

---

## Contributing

Contributions, bug reports, and feature PRs are welcome! Please run both the Python and TypeScript test suites before submitting changes.
