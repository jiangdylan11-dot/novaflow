"""Check a single blink against a reviewed eye region and frame selection."""
import argparse
import json
import runpy
from pathlib import Path

api = runpy.run_path(str(Path(__file__).resolve().parents[1]/'worker/src/h3/eye_hold.py'))
blink_window, restore = api['blink_window'], api['restore']


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('observation', type=Path, help='JSON: box [x1,y1,x2,y2], left [x,y], right [x,y]')
    parser.add_argument('selection', type=Path, help='JSON: issue and usable arrays of even frame numbers 0..30')
    parser.add_argument('target', type=Path)
    args = parser.parse_args()
    anchors = blink_window(json.loads(args.selection.read_text('utf8')))
    print(json.dumps(restore(args.source, args.target, json.loads(args.observation.read_text('utf8')),
                             *anchors)))
