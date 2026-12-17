"""Run the same H3 phrase preparation and verification as the compute worker."""
from pathlib import Path
from runpy import run_path


worker = run_path(str(Path(__file__).resolve().parents[1]/'worker/src/h3/phrase.py'))
prepare, join = worker['prepare'], worker['join']
if __name__ == '__main__':
    worker['main']()
