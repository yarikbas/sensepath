"""Runs a runtime that has no photo camera on a photo: photo-as-webcam.py <photo> <arguments of sensepath-runtime>

Only for upgrade-test.sh, until the released version has ``--camera photo``.
"""

import sys

import cv2
from sensepath_runtime.cli import main

photo = cv2.imread(sys.argv.pop(1))


class Still:
    def __init__(self, _index: int) -> None:
        pass

    def read(self):
        return True, photo.copy()


cv2.VideoCapture = Still
raise SystemExit(main())
