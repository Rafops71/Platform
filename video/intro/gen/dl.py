import sys; from huggingface_hub import snapshot_download as d
print(d(sys.argv[1],local_dir=sys.argv[2],max_workers=8,ignore_patterns=['test.txt','assets/*','examples/*','*.pdf','*.png','*.mp4']))
