"""Streamlit dashboard for the Smart People Counter application."""

from __future__ import annotations

import tempfile
from pathlib import Path
from typing import Dict, List

import streamlit as st

from config import (
    AppConfig,
    CounterConfig,
    DetectionConfig,
    LineConfig,
    VideoConfig,
    ensure_directories,
)
from detector import ModelLoadError, PersonDetector
from video_processor import VideoProcessor, VideoStreamError


st.set_page_config(
    page_title="Smart People Counter",
    page_icon="🚶",
    layout="wide",
)


@st.cache_resource(show_spinner="Loading YOLO Nano person detector...")
def load_shared_detector(model_path: str, confidence: float) -> PersonDetector:
    """Cache the loaded YOLO model across Streamlit reruns."""
    return PersonDetector(
        DetectionConfig(model_path=model_path, confidence_threshold=confidence)
    )


def init_session_state() -> None:
    """Initialize persistent UI state keys."""
    defaults = {
        "running": False,
        "entered": 0,
        "exited": 0,
        "occupancy": 0,
        "fps": 0.0,
        "avg_conf": 0.0,
        "history": [],
        "recent_events": [],
        "temp_video_path": None,
        "reset_requested": False,
    }
    for key, val in defaults.items():
        if key not in st.session_state:
            st.session_state[key] = val


def cleanup_temp_video() -> None:
    """Remove previously uploaded temporary video file from disk."""
    temp_path = st.session_state.get("temp_video_path")
    if temp_path:
        try:
            Path(temp_path).unlink(missing_ok=True)
        except OSError:
            pass
        st.session_state["temp_video_path"] = None


def reset_dashboard_stats() -> None:
    """Clear all counters, chart history, and event logs."""
    st.session_state["entered"] = 0
    st.session_state["exited"] = 0
    st.session_state["occupancy"] = 0
    st.session_state["fps"] = 0.0
    st.session_state["avg_conf"] = 0.0
    st.session_state["history"] = []
    st.session_state["recent_events"] = []
    st.session_state["reset_requested"] = True


