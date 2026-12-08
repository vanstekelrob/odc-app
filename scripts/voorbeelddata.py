# Maakt tests/voorbeelddata.js: voorbeelddata voor het concept van alle pagina's (stap "concept per pagina", 2026-12-07).
#
# Bron: de Excel "ODC O23-3 wedstrijdgegevens" (voetbal.nl, 7 dec 2026): programma, uitslagen, stand en
# Man of the Match. De echte spelers zijn vooraf (buiten deze repo) op volgorde van wedstrijden gekoppeld aan
# de testaccounts test_1..test_15; Rob staat erin als zichzelf (rob). Er staan hier dus geen echte namen.
# Alles wat voetbal.nl niet heeft (doelpunten, assists, opstellingen, wissels, aanwezigheid, boetes, kratjes,
# rijschema, stemmen) wordt hier met een vaste seed verzonnen, zodat het elke keer hetzelfde uitkomt.
#
# Gebruik: python -I scripts/voorbeelddata.py   (schrijft tests/voorbeelddata.js en controleert zichzelf)
import json, random
from datetime import date, timedelta
from pathlib import Path

R = random.Random(2026)
VANDAAG = date(2026, 12, 7)
ODC = 'ODC O23-3'

# Spelers: (sleutel, aantal keer in de wedstrijdselectie volgens voetbal.nl, voorkeursplek)
SPELERS = [
    ('test_1', 13, 'v'), ('test_2', 13, 'm'), ('test_3', 13, 'v'), ('test_4', 12, 'a'), ('test_5', 11, 'a'),
    ('test_6', 11, 'k'), ('test_7', 11, 'v'), ('test_8', 10, 'm'), ('test_9', 10, 'v'), ('test_10', 9, 'a'),
    ('test_11', 9, 'm'), ('test_12', 8, 'k'), ('test_13', 8, 'a'), ('test_14', 8, 'v'), ('test_15', 7, 'm'),
    ('rob', 7, 'm'),
]
KEYS = [k for k, _, _ in SPELERS]
DOEL = {k: n for k, n, _ in SPELERS}
PLEK = {k: p for k, _, p in SPELERS}

# 4-3-3: plekcode, linie
FORMATIE = [('K', 'k'), ('LA', 'v'), ('CVL', 'v'), ('CVR', 'v'), ('RA', 'v'), ('ML', 'm'), ('MC', 'm'), ('MR', 'm'),
            ('LB', 'a'), ('SP', 'a'), ('RB', 'a')]
SCORE_W = {'K': 0, 'LA': 1, 'CVL': .5, 'CVR': .5, 'RA': 1, 'ML': 2, 'MC': 2, 'MR': 2, 'LB': 3, 'SP': 5, 'RB': 3}
ASSIST_W = {'K': .2, 'LA': 1.5, 'CVL': .5, 'CVR': .5, 'RA': 1.5, 'ML': 3, 'MC': 3, 'MR': 3, 'LB': 3, 'SP': 2, 'RB': 3}

