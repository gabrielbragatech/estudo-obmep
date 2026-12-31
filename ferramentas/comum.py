#!/usr/bin/env python3
"""Código comum das ferramentas do chat: lê o catálogo, os dados do app e a fila de importação.

Nada aqui grava em dados/. Só leitura.
"""
import glob
import json
import os
import re
from datetime import datetime, timedelta, timezone

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DADOS = os.path.join(RAIZ, 'dados')
ENTRADA = os.path.join(DADOS, 'entrada')
# Questões "gastas" no chat sem terem sido feitas (ex.: demonstração resolvida pelo Claude). Não entram no app.
GASTAS = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'gastas.json')
FONTE = 'obmep-n3-f1'
RESERVA_PADRAO = [2005, 2007, 2012, 2017, 2018, 2022, 2023, 2024]
TIPOS_ERRO = ['Leitura', 'Modelagem', 'Conceito', 'Conta', 'Rigor', 'Tempo', 'Outro']
CONFIANCAS = ['certeza', 'duvida', 'chute']

RE_ID = re.compile(r'obmep-n3-f1-(\d{4})-q0?(\d{1,2})\b')
RE_ROTULO = re.compile(r'OBMEP\s*(\d{4}).*?1\s*[ªa°º]?\s*fase.*?N(?:[íi]vel)?\s*3.*?Q(?:uest[ãa]o)?\s*0?(\d{1,2})\b', re.I)
RE_ID_BLOCO = re.compile(r'obmep[-_\s]?(\d{4})[-_\s]?1f[-_\s]?n3[-_\s]?q0?(\d{1,2})\b', re.I)


def hoje():
    """Data de hoje em São Paulo (a máquina pode estar em UTC)."""
    try:
        from zoneinfo import ZoneInfo
        return datetime.now(ZoneInfo('America/Sao_Paulo')).strftime('%Y-%m-%d')
    except Exception:
        return datetime.now(timezone(timedelta(hours=-3))).strftime('%Y-%m-%d')


def ler_json(caminho, padrao=None):
    try:
        with open(caminho, encoding='utf-8-sig') as f:
            return json.load(f)
    except FileNotFoundError:
        return padrao


def id_questao(ano, n):
    return f'{FONTE}-{int(ano)}-q{int(n):02d}'


def id_de_texto(s):
    """Reconhece o id do catálogo num rótulo ("OBMEP 2010 · 1ª fase N3 · Q19") ou id de bloco ("obmep2010-1f-n3-q19")."""
    for rx in (RE_ID, RE_ROTULO, RE_ID_BLOCO):
        m = rx.search(str(s or ''))
        if m:
            return id_questao(m.group(1), m.group(2))
    return None


class Catalogo:
    def __init__(self):
        fam = ler_json(os.path.join(RAIZ, 'catalogo', 'familias.json'), {})
        self.assuntos = {a['id']: a for a in fam.get('assuntos', [])}
        self.familias = {f['id']: f for f in fam.get('familias', [])}
        fonte = ler_json(os.path.join(RAIZ, 'catalogo', 'fontes', f'{FONTE}.json'), {})
        self.provas = {}
        self.questoes = {}
        for p in fonte.get('provas', []):
            self.provas[p['ano']] = p
            for q in p.get('questoes', []):
                q = dict(q, ano=p['ano'], prova=p['id'])
                self.questoes[q['id']] = q

    def questao(self, qid):
        return self.questoes.get(qid)

    def rotulo(self, q):
        return f"OBMEP {q['ano']} · 1ª fase N3 · Q{q['n']}"

    def rotulo_completo(self, q):
        return f"{self.rotulo(q)} ({q['apelido']})" if q.get('apelido') else self.rotulo(q)

    def nome_familia(self, fid):
        f = self.familias.get(fid)
        return f['nome'] if f else (fid or '')

    def nome_assunto(self, aid):
        a = self.assuntos.get(aid)
        return a['curto'] if a else aid