def build_sidebar_config() -> tuple[AppConfig, str, int, object]:
    """Render sidebar controls and return the assembled AppConfig + source selection."""
    st.sidebar.title("Configuration")

    st.sidebar.subheader("1. Video Source")
    source_type = st.sidebar.radio(
        "Input Mode",
        options=["Upload Video", "Webcam"],
        horizontal=True,
    )

    camera_index = 0
    uploaded_file = None
    if source_type == "Webcam":
        camera_index = int(
            st.sidebar.number_input("Camera Index", min_value=0, max_value=10, value=0, step=1)
        )
    else:
        uploaded_file = st.sidebar.file_uploader(
            "Choose a video file",
            type=["mp4", "avi", "mov", "mkv"],
        )

    st.sidebar.subheader("2. Detection & Performance")
    model_path = st.sidebar.selectbox(
        "YOLO Nano Model",
        options=["yolo11n.pt", "yolov8n.pt"],
        index=0,
        help="Lightweight pretrained models suitable for laptop CPUs.",
    )
    confidence = st.sidebar.slider(
        "Detection Confidence", min_value=0.15, max_value=0.90, value=0.40, step=0.05
    )
    resize_width = st.sidebar.slider(
        "Processing Width (px)",
        min_value=320,
        max_value=1280,
        value=720,
        step=80,
        help="Lower values improve FPS on CPU.",
    )
    frame_skip = st.sidebar.slider(
        "Process Every Nth Frame",
        min_value=1,
        max_value=5,
        value=1,
        step=1,
        help="Increase to skip frames and boost CPU throughput.",
    )

    st.sidebar.subheader("3. Virtual Counting Line")
    orientation = st.sidebar.selectbox(
        "Line Orientation",
        options=["horizontal", "vertical", "custom"],
        index=0,
    )

    if orientation == "horizontal":
        line_y = st.sidebar.slider("Line Y Position (%)", 10, 90, 55, 1) / 100.0
        span_x1, span_x2 = st.sidebar.slider(
            "Horizontal Span (%)", 0, 100, (5, 95), 1
        )
        start_norm = (span_x1 / 100.0, line_y)
        end_norm = (span_x2 / 100.0, line_y)
        entry_direction = st.sidebar.selectbox(
            "Entry Direction",
            options=["top_to_bottom", "bottom_to_top"],
            index=0,
        )
    elif orientation == "vertical":
        line_x = st.sidebar.slider("Line X Position (%)", 10, 90, 50, 1) / 100.0
        span_y1, span_y2 = st.sidebar.slider(
            "Vertical Span (%)", 0, 100, (5, 95), 1
        )
        start_norm = (line_x, span_y1 / 100.0)
        end_norm = (line_x, span_y2 / 100.0)
        entry_direction = st.sidebar.selectbox(
            "Entry Direction",
            options=["left_to_right", "right_to_left"],
            index=0,
        )
    else:
        col_a, col_b = st.sidebar.columns(2)
        x1 = col_a.slider("Start X (%)", 0, 100, 10, 1) / 100.0
        y1 = col_b.slider("Start Y (%)", 0, 100, 60, 1) / 100.0
        x2 = col_a.slider("End X (%)", 0, 100, 90, 1) / 100.0
        y2 = col_b.slider("End Y (%)", 0, 100, 40, 1) / 100.0
        start_norm = (x1, y1)
        end_norm = (x2, y2)
        entry_direction = st.sidebar.selectbox(
            "Entry Direction",
            options=["top_to_bottom", "bottom_to_top", "left_to_right", "right_to_left"],
            index=0,
        )

    anchor_point = st.sidebar.radio(
        "Tracking Anchor Point",
        options=["bottom_center", "center"],
        horizontal=True,
    )
    cooldown_frames = st.sidebar.slider(
        "Crossing Cooldown (frames)", min_value=5, max_value=45, value=15, step=1
    )

    cfg = AppConfig(
        detection=DetectionConfig(
            model_path=model_path,
            confidence_threshold=confidence,
        ),
        line=LineConfig(
            orientation=orientation,
            start_norm=start_norm,
            end_norm=end_norm,
            entry_direction=entry_direction,
            anchor_point=anchor_point,
        ),
        counter=CounterConfig(cooldown_frames=cooldown_frames),
        video=VideoConfig(
            camera_index=camera_index,
            resize_width=resize_width,
            frame_skip=frame_skip,
        ),
    )
    return cfg, source_type, camera_index, uploaded_file


def render_analytics(
    chart_placeholder, bar_placeholder, log_placeholder
) -> None:
    """Render live entry/exit timeline, summary comparison, and recent events."""
    history: List[Dict[str, int]] = st.session_state["history"]
    if history:
        chart_data = {
            "Entered": [item["entered"] for item in history],
            "Exited": [item["exited"] for item in history],
            "Occupancy": [item["occupancy"] for item in history],
        }
        chart_placeholder.line_chart(chart_data, height=240)
    else:
        chart_placeholder.info("Start processing a stream to view entry/exit trends.")

    bar_placeholder.bar_chart(
        {
            "Entered": [st.session_state["entered"]],
            "Exited": [st.session_state["exited"]],
            "Occupancy": [st.session_state["occupancy"]],
        },
        height=240,
    )

    events = st.session_state["recent_events"]
    if events:
        log_placeholder.dataframe(events[-10:][::-1], use_container_width=True, hide_index=True)
    else:
        log_placeholder.caption("No line crossings recorded yet.")


