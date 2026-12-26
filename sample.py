"""Makes the voice for tests from the sample of VOICEVOX CORE. Only the parts that sing are kept, as in the voices for songs."""
import json, sys, zipfile
from pathlib import Path

source, out = Path(sys.argv[1]), sys.argv[2]
SING = {"singing_teacher", "frame_decode"}
manifest = json.loads((source / "manifest.json").read_text())
parts = {k: v for k, v in manifest.items() if not isinstance(v, dict) or k in SING}
characters = [{**c, "styles": [s for s in c["styles"] if s.get("type") in SING]} for c in json.loads((source / manifest["metas_filename"]).read_text())]
files = sorted({m["filename"] for k in SING for m in parts[k].values() if isinstance(m, dict) and "filename" in m})
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("manifest.json", json.dumps(parts))
    z.writestr(manifest["metas_filename"], json.dumps([c for c in characters if c["styles"]]))
    for name in files: z.write(source / name, name)
