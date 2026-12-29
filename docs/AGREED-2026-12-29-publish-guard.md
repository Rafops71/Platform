# The guard on publishing looks at two more things (agreed 29 Dec 2026)

Found by the three separate coders of 28 Dec (their point 23); the owner's yes: "Add both checks".

The site is published only when every check is green. `scripts/check-deploy-gate.js` guards that rule on every change. It now also fails when:

1. **a check is allowed to fail** and would report success anyway (the whole job, one step, or a command that hides its error);
2. **there is a second way to publish**: any job outside the publishing jobs that holds the publishing key or a publishing command.

Nothing was wrong on the day this was made: the gate held, and no second way existed. `scripts/test-deploy-gate.js` tries each trick on a copy
of the workflows and now runs together with the guard. No change to the site, the database or what anybody sees.

Not covered: publishing by hand from outside GitHub, and a check that is taken out of a job altogether.
