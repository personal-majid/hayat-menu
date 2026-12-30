"""Side door: one continuous framed flex from the left pillar to the door, stone-strip top to the ground:
Kuzhimandi then Wok Hot, butting together (no gap, no frame at the join)."""
import cv2, numpy as np, sys
from PIL import Image, ImageDraw, ImageFilter
sys.path.insert(0,'/tmp/claude-0/-home-user-hayat-menu/263a5c2a-bdd3-5dc0-9a3b-34ae2d691800/scratchpad/kz')
from locate import matches
Image.MAX_IMAGE_PIXELS=None
K='/tmp/claude-0/-home-user-hayat-menu/263a5c2a-bdd3-5dc0-9a3b-34ae2d691800/scratchpad/kz/'
PG='/tmp/claude-0/-home-user-hayat-menu/263a5c2a-bdd3-5dc0-9a3b-34ae2d691800/scratchpad/pg/'
HD=PG+'src/posters/round11/hd/'; PR=PG+'src/posters/round11/print/'
XL,XR=230,3835
TOP=[(230,2043),(1150,2047),(1260,2080),(2400,2097),(2545,2100),(3835,2097)]
BOT=[(230,2290),(1200,2318),(1260,2322),(2400,2340),(3835,2343)]
WOK=PR+'05_C4-A_wok-hot.jpg'
def yat(pts,x): xs,ys=zip(*pts); return np.interp(x,xs,ys)
# ---- colour map print -> this photo, learned on the Wok Hot panel already in SD-A (same light for the whole wall)
P,Q,(pw,ph)=matches(WOK,HD+'SD-A.jpg')
Hw,_=cv2.findHomography(P,Q,cv2.RANSAC,3.0)
photoA=cv2.imread(HD+'SD-A.jpg').astype(np.float32)
wok=cv2.cvtColor(np.asarray(Image.open(WOK).convert('RGB')),cv2.COLOR_RGB2BGR)
sc=0.1; wokS=cv2.resize(wok,None,fx=sc,fy=sc,interpolation=cv2.INTER_AREA)
ww=cv2.warpPerspective(wokS,Hw@np.diag([1/sc,1/sc,1]),(photoA.shape[1],photoA.shape[0])).astype(np.float32)
m=cv2.warpPerspective(np.ones(wokS.shape[:2],np.uint8),Hw@np.diag([1/sc,1/sc,1]),(photoA.shape[1],photoA.shape[0]))
m=cv2.erode(m,np.ones((9,9),np.uint8))>0
m[:, 3560:]=False   # the plant pot stands in front there
def feats(X):
    X=X/255.0; return np.stack([X[:,0],X[:,1],X[:,2],np.ones(len(X))],1)
idx=np.flatnonzero(m.ravel()); Wt=np.linalg.lstsq(feats(ww.reshape(-1,3)[idx]),photoA.reshape(-1,3)[idx],rcond=None)[0]
FRAME=tuple(int(v) for v in np.median(photoA[2088:2094,2700:3400].reshape(-1,3),0))
print('frame colour',FRAME)
def ext(img,frac=0.12):
    h,w=img.shape[:2]; e=int(h*frac); top=np.full((e,w,3),img[2:6].reshape(-1,3).mean(0),np.uint8); return np.vstack([top,img])
