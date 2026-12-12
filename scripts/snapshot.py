"""Stage the Muse export or a published snapshot before switching data."""
import argparse
import collections
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from build_data import LAYER_SOURCE

ROOT = Path(__file__).resolve().parents[1]


def read(path: Path) -> dict:
    return json.loads(path.read_text())


def validate(folder: Path) -> dict:
    index = read(folder / 'data/index.json')
    creators = read(folder / 'data/creators.json')
    if index != read(folder / 'data.json'):
        raise ValueError('Índices divergentes')
    builds = []
    combos = []
    for champion in index['champions']:
        page = read(folder / 'data/champions' / (champion['key'] + '.json'))
        if page['champion']['key'] != champion['key']:
            raise ValueError('Campeão divergente')
        combos.extend(page['combos'])
        builds.extend(page['creatorBuilds'])
    for combo in combos:
        for build in combo['builds']:
            if build['position'] != combo['position'] or build['championKey'] != combo['championKey']:
                raise ValueError(build['id'])
            builds.append(build)
    counts = dict(champions=len(index['champions']), totalBuilds=len(builds),
                  bySource=dict(collections.Counter(LAYER_SOURCE[b['layer']] for b in builds)),
                  vinylolList=len(creators['vinylolBuilds']), mylonList=len(creators['mylonBuilds']))
    coverage = index['coverage']
    if counts != index['counts'] or len(set(b['id'] for b in builds)) != len(builds):
        raise ValueError('Contagens ou IDs inválidos')
    if len(combos) != coverage['combosWithBuilds'] or sum(bool(c['route']) for c in combos) != coverage['combosWithData']:
        raise ValueError('Cobertura divergente')
    return counts


def copy_snapshot(source: Path, destination: Path) -> None:
    shutil.copytree(source / 'data', destination / 'data')
    shutil.copy2(source / 'data.json', destination / 'data.json')


def publish(stage: Path, root: Path) -> None:
    previous = stage / 'previous'
    previous.mkdir()
    os.replace(root / 'data', previous / 'data')
    try:
        os.replace(stage / 'data', root / 'data')
        shutil.copy2(root / 'data.json', previous / 'data.json')
        os.replace(stage / 'data.json', root / 'data.json')
    except OSError:
        if (root / 'data').exists():
            os.replace(root / 'data', stage / 'data')
        os.replace(previous / 'data', root / 'data')
        raise


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--source', type=Path, default=ROOT)
    parser.add_argument('--rollback', action='store_true')
    parser.add_argument('--export-dir', type=Path)
    parser.add_argument('--data-dir', type=Path, default=ROOT.parent / 'data')
    args = parser.parse_args()
    backup = ROOT / '.rollback'
    with tempfile.TemporaryDirectory(dir=ROOT) as directory:
        stage = Path(directory)
        if args.export_dir:
            subprocess.run([sys.executable, str(ROOT / 'scripts/build_data.py'), '--out-dir', directory,
                            '--export-dir', str(args.export_dir), '--data-dir', str(args.data_dir)], check=True, timeout=120)
        else:
            copy_snapshot(backup if args.rollback else args.source, stage)
        print(validate(stage))
        if not args.rollback and (stage / 'data.json').read_bytes() == (ROOT / 'data.json').read_bytes():
            if all(p.read_bytes() == (ROOT / p.relative_to(stage)).read_bytes() for p in (stage / 'data').rglob('*.json')):
                return
        publish(stage, ROOT)
        if backup.exists():
            shutil.rmtree(backup)
        os.replace(stage / 'previous', backup)


if __name__ == '__main__':
    main()
