printf '%s\n' bulk pen board deal | xargs -P2 -I{} sh -c 'bv/bin/python sc_all.py {} hi > out/{}.log 2>&1 && echo "{} ok" || echo "{} FAIL"'
bv/bin/python comp.py hi && node doc.js && echo STILLS
seq 0 36 143 | xargs -P2 -I{} sh -c 'bv/bin/python sc_all.py spin lo {} $(({}+36)) 144 > out/spin{}.log 2>&1'
echo SPIN $(ls spin | wc -l)
