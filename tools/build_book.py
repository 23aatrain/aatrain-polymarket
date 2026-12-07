#!/usr/bin/env python3
"""Build a one-book edition of AAtrain Sports (Fanatics or bet365) from a prop-card checkout.

    python3 tools/build_book.py <prop-card checkout> <this repo>

Same plan as aatrain-novig's build_novig.py (Dec 7 2026, Aidan: Fanatics-only and bet365-only copies of the Novig edition):
copies every page and file of prop-card (not its workflows, scripts or the golf DFS tracker), puts book-only.js first on every
page (after a one-line window.BOOK_ONLY setting read from book.json), and makes the small per-page changes below so each page
lists the one book. Run every 3 hours by .github/workflows/sync.yml. A change that no longer matches the main site's code is
reported, not fatal.
"""
import json, os, re, shutil, sys

SRC, OUT = sys.argv[1], sys.argv[2]
BK = json.load(open(os.path.join(OUT, 'book.json')))
NAME, SLUG = BK['name'], BK['slug']
SKIP_TOP = {'.git', '.github', 'tools', 'README.md', 'golf-live.html', 'golf-data', 'golfers', 'maker.html'}   # golf = FanDuel DFS, Maker lab = Novig only: dropped
OWN = {'book-only.js', 'polymarket-only.js', 'book.json', 'tools', '.github', '.git', 'README.md', '.nojekyll'}          # this repo's own files

BOOKS4 = 'FanDuel, BetMGM, Caesars and Fanatics'
ONE = "{69:'%s'}" % NAME   # every Action Network book slot carries this book's prices (book-only.js); pages list just the one
EDITS = {
    'site-nav.js': [
        (re.compile(r"\n\s*\{ id: 'golf'.*?\] \},", re.S), ''),
        ("desc: 'Best price across your books, Novig and Kalshi'", "desc: '%s lines, model edges and analyst picks'" % NAME),
        ("alt=\"AAtrain Sports\" width=\"110\" height=\"36\">'",
         "alt=\"AAtrain Sports\" width=\"110\" height=\"36\"><span style=\"font-size:13px;color:%s;letter-spacing:.1em\">%s</span>'" % (BK['accent'], NAME.upper())),
        ("'propcard:last'", "'%scard:last'" % SLUG),
        (",\n      { href: 'maker.html', label: 'Maker lab', desc: 'Is posting your own price on Novig profitable?' } ] },", " ] },"),
    ],
    'index.html': [
        ('<title>AAtrain Sports</title>', '<title>AAtrain Sports · %s</title>' % NAME),
        ('Every live bet card, team-grades model and betting tool in one place.', 'The %s edition: every bet card, model and tool, priced at %s only.' % (NAME, NAME)),
        ("'propcard:last'", "'%scard:last'" % SLUG),
    ],
    'lines.html': [
        ("const AN_BOOKS = {69:'FanDuel', 75:'BetMGM', 49:'Caesars', 2988:'Fanatics'};", "const AN_BOOKS = %s;   // %s edition (book-only.js)" % (ONE, NAME)),
        ("const PER_BOOKS = Object.assign({}, AN_BOOKS, {4616:'theScore'});", "const PER_BOOKS = %s;" % ONE),
        ("const UFC_FALLBACK = { 69: [69, 1006], 75: [75], 49: [49, 123, 1005, 3120], 2988: [2988], 4616: [4616] };", "const UFC_FALLBACK = %s;" % ('{ 69: [69] }' if BK.get('ufc', True) else '{}')),
        (BOOKS4 + ' (from Action Network', NAME + ' (from Action Network'),
    ],
    'cbb-grades.html': [
        ("const BOOKN={69:'FanDuel',75:'BetMGM',49:'Caesars',2988:'Fanatics',4616:'theScore Bet',4620:'theScore Bet'};", "const BOOKN=%s;" % ONE),
        ("function novigOffers(x){", "function novigOffers(x){return [];"),
        ("function kalshiOffers(x){", "function kalshiOffers(x){return [];"),
        ("const BOOKS_ALL=['FanDuel','DraftKings','BetMGM','Caesars','Fanatics','theScore Bet','bet365','BetRivers','Hard Rock Bet','Novig','Kalshi'];", "const BOOKS_ALL=['%s'];" % NAME),
        ("{book:'FanDuel',line:ln(x0.side_line),odds:'-110'", "{book:'%s',line:ln(x0.side_line),odds:'-110'" % NAME),
    ],
    'nfl.html': [
        ("const MKT_BOOKS = { 69: 'FanDuel', 75: 'BetMGM', 49: 'Caesars', 2988: 'Fanatics', 4620: 'theScore Bet' }", "const MKT_BOOKS = %s" % ONE),
        ("const MYB = { 69: 'FanDuel', 75: 'BetMGM', 49: 'Caesars', 2988: 'Fanatics', 4620: 'theScore Bet' }", "const MYB = %s" % ONE),
        # profitable only at a live price at this book (not the -110 grade)
        ("Math.max(x.grade && x.grade.edge != null && !x.grade.over_limit ? x.grade.edge : -9, x.live ?", "Math.max(-9, x.live ?"),
        ("'no price': ['', 'No price at your books']", "'no price': ['', 'No price at %s']" % NAME),
    ],
}
for f in ('cfb-week.html', 'cfb-grades.html', 'cfb-history.html'):
    EDITS[f] = [(BOOKS4, NAME)]


def main():
    for name in os.listdir(OUT):          # clear the last copy (keep this repo's own files)
        if name in OWN: continue
        p = os.path.join(OUT, name)
        shutil.rmtree(p) if os.path.isdir(p) and not os.path.islink(p) else os.remove(p)
    for name in os.listdir(SRC):
        if name in SKIP_TOP: continue
        s, d = os.path.join(SRC, name), os.path.join(OUT, name)
        shutil.copytree(s, d, symlinks=True) if os.path.isdir(s) else shutil.copy2(s, d)
    warn = []
    for f, edits in EDITS.items():
        p = os.path.join(OUT, f)
        if not os.path.exists(p): warn.append(f'{f}: missing'); continue
        t = open(p, encoding='utf-8').read()
        for old, new in edits:
            if isinstance(old, re.Pattern):
                t, n = old.subn(new, t)
            else:
                n = t.count(old); t = t.replace(old, new)
            if not n: warn.append(f'{f}: no match for {str(getattr(old, "pattern", old))[:70]!r}')
        open(p, 'w', encoding='utf-8').write(t)
    cfg = json.dumps({k: BK[k] for k in ('id', 'name', 'bg', 'fg', 'line', 'scrub') if k in BK})
    tag = '<script>window.BOOK_ONLY=%s</script><script src="%s"></script>' % (cfg, BK.get('script', 'book-only.js'))
    for f in os.listdir(OUT):
        if not f.endswith('.html'): continue
        p = os.path.join(OUT, f); t = open(p, encoding='utf-8').read()
        t, n = re.subn(r'(<head[^>]*>)', lambda m: m.group(1) + '\n' + tag, t, count=1, flags=re.I)
        if not n: warn.append(f'{f}: no <head>')
        # analyst lists change weekly: always the main site's copy
        t = t.replace('<script src="experts.js"></script>', '<script src="/prop-card/experts.js"></script>')
        open(p, 'w', encoding='utf-8').write(t)
    print('\n'.join(['WARN ' + w for w in warn]) or 'all edits applied')


main()
