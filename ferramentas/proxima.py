#!/usr/bin/env python3
"""Próxima questão para o chat: lista o que ainda não foi feito (fora dos anos de simulado) e recorta a imagem.

Uso (na pasta EstudoOBMEP):
  python3 ferramentas/proxima.py                          lista todas as candidatas
  python3 ferramentas/proxima.py -a algebra,logica -f 3   filtra por assunto e faixa
  python3 ferramentas/proxima.py --sem-figura --sortear   sorteia uma entre as candidatas
  python3 ferramentas/proxima.py --recortar obmep-n3-f1-2010-q19     gera ferramentas/recortes/<id>.png
  python3 ferramentas/proxima.py --solucao obmep-n3-f1-2010-q19      recorta a solução oficial
  python3 ferramentas/proxima.py --feitas [-a ...]        lista o que já foi feito, com data e resultado
  python3 ferramentas/proxima.py --rodizio [--sortear]    revisões do dia (regra 3b) + área do rodízio (regra fixa de 22/11)
  python3 ferramentas/proxima.py --antigas [-a ...]       revisões antigas (regra 3b): já feitas há 30+ dias, mais antiga primeiro

Assuntos: aritmetica, algebra, combinatoria, probabilidade, geometria, logica. Faixas: 1, 2, 3.
"""
import argparse
import os
import random
import shutil
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True  # sem __pycache__ na pasta do Gabriel
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import comum  # noqa: E402

RECORTES = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'recortes')


def candidatas(cat, done, args):
    reserva = set(comum.anos_reservados())
    assuntos = set(args.assunto.split(',')) if args.assunto else None
    faixas = {int(x) for x in args.faixa.split(',')} if args.faixa else None
    familias = set(args.familia.split(',')) if args.familia else None
    out = []
    for q in cat.questoes.values():
        if q['ano'] in reserva and not args.com_reserva:
            continue
        if q['id'] in done and not args.feitas:
            continue
        if q['id'] not in done and args.feitas:
            continue
        if assuntos and q['assunto'] not in assuntos:
            continue
        if faixas and q['faixa'] not in faixas:
            continue
        if familias and not ({q.get('familia'), q.get('familia2')} & familias):
            continue
        if args.sem_figura and q.get('figura'):
            continue
        if args.ano and q['ano'] != args.ano:
            continue
        out.append(q)
    out.sort(key=lambda q: (q['ano'], q['n']))
    return out


def linha(cat, q, done=None):
    fam = cat.nome_familia(q.get('familia'))
    if q.get('familia2'):
        fam += f" + {cat.nome_familia(q['familia2'])}"
    s = f"{q['id']:<24} f{q['faixa']}  {cat.nome_assunto(q['assunto']):<13} {fam:<50} {'fig' if q.get('figura') else '   '}  {q.get('apelido', '')}"
    if done is not None:
        regs = done.get(q['id'], [])
        s += '  | ' + '; '.join(f"{r['data'] or '?'} {r['resultado']}{(' ' + r['confianca']) if r.get('confianca') else ''} ({r['origem']})" for r in regs)
    return s


def renderizar(pdf, pagina, dpi):
    """Devolve o caminho de um PNG da página (1-based) do PDF, numa pasta temporária."""
    if not shutil.which('pdftoppm'):
        sys.exit('pdftoppm não encontrado (pacote poppler-utils).')
    pasta = tempfile.mkdtemp(prefix='recorte-')
    base = os.path.join(pasta, 'p')
    subprocess.run(['pdftoppm', '-r', str(dpi), '-f', str(pagina), '-l', str(pagina), '-png', pdf, base], check=True)
    arquivos = sorted(os.listdir(pasta))
    if not arquivos:
        sys.exit(f'não consegui renderizar a página {pagina} de {pdf}')
    return os.path.join(pasta, arquivos[0]), pasta


