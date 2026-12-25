import torch,sys,time,gc,os; torch.set_grad_enabled(False)
st=sys.argv[1]; W,H=832,480; B=torch.bfloat16
S=" The two hands stay firmly clasped together and shake gently up and down twice, forearms and sleeves moving naturally with the shake, then hold still. Fingers keep their shape and position. Realistic documentary footage, slow steady camera push in, natural light."
P={'g':"Close-up of a firm business handshake between two men in suits in a modern office at dusk. The two hands stay firmly clasped together for the entire shot, in the centre of the frame, and never let go. They shake gently up and down a little, slowly, and keep holding each other. Fingers keep their shape and position. Realistic documentary footage, static camera, soft natural evening light.",'d':"Close-up of a calm, firm business handshake between two men in suits in a quiet modern office at dusk. The two hands stay firmly clasped together and move slowly and softly up and down, unhurried, then rest still in a firm grip. Fingers keep their shape and position. Slow motion, realistic documentary footage, very slow steady camera push in, soft low contrast natural evening light.",'a':"Close-up of a firm business handshake between two men in suits in a modern office."+S,'b':"Two business people in dark suits shaking hands across a wooden meeting table, evening city skyline behind the windows."+S,'c':"Two business people shaking hands in front of a large window with a port, container cranes and a ship blurred in the background."+S}
if st=='enc':
    from transformers import AutoTokenizer,UMT5EncoderModel; from diffusers import AutoencoderKLWan; from PIL import Image,ImageOps; import numpy as np
    tk=AutoTokenizer.from_pretrained('fw/tokenizer'); te=UMT5EncoderModel.from_pretrained('fw/text_encoder',torch_dtype=B)
    for k in (sys.argv[2:] or P):
        i=tk([P[k]],padding='max_length',max_length=512,truncation=True,return_tensors='pt'); n=int(i.attention_mask.sum()); e=te(i.input_ids,i.attention_mask).last_hidden_state.float(); e[:,n:]=0; torch.save(e,f'e_{k}.pt')
    del te; gc.collect(); vae=AutoencoderKLWan.from_pretrained('fw/vae',torch_dtype=torch.float32); m=torch.tensor(vae.config.latents_mean).view(1,-1,1,1,1); s=torch.tensor(vae.config.latents_std).view(1,-1,1,1,1)
    for k in (sys.argv[2:] or P):
        im=ImageOps.fit(Image.open(f'keep/z_{'a' if k in 'dg' else k}1.png').convert('RGB'),(W,H),Image.LANCZOS); x=torch.from_numpy(np.array(im)).float().permute(2,0,1)[None,:,None]/127.5-1
        torch.save((vae.encode(x).latent_dist.mode()-m)/s,f'c_{k}.pt'); print('enc',k,flush=True)
if st=='gen':
    from diffusers import WanTransformer3DModel; T=WanTransformer3DModel.from_pretrained('fw/transformer',torch_dtype=B); N=int(sys.argv[2])
    for j in sys.argv[3:]:
        k,seed=j.split(':'); t0=time.time(); g=torch.Generator().manual_seed(int(seed)); e=torch.load(f'e_{k}.pt').to(B); c=torch.load(f'c_{k}.pt').float(); F=(N-1)//4+1
        sh=(1,48,F,H//16,W//16); x=torch.randn(sh,generator=g); mk=torch.ones(1,1,F,H//16,W//16); mk[:,:,0]=0; ts=[1000,757,522]
        for i,t in enumerate(ts):
            inp=(1-mk)*c+mk*x; tt=(mk[0,0,:,::2,::2]*t).flatten()[None]; v=T(hidden_states=inp.to(B),timestep=tt,encoder_hidden_states=e,return_dict=False)[0].float(); x0=x-(t/1000)*v
            if i<2: sg=ts[i+1]/1000; x=(1-sg)*x0+sg*torch.randn(sh,generator=g)
            print(j,'step',i,round(time.time()-t0),flush=True)
        torch.save((1-mk)*c+mk*x0,f'l_{k}{seed}.pt')
if st=='dec':
    from diffusers import AutoencoderKLWan; import subprocess,numpy as np; vae=AutoencoderKLWan.from_pretrained('fw/vae',torch_dtype=B); m=torch.tensor(vae.config.latents_mean).view(1,-1,1,1,1); s=torch.tensor(vae.config.latents_std).view(1,-1,1,1,1)
    for n in sys.argv[2:]:
        t0=time.time(); v=vae.decode((torch.load(f'l_{n}.pt')*s+m).to(B)).sample[0].float(); a=((v.clamp(-1,1)+1)*127.5).byte().permute(1,2,3,0).contiguous().numpy()
        p=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r','24','-i','-','-crf','14','-pix_fmt','yuv420p',f'm_{n}.mp4'],stdin=subprocess.PIPE); p.communicate(a.tobytes()); print('dec',n,a.shape,round(time.time()-t0),flush=True)

if st=='peek':
    from diffusers import AutoencoderKLWan; from PIL import Image; vae=AutoencoderKLWan.from_pretrained('fw/vae',torch_dtype=B); m=torch.tensor(vae.config.latents_mean).view(1,-1,1,1,1); s=torch.tensor(vae.config.latents_std).view(1,-1,1,1,1)
    for n in sys.argv[2:]:
        l=torch.load(f'l_{n}.pt'); F=l.shape[2]; o=Image.new('RGB',(W,H*3))
        for i,j in enumerate((F//3,2*F//3,F-1)): v=vae.decode((l[:,:,j:j+1]*s+m).to(B)).sample[0].float(); o.paste(Image.fromarray(((v[:,0].clamp(-1,1)+1)*127.5).byte().permute(1,2,0).contiguous().numpy()),(0,i*H))
        o.save(f'peek_{n}.png'); print('peek',n,flush=True)
