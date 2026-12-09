#!/usr/bin/env bash
# Freeze the console as it is now into /classic/ (the "Classic" design in
# Team & access → Design). Run this from the repo root RIGHT BEFORE the
# redesigned console replaces index.html, and commit the result. People whose
# Design is set to Classic (and the design admin) get this copy; it talks to
# the same database and functions as the main console.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf classic && mkdir -p classic/assets
# the copy knows it's the classic one (design switch reads window.SEOP_CLASSIC)
python3 - <<'PY'
s = open('index.html').read()
tag = '<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>'
assert tag in s, 'supabase script tag not found'
s = s.replace(tag, '<script>window.SEOP_CLASSIC=true;if(/\/classic$/.test(location.pathname))location.replace(location.pathname+"/"+location.search+location.hash);</script>\n' + tag, 1)
open('classic/index.html', 'w').write(s)
PY
cp assets/*.js classic/assets/
echo "classic/ frozen from $(git rev-parse --short HEAD) ($(grep -o 'V5\.[0-9.]*' index.html | head -1))"
