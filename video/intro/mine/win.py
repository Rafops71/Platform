import bpy,sys,os; from mathutils import Vector as V
src=open('mine.py').read(); exec(src[src.index('def setup('):src.index("if __name__")]); bpy.ops.wm.open_mainfile(filepath='port.blend'); S=setup(640,360,6); S.cycles.max_bounces=2; c=S.camera; c.animation_data_clear(); c.data.animation_data_clear(); c.data.lens=30; p=V((-62,-62,24)); c.location=p; c.rotation_quaternion=(V((40,6,19))-p).to_track_quat('-Z','Y')
for f in range(int(sys.argv[1]),241,6):
    o=os.path.abspath('win/%04d.png'%f)
    if not os.path.exists(o): S.frame_set(f); S.render.filepath=o; bpy.ops.render.render(write_still=True)
