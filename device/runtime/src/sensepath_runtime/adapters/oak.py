"""OAK-D S2: the detector runs on the camera's chip (``model/detector.blob``), stereo depth gives the distance.

Checked on the real camera, not in CI (needs the device). The YOLOX output is decoded on the laptop
by ``yolox.decode_yolox`` because DepthAI's built-in YOLO decoder does not cover YOLOX.
"""

from __future__ import annotations

import threading
import time
from pathlib import Path
from typing import Any

import numpy as np

from ..latest_frame import LatestFrame
from ..personal import crop_rgb
from ..ports import CameraUnavailableError, Detection
from ..yolox import INPUT_SIZE, LOWEST_THRESHOLD, decode_yolox
from .same_frame import DEPTH_FRAMES, SameFrame

#: The camera answers within a few frames.
STILL_SECONDS = 2.0


class OakCamera:  # pragma: no cover - needs an OAK device
    def __init__(self, blob: Path, labels: tuple[str, ...], score_threshold: float = LOWEST_THRESHOLD) -> None:
        import depthai as dai

        self._labels = labels
        self._threshold = score_threshold
        self._latest = LatestFrame()

        pipeline = dai.Pipeline()
        camera = pipeline.create(dai.node.ColorCamera)
        camera.setPreviewSize(INPUT_SIZE, INPUT_SIZE)
        camera.setInterleaved(False)
        camera.setColorOrder(dai.ColorCameraProperties.ColorOrder.BGR)
        network = pipeline.create(dai.node.NeuralNetwork)
        network.setBlobPath(str(blob))
        camera.preview.link(network.input)

        left, right = pipeline.create(dai.node.MonoCamera), pipeline.create(dai.node.MonoCamera)
        left.setBoardSocket(dai.CameraBoardSocket.CAM_B)
        right.setBoardSocket(dai.CameraBoardSocket.CAM_C)
        stereo = pipeline.create(dai.node.StereoDepth)
        stereo.setDepthAlign(dai.CameraBoardSocket.CAM_A)
        stereo.setOutputSize(INPUT_SIZE, INPUT_SIZE)
        left.out.link(stereo.left)
        right.out.link(stereo.right)

        rgb_out = pipeline.create(dai.node.XLinkOut)
        rgb_out.setStreamName("rgb")
        network.passthrough.link(rgb_out.input)

        nn_out, depth_out = pipeline.create(dai.node.XLinkOut), pipeline.create(dai.node.XLinkOut)
        nn_out.setStreamName("nn")
        depth_out.setStreamName("depth")
        network.out.link(nn_out.input)
        stereo.depth.link(depth_out.input)

        # A full picture is taken only when a text is to be read: a stream of them would fill the cable.
        still_out, control = pipeline.create(dai.node.XLinkOut), pipeline.create(dai.node.XLinkIn)
        still_out.setStreamName("still")
        control.setStreamName("control")
        camera.still.link(still_out.input)
        control.out.link(camera.inputControl)

        self._device = dai.Device(pipeline)
        self._still = self._device.getOutputQueue("still", maxSize=1, blocking=False)
        self._control = self._device.getInputQueue("control")
        self._frames = SameFrame(
            self._device.getOutputQueue("nn", maxSize=1, blocking=False),
            # A few pictures, so that the one belonging to an answer is still there when the answer is read.
            self._device.getOutputQueue("rgb", maxSize=4, blocking=False),
            self._device.getOutputQueue("depth", maxSize=DEPTH_FRAMES, blocking=False),
        )
        self._closed = False
        threading.Thread(target=self._run, name="oak", daemon=True).start()

    def latest(self) -> list[Detection]:
        return self._latest.get()

    def picture(self) -> np.ndarray:
        import depthai as dai

        self._latest.get()  # says what is wrong with the camera
        self._still.tryGetAll()  # one that came too late for the last reading
        take = dai.CameraControl()
        take.setCaptureStill(True)
        self._control.send(take)
        until = time.monotonic() + STILL_SECONDS
        while time.monotonic() < until:
            frame = self._still.tryGet()
            if frame is not None:
                return nv12_to_rgb(np.asarray(frame.getData()), frame.getWidth(), frame.getHeight())
            time.sleep(0.02)
        raise CameraUnavailableError("cameraLost")

    def close(self) -> None:
        self._closed = True
        self._device.close()

    def _run(self) -> None:
        while True:
            try:
                packet, rgb, stereo = self._frames.next()
            except RuntimeError:  # DepthAI wakes everyone who waits for a picture when the device is closed
                if self._closed:
                    return
                raise
            picture = to_picture(rgb) if rgb is not None else None
            depth = stereo.getFrame() if stereo is not None else None
            layer = np.array(packet.getFirstLayerFp16(), dtype=np.float32)
            output = layer.reshape(1, -1, 5 + len(self._labels))
            found = []
            for label, score, x, box in decode_yolox(output, INPUT_SIZE, score_threshold=self._threshold):
                crop = crop_rgb(picture, box) if picture is not None else None
                found.append(Detection(self._labels[label], score, x, distance_m(depth, box), crop=crop))
            self._latest.put(found)


def to_picture(frame: Any) -> np.ndarray:
    """A BGR picture (height, width, colour). DepthAI's own ``getCvFrame`` needs OpenCV, which the device does without."""
    return frame.getFrame().transpose(1, 2, 0)


def nv12_to_rgb(data: np.ndarray, width: int, height: int) -> np.ndarray:
    """The camera's own format: brightness of every pixel, then one pair of colours for every four."""
    planes = data[: width * height * 3 // 2]
    bright = planes[: width * height].reshape(height, width).astype(np.int32) - 16
    colours = planes[width * height :].reshape(height // 2, width // 2, 2).astype(np.int32) - 128
    u, v = (colours[..., i].repeat(2, axis=0).repeat(2, axis=1) for i in (0, 1))
    # BT.601 in 1/256.
    rgb = np.stack([298 * bright + 409 * v, 298 * bright - 100 * u - 208 * v, 298 * bright + 516 * u], axis=-1)
    return ((rgb + 128) >> 8).clip(0, 255).astype(np.uint8)


def distance_m(depth: np.ndarray | None, box: tuple[float, float, float, float]) -> float | None:
    if depth is None:
        return None
    x0, y0, x1, y1 = (int(max(0, v)) for v in box)
    # Median of the box centre: edges often hit the background.
    cx0, cx1 = x0 + (x1 - x0) // 3, x1 - (x1 - x0) // 3
    cy0, cy1 = y0 + (y1 - y0) // 3, y1 - (y1 - y0) // 3
    patch = depth[cy0 : max(cy1, cy0 + 1), cx0 : max(cx1, cx0 + 1)]
    valid = patch[patch > 0]
    return float(np.median(valid)) / 1000 if valid.size else None
