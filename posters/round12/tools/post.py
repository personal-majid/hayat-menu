"""After edit04.py: Alfaham varieties, palm on G variants, new seal (friends of Malappuram), cloud text."""
import json, subprocess, base64, numpy as np
from PIL import Image, ImageDraw, ImageFilter
Image.MAX_IMAGE_PIXELS=None
K='/tmp/claude-0/-home-user-hayat-menu/263a5c2a-bdd3-5dc0-9a3b-34ae2d691800/scratchpad/kz/'
FT='/tmp/claude-0/-home-user-hayat-menu/263a5c2a-bdd3-5dc0-9a3b-34ae2d691800/scratchpad/fonts/'
def ink(p):
    im=Image.open(p); a=np.asarray(im)[...,3]; ys,xs=np.where(a>8); return im.crop((xs.min(),ys.min(),xs.max()+1,ys.max()+1))
def render(jobs):
    json.dump(jobs,open(K+'jp.json','w'),ensure_ascii=False); subprocess.run(['node',K+'render.cjs',K+'jp.json'],check=True)
def svgpng(svg,out):
    open(K+'tmp.svg','w').write(svg); subprocess.run(['node',K+'svg.cjs',K+'tmp.svg',out],check=True); return Image.open(out)
def font(name,path): return f"@font-face{{font-family:{name};src:url(data:font/woff2;base64,{base64.b64encode(open(FT+path,'rb').read()).decode()})}}"
BROWN='#6b391e'; ORANGE='#e8772b'; OUT='#3d2416'
ALL=['04_C3-A_mandi-caravan.jpg','04b1_C3-A_seal-certified-by-the-nomad.jpg','04b2_C3-A_seal-camel-approved.jpg','04b3_C3-A_seal-smoke-sealed.jpg',
     '04c_C3-A_G1-running-chicken.jpg','04c_C3-A_G2-smoke-signal.jpg','04c_C3-A_G3-line-starts-here.jpg']

# 1) famous Alfaham varieties under the "Alfaham" platter label (60-day sales: classic, peri peri, honey, creamy)
render([{"out":K+"p_var.png","text":"Peri peri · Honey · Creamy · Dynamic · Afghani","family":"Kalam","weight":700,"size":300,"color":ORANGE}])
var=ink(K+'p_var.png'); var=var.resize((round(var.width*150/var.height),150),Image.LANCZOS)

# 2) palm tree, flat style, for the variants that lost theirs
palm=svgpng(f'''<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1560" viewBox="0 0 900 1560">
<g stroke="{OUT}" stroke-width="16" stroke-linejoin="round" stroke-linecap="round">
<path d="M455 470 C470 800 430 1150 470 1540 L520 1540 C490 1150 525 800 505 470 Z" fill="#7a4524"/>
<path d="M462 640 L506 632 M458 820 L506 812 M455 1000 L505 992 M462 1180 L512 1172 M470 1360 L516 1352" fill="none" stroke-width="12"/>
<path d="M480 470 C380 330 210 300 40 420 C200 380 330 420 470 500 Z" fill="#4f9a3c"/>
<path d="M480 470 C590 320 760 300 880 430 C730 380 600 420 490 500 Z" fill="#4f9a3c"/>
<path d="M480 470 C420 300 300 160 150 120 C290 230 380 340 465 490 Z" fill="#3f8a32"/>
<path d="M480 470 C560 280 690 150 840 130 C700 240 590 340 495 490 Z" fill="#3f8a32"/>
<path d="M480 470 C480 300 450 140 380 30 C510 150 530 300 500 480 Z" fill="#5aa845"/>
<path d="M480 470 C380 540 250 640 170 800 C300 690 400 610 488 500 Z" fill="#3f8a32"/>
<path d="M480 470 C590 540 710 650 790 800 C660 690 560 610 474 500 Z" fill="#3f8a32"/>
<circle cx="440" cy="520" r="38" fill="#8a5a2b"/><circle cx="505" cy="530" r="38" fill="#8a5a2b"/><circle cx="472" cy="575" r="36" fill="#6f4520"/>
</g></svg>''',K+'p_palm.png')

