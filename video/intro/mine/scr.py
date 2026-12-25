"""Screens again, whiter, with the right offer: scr.py A|B|T|P strength a b step w h spp [outdir]"""
import sys,os
src=open('mine.py').read(); exec(src[:src.index("if __name__")]); k=sys.argv[1]; G=float(sys.argv[2]); bpy.ops.wm.open_mainfile(filepath=f'{HERE}/'+{'A':'contactA','B':'contactB','T':'postT','P':'postP'}[k]+'.blend'); a,b,st,w,h,sp=map(int,sys.argv[3:9]); D=sys.argv[9]
for im in bpy.data.images:
    for o,n in(('scrA','scrA2'),('scrB','scrB2'),('scrT','scrT2')):
        if f'/{o}/' in im.filepath: im.filepath=im.filepath.replace(f'/{o}/',f'/{n}/'); print(im.filepath)
def boost(m):
    for n in m.node_tree.nodes:
        if n.type=='BSDF_PRINCIPLED': return n.inputs['Emission Strength']
S=setup(w,h,sp); S.cycles.max_bounces=4 if k in'AP' else 7; S.cycles.transmission_bounces=6; S.view_settings.look='AgX - Base Contrast'; S.view_settings.exposure=.2; m=bpy.data.materials['screen' if k in'AP' else 'pscreen']; e=boost(m); [setattr(n.inputs[1],'default_value',2.4) for n in m.node_tree.nodes if n.type=='GAMMA']; os.makedirs(f'{HERE}/{D}',exist_ok=True)
for f in range(a,b+1,st):
    p=f'{HERE}/{D}/{f:04d}.png'
    if os.path.exists(p): continue
    S.frame_set(f); v=e.default_value*G
    ad=m.node_tree.animation_data
    if ad and f==a: m.node_tree.animation_data_clear()
    if k in'BT': t0,t1=((108,113) if k=='B' else (17,21)); v=1.75*G*min(1,max(0,(f-t0)/(t1-t0)))
    else: v=1.7*G
    e.default_value=v; S.render.filepath=p; bpy.ops.render.render(write_still=True)
