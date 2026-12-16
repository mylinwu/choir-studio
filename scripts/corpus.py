from zipfile import ZipFile
from pathlib import Path
from fractions import Fraction as F
import xml.etree.ElementTree as ET,io,json
home=Path(__file__).resolve().parents[1]/'tests'/'corpus'
book=ZipFile(home/'music21.whl')
refs={}
for fn in sorted(book.namelist()):
 if '/bach/bwv' not in fn or not fn.endswith('.mxl'):continue
 data=book.read(fn)
 z=ZipFile(io.BytesIO(data))
 root=ET.fromstring(z.read(next(k for k in z.namelist() if k.lower().endswith(('.xml','.musicxml')) and not k.startswith('META-INF'))))
 parts=root.findall('part')
 if len(parts)!=4 or root.find('.//repeat') is not None or root.find('.//backup') is not None or root.find('.//chord') is not None or root.find('.//forward') is not None:continue
 names=[p.text for p in root.findall('part-list/score-part/part-name')]
 result=[]
 for i,part in enumerate(parts):
  t=F(0)
  for bar in part.findall('measure'):
   if bar.find('attributes/divisions') is not None:unit=int(bar.findtext('attributes/divisions'))
   for n in bar.findall('note'):
    if n.find('grace') is not None: continue
    d=F(int(n.findtext('duration')),unit)
    p=n.find('pitch')
    if p is not None:
     m=12*(int(p.findtext('octave'))+1)+dict(C=0,D=2,E=4,F=5,G=7,A=9,B=11)[p.findtext('step')]+int(float(p.findtext('alter','0')))
     result.append([i,round(t*10080),round(d*10080),m])
    t+=d
 key=Path(fn).name
 (home/key).write_bytes(data)
 refs[key]=result
 if len(refs)==30:break
(home/'reference.json').write_text(json.dumps(refs))
print(len(refs),sum(len(a) for a in refs.values()))

