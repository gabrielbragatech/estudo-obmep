#!/usr/bin/env python3
"""Estado rápido do estudo: versão do app, última vez aberto, fila pendente, totais e últimas questões.

Uso: python3 ferramentas/estado.py [--dias 7]
"""
import argparse
import os
import re
import sys
from datetime import datetime, timedelta

sys.dont_write_bytecode = True  # sem __pycache__ na pasta do Gabriel
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import comum  # noqa: E402


def ultima_abertura():
    log = os.path.join(comum.DADOS, 'registro.log')
    if not os.path.exists(log):
        return None, None
    inicio = fim = None
    with open(log, encoding='utf-8', errors='replace') as f:
        for linha in f:
            if 'servidor iniciado' in linha:
                inicio = linha[:19]
            elif 'servidor encerrado' in linha:
                fim = linha[:19]
    return inicio, fim


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--dias', type=int, default=7)
    args = ap.parse_args()

    cat = comum.Catalogo()
    versao = open(os.path.join(comum.RAIZ, 'servidor', 'versao.txt'), encoding='utf-8').read().strip()
    aberto = os.path.exists(os.path.join(comum.DADOS, '.porta'))
    inicio, fim = ultima_abertura()
    print(f'app versão {versao} · {"ABERTO agora" if aberto else "fechado"} · último início {inicio or "?"} UTC · último fim {fim or "?"} UTC')

    pendentes = [os.path.basename(a) for a in comum.arquivos_fila(incluir_processados=False)]
    print(f'fila pendente: {len(pendentes)} arquivo(s)' + (f' (de {pendentes[0]} a {pendentes[-1]})' if pendentes else ''))
    com_erro = os.path.join(comum.ENTRADA, 'com-erro')
    if os.path.isdir(com_erro) and os.listdir(com_erro):
        print(f'ATENÇÃO: {len(os.listdir(com_erro))} arquivo(s) em entrada/com-erro (o app recusou): {", ".join(sorted(os.listdir(com_erro))[-3:])}')

    tent = comum.ler_json(os.path.join(comum.DADOS, 'tentativas.json'), []) or []
    erros = comum.ler_json(os.path.join(comum.DADOS, 'erros.json'), []) or []
    ideias = comum.ler_json(os.path.join(comum.DADOS, 'ideias.json'), []) or []
    abertos = [e for e in erros if e.get('status') != 'resolvido']
    hoje = comum.hoje()
    vencidas = [e for e in abertos if e.get('proxima') and e['proxima'] <= hoje]
    print(f'no app: {len(tent)} tentativas · {len(erros)} erros ({len(abertos)} abertos, {len(vencidas)} com revisão vencida) · {len(ideias)} ideias')

    done = comum.feitas()
    reserva = set(comum.anos_reservados())
    total = sum(1 for q in cat.questoes.values() if q['ano'] not in reserva)
    feitas_fora = sum(1 for qid in done if (cat.questao(qid) or {}).get('ano') not in reserva and cat.questao(qid))
    print(f'questões do banco fora da reserva: {feitas_fora}/{total} feitas (app + fila)')

    limite = (datetime.strptime(hoje, '%Y-%m-%d') - timedelta(days=args.dias)).strftime('%Y-%m-%d')
    regs = []
    for qid, lista in done.items():
        for r in lista:
            if r.get('data') and r['data'] >= limite and r['origem'] != 'app:erro':
                regs.append((r['data'], qid, r))
    # a mesma questão aparece no app e no arquivo já importado da fila: conta uma vez só
    vistos = set()
    unicos = []
    for data, qid, r in sorted(regs, key=lambda x: (x[0], x[1], not x[2]['origem'].startswith('app'))):
        chave = (data, qid, r['resultado'])
        if chave in vistos:
            continue
        vistos.add(chave)
        unicos.append((data, qid, r))
    regs = unicos
    print(f'\núltimos {args.dias} dias ({len(regs)} registros):')
    por_dia = {}
    for data, qid, r in regs:
        por_dia.setdefault(data, []).append((qid, r))
    for data in sorted(por_dia):
        itens = por_dia[data]
        acertos = sum(1 for _, r in itens if r['resultado'] == 'acerto')
        desc = ', '.join(f"{re.sub(r'^obmep-n3-f1-', '', qid)} {'✓' if r['resultado'] == 'acerto' else '✗'}{('·' + r['confianca'][:3]) if r.get('confianca') else ''}" for qid, r in itens)
        print(f'  {data}: {acertos}/{len(itens)}  {desc}')


if __name__ == '__main__':
    main()
