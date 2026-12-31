#!/usr/bin/env python3
"""Placar de confiança (regras em servidor/lib/placar.js), lido direto de dados/tentativas.json.

Uso (na pasta EstudoOBMEP):
  python3 ferramentas/placar.py            tudo
  python3 ferramentas/placar.py --dias 7   últimos 7 dias
  python3 ferramentas/placar.py --desde 2026-11-20
Obs.: a fila em dados/entrada ainda não importada não entra (abra o app para importar).
"""
import argparse, json, datetime, collections, os
P = {'certezaCerta': 5, 'certezaErrada': -5, 'duvidaCerta': 2, 'revisaoCerta': 3}
VIGENCIA_DUVIDA = '2026-12-08'  # dúvida certa vale +2 a partir desta data (pedido dele, 08/12/2026); antes, 0
P2F = {'nova': 30, 'revisao': 18}  # 2ª fase no placar (regra 21c, 29/12/2026); dados/segunda.json
def pontuar2f(r):
    try:
        itens, certos = int(r.get('itens')), int(r.get('certos'))
    except Exception:
        return 0
    if itens < 1 or certos < 0: return 0
    base = P2F['revisao'] if r.get('revisao') else P2F['nova']
    return int(base * min(certos, itens) / itens + 0.5)
def categoria(t):
    if t.get('abandonada') or t.get('certo') is None or not t.get('confianca'): return None
    if t.get('tipo') == 'simulado' or t.get('modo') == 'simulado': return None
    rev = t.get('tipo') == 'revisao' or t.get('refeita') is True  # regra 3b (03/12/2026): antiga refeita = revisão
    if t.get('dica'): return 'revisaoComDica' if rev else 'comDica'
    if t['confianca'] == 'certeza':
        if rev: return 'revisaoCerta' if t['certo'] else 'revisaoErrada'
        return 'certezaCerta' if t['certo'] else 'certezaErrada'
    if not rev and t['confianca'] == 'duvida' and t['certo']: return 'duvidaCerta'
    return 'revisaoInsegura' if rev else 'insegura'
def pontuar(t, c):
    if c == 'duvidaCerta': return P['duvidaCerta'] if (t.get('data') or '') >= VIGENCIA_DUVIDA else 0
    return P.get(c, 0)
def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--dias', type=int); ap.add_argument('--desde'); a = ap.parse_args()
    raiz = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    ts = json.load(open(os.path.join(raiz, 'dados', 'tentativas.json'), encoding='utf-8'))
    desde = a.desde
    if a.dias: desde = (datetime.date.today() - datetime.timedelta(days=a.dias - 1)).isoformat()
    if desde: ts = [t for t in ts if (t.get('data') or '') >= desde]
    por = collections.defaultdict(lambda: [0, 0]); pontos = maximo = 0
    for t in ts:
        c = categoria(t)
        if not c: continue
        p = pontuar(t, c); por[c][0] += 1; por[c][1] += p; pontos += p
        maximo += 3 if (t.get('tipo') == 'revisao' or t.get('refeita') is True) else 5
    arq2 = os.path.join(raiz, 'dados', 'segunda.json')
    s2 = json.load(open(arq2, encoding='utf-8')) if os.path.exists(arq2) else []
    if desde: s2 = [r for r in s2 if (r.get('data') or '') >= desde]
    p2 = sum(pontuar2f(r) for r in s2); m2 = sum(P2F['revisao'] if r.get('revisao') else P2F['nova'] for r in s2)
    pontos += p2; maximo += m2
    print(f"PLACAR DE CONFIANÇA{' desde ' + desde if desde else ' (tudo)'}: {pontos} de {maximo}" + (f" ({round(100*max(0,pontos)/maximo)}%)" if maximo else ''))
    nomes = [('certezaCerta', 'certeza e certa (+5)'), ('certezaErrada', 'certeza e errada (−5)'), ('duvidaCerta', 'dúvida e certa (+2 desde 08/12)'), ('insegura', 'dúvida errada/chute (0)'), ('comDica', 'com dica (0)'),
             ('revisaoCerta', 'revisão certa c/ certeza (+3)'), ('revisaoErrada', 'revisão errada c/ certeza (0)'), ('revisaoInsegura', 'revisão insegura (0)'), ('revisaoComDica', 'revisão com dica (0)')]
    for k, n in nomes:
        if por[k][0]: print(f"  {n}: {por[k][0]} → {por[k][1]:+d}")
    if s2: print(f"  2ª fase (regra 21c, +30 nova / +18 revisão, proporcional aos itens): {len(s2)} → {p2:+d} (máx. {m2})")
if __name__ == '__main__': main()
