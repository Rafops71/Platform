while pgrep -f "mv.py (enc|gen|dec) d1|mv.py gen|mv.py enc|mv.py dec" >/dev/null; do sleep 4; done
P=../st2/bv/bin/python
$P scr.py A 2.7 5 92 1 800 450 8 cr3 & $P scr.py B 2.7 130 217 1 800 450 8 cr3 & $P scr.py T 2.7 1 121 1 800 450 8 pt2 & wait
$P scr.py P 2.7 1 219 1 800 450 8 po2 & $P scr.py P 2.7 220 438 1 800 450 8 po2 & wait
