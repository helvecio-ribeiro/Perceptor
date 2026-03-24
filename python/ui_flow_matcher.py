#!/usr/bin/env python3
import json
import sys
from pathlib import Path

import cv2
import numpy as np


def main() -> int:
    if len(sys.argv) != 4:
        print(json.dumps({
            "found": False,
            "error": "Usage: ui_flow_matcher.py <screenshot_path> <template_path> <threshold>"
        }))
        return 1

    screenshot_path = Path(sys.argv[1])
    template_path = Path(sys.argv[2])
    threshold = float(sys.argv[3])

    if not screenshot_path.exists():
        print(json.dumps({"found": False, "error": f"Screenshot not found: {screenshot_path}"}))
        return 1
    if not template_path.exists():
        print(json.dumps({"found": False, "error": f"Template not found: {template_path}"}))
        return 1

    screenshot = cv2.imread(str(screenshot_path), cv2.IMREAD_COLOR)
    template = cv2.imread(str(template_path), cv2.IMREAD_COLOR)

    if screenshot is None:
      print(json.dumps({"found": False, "error": f"Unable to read screenshot: {screenshot_path}"}))
      return 1
    if template is None:
      print(json.dumps({"found": False, "error": f"Unable to read template: {template_path}"}))
      return 1

    screenshot_height, screenshot_width = screenshot.shape[:2]
    template_height, template_width = template.shape[:2]

    if template_width > screenshot_width or template_height > screenshot_height:
        print(json.dumps({
            "found": False,
            "confidence": 0.0,
            "error": "Template is larger than screenshot."
        }))
        return 0

    result = cv2.matchTemplate(screenshot, template, cv2.TM_CCOEFF_NORMED)
    _, max_val, _, max_loc = cv2.minMaxLoc(result)

    payload = {
        "found": bool(max_val >= threshold),
        "confidence": float(max_val),
        "x": int(max_loc[0]),
        "y": int(max_loc[1]),
        "width": int(template_width),
        "height": int(template_height),
        "threshold": float(threshold),
    }
    print(json.dumps(payload))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
