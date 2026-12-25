import torch,time,sys,gc,json; from diffusers import ZImagePipeline,ZImageTransformer2DModel; from transformers import AutoModelForCausalLM,AutoTokenizer
exec(open('prompts.py').read()); W,H=int(sys.argv[1]),int(sys.argv[2]); jobs=[j.split(':') for j in sys.argv[3:]]; torch.set_grad_enabled(False)
pipe=ZImagePipeline.from_pretrained('zim',transformer=None,torch_dtype=torch.bfloat16); E={k:pipe.encode_prompt(P[k],do_classifier_free_guidance=False)[0] for k in {j[0] for j in jobs}}; pipe.text_encoder=None; gc.collect(); print('encoded',flush=True)
import os; src='zimt' if os.path.exists('zimt') else 'zim/transformer'; T=ZImageTransformer2DModel.from_pretrained(src,torch_dtype=torch.bfloat16)
pipe.transformer=T; print('loaded',flush=True)
for k,s in jobs:
    t=time.time(); im=pipe(output_type='latent',prompt_embeds=E[k],height=H,width=W,num_inference_steps=9,guidance_scale=0.,generator=torch.Generator().manual_seed(int(s))).images; torch.save(im,f'z_{k}{s}.pt'); print(k,s,round(time.time()-t),flush=True)

pipe.transformer=None; del T; gc.collect(); vae=pipe.vae.to(torch.float32); vae.enable_tiling(); import glob,os; from diffusers.image_processor import VaeImageProcessor
for f in sorted(glob.glob('z_*.pt')):
    if os.path.exists(f[:-3]+'.png'): continue
    l=torch.load(f).float()/vae.config.scaling_factor+vae.config.shift_factor; VaeImageProcessor(vae_scale_factor=16).postprocess(vae.decode(l).sample)[0].save(f[:-3]+'.png'); print(f,flush=True)
