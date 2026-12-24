FN=264; X20=-27.
def x1(f): s=max(0,(f/24-4.15)); return 1.28*s*s*min(1,.35+s*.9)
def x2(f): s=max(0,(f/24-6.7)); return X20+1.0*s*s*min(1,.35+s*.9)
