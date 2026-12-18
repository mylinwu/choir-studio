import sys
from PIL import Image,ImageDraw
from pathlib import Path
p=Path(__file__).resolve().parents[1]/'apps/studio/src-tauri/icons'
BG='#252826'
BARS=[(240,'#fa9e9d'),(465,'#f4c379'),(650,'#87d7bc'),(390,'#99bafe')]

def bars(d,scale=1.0):
 for i,(h,c) in enumerate(BARS):
  x=512+(280+155*i-512)*scale
  h=h*scale;w=47*scale
  d.rounded_rectangle((x-w,512-h/2,x+w,512+h/2),w,fill=c)

def desktop():
 im=Image.new('RGBA',(1024,1024))
 d=ImageDraw.Draw(im)
 d.rounded_rectangle((25,25,999,999),245,fill=BG)
 bars(d)
 im.save(p/'icon.ico',sizes=[(x,x) for x in [16,32,48,64,128,256]])
 im.save(p/'icon.icns')
 im.resize((256,256)).save(p/'icon.png')
 im.resize((128,128)).save(p.parents[1]/'public/logo.png')

def android():
 # 自适应图标的可见区域约为画布中央 66/108，前景内容缩到 0.75 以避开被遮罩裁掉的边缘
 res=p.parent/'gen/android/app/src/main/res'
 legacy={'mdpi':48,'hdpi':72,'xhdpi':96,'xxhdpi':144,'xxxhdpi':192}
 fg=Image.new('RGBA',(1024,1024))
 bars(ImageDraw.Draw(fg),0.75)
 sq=Image.new('RGBA',(1024,1024))
 d=ImageDraw.Draw(sq)
 d.rounded_rectangle((25,25,999,999),245,fill=BG)
 bars(d)
 disc=Image.new('RGBA',(1024,1024),BG)
 bars(ImageDraw.Draw(disc),0.8)
 mask=Image.new('L',(1024,1024))
 ImageDraw.Draw(mask).ellipse((0,0,1023,1023),fill=255)
 disc.putalpha(mask)
 for name,px in legacy.items():
  out=res/('mipmap-'+name)
  fgpx=px*9//4
  fg.resize((fgpx,fgpx),Image.LANCZOS).save(out/'ic_launcher_foreground.png')
  sq.resize((px,px),Image.LANCZOS).save(out/'ic_launcher.png')
  disc.resize((px,px),Image.LANCZOS).save(out/'ic_launcher_round.png')
 (res/'values/ic_launcher_background.xml').write_text('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n  <color name="ic_launcher_background">'+BG+'</color>\n</resources>\n',encoding='utf-8')

if sys.argv[1:]==['android']:
 android()
else:
 desktop()