def build(mandi_print, base_photo, out):
    photo=cv2.imread(base_photo).astype(np.float32)
    before=cv2.imread(HD+'SD-0_before.jpg').astype(np.float32)
    photo[:, :3850]=before[:, :3850]          # this stretch is rebuilt from the clean wall
    md=cv2.cvtColor(np.asarray(Image.open(mandi_print).convert('RGB')),cv2.COLOR_RGB2BGR)
    arts=[ext(md),ext(wok)]
    true=[a.shape[1]/a.shape[0] for a in arts]          # widths at equal height
    tot=XR-XL; ws=[tot*t/sum(true) for t in true]; J=XL+ws[0]
    y0,y1=2030,2360
    xs=np.arange(XL,XR); yt=yat(TOP,xs); yb=yat(BOT,xs)
    out_img=photo.copy(); hgt=int(round((yb-yt).max()))+2
    for k,(a,x0,x1) in enumerate(((arts[0],XL,J),(arts[1],J,XR))):
        cols=np.arange(int(np.floor(x0)),int(np.ceil(x1)))
        W=len(cols); A=cv2.resize(a,(W*2,hgt*2),interpolation=cv2.INTER_AREA)
        mx=np.zeros((y1-y0,W),np.float32); my=np.zeros_like(mx); inside=np.zeros_like(mx,bool)
        for j,x in enumerate(cols):
            t=yat(TOP,x); b=yat(BOT,x); ys=np.arange(y0,y1)
            v=(ys-t)/(b-t); mx[:,j]=((x-x0)/(x1-x0))*(A.shape[1]-1); my[:,j]=v*(A.shape[0]-1); inside[:,j]=(v>=0)&(v<=1)
        warped=cv2.remap(A,mx,my,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
        toned=(feats(warped.reshape(-1,3))@Wt).reshape(warped.shape)
        cream=(feats(np.array([[234,247,255]],np.float32))@Wt)[0]          # BGR cream after toning
        toned=np.clip(cream+(toned-cream)*1.18,0,255)
        reg=out_img[y0:y1,cols[0]:cols[-1]+1]; reg[inside]=toned[inside]
    # one frame around the whole strip (top, bottom, both ends), none at the join
    fr=Image.new('L',(photo.shape[1],photo.shape[0]),0); d=ImageDraw.Draw(fr)
    poly_top=[(x,yat(TOP,x)) for x in range(XL,XR,20)]+[(XR,yat(TOP,XR))]
    poly_bot=[(x,yat(BOT,x)) for x in range(XL,XR,20)]+[(XR,yat(BOT,XR))]
    d.line(poly_top,fill=255,width=8); d.line(poly_bot,fill=255,width=8)
    d.line([(XL,yat(TOP,XL)),(XL,yat(BOT,XL))],fill=255,width=8); d.line([(XR,yat(TOP,XR)),(XR,yat(BOT,XR))],fill=255,width=8)
    fm=np.asarray(fr.filter(ImageFilter.GaussianBlur(0.8)),np.float32)/255
    out_img=out_img*(1-fm[...,None])+np.array(FRAME,np.float32)[None,None,:]*fm[...,None]
    # soft shadow under the strip
    sh=Image.new('L',(photo.shape[1],photo.shape[0]),0); ImageDraw.Draw(sh).line([(x,y+6) for x,y in poly_bot],fill=120,width=10)
    sm=np.asarray(sh.filter(ImageFilter.GaussianBlur(6)),np.float32)/255
    out_img=out_img*(1-0.5*sm[...,None])
    # the plant pot and its leaves stand in front of the wall
    B=before; m=np.zeros(B.shape[:2],bool)
    y0_,y1_,x0_,x1_=1940,2240,3560,3860; r,g,b=B[y0_:y1_,x0_:x1_,2],B[y0_:y1_,x0_:x1_,1],B[y0_:y1_,x0_:x1_,0]
    m[y0_:y1_,x0_:x1_]=(g>r+4)&(g>b)
    ys,ye,xs_,xe=2150,2232,3665,3720; r,g,b=B[ys:ye,xs_:xe,2],B[ys:ye,xs_:xe,1],B[ys:ye,xs_:xe,0]
    m[ys:ye,xs_:xe]|=~((r>g+18)&(r>b+25))
    pm=Image.new('L',(B.shape[1],B.shape[0]),0); ImageDraw.Draw(pm).polygon([(3603,2236),(3622,2226),(3755,2226),(3768,2238),(3752,2372),(3618,2372)],fill=255)
    m|=np.asarray(pm)>0
    mk=np.asarray(Image.fromarray((m*255).astype('uint8')).filter(ImageFilter.MedianFilter(3)).filter(ImageFilter.GaussianBlur(0.8)),np.float32)/255
    out_img=out_img*(1-mk[...,None])+B*mk[...,None]
    cv2.imwrite(out,np.clip(out_img,0,255).astype(np.uint8),[cv2.IMWRITE_JPEG_QUALITY,93])
    return J
if __name__=='__main__':
    print(build(sys.argv[1],sys.argv[2],sys.argv[3]))
