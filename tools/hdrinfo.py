import numpy as np, sys
from PIL import Image
def read_hdr(fn):
    f=open(fn,'rb'); 
    while True:
        l=f.readline().strip()
        if l==b'': break
    dims=f.readline().split(); H=int(dims[1]); W=int(dims[3])
    data=np.frombuffer(f.read(),dtype=np.uint8); img=np.zeros((H,W,4),np.uint8); p=0
    for y in range(H):
        p+=4
        for c in range(4):
            x=0
            while x<W:
                n=int(data[p]); p+=1
                if n>128:
                    n-=128; img[y,x:x+n,c]=data[p]; p+=1
                else:
                    img[y,x:x+n,c]=data[p:p+n]; p+=n
                x+=n
    e=img[...,3].astype(np.float32)
    rgb=img[...,:3].astype(np.float32)*np.where(e>0,np.ldexp(1.0,(e-136).astype(int)),0)[...,None]
    return rgb
fn=sys.argv[1]; rgb=read_hdr(fn); H,W,_=rgb.shape
lum=rgb.mean(2); y,x=np.unravel_index(np.argmax(lum),lum.shape)
print(fn,W,H,'max',lum.max(),'at u',x/W,'v',y/H,'mean',lum.mean())
for v0 in [0.1,0.3,0.45,0.5,0.55,0.7]:
    row=lum[int(v0*H)]; print(' v',v0,' '.join('%.2f'%row[int(u*W)] for u in np.linspace(0,0.99,12)))
tm=np.clip((rgb/(1+rgb))**(1/2.2)*255*1.3,0,255).astype(np.uint8)
Image.fromarray(tm).resize((1024,512)).save(sys.argv[2])
