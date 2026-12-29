#!/bin/sh
# Runs every dev-host suite with a clean sandbox and the sample project they expect. usage: tools/e2e/run-all.sh [suite ...]
D="$(cd "$(dirname "$0")" && pwd)"; export NODE_PATH="${NODE_PATH:-$(npm root -g)}"; mkdir -p /tmp/shots
SUITES="${*:-smoke core features1 features2 features3 features4 mobile sheets exthost extviews langcfg layout2 links livehint kbd3 aiapply ai2 transfer zipproj v82 v83 v84 v85 v86 v90 font responsive}"
bad=0
for t in $SUITES; do
  [ -f "$D/$t.js" ] || continue
  rm -rf /tmp/cf-dev/home /tmp/cf-dev/cf /tmp/cf-dev/shared /tmp/cf-dev/env
  rm -rf /tmp/cf-dev/Download
  mkdir -p /tmp/cf-dev/Download /tmp/cf-dev/home/proj/src /tmp/cf-dev/shared /tmp/cf-dev/cf
  printf '<!doctype html>\n<html><head><title>Demo</title><link rel="stylesheet" href="style.css"></head>\n<body><h1>Hello</h1><script src="src/app.js"></script></body></html>\n' > /tmp/cf-dev/home/proj/index.html
  printf 'h1 { color: teal; }\n' > /tmp/cf-dev/home/proj/style.css
  printf 'function hello(name) {\n  console.log("hello " + name);\n}\nhello("world");\n' > /tmp/cf-dev/home/proj/src/app.js
  printf '# Demo project\n\nA small project for the tests.\n' > /tmp/cf-dev/home/proj/README.md
  printf '{"name":"demo","scripts":{"start":"node src/app.js"}}\n' > /tmp/cf-dev/home/proj/package.json
  # the suites below were written before the tour and tips existed: keep first-run help out of their way
  [ "$t" = v90 ] || printf '{"ui.tips":false}' > /tmp/cf-dev/cf/settings.json
  CF_SITE=http://127.0.0.1:8797 sh "$D/../devhost/restart.sh"
  timeout 240 node "$D/$t.js" > "/tmp/shots/$t.log" 2>&1; code=$?
  p=$(grep -c '^PASS' "/tmp/shots/$t.log"); f=$(grep -c '^FAIL' "/tmp/shots/$t.log")
  printf '%-11s exit %s  pass %s  fail %s\n' "$t" "$code" "$p" "$f"; [ "$code" = 0 ] || { bad=$((bad+1)); grep '^FAIL' "/tmp/shots/$t.log" | cut -c1-200; }
done
[ $bad = 0 ] && echo "ALL SUITES PASSED" || echo "$bad suite(s) with problems"
exit $bad
