import cv2,glob,os
R=dict(sign=(109,231),belt=(110,212),port=(101,182),frost=(18,138),closing=(79,229),chess=(8,115))
for s,(a,b) in R.items():
    have={}
    for d in('outlocal','out'):
        for f in glob.glob(f'{d}/{s}/*.png'):have[int(os.path.basename(f)[:4])]=f
    bad=[];m={}
    for n,f in sorted(have.items()):
        i=cv2.imread(f)
        if i is None or i.shape!=(1080,1920,3):bad.append((n,None if i is None else i.shape));continue
        m[n]=float(i.mean())
    jump=[(n,round(m[n]-m[n-1],1)) for n in m if n-1 in m and abs(m[n]-m[n-1])>2]
    miss=[n for n in range(a,b+1) if n not in have]
    print(s,'have',len(have),'missing',len(miss),miss if len(miss)<30 else '','bad',bad,'brightness jumps',jump)
