import numpy as np
from PIL import Image, ImageEnhance, ImageFilter, ImageDraw
S='/tmp/claude-0/-home-user-hayat-menu/263a5c2a-bdd3-5dc0-9a3b-34ae2d691800/scratchpad/pg/'
Image.MAX_IMAGE_PIXELS=None
before=Image.open(S+'src/posters/round11/hd/R2-0_before.jpg').convert('RGB')
def coeffs(dst,src):
    A=[];B=[]
    for (x,y),(u,v) in zip(dst,src):
        A+=[[x,y,1,0,0,0,-u*x,-u*y],[0,0,0,x,y,1,-v*x,-v*y]]; B+=[u,v]
    return np.linalg.solve(np.array(A,float),np.array(B,float)).tolist()
# inside the brown panel between the white pillar and the brown pillar, following the wall's slant
Q=[(4458,2580),(4862,2564),(4862,2874),(4458,2904)]
for name,art in (('R2-A','00_R2-A_cool-down-beside-gate.jpg'),('R2-F','00f_R2-A_cool-down_too-hot-come-in.jpg')):
    im=Image.open(S+f'{name}_fixed.jpg').convert('RGB')
    # 1) take the old, wrongly placed board away: restore that corner from the before photo
    box=(4400,2500,5200,3000); im.paste(before.crop(box),box[:2])
    a0=Image.open(S+'src/posters/round11/print/'+art).convert('RGB')
    # the front face is squarer than the artwork: extend cream on top and the orange band at the bottom, no stretching
    w=a0.width; h=round(w/((404)/((324+310)/2))); top=round((h-a0.height)*0.7); bot=h-a0.height-top
    a=Image.new('RGB',(w,h),(255,247,234)); a.paste(a0,(0,top)); a.paste(Image.new('RGB',(w,bot),(232,119,43)),(0,top+a0.height))
    a.thumbnail((1600,1600))
    a=ImageEnhance.Brightness(a).enhance(0.78); a=Image.blend(a,Image.new('RGB',a.size,(120,90,70)),0.07)
    fr=Image.new("RGB",(a.width+40,a.height+40),(28,26,26)); fr.paste(a,(20,20)); a=fr
    W,H=im.size; src=[(0,0),(a.width,0),(a.width,a.height),(0,a.height)]
    c=coeffs(Q,src)
    warp=a.transform((W,H),Image.PERSPECTIVE,c,Image.BICUBIC)
    m=Image.new('L',(W,H),0); ImageDraw.Draw(m).polygon(Q,fill=255); m=m.filter(ImageFilter.GaussianBlur(.8))
    sh=Image.new('L',(W,H),0); ImageDraw.Draw(sh).polygon([(x+5,y+6) for x,y in Q],fill=110); sh=sh.filter(ImageFilter.GaussianBlur(6))
    im=Image.composite(Image.new('RGB',(W,H),(20,12,8)),im,sh)
    im=Image.composite(warp,im,m)
    im.save(S+f'{name}_fixed.jpg',quality=90)
    t=im.copy(); t.thumbnail((1600,1600)); t.save(S+f'{name}_fixed_view.jpg',quality=85)
    im.crop((4200,2300,5300,3100)).save(S+f'{name}_coolzoom.jpg',quality=85)
print('ok')
