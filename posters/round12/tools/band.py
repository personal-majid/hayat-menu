"""Band line: keep the original Malayalam words, replace each മന്തി with കുഴിമന്തി drawn to the same letter size."""
import json, subprocess, numpy as np
from PIL import Image, ImageDraw
Image.MAX_IMAGE_PIXELS=None
K='/tmp/claude-0/-home-user-hayat-menu/263a5c2a-bdd3-5dc0-9a3b-34ae2d691800/scratchpad/kz/'
def ink(p):
    im=Image.open(p); a=np.asarray(im)[...,3]; ys,xs=np.where(a>8); return im.crop((xs.min(),ys.min(),xs.max()+1,ys.max()+1))
def fix_band(im, orig, col_txt):
    A=np.asarray(orig).astype(int)
    band_col=tuple(int(v) for v in A[3700,2500])
    def yb(x0,x1):
        s=A[3560:3890,x0:x1].sum(2)>660; ys=np.where(s.any(1))[0]; return 3560+ys.min(),3560+ys.max()
    M1=(4002,4492); M2=(5600,6090); W1=(2896,3921); S2=(4584,5519); S3=(6182,7504)
    my0,my1=3702,3873
    jobs=[{"out":K+"w_m.png","text":"മന്തി","family":"Baloo,BalooL","weight":800,"size":400,"color":col_txt},
          {"out":K+"w_km.png","text":"കുഴിമന്തി","family":"Baloo,BalooL","weight":800,"size":400,"color":col_txt}]
    json.dump(jobs,open(K+'jb.json','w'),ensure_ascii=False); subprocess.run(['node',K+'render.cjs',K+'jb.json'],check=True)
    m=ink(K+'w_m.png'); km=ink(K+'w_km.png')
    sc=(my1-my0+1)/m.height
    km=km.resize((round(km.width*sc),round(km.height*sc)),Image.LANCZOS)
    # vertical: align the bottom of the new word with the bottom of the old മന്തി (same baseline glyphs)
    def seg(x0,x1): return orig.crop((x0,3640,x1,3890))
    pieces=[('o',seg(*W1)),('gap',W1[1],M1[0]),('n',km),('gap',M1[1],S2[0]),('o',seg(*S2)),('gap',S2[1],M2[0]),('n',km),('gap',M2[1],S3[0]),('o',seg(*S3))]
    D=ImageDraw.Draw(im); D.rectangle([2860,3640,9800,3890],fill=band_col)
    x=2896
    for p in pieces:
        if p[0]=='gap': x+=p[2]-p[1]; continue
        if p[0]=='o': im.paste(p[1],(x,3640)); x+=p[1].width
        else: im.paste(p[1],(x,my1+1-p[1].height),p[1]); x+=p[1].width
    return x
