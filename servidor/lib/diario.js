'use strict';
// Diário: ideias e protocolos agrupados pelo dia em que nasceram (ou foram editados).
// Serve para ver o que foi aprendido em cada dia e por quê ("Na prática" / "De onde veio").
const util = require('./util');
const ideiasLib = require('./ideias');
const protocolosLib = require('./protocolos');

const diaDe = (ms) => (Number(ms) > 0 ? util.hoje(new Date(Number(ms))) : null);

function montar(ctx) {
  const dias = new Map();
  const add = (dia, item) => {
    if (!dia) return;
    if (!dias.has(dia)) dias.set(dia, []);
    dias.get(dia).push(item);
  };
  const porQue = ideiasLib.porProtocolo(ctx);

  const todas = ctx.store.get('ideias');
  for (const x of ideiasLib.listar(ctx)) {
    const base = {
      tipo: 'ideia', id: x.id, area: x.area, areaNome: x.areaNome, grupo: x.tema,
      texto: x.texto, pratica: x.pratica || '', origem: x.origem || '',
      ligados: (x.protocolosLigados || []).map((p) => p.titulo),
      linhagem: x.pai ? ideiasLib.linhagem(todas, x.pai).map((l) => l.nome) : []
    };
    add(x.criado, Object.assign({ evento: 'novo' }, base));
    const ed = diaDe(x.atualizado);
    if (ed && x.criado && ed > x.criado) add(ed, Object.assign({ evento: 'editado' }, base));
  }
  for (const p of protocolosLib.listar(ctx)) {
    const base = {
      tipo: 'protocolo', id: p.id, area: p.area, areaNome: p.areaNome, grupo: p.familiaNome || '',
      titulo: p.titulo, quando: p.quando || '', passos: p.passos || [], origem: p.origem || '',
      ligados: (porQue[p.id] || []).map((x) => x.texto),
      linhagem: (porQue[p.id] || []).length ? porQue[p.id][0].linhagem.map((l) => l.nome) : []
    };
    add(p.criado, Object.assign({ evento: 'novo' }, base));
    const ed = diaDe(p.atualizado);
    if (ed && p.criado && ed > p.criado) add(ed, Object.assign({ evento: 'editado' }, base));
  }

  const peso = (i) => (i.evento === 'novo' ? 0 : 2) + (i.tipo === 'ideia' ? 0 : 1);
  const lista = [...dias.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([dia, itens]) => {
      itens.sort((a, b) => peso(a) - peso(b));
      return {
        dia,
        semana: util.diaSemana(dia),
        itens,
        contagem: {
          ideiasNovas: itens.filter((i) => i.tipo === 'ideia' && i.evento === 'novo').length,
          protocolosNovos: itens.filter((i) => i.tipo === 'protocolo' && i.evento === 'novo').length,
          editados: itens.filter((i) => i.evento === 'editado').length
        }
      };
    });
  // O dia mais antigo com muitos itens é a migração do caderno antigo (todos ganharam a mesma data).
  const ultimo = lista[lista.length - 1];
  if (ultimo && ultimo.itens.length >= 10) ultimo.migracao = true;
  return { dias: lista };
}

module.exports = { montar };
