from PIL import Image,ImageDraw
from pathlib import Path
p=Path(__file__).resolve().parents[1]/'apps/desktop/src-tauri/icons'
im=Image.new('RGBA',(1024,1024))
d=ImageDraw.Draw(im)
d.rounded_rectangle((25,25,999,999),245,fill='#252826')
for i,h in enumerate([240,465,650,390]):
 x=280+155*i
 d.rounded_rectangle((x-47,512-h//2,x+47,512+h//2),47,fill=['#fa9e9d','#f4c379','#87d7bc','#99bafe'][i])
im.save(p/'icon.ico',sizes=[(x,x) for x in [16,32,48,64,128,256]])
im.save(p/'icon.icns')
im.resize((256,256)).save(p/'icon.png')
im.resize((128,128)).save(p.parents[1]/'public/logo.png')
