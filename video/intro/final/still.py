"""One full-quality picture of a 3D scene: still.py scene frame samples out.png"""
import sys,os,time
k,f,sp,out=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]),sys.argv[4]; sys.argv=['x','none']
src=open('mine.py').read(); exec(src[:src.index("if __name__")])
C={'belt':('belt',dict(max_bounces=4,diffuse_bounces=3),None,None),'port':('port',dict(max_bounces=4,diffuse_bounces=3),None,.05),'frost':('frost',dict(max_bounces=8,transmission_bounces=7),'AgX - Base Contrast',None),'chess':('chess',{},'AgX - Base Contrast',.2),'sign':('signB',dict(max_bounces=5),'AgX - Base Contrast',.75),'closing':('closing',dict(max_bounces=4,diffuse_bounces=3),None,.15)}[k]
bpy.ops.wm.open_mainfile(filepath=os.path.abspath(C[0]+'.blend')); S=setup(1920,1080,sp); S.cycles.adaptive_threshold=.015
for a,v in C[1].items(): setattr(S.cycles,a,v)
if C[2]: S.view_settings.look=C[2]
if C[3] is not None: S.view_settings.exposure=C[3]
S.frame_set(f); S.render.filepath=out; t=time.time(); bpy.ops.render.render(write_still=True); print('TIMED',k,f,sp,round(time.time()-t),flush=True)
