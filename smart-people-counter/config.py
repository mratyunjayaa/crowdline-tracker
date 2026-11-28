"""Centralized configuration for the Smart People Counter application."""

from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal, Tuple

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
OUTPUTS_DIR = BASE_DIR / "outputs"

AnchorType = Literal["bottom_center", "center"]
OrientationType = Literal["horizontal", "vertical", "custom"]
EntryDirectionType = Literal[
    "top_to_bottom",
    "bottom_to_top",
    "left_to_right",
    "right_to_left",
]


@dataclass
class DetectionConfig:
    """Settings for YOLO person detection and ByteTrack tracking."""

    model_path: str = "yolo11n.pt"
    tracker_config: str = "bytetrack.yaml"
    confidence_threshold: float = 0.40
    iou_threshold: float = 0.45
    person_class_id: int = 0  # COCO class ID 0 == "person"
    device: str = "cpu"
    imgsz: int = 640


@dataclass
class LineConfig:
    """Normalized virtual counting line configuration (values in [0.0, 1.0])."""

    orientation: OrientationType = "horizontal"
    start_norm: Tuple[float, float] = (0.05, 0.55)
    end_norm: Tuple[float, float] = (0.95, 0.55)
    entry_direction: EntryDirectionType = "top_to_bottom"
    anchor_point: AnchorType = "bottom_center"
    line_thickness: int = 3


@dataclass
class CounterConfig:
    """Parameters governing line-crossing logic and anti-duplicate behavior."""

    cooldown_frames: int = 15
    max_lost_frames: int = 30
    deadband_px: float = 1.0
    segment_margin: float = 0.05


@dataclass
class VideoConfig:
    """Video input and CPU performance optimization settings."""

    camera_index: int = 0
    resize_width: int = 720
    frame_skip: int = 1  # 1 = process every frame, 2 = process every 2nd frame
    max_display_fps: int = 30


@dataclass
class AppConfig:
    """Top-level configuration container."""

    detection: DetectionConfig = field(default_factory=DetectionConfig)
    line: LineConfig = field(default_factory=LineConfig)
    counter: CounterConfig = field(default_factory=CounterConfig)
    video: VideoConfig = field(default_factory=VideoConfig)


def build_line_points(
    frame_width: int,
    frame_height: int,
    line_cfg: LineConfig,
) -> Tuple[Tuple[float, float], Tuple[float, float]]:
    """Convert normalized [0..1] line coordinates into pixel coordinates."""
    x1 = max(0.0, min(float(frame_width), line_cfg.start_norm[0] * frame_width))
    y1 = max(0.0, min(float(frame_height), line_cfg.start_norm[1] * frame_height))
    x2 = max(0.0, min(float(frame_width), line_cfg.end_norm[0] * frame_width))
    y2 = max(0.0, min(float(frame_height), line_cfg.end_norm[1] * frame_height))
    return (x1, y1), (x2, y2)


def ensure_directories() -> None:
    """Create data and outputs directories if they do not exist."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    OUTPUTS_DIR.mkdir(parents=True, exist_ok=True)