def main() -> None:
    ensure_directories()
    init_session_state()

    st.title("Smart People Counter")
    st.caption(
        "Real-time person detection and directional line-crossing counter powered by "
        "YOLO Nano, ByteTrack, and OpenCV."
    )

    cfg, source_type, camera_index, uploaded_file = build_sidebar_config()

    # Action bar: Start, Stop, Reset
    btn_col1, btn_col2, btn_col3, _ = st.columns([1, 1, 1, 3])
    if btn_col1.button("Start", type="primary", use_container_width=True):
        st.session_state["running"] = True
    if btn_col2.button("Stop", use_container_width=True):
        st.session_state["running"] = False
    if btn_col3.button("Reset Counters", use_container_width=True):
        reset_dashboard_stats()

    # Top KPI cards
    kpi1, kpi2, kpi3, kpi4 = st.columns(4)
    kpi_in = kpi1.empty()
    kpi_out = kpi2.empty()
    kpi_occ = kpi3.empty()
    kpi_fps = kpi4.empty()

    def update_kpis() -> None:
        kpi_in.metric("Total Entered", st.session_state["entered"])
        kpi_out.metric("Total Exited", st.session_state["exited"])
        kpi_occ.metric("Current Occupancy", st.session_state["occupancy"])
        kpi_fps.metric(
            "FPS / Avg Conf",
            f"{st.session_state['fps']:.1f} FPS",
            delta=f"Conf {st.session_state['avg_conf']:.2f}",
            delta_color="off",
        )

    update_kpis()

    # Main content: Live Video + Analytics
    video_col, stats_col = st.columns([3, 2])
    with video_col:
        st.subheader("Live Annotated Feed")
        frame_placeholder = st.empty()
    with stats_col:
        st.subheader("Entry & Exit Analytics")
        chart_placeholder = st.empty()
        bar_placeholder = st.empty()
        st.markdown("**Recent Crossings**")
        log_placeholder = st.empty()

    render_analytics(chart_placeholder, bar_placeholder, log_placeholder)

    if not st.session_state["running"]:
        frame_placeholder.info(
            "Select a webcam or upload a video in the sidebar, then click **Start**."
        )
        return

    # Resolve video source
    is_webcam = source_type == "Webcam"
    stream_source: object
    if is_webcam:
        stream_source = camera_index
    else:
        if uploaded_file is None:
            st.warning("Please upload a video file before clicking Start.")
            st.session_state["running"] = False
            return

        cleanup_temp_video()
        suffix = Path(uploaded_file.name).suffix or ".mp4"
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp_file:
            tmp_file.write(uploaded_file.read())
            st.session_state["temp_video_path"] = tmp_file.name
        stream_source = st.session_state["temp_video_path"]

    try:
        detector = load_shared_detector(
            cfg.detection.model_path, cfg.detection.confidence_threshold
        )
        detector.config = cfg.detection
    except ModelLoadError as exc:
        st.error(str(exc))
        st.session_state["running"] = False
        return

    processor = VideoProcessor(cfg, detector=detector)
    if st.session_state.get("reset_requested"):
        processor.reset_counts()
        st.session_state["reset_requested"] = False

    try:
        for result in processor.process_stream(stream_source, is_webcam=is_webcam):
            if not st.session_state["running"]:
                break

            frame_placeholder.image(
                result.frame_rgb, channels="RGB", use_container_width=True
            )

            st.session_state["entered"] = result.summary.entered
            st.session_state["exited"] = result.summary.exited
            st.session_state["occupancy"] = result.summary.occupancy
            st.session_state["fps"] = result.fps
            st.session_state["avg_conf"] = result.avg_confidence

            if result.summary.new_events:
                for ev in result.summary.new_events:
                    st.session_state["recent_events"].append(
                        {
                            "Frame": ev.frame_index,
                            "Track ID": ev.track_id,
                            "Direction": ev.direction.upper(),
                        }
                    )

            # Sample chart points periodically to keep rendering fast on CPU
            if result.frame_index == 1 or result.frame_index % 10 == 0 or result.summary.new_events:
                st.session_state["history"].append(
                    {
                        "frame": result.frame_index,
                        "entered": result.summary.entered,
                        "exited": result.summary.exited,
                        "occupancy": result.summary.occupancy,
                    }
                )
                if len(st.session_state["history"]) > 200:
                    st.session_state["history"] = st.session_state["history"][-200:]
                render_analytics(chart_placeholder, bar_placeholder, log_placeholder)

            update_kpis()

        st.session_state["running"] = False
        if not is_webcam:
            st.success("Video processing completed.")
    except VideoStreamError as exc:
        st.error(str(exc))
        st.session_state["running"] = False
    except Exception as exc:
        st.error(f"Unexpected error during video processing: {exc}")
        st.session_state["running"] = False
    finally:
        processor.release()
        if not is_webcam:
            cleanup_temp_video()


if __name__ == "__main__":
    main()