def recortar(cat, qid, solucao=False, dpi=200, margem=0.006, margem_x=0.0015):
    """margem (vertical) e margem_x (horizontal) são frações da página; a horizontal é pequena para não pegar a coluna vizinha."""
    from PIL import Image
    q = cat.questao(qid)
    if not q:
        sys.exit(f'questão {qid} não existe no catálogo.')
    prova = cat.provas[q['ano']]
    pdf = os.path.join(comum.RAIZ, prova['solucao'] if solucao else prova['arquivo'])
    rects = q.get('solucaoRecorte' if solucao else 'recorte') or []
    if not rects:
        sys.exit(f'{qid}: sem {"solucaoRecorte" if solucao else "recorte"} no catálogo.')
    if not os.path.exists(pdf):
        sys.exit(f'PDF não encontrado: {pdf}')
    pedacos = []
    pastas = []
    for pagina, x0, y0, x1, y1 in rects:
        png, pasta = renderizar(pdf, int(pagina), dpi)
        pastas.append(pasta)
        im = Image.open(png)
        W, H = im.size
        caixa = (int(max(0, x0 - margem_x) * W), int(max(0, y0 - margem) * H), int(min(1, x1 + margem_x) * W), int(min(1, y1 + margem) * H))
        pedacos.append(im.crop(caixa).convert('RGB'))
    largura = max(p.width for p in pedacos)
    altura = sum(p.height for p in pedacos)
    saida = Image.new('RGB', (largura, altura), 'white')
    y = 0
    for p in pedacos:
        saida.paste(p, (0, y))
        y += p.height
    os.makedirs(RECORTES, exist_ok=True)
    destino = os.path.join(RECORTES, f"{qid}{'-solucao' if solucao else ''}.png")
    saida.save(destino, optimize=True)
    for pasta in pastas:
        shutil.rmtree(pasta, ignore_errors=True)
    return destino, q


AREAS = ['aritmetica', 'algebra', 'combinatoria', 'probabilidade', 'geometria', 'logica']
MAX_REVISOES_DIA = 3  # regra 3b (03/12/2026): 1ª fase = 3 inéditas + 3 revisões por dia
MIN_DIAS_ANTIGA = 30  # regra 3b: revisão antiga só de questão feita há 30 dias ou mais


def bloqueadas_caderno(cat):
    """Questões com revisão própria no caderno: erro não resolvido no app, ou erro/acerto inseguro ainda na fila (vai virar erro ao importar)."""
    out = set()
    for e in comum.ler_json(os.path.join(comum.DADOS, 'erros.json'), []) or []:
        if e.get('questao') and e.get('status') != 'resolvido':
            out.add(e['questao'])
    for arq in comum.arquivos_fila(incluir_processados=False):
        d, _ = comum.ler_bloco(arq)
        if not d:
            continue
        for it in d.get('erros', []) or []:
            if isinstance(it, dict) and it.get('catalogo') and it.get('motivo') != 'rigor':
                out.add(it['catalogo'])
        for it in d.get('feitas', []) or []:
            if isinstance(it, dict) and it.get('catalogo') and (it.get('resultado') != 'acerto' or it.get('dica') or it.get('demorou') or it.get('confianca') in ('duvida', 'chute')):
                out.add(it['catalogo'])
    return out


def antigas(cat, done, args):
    """Regra 3b (03/12/2026): revisão antiga = questão do catálogo já feita, a MAIS ANTIGA primeiro (pela última vez feita),
    só se a última vez foi há MIN_DIAS_ANTIGA dias ou mais e se ela não tem revisão própria no caderno. Sem sorteio."""
    from datetime import date, timedelta
    corte = (date.fromisoformat(comum.hoje()) - timedelta(days=MIN_DIAS_ANTIGA)).isoformat()
    reserva = set(comum.anos_reservados())
    assuntos = set(args.assunto.split(',')) if args.assunto else None
    bloq = bloqueadas_caderno(cat)
    out = []
    for qid, regs in done.items():
        q = cat.questoes.get(qid)
        if not q or q['ano'] in reserva or qid in bloq:
            continue
        if assuntos and q['assunto'] not in assuntos:
            continue
        datas = [r['data'] for r in regs if r.get('data') and r.get('origem') != 'gasta']
        if not datas:
            continue
        ult = max(datas)
        if ult > corte:
            continue
        out.append((ult, q))
    out.sort(key=lambda x: (x[0], x[1]['ano'], x[1]['n']))
    return out