def anos_reservados():
    cfg = ler_json(os.path.join(DADOS, 'config.json'), {}) or {}
    provas = ((cfg.get('simulado') or {}).get('provas')) or []
    anos = sorted({int(m.group(1)) for p in provas for m in [re.search(r'(\d{4})$', p)] if m})
    return anos or RESERVA_PADRAO


def ler_bloco(caminho):
    """Lê um arquivo CADERNO-IMPORT v1 e devolve (json, texto). json é None se não parsear."""
    with open(caminho, encoding='utf-8-sig') as f:
        txt = f.read()
    m = re.search(r'CADERNO-IMPORT\s+v1', txt, re.I)
    corpo = txt[m.end():] if m else txt
    i, j = corpo.find('{'), corpo.rfind('}')
    try:
        return json.loads(corpo[i:j + 1]), txt
    except Exception:
        return None, txt


def arquivos_fila(incluir_processados=True):
    pastas = [ENTRADA]
    if incluir_processados:
        pastas += [os.path.join(ENTRADA, 'importados'), os.path.join(ENTRADA, 'com-erro')]
    out = []
    for pasta in pastas:
        out += sorted(glob.glob(os.path.join(pasta, '*.txt')) + glob.glob(os.path.join(pasta, '*.bloco')))
    return out


def feitas():
    """Tudo que já foi feito: {id_catalogo: [registros]} juntando app (tentativas/erros) e fila (pendente e processada).

    Cada registro: dict(origem, data, resultado, confianca, resposta, arquivo).
    """
    out = {}

    def add(qid, **r):
        if qid:
            out.setdefault(qid, []).append(r)

    for t in ler_json(os.path.join(DADOS, 'tentativas.json'), []) or []:
        qid = t.get('questao') or id_de_texto(t.get('rotulo'))
        add(qid, origem=f"app:{t.get('tipo') or t.get('modo') or ''}", data=t.get('data'),
            resultado='acerto' if t.get('certo') else 'erro', confianca=t.get('confianca'), resposta=t.get('resposta'), arquivo=None)
    for e in ler_json(os.path.join(DADOS, 'erros.json'), []) or []:
        qid = e.get('questao') or id_de_texto(e.get('rotulo'))
        add(qid, origem='app:erro', data=e.get('data'), resultado='erro', confianca=None, resposta=None, arquivo=None)
    for arq in arquivos_fila():
        d, txt = ler_bloco(arq)
        nome = os.path.relpath(arq, DADOS)
        pendente = os.path.dirname(arq) == ENTRADA
        if d:
            for it in d.get('feitas', []) or []:
                qid = (it.get('catalogo') if isinstance(it, dict) else None) or id_de_texto((it or {}).get('questao')) or id_de_texto((it or {}).get('id'))
                add(qid, origem='fila' if pendente else 'fila:processada', data=it.get('data'), resultado=it.get('resultado'),
                    confianca=it.get('confianca'), resposta=it.get('resposta'), arquivo=nome)
            for it in d.get('erros', []) or []:
                qid = (it.get('catalogo') if isinstance(it, dict) else None) or id_de_texto((it or {}).get('questao')) or id_de_texto((it or {}).get('id'))
                add(qid, origem='fila' if pendente else 'fila:processada', data=it.get('data'), resultado='erro',
                    confianca=it.get('confianca'), resposta=it.get('resposta'), arquivo=nome)
        else:
            for m in RE_ID.finditer(txt):
                add(id_questao(m.group(1), m.group(2)), origem='fila?', data=None, resultado='?', confianca=None, resposta=None, arquivo=nome)
    for g in ler_json(GASTAS, []) or []:
        add(g.get('id'), origem='gasta', data=g.get('data'), resultado=g.get('motivo') or 'gasta', confianca=None, resposta=None, arquivo='ferramentas/gastas.json')
    return out
