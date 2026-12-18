# Regenerates review.js from the console's own functions in index.html.
# Run from the repo root:  python3 supabase/functions/publish-wp/gen-review.py
import os
root = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(root, '..', '..', '..', 'index.html')).read()
def fn(name):
    i = src.index('function ' + name + '(')
    j = src.index('{', i); depth = 0; k = j
    while True:
        c = src[k]
        if c == '{': depth += 1
        elif c == '}':
            depth -= 1
            if depth == 0: break
        k += 1
    return src[i:k + 1]
out = open(os.path.join(root, 'review.js')).read()
head = out[:out.index('function md2html(')]
tail = out[out.index('\n// t: { _id'):]
open(os.path.join(root, 'review.js'), 'w').write(head + '\n'.join(fn(n) for n in ['md2html', 'splitDraft', 'contentSchema', 'templateSegments', 'reviewItemFor']) + '\n' + tail)
print('review.js regenerated')
