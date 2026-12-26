"""One sharp still of the desk with a WHITE screen; the app is laid into it afterwards (feat.py). plate.py L|D|P w h spp"""
import sys,os,json
src=open('mine.py').read(); exec(src[:src.index("if __name__")]); k=sys.argv[1]; w,h,sp=map(int,sys.argv[2:5]); B=os.path.abspath('../feat')
bpy.ops.wm.open_mainfile(filepath=f'{HERE}/'+('contactB' if k=='P' else 'contactA')+'.blend')
from mathutils import Vector as V
from bpy_extras.object_utils import world_to_camera_view as wc
S=setup(w,h,sp); S.cycles.use_denoising=True; S.view_settings.look='AgX - Base Contrast'; S.view_settings.exposure=.2; S.frame_set(200 if k=='P' else 60)
if k=='D':
    with bpy.data.libraries.load(f'{HERE}/contactB.blend') as (a,b): b.objects=[o for o in a.objects if o in('phone','rb.001','face','pscreen','c','rb.002','rb.003','lathe','r')]
    root=bpy.data.objects.new('proot',None); S.collection.objects.link(root)
    for o in b.objects:
        S.collection.objects.link(o)
        if o.parent is None: o.parent=root
    root.location=(.185,-.150,0); root.rotation_euler=(0,0,-.16)
    for o in S.objects:
        if o.name in('lathe','lathe.001','lathe.002','hd','steam') and o.parent is None and o not in list(b.objects): o.hide_render=True
W=bpy.data.images.load(B+'/white.png')
for n in('screen','pscreen'):
    for m in [m for m in bpy.data.materials if m.name==n]:
        if m.node_tree.animation_data: m.node_tree.animation_data_clear()
        for q in m.node_tree.nodes:
            if q.type=='TEX_IMAGE' : q.image=W
            if q.type=='BSDF_PRINCIPLED': q.inputs['Emission Strength'].default_value=4.6
cam=S.camera; cam.animation_data_clear(); cam.data.animation_data_clear(); cam.rotation_mode='QUATERNION'
p,t,l,fs={'L':((.035,-.42,.205),(.004,.10,.098),44,9.),'D':((.045,-.70,.25),(.042,.0,.078),50,14.),'P':((.035,-.255,.128),(.0,.03,.082),44,6.)}[k]
p,t=V(p),V(t); cam.location=p; cam.rotation_quaternion=(t-p).to_track_quat('-Z','Y'); cam.data.lens=l; cam.data.dof.aperture_fstop=fs; cam.data.dof.focus_distance=(V((0,.13,.1))-p).length if k!='D' else .62
if k=='P': cam.data.dof.focus_distance=(V((0,.03,.08))-p).length
bpy.context.view_layer.update(); C={}
for o in S.objects:
    if o.name.split('.')[0] in('screen','pscreen') and o.type=='MESH' and not o.hide_render:
        uv=o.data.uv_layers.active.data; r={}
        for L in o.data.loops:
            u=uv[L.index].uv; c=wc(S,cam,o.matrix_world@o.data.vertices[L.vertex_index].co); r[f'{round(u.x)}{round(u.y)}']=(c.x,1-c.y)
        C[o.name.split('.')[0]]=r
json.dump(C,open(f'{B}/{k}.json','w')); S.render.filepath=f'{B}/{k}.png' if w>1500 else f'{B}/{k}_t.png'; bpy.ops.render.render(write_still=True); print(C)
