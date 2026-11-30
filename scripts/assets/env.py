import sys, subprocess, numpy as np
f=sys.argv[1]; win=float(sys.argv[2]) if len(sys.argv)>2 else 0.1
raw=subprocess.run(["ffmpeg","-v","error","-i",f,"-f","f32le","-ac","1","-ar","48000","-"],capture_output=True).stdout
x=np.frombuffer(raw,dtype=np.float32); sr=48000; n=int(win*sr)
pk=[20*np.log10(max(np.abs(x[i:i+n]).max(),1e-6)) for i in range(0,len(x),n)]
th=10**(-24/20); on=np.argmax(np.abs(x)>th)/sr
print(f"{f.split('/')[-1]} dur={len(x)/sr:.2f}s onset(-24dB)={on:.3f}s peaks/{win}s:", " ".join(f"{p:.0f}" for p in pk[:80]))
