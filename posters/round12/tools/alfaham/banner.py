"""Alfaham flavours wall banner, 15600 x 4000, same style as the Kuzhimandi banner."""
import json, subprocess, base64, numpy as np, cv2
from PIL import Image
Image.MAX_IMAGE_PIXELS=None
D='/tmp/claude-0/-home-user-hayat-menu/263a5c2a-bdd3-5dc0-9a3b-34ae2d691800/scratchpad/alf/'
K='/tmp/claude-0/-home-user-hayat-menu/263a5c2a-bdd3-5dc0-9a3b-34ae2d691800/scratchpad/kz/'
FT='/tmp/claude-0/-home-user-hayat-menu/263a5c2a-bdd3-5dc0-9a3b-34ae2d691800/scratchpad/fonts/'
BROWN='#6b391e'; ORANGE='#e8772b'; CREAM=(255,247,234); BANDTXT='#fff7ea'
def ink(p):
    im=Image.open(p); a=np.asarray(im)[...,3]; ys,xs=np.where(a>8); return im.crop((xs.min(),ys.min(),xs.max()+1,ys.max()+1))
def render(jobs):
    json.dump(jobs,open(D+'jobs.json','w'),ensure_ascii=False); subprocess.run(['node',K+'render.cjs',D+'jobs.json'],check=True)
def svgpng(svg,out):
    open(D+'tmp.svg','w').write(svg); subprocess.run(['node',K+'svg.cjs',D+'tmp.svg',out],check=True); return Image.open(out)
def font(name,path): return f"@font-face{{font-family:{name};src:url(data:font/woff2;base64,{base64.b64encode(open(FT+path,'rb').read()).decode()})}}"
def fit_h(im,h): return im.resize((round(im.width*h/im.height),h),Image.LANCZOS)
def put(c,im,cx,top): c.paste(im,(round(cx-im.width/2),round(top)),im)

W,H=15600,4000
c=Image.new('RGB',(W,H),CREAM)
# bottom: sand stripes + orange scallop band (from the Kuzhimandi banner), stripes smoothed sideways
b=np.asarray(Image.open(D+'bottom.png')).astype(np.float32)
band=np.array([232,119,43],np.float32); isb=(np.abs(b-band).sum(2)<30)
sm=cv2.blur(b,(901,1)); wm=cv2.blur((~isb).astype(np.float32),(901,1))
sm2=cv2.blur(b*(~isb)[...,None],(901,1))/np.maximum(wm,1e-3)[...,None]
b=np.where(isb[...,None],b,sm2)
c.paste(Image.fromarray(np.clip(b,0,255).astype('uint8')),(0,3260))
FL=[('peri','Peri Peri','പെരി പെരി',True),('honey','Honey','ഹണി',True),('creamy','Creamy','ക്രീമി',False),
    ('dynamic','Dynamic','ഡൈനാമിക്',False),('afghani','Afghani','അഫ്ഗാനി',False)]
jobs=[{"out":D+"t_title.png","text":"ALFAHAM","family":"Montserrat","weight":700,"size":1000,"color":BROWN},
      {"out":D+"t_sub.png","text":"5 famous flavours · charcoal grilled","family":"Kalam","weight":700,"size":400,"color":ORANGE},
      {"out":D+"t_ml.png","text":"അൽഫഹം · 5 രുചികൾ","family":"Baloo,BalooL","weight":800,"size":400,"color":BROWN},
      {"out":D+"t_head.png","text":"Pick your flavour!","family":"Kalam","weight":700,"size":400,"color":ORANGE},
      {"out":D+"t_band.png","text":"പെരി പെരി\u00a0\u00a0·\u00a0\u00a0ഹണി\u00a0\u00a0·\u00a0\u00a0ക്രീമി\u00a0\u00a0·\u00a0\u00a0ഡൈനാമിക്\u00a0\u00a0·\u00a0\u00a0അഫ്ഗാനി\u00a0\u00a0അൽഫഹം","family":"Baloo,BalooL","weight":800,"size":400,"color":BANDTXT}]
for k,en,ml,_ in FL:
    jobs+= [{"out":D+f"t_{k}_en.png","text":en,"family":"Poppins","weight":700,"size":400,"color":BROWN},
            {"out":D+f"t_{k}_ml.png","text":ml,"family":"Baloo,BalooL","weight":800,"size":400,"color":ORANGE}]
render(jobs)
# left block
LX=2350
put(c,fit_h(ink(D+'t_title.png'),600),LX,760)
sub=ink(D+'t_sub.png'); sub=fit_h(sub,300);  put(c,sub,LX,1560)
put(c,fit_h(ink(D+'t_ml.png'),250),LX,2000)
hy=Image.open(D+'hayat.png'); put(c,hy,LX,2420)
# flavour row
put(c,fit_h(ink(D+'t_head.png'),300),9500,230)
badge=svgpng(f'''<svg xmlns="http://www.w3.org/2000/svg" width="520" height="520" viewBox="0 0 520 520">
<style>{font('M','fontsource-montserrat-6.0.2/package/files/montserrat-latin-800-normal.woff2')}</style>
<polygon fill="#c8241a" stroke="#3d2416" stroke-width="14" points="{' '.join(f'{260+(240 if i%2==0 else 205)*np.cos(np.pi*i/12):.0f},{260+(240 if i%2==0 else 205)*np.sin(np.pi*i/12):.0f}' for i in range(24))}"/>
<circle cx="260" cy="260" r="170" fill="none" stroke="#fff7ea" stroke-width="8" stroke-dasharray="18 14"/>
<text x="260" y="238" text-anchor="middle" font-family="M" font-size="88" fill="#fff7ea">BEST</text>
<text x="260" y="330" text-anchor="middle" font-family="M" font-size="78" fill="#fff7ea">SELLER</text></svg>''',D+'badge.png')
xs=[5650,7600,9550,11500,13450]
import numpy as _n
def _top(p):
    a=_n.asarray(Image.open(p))[...,3]; ys=_n.where(a.any(1))[0]; return ys.min(), ink(p).height
t,h=_top(D+'t_peri_en.png'); SE=250/h; PADE=t*SE      # one scale for every English name (cap height of Peri Peri)
t,h=_top(D+'t_peri_ml.png'); SM=200/h; PADM=t*SM
for (k,en,ml,best),x in zip(FL,xs):
    ch=Image.open(D+f'ch_{k}.png'); ch=ch.resize((1840,round(ch.height*1840/ch.width)),Image.LANCZOS)
    put(c,ch,x,760)
    e=Image.open(D+f't_{k}_en.png'); e=e.resize((round(e.width*SE),round(e.height*SE)),Image.LANCZOS); put(c,e,x,2080-PADE)
    m=Image.open(D+f't_{k}_ml.png'); m=m.resize((round(m.width*SM),round(m.height*SM)),Image.LANCZOS); put(c,m,x,2430-PADM)
    if best: bd=badge.resize((560,560),Image.LANCZOS); c.paste(bd,(x+420,700),bd)
# band line: same letter height as the Kuzhimandi band (171 px), same baseline
bt=fit_h(ink(D+'t_band.png'),171); c.paste(bt,(round(W/2-bt.width/2),3873+1-bt.height),bt)
c.save(D+'05x_ALF_alfaham-flavours.jpg',quality=95)
c.resize((1950,500)).save(D+'alf_v.jpg',quality=88)
print('ok')