WAGENAARS = {'naam': 'Sportpark Wagenaars', 'adres': 'Essche Heike', 'plaats': '5282JM Boxtel'}
# (datum, ronde, thuisploeg, uitploeg, doelpunten thuis, uit, accommodatie, veld, wedstrijdnr, MotM-winnaars)
UITSLAGEN = [
    ('2026-09-05', 6, 'Schijndel/DE WIT O23-2', ODC, 3, 3, {'naam': 'Sportpark Zuideinderpark', 'adres': 'Rooiseheide 20', 'plaats': '5481SG Schijndel'}, 'veld 3', 20795, ['test_5', 'rob']),
    ('2026-09-12', 5, ODC, 'sv O.S.S. 1920 O23-3', 8, 4, WAGENAARS, 'veld 2', 34431, ['test_2']),
    ('2026-09-19', 2, 'Dommelen O23-3', ODC, 0, 7, {'naam': "Sportpark 't Heike", 'adres': 'Loonderweg 15', 'plaats': '5551TE Valkenswaard'}, 'veld 1', 15657, ['test_5', 'test_10']),
    ('2026-09-26', 1, ODC, "UDI'19/Swiss Sense O23-4", 4, 4, WAGENAARS, 'veld 2', 42515, ['test_8']),
    ('2026-10-03', 4, 'FC Tilburg O23-1', ODC, 1, 2, {'naam': 'Sportpark Spoordijk', 'adres': 'Spoordijk 30', 'plaats': '5018GH Tilburg'}, 'veld 4', 21805, ['test_4']),
    ('2026-10-10', 3, ODC, 'VV Trinitas Oisterwijk O23-2', 2, 3, WAGENAARS, 'veld 1', 29523, ['test_3']),
    ('2026-10-24', 7, ODC, 'Zwaluw VFC O23-3', 3, 6, WAGENAARS, 'veld 1', 23688, ['test_4']),
    ('2026-11-07', 10, 'VV Trinitas Oisterwijk O23-2', ODC, 2, 1, {'naam': "Sportpark D'n Donk", 'adres': 'Sportlaan 22', 'plaats': '5062JK Oisterwijk'}, 'veld 1 - kgr', 25348, ['test_13']),
    ('2026-11-14', 11, ODC, 'FC Tilburg O23-1', 3, 2, WAGENAARS, 'veld 2', 41031, ['test_4']),
    ('2026-11-21', 12, 'sv O.S.S. 1920 O23-3', ODC, 3, 2, {'naam': 'Sportpark De Rusheuvel', 'adres': 'Rusheuvelstraat 59', 'plaats': '5346JH Oss'}, 'veld 2', 34901, ['test_5', 'test_4', 'test_2', 'test_9']),
    ('2026-11-26', 9, ODC, 'Dommelen O23-3', 6, 0, WAGENAARS, 'veld 1', 37255, ['test_1']),
    ('2026-11-28', 14, 'Zwaluw VFC O23-3', ODC, 1, 5, {'naam': 'Sportpark Bergenshuizen', 'adres': 'De Kikvorsch 5', 'plaats': '5262LX Vught'}, 'veld 3-Zwaluw VFC', 52228, ['test_5']),
    ('2026-12-05', 13, ODC, 'Schijndel/DE WIT O23-2', 3, 1, {'naam': 'Sportpark Molenwijk', 'adres': 'Molenwijk 3 A', 'plaats': '5282SH Boxtel'}, 'veld 1', 56828, ['test_11']),
]
PROGRAMMA = [('2026-12-12', '14:45', 8, "UDI'19/Swiss Sense O23-4", ODC, {'naam': 'Sportpark Parkzicht', 'adres': 'Parklaan 4', 'plaats': '5404NH Uden'}, 'veld 5', 47803)]
STAND = [  # zoals op voetbal.nl op 7 december 2026
    ('sv O.S.S. 1920 O23-3', 12, 8, 0, 4, 24, 57, 53), (ODC, 13, 7, 2, 4, 23, 49, 30),
    ("UDI'19/Swiss Sense O23-4", 11, 6, 2, 3, 20, 41, 25), ('Schijndel/DE WIT O23-2', 10, 5, 2, 3, 17, 36, 22),
    ('VV Trinitas Oisterwijk O23-2', 13, 5, 2, 6, 17, 24, 36), ('Zwaluw VFC O23-3', 12, 4, 2, 6, 14, 41, 44),
    ('FC Tilburg O23-1', 13, 4, 2, 7, 14, 34, 33), ('Dommelen O23-3', 10, 1, 2, 7, 5, 12, 51),
]
BOETELIJST = [  # concept §9.9
    ('Te laat (training)', 2), ('Te laat (wedstrijd)', 5), ('Geel', 10), ('Rood', 25), ('Verkeerde ingooi', 10),
    ('Niet douchen na de wedstrijd (uit)', 15), ('Niet douchen na de wedstrijd (thuis)', 5), ('Eigen goal', 15),
    ('Bal over het hek (wedstrijd)', 7.5), ('Bal over het hek (training)', 1), ('Wedstrijdkleding vergeten', 15),
    ('Penalty langsschieten', 15), ('Penalty veroorzaken', 10), ('Penalty missen', 5), ('Flesje kapotmaken', 10),
    ('Bier knoeien', 5), ('Blunder', 10), ('Niet afmelden training', 5), ('Niet afmelden wedstrijd', 10),
    ('1v1 missen', 5), ('Shampoo lenen', 1), ('Kotsen voor/tijdens wedstrijd', 7.5), ('Kramp', 1),
    ('Niet opdagen wedstrijd', 2), ('Polo / vest niet aan', 10),
]
BOETE_ID = {naam: f'b{i + 1}' for i, (naam, _) in enumerate(BOETELIJST)}