def rodizio(cat, done, args):
    """Regra fixa do Gabriel (22/11/2026): revisões vencidas primeiro (até 2 por dia) e questões novas em rodízio de áreas.

    Área sugerida: entre as que ainda não apareceram hoje, a que menos apareceu nos últimos 7 dias;
    empate → a de mais erro nos últimos 30 dias (ferida); depois → a que está há mais tempo sem aparecer.
    """
    from datetime import date, timedelta
    hj = comum.hoje()
    d0 = date.fromisoformat(hj)
    lim7 = (d0 - timedelta(days=6)).isoformat()
    lim30 = (d0 - timedelta(days=29)).isoformat()

    # 1) revisões do dia (regra 3b, 03/12/2026; prioridade mudada em 19/12/2026, pedido dele): 3 vagas para
    #    caderno vencido da 1ª fase + antigas NUMA FILA SÓ, a MAIS ANTIGA primeiro (pela última vez feita), sem sorteio.
    #    Empate: caderno antes da antiga; depois ano e número. Mesma regra de servidor/lib/revisar.js.
    erros = comum.ler_json(os.path.join(comum.DADOS, 'erros.json'), []) or []
    vencidas = sorted([e for e in erros if e.get('status') == 'ativo' and e.get('proxima') and e['proxima'] <= hj],
                      key=lambda e: e['proxima'])
    venc1 = [e for e in vencidas if cat.questoes.get(e.get('questao') or '')]
    outras = [e for e in vencidas if not cat.questoes.get(e.get('questao') or '')]
    lista_ant = antigas(cat, done, argparse.Namespace(assunto=None))

    def ultima_vez(e):
        datas = [r['data'] for r in (done.get(e['questao']) or []) if r.get('data') and r.get('origem') != 'gasta']
        if e.get('data'):
            datas.append(e['data'])
        return max(datas) if datas else e['proxima']

    cand = []
    for e in venc1:
        q = cat.questoes[e['questao']]
        cand.append({'ult': ultima_vez(e), 'tipo': 0, 'prox': e['proxima'], 'criado': e.get('criado') or 0, 'q': q, 'e': e})
    for ult, q in lista_ant:
        cand.append({'ult': ult, 'tipo': 1, 'prox': '', 'criado': 0, 'q': q, 'e': None})
    cand.sort(key=lambda c: (c['ult'], c['tipo'], c['prox'], c['criado'], c['q']['ano'], c['q']['n']))

    def mostrar(c):
        q = c['q']
        if c['tipo'] == 0:
            extra = f"caderno · última vez {c['ult']} · venceu {c['e']['proxima']}"
        else:
            extra = f"antiga · última vez {c['ult']}"
        print(f"  {q['id']:<24} {cat.nome_assunto(q['assunto']):<13} {extra}  ({cat.rotulo_completo(q)})")

    print(f"REVISÕES DO DIA (regra 3b: {MAX_REVISOES_DIA} vagas; caderno vencido + antigas numa fila só, a MAIS ANTIGA primeiro — 19/12)")
    print(f"  caderno 1ª fase vencidas: {len(venc1)} · antigas (feitas há {MIN_DIAS_ANTIGA}+ dias) na fila: {len(lista_ant)}")
    for c in cand[:MAX_REVISOES_DIA]:
        mostrar(c)
    if not cand:
        print("  (nenhuma revisão vencida nem antiga: completar com inéditas)")
    elif len(cand) < MAX_REVISOES_DIA:
        print(f"  (só {len(cand)}: completar com inéditas)")
    if len(cand) > MAX_REVISOES_DIA:
        print("  depois na fila:")
        for c in cand[MAX_REVISOES_DIA:MAX_REVISOES_DIA + 3]:
            mostrar(c)
    if outras:
        print(f"  fora das vagas (2ª fase/OBM, vão no horário da 2ª fase ou do extra): {len(outras)}")
        for e in outras[:2]:
            print(f"    {e['id']:<22} venceu {e['proxima']}  ({e.get('rotulo') or '?'})")

    # 2) histórico por área (questões do catálogo, uma vez por questão por dia)
    vistos = set()
    hoje_areas, n7, err30, ultima = set(), {a: 0 for a in AREAS}, {a: [0, 0] for a in AREAS}, {a: '' for a in AREAS}
    for qid, regs in done.items():
        q = cat.questoes.get(qid)
        if not q:
            continue
        a = q['assunto']
        for r in regs:
            dt = r.get('data')
            if not dt or r.get('origem') == 'gasta' or r.get('resultado') not in ('acerto', 'erro'):
                continue
            if (qid, dt) in vistos:
                continue
            vistos.add((qid, dt))
            if dt == hj:
                hoje_areas.add(a)
            if dt >= lim7:
                n7[a] += 1
            if dt >= lim30:
                err30[a][1] += 1
                err30[a][0] += r['resultado'] == 'erro'
            ultima[a] = max(ultima[a], dt)

    def taxa(a):
        e, t = err30[a]
        return e / t if t else 0.0

    livres = [a for a in AREAS if a not in hoje_areas] or AREAS
    ordem = sorted(livres, key=lambda a: (n7[a], -taxa(a), ultima[a]))
    escolha = ordem[0]
    for a in ordem:  # pula área sem candidata nova no catálogo (ex.: lógica esgotada)
        args.assunto = a
        if candidatas(cat, done, args):
            escolha = a
            break
    print("\nÁREAS (últimos 7 dias · erro nos últimos 30 · última vez):")
    for a in AREAS:
        marca = ' ← sugerida' if a == escolha else (' (já hoje)' if a in hoje_areas else '')
        e, t = err30[a]
        print(f"  {cat.nome_assunto(a):<13} {n7[a]:>2} em 7d · {e}/{t} erros · {ultima[a] or 'nunca'}{marca}")

    args.assunto = escolha
    lista = candidatas(cat, done, args)
    if not lista:
        print(f"\nSem candidatas novas em {cat.nome_assunto(escolha)} no catálogo (fora da reserva). Usar outra fonte ou a próxima área.")
        return
    escolhidas = [random.choice(lista)] if args.sortear else lista
    print(f"\nNOVAS em {cat.nome_assunto(escolha)} ({len(lista)} candidatas):")
    for q in escolhidas:
        print('  ' + linha(cat, q))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('-a', '--assunto', help='assuntos separados por vírgula (algebra,logica,...)')
    ap.add_argument('-f', '--faixa', help='faixas separadas por vírgula (1,2,3)')
    ap.add_argument('--familia', help='ids de família separados por vírgula (al-movimento-taxas,...)')
    ap.add_argument('--ano', type=int)
    ap.add_argument('--sem-figura', action='store_true', help='só questões sem figura')
    ap.add_argument('--com-reserva', action='store_true', help='inclui os anos guardados para simulado (NÃO usar no chat)')
    ap.add_argument('--sortear', action='store_true', help='escolhe uma candidata ao acaso')
    ap.add_argument('--feitas', action='store_true', help='lista as já feitas em vez das candidatas')
    ap.add_argument('--recortar', metavar='ID', help='recorta a questão para ferramentas/recortes/<id>.png')
    ap.add_argument('--solucao', metavar='ID', help='recorta a solução oficial para ferramentas/recortes/<id>-solucao.png')
    ap.add_argument('--gabarito', action='store_true', help='com --recortar: mostra o gabarito (por padrão fica escondido)')
    ap.add_argument('--dpi', type=int, default=200)
    ap.add_argument('--rodizio', action='store_true', help='regra fixa: revisões do dia (regra 3b) + área sugerida pelo rodízio')
    ap.add_argument('--antigas', action='store_true', help='regra 3b: revisões antigas (feitas há 30+ dias), mais antiga primeiro')
    args = ap.parse_args()
    regras = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'REGRAS.md')
    if os.path.exists(regras) and not args.feitas:
        print(open(regras, encoding='utf-8').read())
        print('=' * 60)

    cat = comum.Catalogo()
    if args.recortar or args.solucao:
        qid = args.recortar or args.solucao
        destino, q = recortar(cat, qid, solucao=bool(args.solucao), dpi=args.dpi)
        done = comum.feitas()
        print(cat.rotulo_completo(q))
        print(f"faixa {q['faixa']} · {cat.nome_assunto(q['assunto'])} · {cat.nome_familia(q.get('familia'))}" + (f" + {cat.nome_familia(q['familia2'])}" if q.get('familia2') else ''))
        # O gabarito não aparece no recorte: quem conduz o chat não deve saber a resposta enquanto o Gabriel resolve
        # (o raciocínio visível pode vazar). Os registradores conferem a letra sozinhos. Use --gabarito só se precisar.
        if args.gabarito or args.solucao:
            print(f"gabarito {q['gabarito']}")
        if q['ano'] in comum.anos_reservados():
            print('ATENÇÃO: ano reservado para simulado. Não usar no chat.')
        if q['id'] in done:
            print('ATENÇÃO: já feita: ' + '; '.join(f"{r['data']} {r['resultado']} ({r['origem']})" for r in done[q['id']]))
        print(destino)
        return

    done = comum.feitas()
    if args.rodizio:
        rodizio(cat, done, args)
        return
    if args.antigas:
        lista_ant = antigas(cat, done, args)
        for ult, q in lista_ant:
            print(f"última vez {ult}  " + linha(cat, q))
        print(f"\n{len(lista_ant)} antigas na fila (regra 3b: feitas há {MIN_DIAS_ANTIGA}+ dias, sem revisão própria no caderno; mais antiga primeiro)")
        return
    lista = candidatas(cat, done, args)
    if args.sortear and lista:
        lista = [random.choice(lista)]
    for q in lista:
        print(linha(cat, q, done if args.feitas else None))
    print(f"\n{len(lista)} {'feitas' if args.feitas else 'candidatas'} · reserva (simulado): {', '.join(map(str, comum.anos_reservados()))} · total feitas: {len(done)}")


if __name__ == '__main__':
    main()
