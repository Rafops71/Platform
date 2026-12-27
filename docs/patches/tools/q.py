import json,sys,subprocess
def q(s,ref='pqxlfgvjoowawzgoszna'):
    r=subprocess.run(['curl','-s','-m','110','-X','POST',f'https://api.supabase.com/v1/projects/{ref}/database/query','-H','content-type: application/json','-d',json.dumps({'query':s})],capture_output=True,text=True).stdout
    try: return json.loads(r)
    except Exception: return r
if __name__=='__main__':
    for s in sys.argv[1:]: print(json.dumps(q(s),default=str)[:3500]);print()
