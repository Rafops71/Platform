P=../st2/bv/bin/python; $P sign.py renderB 109 229 2 800 450 6 >a.log 2>&1 & $P sign.py renderB 110 230 2 800 450 6 >b.log 2>&1 & wait; ls sr/*.png | wc -l; grep -h Error: a.log b.log