# 3) seal: certified by friends of Malappuram
SR='#c44437'
seal=svgpng(f'''<svg xmlns="http://www.w3.org/2000/svg" width="1240" height="1240" viewBox="0 0 1240 1240">
<style>{font('M','fontsource-montserrat-6.0.2/package/files/montserrat-latin-800-normal.woff2')}
{font('B','fontsource-baloo-chettan-2-6.0.2/package/files/baloo-chettan-2-malayalam-800-normal.woff2')}
text{{fill:{SR}}}</style>
<defs><path id="top" d="M235 870 A455 455 0 1 1 1005 870"/><path id="bot" d="M150 620 A470 470 0 0 0 1090 620"/></defs>
<g transform="rotate(-12 620 620)">
<circle cx="620" cy="620" r="585" fill="none" stroke="{SR}" stroke-width="34"/>
<circle cx="620" cy="620" r="355" fill="none" stroke="{SR}" stroke-width="18"/>
<text font-family="M" font-size="66" letter-spacing="6"><textPath href="#top" startOffset="50%" text-anchor="middle">CERTIFIED BY FRIENDS OF MALAPPURAM</textPath></text>
<text font-family="M" font-size="70" letter-spacing="14"><textPath href="#bot" startOffset="50%" text-anchor="middle" dominant-baseline="hanging">★ 100% AUTHENTIC ★</textPath></text>
<text x="620" y="585" font-family="M" font-size="112" text-anchor="middle">KUZHI</text>
<text x="620" y="700" font-family="M" font-size="112" text-anchor="middle">MANDI</text>
<text x="620" y="815" font-family="B" font-size="92" text-anchor="middle">ഒറിജിനൽ</text>
</g>
<g fill="#fff7ea" opacity=".85"><circle cx="300" cy="330" r="14"/><circle cx="1010" cy="760" r="16"/><circle cx="420" cy="960" r="12"/><circle cx="760" cy="1050" r="9"/><circle cx="560" cy="470" r="8"/></g>
</svg>''',K+'p_seal.png')

def palm_at(im,x0,ybot,h):
    p=palm.resize((round(palm.width*h/palm.height),h),Image.LANCZOS); im.paste(p,(x0,ybot-h),p)

for f in ALL:
    im=Image.open(K+'K_'+f).convert('RGB'); A=np.asarray(im).astype(int)
    G='04c' in f
    # variety line, centred under the Alfaham label
    cx=10504 if G else 10875
    v_=var if not G else var.resize((round(var.width*0.70),round(var.height*0.70)),Image.LANCZOS)
    if G: cx=10490
    im.paste(v_,(cx-v_.width//2,3245),v_)
    if G: palm_at(im,14790,3440,1350)
    if 'b1' in f:
        # clear the old stamp (background is horizontal bands: copy each row from a clean column)
        cx0,cy0,r=4931,2906,730
        m=Image.new('L',im.size,0); ImageDraw.Draw(m).ellipse([cx0-r,cy0-r,cx0+r,cy0+r],fill=255)
        red=(A[...,0]>140)&(A[...,0]-A[...,1]>45)&(A[...,0]-A[...,2]>45)&(np.asarray(m)>0)
        mk=Image.fromarray((red*255).astype('uint8')).filter(ImageFilter.MaxFilter(7))
        col=A[:,4150]; bg=Image.fromarray(np.repeat(col[:,None,:],im.width,1).astype('uint8')); im.paste(bg,(0,0),mk)
        s=seal.resize((1180,1180),Image.LANCZOS); im.paste(s,(cx0-590,cy0-590),s)
    if 'G2' in f:
        g3=Image.open(K+'K_04c_C3-A_G3-line-starts-here.jpg').convert('RGB')
        for bx in ((5250,1400,5560,3000),(7110,1400,7700,3000)): im.paste(g3.crop(bx),bx[:2])   # seal edge / dish edge, no cloud there in G3
        im.paste(Image.new('RGB',(7110-5560,3000-1400),(255,247,234)),(5560,1400))
        im.paste(g3.crop((7000,2900,7800,3450)),(7000,2900))   # same label there, no dots
        cl=svgpng(f"""<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="1420" viewBox="0 0 2000 1420">
<style>{font('P','fontsource-poppins-6.0.0/package/files/poppins-latin-700-normal.woff2')}{font('B','fontsource-baloo-chettan-2-6.0.2/package/files/baloo-chettan-2-malayalam-800-normal.woff2')}</style>
<g fill="#f3ede1" stroke="#3d2416" stroke-width="30">
<path d="M330 1180 C120 1180 60 930 230 860 C110 700 260 520 430 580 C450 360 720 300 830 470 C900 260 1220 260 1270 480 C1420 360 1680 450 1640 650 C1880 680 1900 980 1690 1040 C1760 1200 1560 1300 1420 1220 C1320 1350 1060 1340 990 1220 C880 1330 620 1330 560 1200 C480 1260 380 1240 330 1180 Z"/></g>
<text x="980" y="800" text-anchor="middle" font-family="P" font-size="200" fill="#6b391e">KUZHIMANDI</text>
<text x="980" y="985" text-anchor="middle" font-family="P" font-size="170" fill="#6b391e">READY!</text>
<text x="980" y="1160" text-anchor="middle" font-family="B" font-size="150" fill="#e8772b">കുഴിമന്തി റെഡി!</text>
</svg>""",K+'p_cloud.png')
        cl=cl.resize((1880,round(cl.height*1880/cl.width)),Image.LANCZOS); im.paste(cl,(5480,1540),cl)
    im.save(K+'K_'+f,quality=95)
print('done')
