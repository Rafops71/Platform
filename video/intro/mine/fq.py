"""One finished-quality picture per scene, timed: fq.py BLEND FRAME SPP BOUNCES EXPOSURE LOOK"""
import sys,os,time; src=open('mine.py').read(); exec(src[:src.index("if __name__")]); n,f,sp,mb,ex,look=sys.argv[1:7]
bpy.ops.wm.open_mainfile(filepath=f'{HERE}/{n}.blend'); S=setup(1920,1080,int(sp)); S.cycles.max_bounces=int(mb); S.view_settings.exposure=float(ex)
if look!='-': S.view_settings.look=look
for k in(0,1): # the second picture shows the running time without the set-up
    S.frame_set(int(f)+k); S.render.filepath=f'{HERE}/fq/{n}_{k}.png'; t=time.time(); bpy.ops.render.render(write_still=True); print('TIME',n,k,round(time.time()-t),'s',flush=True)
