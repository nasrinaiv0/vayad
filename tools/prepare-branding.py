"""Verify original packages and materialize only approved runtime assets. No network."""
import hashlib,stat,shutil
from pathlib import Path,PurePosixPath
from zipfile import ZipFile
ROOT=Path(__file__).resolve().parents[1]
PACKAGES={
 'Vayad-App-Icon-Kit.zip':('4e261c06d6ccb0db6669b259277c1ac49fe74dcc513ee17b37cd3ac72624be09',39,'icons'),
 'Vayad-Aries-Production-Mascot-Kit.zip':('f66b8951afeca156be758916433ed3b35b7f11a85fdddc91fb5fddb45ebcb801',83,'aries'),
}
def read_packages():
 result=[]
 for name,(digest,count,kind) in PACKAGES.items():
  path=ROOT/'archives'/name
  if not path.is_file():raise SystemExit(f'Missing exact original archive: {name}. Import both original archives before building.')
  if hashlib.sha256(path.read_bytes()).hexdigest()!=digest:raise SystemExit(f'Archive hash mismatch: {name}')
  with ZipFile(path) as z:
   entries=z.infolist();seen=set()
   if len(entries)!=count or sum(i.file_size for i in entries)>100_000_000 or z.testzip() is not None:raise SystemExit(f'Archive integrity/count mismatch: {name}')
   for i in entries:
    p=PurePosixPath(i.filename)
    if p.is_absolute() or '..' in p.parts or '\\' in i.filename or i.filename in seen or i.is_dir() or stat.S_ISLNK(i.external_attr>>16):raise SystemExit(f'Unsafe archive entry: {i.filename}')
    seen.add(i.filename);result.append((kind,i.filename,z.read(i)))
 return result
def build():
 entries=read_packages()
 for kind,name,data in entries:
  # Do not expose archival HTML, Python, test evidence, iOS sources, or raw ZIPs in the web root.
  if kind=='icons' and name=='stores/google-play-512.png':dest=ROOT/'public/branding/original'/name
  elif kind=='aries' and (name.startswith(('assets/expressions/','assets/rig/')) and name.endswith('.webp') or name.startswith('motion/') and name.endswith('.mp4') or name=='assets/manifest.json'):dest=ROOT/'public/mascots/aries'/name
  else:continue
  dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(data)
 print(f'Verified {len(entries)} original files and materialized runtime subset')
if __name__=='__main__':build()