d = date.fromisoformat
iso = lambda x: x.isoformat()
pick = lambda w: R.choices(list(w), weights=list(w.values()))[0]


def kies_selecties():
    """Per speler precies zoveel wedstrijden als voetbal.nl telt; MotM-winnaars staan in hun wedstrijd."""
    sel = [set(u[9]) for u in UITSLAGEN]
    for k in sorted(KEYS, key=lambda k: -DOEL[k]):
        nodig = DOEL[k] - sum(k in s for s in sel)
        assert nodig >= 0, k
        vrij = [i for i in range(len(UITSLAGEN)) if k not in sel[i]]
        R.shuffle(vrij)
        for i in sorted(vrij, key=lambda i: len(sel[i]))[:nodig]: sel[i].add(k)
    return sel


def opstelling(spelers, vast=None):
    """11 basisspelers op een plek (met voorkeur voor hun linie), de rest op de bank."""
    vrij = list(spelers); R.shuffle(vrij)
    basis = dict(vast or {})
    for k in basis.values(): vrij.remove(k)
    for plek, linie in FORMATIE:
        if plek in basis: continue
        voorkeur = [k for k in vrij if PLEK.get(k, 'm') == linie]
        if linie == 'k': voorkeur.sort(key=lambda k: k != 'test_6')  # test_6 is de vaste keeper
        k = (voorkeur or [k for k in vrij if PLEK.get(k) != 'k'] or vrij)[0]
        basis[plek] = k; vrij.remove(k)
    return basis, vrij


def wissels(basis, bank, doorwissel=False):
    veld = dict(basis); uit_geweest = []; out = []
    minuten = sorted(R.randint(46, 82) for _ in bank)  # op volgorde wisselen, zodat 'uit' altijd op het veld staat
    for k, m in zip(bank, minuten):
        plek = R.choice([p for p in veld if p != 'K'])
        out.append({'min': m, 'in': k, 'uit': veld[plek]})
        uit_geweest.append(veld[plek]); veld[plek] = k
    if doorwissel and uit_geweest:  # een gewisselde speler komt terug (doorwisselen mag, §16)
        terug = out[0]['uit']; laatste = out[-1]
        out.append({'min': min(88, laatste['min'] + 4), 'in': terug, 'uit': laatste['in']})
    return out


def veld_op(basis, ws, minuut):
    veld = dict(basis)
    for w in ws:
        if w['min'] <= minuut:
            plek = next(p for p, k in veld.items() if k == w['uit']); veld[plek] = w['in']
    return veld


def doelpunten(basis, ws, aantal, eigen=0, gast_eerst=None):
    minuten = sorted(R.sample(range(2, 91), aantal))
    eigen_idx = set(R.sample(range(aantal), eigen))
    out = []
    for i, m in enumerate(minuten):
        veld = veld_op(basis, ws, m)
        if i in eigen_idx: out.append({'min': m, 'door': 'eigen', 'assist': None}); continue
        plekken = {p: SCORE_W[p] for p in veld}
        door = veld[pick(plekken)]
        if gast_eerst and gast_eerst in veld.values(): door, gast_eerst = gast_eerst, None
        assist = None
        if R.random() < .7:
            kandidaten = {p: ASSIST_W[p] for p, k in veld.items() if k != door}
            assist = veld[pick(kandidaten)]
        out.append({'min': m, 'door': door, 'assist': assist})
    return out


