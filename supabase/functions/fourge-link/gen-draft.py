# Regenerates draft.js from the console's own functions in index.html.
# Run from the repo root:  python3 supabase/functions/fourge-link/gen-draft.py
import os, re
root = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(root, '..', '..', '..', 'index.html'), encoding='utf-8').read()
def fn(name):
    i = src.index('function ' + name + '(')
    j = src.index('{', src.index(')', i)); depth = 0; k = j
    while True:
        c = src[k]
        if c == '{': depth += 1
        elif c == '}':
            depth -= 1
            if depth == 0: break
        k += 1
    return src[i:k + 1]
def line(start):
    i = src.index('\n' + start) + 1
    return src[i:src.index('\n', i)]
head = '''// ============================================================================
//  draft.js: how a draft becomes a page, and what stops it being approved.
//  GENERATED from index.html (md2html, splitDraft, qaScan) by copying them
//  verbatim, so a Fourge site gets the words exactly as the console sends them.
//  Regenerate when those functions change:
//    python3 supabase/functions/fourge-link/gen-draft.py
// ============================================================================
'''
out = head + '\n'.join(['export ' + fn('md2html'), 'export ' + fn('splitDraft'), line('const QA_STOCK='), 'export ' + fn('qaScan'), 'export ' + line('const GBP_MAX=')]) + '\n'
open(os.path.join(root, 'draft.js'), 'w', encoding='utf-8').write(out)
print('draft.js regenerated')
