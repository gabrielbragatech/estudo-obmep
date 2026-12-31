#!/usr/bin/env python3
"""Registra na fila do app (dados/entrada) o resultado de uma questão feita no chat, ou um bloco livre.

Uso (na pasta EstudoOBMEP):
  python3 ferramentas/registrar.py acerto obmep-n3-f1-2010-q19 -r D -c certeza
  python3 ferramentas/registrar.py erro   obmep-n3-f1-2010-q19 -r A -c chute -t Conta,Leitura \\
          -q "onde quebrou (obrigatório)" -x "reflexo (opcional)" [--outro "texto do tipo Outro"]
  python3 ferramentas/registrar.py bloco nome-curto --json '{"ideias": [...]}'      (ou --arquivo bloco.json)
  python3 ferramentas/registrar.py gasta  obmep-n3-f1-2025-q18 --motivo "demonstração: Claude resolveu"
  python3 ferramentas/registrar.py segunda "OBMEP 2013 · 2ª fase N3 · Q2" --itens 3 --certos 3 [--revisao] [--obs "..."]
          (regra 21c, 29/12/2026: questão de 2ª fase FECHADA; nova +30, revisão +18, proporcional aos itens certos)
          (questão mostrada/resolvida no chat sem o Gabriel fazer: sai das candidatas, não entra no app)

Opções comuns: --data AAAA-MM-DD (padrão: hoje em São Paulo), --forcar (registra mesmo se a questão já foi feita).
O arquivo é validado com o validador do próprio app (ferramentas/validar.js). Se o app fosse recusar, nada fica na fila.
Confiança: certeza = conferiu; duvida = conferiu sem certeza; chute = não conferiu de propósito.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import unicodedata

sys.dont_write_bytecode = True  # sem __pycache__ na pasta do Gabriel
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import comum  # noqa: E402

VALIDAR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'validar.js')


def falhar(msg):
    print(f'ERRO: {msg}', file=sys.stderr)
    sys.exit(1)


def caminho_livre(nome):
    base = os.path.join(comum.ENTRADA, nome + '.txt')
    k = 2
    while os.path.exists(base):
        base = os.path.join(comum.ENTRADA, f'{nome}-{k}.txt')
        k += 1
    return base


def validar(caminho):
    r = subprocess.run(['node', VALIDAR, caminho], capture_output=True, text=True)
    try:
        return json.loads(r.stdout)
    except Exception:
        return {'ok': False, 'problemas': [f'validador não respondeu: {r.stderr.strip() or r.stdout.strip()}'], 'avisos': []}


def gravar(nome, bloco, validar_antes=True):
    """Valida num arquivo temporário (fora da pasta do app) e só então copia para a fila.

    O validador olha os dados do app, não a fila: um bloco que atualiza uma ideia criada por um arquivo
    ainda pendente falha aqui mas passa no app (que importa em ordem). Nesse caso, --sem-validar.
    """
    conteudo = 'CADERNO-IMPORT v1\n' + json.dumps(bloco, ensure_ascii=False) + '\n'
    v = {'ok': True, 'avisos': ['gravado sem validar']}
    if validar_antes:
        fd, tmp = tempfile.mkstemp(prefix='caderno-', suffix='.txt')
        with os.fdopen(fd, 'w', encoding='utf-8') as f:
            f.write(conteudo)
        try:
            v = validar(tmp)
        finally:
            os.remove(tmp)
    if not v.get('ok'):
        pend = len([a for a in os.listdir(comum.ENTRADA) if a.endswith('.txt')]) if os.path.isdir(comum.ENTRADA) else 0
        dica = f'\n  (há {pend} arquivo(s) pendentes na fila: se o bloco depende de algo que está neles, abra o app ou use --sem-validar)' if pend else ''
        falhar('o app recusaria o arquivo; nada foi gravado.\n  ' + '\n  '.join(v.get('problemas') or ['(sem detalhe)']) + dica)
    os.makedirs(comum.ENTRADA, exist_ok=True)
    caminho = caminho_livre(nome)
    with open(caminho, 'w', encoding='utf-8') as f:
        f.write(conteudo)
    for a in v.get('avisos') or []:
        print(f'aviso: {a}')
    if v.get('duplicados'):
        print(f"aviso: já existe no app e seria ignorado na importação: {', '.join(map(str, v['duplicados']))}")
    print(f'OK  {os.path.relpath(caminho, comum.RAIZ)}')
    return caminho


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    for nome in ('acerto', 'erro'):
        p = sub.add_parser(nome)
        p.add_argument('id', help='id do catálogo, ex.: obmep-n3-f1-2010-q19')
        p.add_argument('-r', '--resposta', help='letra marcada (A–E)')
        p.add_argument('-c', '--confianca', help='certeza, duvida ou chute')
        p.add_argument('--dica', action='store_true', help='houve dica (pedida ou não): não pontua no placar e volta em 7 dias')
        if nome == 'acerto':
            p.add_argument('--demorou', action='store_true', help='regra 21b (02/12/2026): acerto com certeza que demorou; pontua normal e volta em 7 dias')
        p.add_argument('--data')
        p.add_argument('--forcar', action='store_true')
        p.add_argument('--refeita', action='store_true', help='regra 3b (03/12/2026): revisão antiga (questão já feita há 30+ dias, refeita); pontua como revisão (+3 certa com certeza)')
        if nome == 'erro':
            p.add_argument('-t', '--tipos', required=True, help='Leitura, Modelagem, Conceito, Conta, Rigor, Tempo, Outro (vírgula)')
            p.add_argument('-q', '--quebrou', required=True, help='onde o raciocínio quebrou')
            p.add_argument('-x', '--reflexo', default='', help='o que fazer da próxima vez')
            p.add_argument('--outro', default='', help='texto do tipo Outro (máx. 80)')
            p.add_argument('--materia', help='assunto (padrão: o do catálogo)')
            p.add_argument('--familia', help='família (padrão: a do catálogo)')
    pb = sub.add_parser('bloco', help='bloco livre (ideias, protocolos, lacunas, feitas...)')
    pb.add_argument('nome', help='nome curto do arquivo, ex.: definicoes-fluxo')
    pb.add_argument('--json', help='o objeto JSON do bloco')
    pb.add_argument('--arquivo', help='arquivo com o objeto JSON do bloco')
    pb.add_argument('--data', help='só para o nome do arquivo (padrão: hoje)')
    pb.add_argument('--sem-validar', action='store_true', help='pula a validação (só quando o bloco depende de ideias que ainda estão na fila)')
    ps = sub.add_parser('segunda', help='regra 21c: questão de 2ª fase fechada (pontua no placar)')
    ps.add_argument('questao', help='rótulo, ex.: "OBMEP 2013 · 2ª fase N3 · Q2"')
    ps.add_argument('--itens', type=int, required=True, help='quantos itens a questão tem')
    ps.add_argument('--certos', type=int, required=True, help='quantos itens ficaram certos (com dica = não certo)')
    ps.add_argument('--revisao', action='store_true', help='revisão do caderno da 2ª fase (+18 em vez de +30)')
    ps.add_argument('--obs', default='', help='observação curta (ex.: item c passou do teto)')
    ps.add_argument('--data')
    pg = sub.add_parser('gasta', help='marca uma questão como gasta no chat (não conta como feita)')
    pg.add_argument('id')
    pg.add_argument('--motivo', required=True)
    pg.add_argument('--data')
    args = ap.parse_args()

    data = args.data or comum.hoje()
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', data):
        falhar('--data precisa ser AAAA-MM-DD')

    if args.cmd == 'bloco':
        if bool(args.json) == bool(args.arquivo):
            falhar('passe --json ou --arquivo (um dos dois)')
        txt = args.json if args.json else open(args.arquivo, encoding='utf-8-sig').read()
        try:
            bloco = json.loads(txt)
        except Exception as e:
            falhar(f'JSON inválido: {e}')
        slug = re.sub(r'[^a-z0-9]+', '-', args.nome.lower()).strip('-')
        gravar(f'chat-{data}-{slug}', bloco, validar_antes=not args.sem_validar)
        return

    if args.cmd == 'segunda':
        if not (1 <= args.itens <= 10):
            falhar('--itens precisa ser de 1 a 10')
        if not (0 <= args.certos <= args.itens):
            falhar('--certos precisa ser de 0 até --itens')
        rot = args.questao.strip()
        sem = ''.join(ch for ch in unicodedata.normalize('NFKD', rot.lower()) if not unicodedata.combining(ch))
        slug = re.sub(r'[^a-z0-9]+', '-', sem).strip('-')
        item = {'id': f'2f-{slug}-{data}' + ('-revisao' if args.revisao else ''), 'questao': rot, 'data': data, 'itens': args.itens, 'certos': args.certos}
        if args.revisao:
            item['revisao'] = True
        if args.obs.strip():
            item['obs'] = args.obs.strip()
        base = 18 if args.revisao else 30
        print(f'pontos: {int(base * args.certos / args.itens + 0.5)} de {base} ({args.certos}/{args.itens} itens certos)')
        gravar(f'chat-{data}-2fase-{slug}', {'segunda': [item]})
        return

    cat = comum.Catalogo()
    q = cat.questao(args.id) or cat.questao(comum.id_de_texto(args.id) or '')
    if not q:
        falhar(f'questão "{args.id}" não existe no catálogo')

    if args.cmd == 'gasta':
        lista = comum.ler_json(comum.GASTAS, []) or []
        if any(g.get('id') == q['id'] for g in lista):
            falhar(f"{q['id']} já está em gastas.json")
        lista.append({'id': q['id'], 'data': data, 'motivo': args.motivo.strip()})
        with open(comum.GASTAS, 'w', encoding='utf-8') as f:
            json.dump(lista, f, ensure_ascii=False, indent=1)
        print(f"OK  {q['id']} marcada como gasta ({args.motivo.strip()})")
        return

    if q['ano'] in comum.anos_reservados() and not args.forcar:
        falhar(f"{q['ano']} é ano reservado para simulado; não registrar questões dele pelo chat (use --forcar só se for de propósito)")
    done = comum.feitas().get(q['id'])
    if args.refeita and not done:
        falhar(f"{q['id']} nunca foi feita: --refeita é só para revisão antiga")
    if done and not args.forcar and not args.refeita:
        falhar(f"{q['id']} já foi feita: " + '; '.join(f"{r['data']} {r['resultado']} ({r['origem']})" for r in done) + '. Use --forcar para registrar de novo.')

    resposta = (args.resposta or '').strip().upper() or None
    if resposta and resposta not in 'ABCDE':
        falhar('--resposta precisa ser uma letra de A a E')
    conf = (args.confianca or '').strip().lower().replace('ú', 'u') or None
    if conf and conf not in comum.CONFIANCAS:
        falhar('--confianca precisa ser certeza, duvida ou chute')
    if resposta and q.get('gabarito'):
        acertou = resposta == q['gabarito']
        if acertou != (args.cmd == 'acerto'):
            falhar(f"marcou {resposta} e o gabarito é {q['gabarito']}: isso é {'acerto' if acertou else 'erro'}, não {args.cmd}")

    item = {
        'id': f"obmep{q['ano']}-1f-n3-q{q['n']:02d}" + (f"-refeita-{data}" if args.refeita else ''),
        'questao': cat.rotulo_completo(q),
        'catalogo': q['id'],
        'data': data,
    }
    if resposta:
        item['resposta'] = resposta
    if conf:
        item['confianca'] = conf
    if args.dica:
        item['dica'] = True
    if args.refeita:
        item['refeita'] = True
    if args.cmd == 'acerto':
        item['resultado'] = 'acerto'
        if getattr(args, 'demorou', False):
            item['demorou'] = True
        bloco = {'feitas': [item]}
    else:
        tipos = [t.strip().capitalize() for t in args.tipos.split(',') if t.strip()]
        ruins = [t for t in tipos if t not in comum.TIPOS_ERRO]
        if ruins:
            falhar(f"tipo(s) desconhecido(s): {', '.join(ruins)}. Use: {', '.join(comum.TIPOS_ERRO)}")
        if 'Outro' in tipos and not args.outro:
            falhar('tipo Outro pede --outro "texto curto"')
        item.update({
            'materia': args.materia or cat.nome_assunto(q['assunto']),
            'familia': args.familia or q.get('familia'),
            'tipos': tipos,
            'quebrou': args.quebrou.strip(),
            'reflexo': args.reflexo.strip(),
        })
        if args.outro:
            item['tipoOutro'] = args.outro.strip()
        bloco = {'erros': [item]}
    gravar(f"chat-{data}-obmep{q['ano']}-q{q['n']:02d}" + ('-refeita' if args.refeita else ''), bloco)


if __name__ == '__main__':
    main()