def stemmen(kandidaten, winnaars):
    accounts = [k for k in kandidaten if not k.startswith('gast')]
    n = R.randint(11, 14)
    w = max(2, n // (len(winnaars) + 1)) if len(winnaars) > 1 else R.randint(4, 6)
    uit = {k: w for k in winnaars}
    rest = n - w * len(winnaars)
    anderen = [k for k in accounts if k not in winnaars]
    while rest > 0 and anderen:
        k = R.choice(anderen)
        if uit.get(k, 0) < w - 1: uit[k] = uit.get(k, 0) + 1; rest -= 1
        elif all(uit.get(a, 0) >= w - 1 for a in anderen): break
    return uit


def maak():
    sel = kies_selecties()
    wedstrijden, ritten = [], {k: 0 for k in KEYS}
    for i, (dt, ronde, thuis, uit, gt, gu, loc, veld, nr, motm) in enumerate(UITSLAGEN):
        odc_thuis = thuis == ODC
        voor, tegen = (gt, gu) if odc_thuis else (gu, gt)
        spelers = sorted(sel[i], key=KEYS.index)
        vast, gast_goal = None, None
        if ronde == 5: spelers.append('gast:1'); vast = {'RB': 'gast:1'}; gast_goal = 'gast:1'   # gast in de basis die scoort
        if ronde == 2: spelers.append('gast:2')                                                  # gast als invaller
        basis, bank = opstelling(spelers, vast)
        ws = wissels(basis, bank, doorwissel=(ronde == 1))
        goals = doelpunten(basis, ws, voor, eigen=1 if ronde in (5, 9) else 0, gast_eerst=gast_goal)
        accounts = [k for k in spelers if not k.startswith('gast')]
        reacties = {k: 'ja' for k in accounts}
        for k in KEYS:
            if k not in reacties and R.random() < .7: reacties[k] = 'nee'
        rijders = []
        if not odc_thuis:
            rijders = sorted(accounts, key=lambda k: (ritten[k], R.random()))[:3]
            for k in rijders: ritten[k] += 1
        wedstrijden.append({
            'id': f'w{ronde}', 'datum': dt, 'tijd': None, 'ronde': ronde, 'thuis': thuis, 'uit': uit,
            'odcThuis': odc_thuis, 'tegenstander': uit if odc_thuis else thuis, 'status': 'gespeeld',
            'voor': voor, 'tegen': tegen, 'locatie': {**loc, 'veld': veld}, 'nr': nr,
            'selectie': spelers, 'basis': basis, 'wissels': ws, 'goals': goals,
            'motm': {'winnaars': motm, 'stemmen': stemmen(spelers, motm)},
            'reacties': reacties, 'rijders': rijders, 'gepubliceerd': True,
        })
    # De wedstrijd die nog komt: opstelling gepubliceerd, aanwezigheid deels doorgegeven, Rob rijdt.
    dt, tijd, ronde, thuis, uit, loc, veld, nr = PROGRAMMA[0]
    pool = [k for k in KEYS if k != 'rob']; R.shuffle(pool)
    reacties = {'rob': 'ja', **{k: 'ja' for k in pool[:10]}, **{k: 'nee' for k in pool[10:13]}}
    ja = [k for k in KEYS if reacties.get(k) == 'ja']
    basis, bank = opstelling(ja)
    rijders = ['rob'] + sorted([k for k in ja if k != 'rob'], key=lambda k: (ritten[k], R.random()))[:2]
    wedstrijden.append({
        'id': f'w{ronde}', 'datum': dt, 'tijd': tijd, 'ronde': ronde, 'thuis': thuis, 'uit': uit, 'odcThuis': False,
        'tegenstander': thuis, 'status': 'gepland', 'voor': None, 'tegen': None,
        'locatie': {**loc, 'veld': veld}, 'nr': nr, 'selectie': ja, 'basis': basis, 'wissels': [], 'goals': [],
        'motm': None, 'reacties': reacties, 'rijders': rijders, 'gepubliceerd': True, 'verzamelen': None,
    })

    # Trainingen: elke donderdag op Sportpark Molenwijk (niet op de inhaaldonderdag met een wedstrijd).
    wedstrijddagen = {w['datum'] for w in wedstrijden}
    activiteiten, t = [], d('2026-09-03')
    trouw = {k: .45 + .5 * DOEL[k] / 13 for k in KEYS}
    while t <= d('2026-12-17'):
        if iso(t) not in wedstrijddagen:
            reacties = {}
            for k in KEYS:
                if t <= VANDAAG:
                    r = R.random()
                    if r < trouw[k]: reacties[k] = 'ja'
                    elif r < trouw[k] + (1 - trouw[k]) * .8: reacties[k] = 'nee'
                else:
                    kans = .6 if t <= VANDAAG + timedelta(days=7) else .25
                    if k != 'rob' and R.random() < kans: reacties[k] = 'ja' if R.random() < trouw[k] else 'nee'
            activiteiten.append({'id': f't{iso(t)}', 'soort': 'training', 'titel': 'Training', 'datum': iso(t),
                                 'locatie': 'Sportpark Molenwijk', 'reacties': reacties})
        t += timedelta(days=7)
    activiteiten.append({'id': 'o1', 'soort': 'overig', 'titel': 'Teamavond', 'datum': '2026-12-19', 'locatie': None,
                         'reacties': {k: 'ja' for k in R.sample(KEYS, 7)} | {k: 'nee' for k in R.sample(KEYS, 2)}})

    # Boetes, door de spelercoach (rob) uitgedeeld op training- en wedstrijddagen.
    boetes = []
    def boete(dag, k, naam):
        betaald = None
        dagen_oud = (VANDAAG - d(dag)).days
        if R.random() < (.75 if dagen_oud > 14 else .2):
            betaald = iso(min(VANDAAG, d(dag) + timedelta(days=R.randint(2, 20))))
        boetes.append({'id': f'f{len(boetes) + 1}', 'datum': dag, 'speler': k, 'boete': BOETE_ID[naam], 'door': 'rob', 'betaald': betaald})
    for a in activiteiten:
        if a['soort'] != 'training' or d(a['datum']) > VANDAAG: continue
        for k in KEYS:
            r = a['reacties'].get(k)
            if r == 'ja' and R.random() < .07: boete(a['datum'], k, 'Te laat (training)')
            elif r == 'ja' and R.random() < .03: boete(a['datum'], k, 'Bal over het hek (training)')
            elif r is None and R.random() < .4: boete(a['datum'], k, 'Niet afmelden training')
    wedstrijdboetes = {'Te laat (wedstrijd)': .04, 'Geel': .05, 'Bier knoeien': .03, 'Kramp': .04, '1v1 missen': .04,
                       'Blunder': .02, 'Verkeerde ingooi': .02, 'Niet douchen na de wedstrijd (thuis)': .015}
    for w in wedstrijden:
        if w['status'] != 'gespeeld': continue
        for k in w['selectie']:
            if k.startswith('gast'): continue
            for naam, kans in wedstrijdboetes.items():
                if R.random() < kans: boete(w['datum'], k, naam); break
    w7 = next(w for w in wedstrijden if w['ronde'] == 7)
    boete(w7['datum'], next(k for k in w7['selectie'] if PLEK.get(k) == 'v'), 'Rood')
    boete('2026-11-21', 'test_4', 'Penalty missen')  # test_4 speelde in Oss (MotM)
    boetes.sort(key=lambda b: (b['datum'], b['id']))
    for i, b in enumerate(boetes): b['id'] = f'f{i + 1}'

    # Kratjes: het beurtsysteem zelf simuleren (minst gehaald, dan langst geleden, dan op naam).
    kratjes, telling, laatst = [], {k: 0 for k in KEYS}, {k: '' for k in KEYS}
    naam = lambda k: 'Rob' if k == 'rob' else f'Test{k.split("_")[1]}'
    for dag in ['2026-09-12', '2026-09-26', '2026-10-10', '2026-10-24', '2026-11-14', '2026-11-26', '2026-12-03', '2026-12-05']:
        k = min(KEYS, key=lambda k: (telling[k], laatst[k], naam(k)))
        kratjes.append({'datum': dag, 'speler': k, 'door': 'rob'}); telling[k] += 1; laatst[k] = dag

    berichten = [
        {'id': 'n3', 'datum': '2026-12-07', 'vast': True, 'door': 'rob', 'titel': 'Laatste wedstrijd van de najaarscompetitie',
         'tekst': "Zaterdag 12 december spelen we uit tegen UDI'19/Swiss Sense O23-4 in Uden. Aftrap 14:45 op Sportpark Parkzicht, veld 5. Geef je aanwezigheid door in de app."},
        {'id': 'n2', 'datum': '2026-12-05', 'vast': False, 'door': 'rob', 'titel': 'ODC wint van Schijndel/DE WIT',
         'tekst': 'Met 3-1 gewonnen op Sportpark Molenwijk. We staan tweede, één punt achter O.S.S.'},
        {'id': 'n1', 'datum': '2026-12-01', 'vast': False, 'door': 'rob', 'titel': 'Nieuwe teamapp',
         'tekst': 'Vanaf nu regelen we aanwezigheid, opstelling, boetes en kratjes in deze app. Wachtwoord kwijt? Vraag de admin om een tijdelijk wachtwoord.'},
    ]
    nov = [(w, g) for w in wedstrijden if w['datum'].startswith('2026-11') for g in w['goals'] if g['door'] in DOEL]
    keuze = R.sample(nov, 3)
    polls = [
        {'id': 'p2', 'vraag': 'Doelpunt van de maand november?', 'gemaakt': '2026-12-01', 'sluit': '2026-12-10', 'anoniem': False, 'door': 'rob',
         'opties': [{'speler': g['door'], 'wedstrijd': w['id'], 'min': g['min']} for w, g in keuze],
         'stemmen': {k: R.randrange(3) for k in R.sample([k for k in KEYS if k != 'rob'], 9)}},
        {'id': 'p1', 'vraag': 'Teamavond in december?', 'gemaakt': '2026-11-20', 'sluit': '2026-12-01', 'anoniem': True, 'door': 'rob',
         'opties': ['Ja, zaterdag 19 december', 'Liever in januari', 'Ik kan niet'],
         'stemmen': {k: R.choices([0, 1, 2], [6, 3, 1])[0] for k in R.sample(KEYS, 13)}},
    ]
    return {
        'vandaag': iso(VANDAAG), 'odc': ODC,
        'competitie': {'naam': 'Onder 23 Zaterdag, 1e klasse 17, najaar', 'bijgewerkt': '2026-12-07',
                       'url': 'https://www.voetbal.nl/team/T400044532/overzicht',
                       'stand': [{'pos': i + 1, 'team': t, 'g': g, 'w': w, 'gl': gl, 'v': v, 'p': p, 'dv': dv, 'dt': dt}
                                 for i, (t, g, w, gl, v, p, dv, dt) in enumerate(STAND)]},
        'formatie': [p for p, _ in FORMATIE],
        'wedstrijden': sorted(wedstrijden, key=lambda w: w['datum']),
        'activiteiten': activiteiten, 'boetelijst': [{'id': BOETE_ID[n], 'naam': n, 'bedrag': b} for n, b in BOETELIJST],
        'boetes': boetes, 'kratjes': kratjes, 'berichten': berichten, 'polls': polls,
    }


def controleer(D):
    ws = [w for w in D['wedstrijden'] if w['status'] == 'gespeeld']
    assert sum(w['voor'] for w in ws) == 49 and sum(w['tegen'] for w in ws) == 30, 'doelsaldo zoals voetbal.nl'
    for k in KEYS: assert sum(k in w['selectie'] for w in ws) == DOEL[k], f'selecties {k}'
    for w in ws:
        assert len(w['goals']) == w['voor'], w['id']
        assert set(w['motm']['winnaars']) <= set(w['selectie']), w['id']
        top = max(w['motm']['stemmen'].values())
        assert sorted(k for k, n in w['motm']['stemmen'].items() if n == top) == sorted(w['motm']['winnaars']), w['id']
        assert len(w['basis']) == 11 and len(set(w['basis'].values())) == 11, w['id']
        for g in w['goals']:
            if g['door'] == 'eigen': continue
            veld = set(veld_op(w['basis'], w['wissels'], g['min']).values())
            assert g['door'] in veld and (g['assist'] is None or g['assist'] in veld), (w['id'], g)
    motm = {k: sum(k in w['motm']['winnaars'] for w in ws) for k in KEYS}
    assert motm['test_4'] == 4 and motm['test_5'] == 4 and motm['test_2'] == 2 and motm['rob'] == 1, motm


if __name__ == '__main__':
    D = maak()
    controleer(D)
    out = Path(__file__).resolve().parent.parent / 'tests' / 'voorbeelddata.js'
    out.write_text('// VOORBEELDDATA voor het concept van de pagina\'s. Gemaakt door scripts/voorbeelddata.py; niet met de hand aanpassen.\n'
                   '// Vervalt per sectie zodra die sectie echte tabellen in de database krijgt.\n'
                   'export const DEMO = ' + json.dumps(D, ensure_ascii=False, separators=(',', ':')) + ';\n', encoding='utf-8')
    print('voorbeelddata.js geschreven:', out.stat().st_size, 'bytes,', len(D['wedstrijden']), 'wedstrijden,', len(D['activiteiten']), 'activiteiten,', len(D['boetes']), 'boetes')
