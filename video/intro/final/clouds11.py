"""Closing scene at 1920x1080: ship -> up through the clouds -> globe. clouds11.py A B STEP"""
import os; os.chdir(os.path.dirname(os.path.abspath(__file__))); c=open([p for p in('../mine/clouds.py','../clouds.py') if os.path.exists(p)][0]).read()
R=lambda a,b: globals().__setitem__('c',c.replace(a,b)) if a in c else (_ for _ in()).throw(SystemExit('missing '+a))
R("W,H=1280,720","W,H=1920,1080"); R("lr/{min(f,228):04d}.png","out/closing/{min(f,228):04d}.png"); R("../g7/f/{max(0,f-G0):04d}.jpg","cclose/{max(0,f-G0):04d}.png"); R("a=gaussian_filter(a,.6+5*u)","a=gaussian_filter(a,(.6+5*u)*1.5)"); R("gaussian_filter(n,6)","gaussian_filter(n,9)"); exec(c)
