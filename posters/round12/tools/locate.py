"""Find where a print sits in a mockup photo: SIFT matches, then a homography per vertical strip of the print."""
import cv2, numpy as np, sys, json
from PIL import Image
Image.MAX_IMAGE_PIXELS=None
S=0.25   # print is matched at quarter size
def load_print(p):
    im=Image.open(p).convert('RGB'); w,h=im.size; small=im.resize((int(w*S),int(h*S)),Image.LANCZOS)
    return cv2.cvtColor(np.asarray(small),cv2.COLOR_RGB2GRAY), (w,h)
def matches(print_path, photo_path, roi=None):
    pg,(pw,ph)=load_print(print_path)
    photo=cv2.imread(photo_path); g=cv2.cvtColor(photo,cv2.COLOR_BGR2GRAY)
    if roi: x0,y0,x1,y1=roi; g=g[y0:y1,x0:x1]
    else: x0=y0=0
    sift=cv2.SIFT_create(nfeatures=40000,contrastThreshold=0.01)
    k1,d1=sift.detectAndCompute(pg,None); k2,d2=sift.detectAndCompute(g,None)
    m=cv2.BFMatcher().knnMatch(d1,d2,k=2)
    good=[a for a,b in m if a.distance<0.75*b.distance]
    P=np.float32([k1[a.queryIdx].pt for a in good])/S
    Q=np.float32([k2[a.trainIdx].pt for a in good])+np.float32([x0,y0])
    return P,Q,(pw,ph)
def strip_h(P,Q,pw,n=8,win=0.25):
    Hs=[]
    for i in range(n):
        cx=(i+0.5)*pw/n; sel=np.abs(P[:,0]-cx)<pw*win
        if sel.sum()<12: Hs.append(None); continue
        H,inl=cv2.findHomography(P[sel],Q[sel],cv2.RANSAC,4.0)
        Hs.append((H,int(inl.sum()) if inl is not None else 0))
    return Hs
if __name__=='__main__':
    pr,ph_,roi=sys.argv[1],sys.argv[2],json.loads(sys.argv[3]) if len(sys.argv)>3 else None
    P,Q,(pw,phh)=matches(pr,ph_,roi)
    print('matches',len(P))
    H,inl=cv2.findHomography(P,Q,cv2.RANSAC,4.0); print('global inliers',int(inl.sum()))
    c=np.float32([[0,0],[pw,0],[pw,phh],[0,phh]]).reshape(-1,1,2); print('corners',cv2.perspectiveTransform(c,H).reshape(-1,2).round().tolist())
    for i,h in enumerate(strip_h(P,Q,pw)):
        if h is None: print(i,'none'); continue
        x=(i+0.5)*pw/8; pts=np.float32([[x,0],[x,phh]]).reshape(-1,1,2); print(i,'inl',h[1],cv2.perspectiveTransform(pts,h[0]).reshape(-1,2).round().tolist())
