# load-test

How many people the site can serve at once. The program signs up people, then lets 1, 10, 25, 50 and 100 of them walk
through the site together for a minute each. Everybody opens page after page (home, datasets, the ready-made dataset,
training, devices, payments, support) and looks at each for one to three seconds, as people do.

It prints a table with the failures and the waiting times and ends with an error when 25 people do not get 19 of 20
answers within a second, or when any answer to them fails (`--promise`, `--within`). The second counts for all pages
together; the table also shows every address for these 25 and for the largest group, so one slow page does not hide. More people may wait.

```bash
service/deploy/up.sh
kubectl -n sensepath set env deployment/gateway RateLimiting__Auth__PermitLimit=100000   # or only ten a minute may sign up from one address
uv run service/load-test/load_test.py
kubectl -n sensepath set env deployment/gateway RateLimiting__Auth__PermitLimit-         # the limit back
```

On GitHub: Actions → `load-test` → Run workflow; the table is on the page of the run.

What it does not show: uploading and cleaning of photos, training, a slow network, more than one copy of a service.
The people and the site share one computer here, so a server alone would do better. Needs only uv; the tests: `uv run pytest`.
The accounts it makes stay in the database: use it on a cluster that is thrown away, not on a site with real people.
